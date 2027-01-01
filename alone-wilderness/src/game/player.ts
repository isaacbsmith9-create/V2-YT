// First-person controller: mutable state kept outside React for per-frame performance.
import { CROUCH_SPEED, GRAVITY, JUMP_VELOCITY, PLAYER_EYE, PLAYER_RADIUS, SPRINT_SPEED, WALK_SPEED, WATER_Y } from './constants';
import { collidersNear, getHeight, groundHeight, onDock, regionAt, resolveWalls, walkHeight } from './world';
import { ITEMS } from './items';
import { useGame } from './store';
import { clamp } from './rng';

export const P = {
  x: 0, y: 0, z: 0, vy: 0, vx: 0, vz: 0,
  yaw: 0, pitch: 0,
  grounded: true,
  crouch: false,
  sprint: false,
  moving: 0,
  depth: 0,
  stepAcc: 0,
  slipCd: 0,
  eyeH: PLAYER_EYE,
  noise: 0.25,
  distance: 0,
  jump: false,
  draw: 0,        // bow draw, 0-1
  drawing: false,
  swing: 0,       // tool swing animation, counts down from 1
  reach: 0,       // free hand reaching out, counts down from 1
};

export const keys: Record<string, boolean> = {};
const mouse = { dx: 0, dy: 0 };
let turning = 0;

export function resetPlayer(x: number, z: number, yaw = 0) {
  P.x = x; P.z = z; P.yaw = yaw; P.pitch = -0.05;
  P.y = groundHeight(x, z) + PLAYER_EYE; P.vy = 0; P.vx = 0; P.vz = 0;
  P.grounded = true; P.crouch = false; P.sprint = false; P.moving = 0; P.depth = 0; P.noise = 0.25;
  P.eyeH = PLAYER_EYE; P.draw = 0; P.drawing = false; P.swing = 0; P.reach = 0;
  for (const k of Object.keys(keys)) keys[k] = false;
}

/** Some pages that embed the game refuse to capture the mouse. Then the bare cursor steers: moving it turns the view, and holding it near an edge keeps turning. */
export const look = { free: false, over: false, ex: 0, ey: 0 };
export const canLook = () => look.free || !!document.pointerLockElement;
const edge = (p: number, size: number) => { const m = Math.min(140, size * 0.2), k = p < m ? p / m - 1 : p > size - m ? 1 - (size - p) / m : 0; return k * Math.abs(k); };

export function onMouseMove(e: MouseEvent) {
  if (!canLook()) return;
  mouse.dx += e.movementX;
  mouse.dy += e.movementY;
  if (!document.pointerLockElement) { look.over = true; look.ex = edge(e.clientX, window.innerWidth); look.ey = edge(e.clientY, window.innerHeight); }
}

export interface PlayerEvents { footstep?: boolean; splash?: boolean; slip?: boolean; swim?: boolean }

export function updatePlayer(dt: number, active: boolean): PlayerEvents {
  const ev: PlayerEvents = {};
  const s = useGame.getState();
  P.swing = Math.max(0, P.swing - dt * 3.2);
  P.draw = P.drawing ? Math.min(1, P.draw + dt * 1.1) : 0;
  const sens = s.settings.sensitivity * 0.0022 * (1 - P.draw * 0.35);
  const inv = s.settings.invertY ? -1 : 1;
  if (active && look.free && look.over && !document.pointerLockElement) { mouse.dx += look.ex * dt * 1100; mouse.dy += look.ey * dt * 600; }
  // Arrow keys look round: a tap nudges the aim, holding speeds up to a full turn
  const ax = (keys['ArrowRight'] ? 1 : 0) - (keys['ArrowLeft'] ? 1 : 0), ay = (keys['ArrowDown'] ? 1 : 0) - (keys['ArrowUp'] ? 1 : 0);
  if (active && (ax || ay)) {
    turning = Math.min(1, turning + dt * 2.6); const rate = dt * (0.55 + 1.75 * turning * turning) * s.settings.sensitivity * (1 - P.draw * 0.5);
    P.yaw -= ax * rate; P.pitch = clamp(P.pitch - ay * rate * 0.62 * inv, -1.45, 1.45);
  } else turning = 0;
  if (active) {
    P.yaw -= mouse.dx * sens;
    P.pitch = clamp(P.pitch - mouse.dy * sens * inv, -1.45, 1.45);
  }
  mouse.dx = 0; mouse.dy = 0;
  if (!active) return ev;

  let f = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
  let strafe = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);
  P.crouch = !!keys['ControlLeft'] || !!keys['ControlRight'] || !!keys['KeyZ'];
  const wantSprint = !!keys['ShiftLeft'] || !!keys['ShiftRight'];
  const len = Math.hypot(f, strafe) || 1;
  f /= len; strafe /= len;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
  const wx = fx * f + rx * strafe;
  const wz = fz * f + rz * strafe;
  const moving = f !== 0 || strafe !== 0;

  const stamina = s.vitals.stamina;
  P.sprint = wantSprint && moving && f > 0 && !P.crouch && stamina > 3 && s.vitals.energy > 6;
  let speed = P.crouch ? CROUCH_SPEED : P.sprint ? SPRINT_SPEED : WALK_SPEED;
  if (s.vitals.sprain > 0) speed *= 0.55;
  if (s.vitals.core < 35) speed *= 0.85;
  const carry = s.inv.reduce((a, sl) => a + sl.qty * (ITEMS[sl.id]?.kg ?? 0), 0);
  if (carry > 11) speed *= 0.92;
  if (carry > 18) speed *= 0.88;
  if (P.drawing) speed *= 0.5;
  if (P.depth > 0.2) speed *= 0.6;

  // Uphill slows travel
  const ahead = getHeight(P.x + wx * 1.2, P.z + wz * 1.2);
  const here = getHeight(P.x, P.z);
  const grade = moving ? clamp((ahead - here) / 1.2, -1, 1) : 0;
  if (grade > 0) speed *= 1 - grade * 0.35;

  const targetVx = wx * speed, targetVz = wz * speed;
  const accel = Math.min(1, dt * 9);
  P.vx += (targetVx - P.vx) * accel;
  P.vz += (targetVz - P.vz) * accel;

  let nx = P.x + P.vx * dt, nz = P.z + P.vz * dt;
  // Collision against trees, rocks and buildings
  for (let pass = 0; pass < 2; pass++) {
    for (const c of collidersNear(nx, nz)) {
      const dx = nx - c.x, dz = nz - c.z;
      const d = Math.hypot(dx, dz);
      const minD = c.r + PLAYER_RADIUS;
      if (d < minD && d > 1e-6) {
        nx = c.x + (dx / d) * minD;
        nz = c.z + (dz / d) * minD;
      }
    }
  }
  [nx, nz] = resolveWalls(nx, nz, PLAYER_RADIUS);
  const dock = onDock(nx, nz);
  // Water: lakes block deep water; rivers can be waded with danger
  const hNew = getHeight(nx, nz);
  const depthNew = WATER_Y - hNew;
  const region = regionAt(nx, nz);
  if (dock) {
    // standing on the planks
  } else if (depthNew > 1.25 && region === 'lake') {
    nx = P.x; nz = P.z;
  } else if (depthNew > 2.6) {
    nx = P.x; nz = P.z;
  }
  P.depth = onDock(nx, nz) ? 0 : Math.max(0, WATER_Y - getHeight(nx, nz));
  if (P.depth > 0.05 && P.depth < 1.5) ev.splash = P.depth > 0.3 && Math.random() < dt * 1.5;

  const moved = Math.hypot(nx - P.x, nz - P.z);
  P.x = nx; P.z = nz;
  P.distance += moved;
  P.moving = clamp(Math.hypot(P.vx, P.vz) / SPRINT_SPEED, 0, 1);
  P.noise = P.crouch ? 0.12 : P.sprint ? 1 : P.moving > 0.05 ? 0.55 : 0.22;
  if (P.depth > 0.9) P.noise = Math.max(P.noise, 0.7);

  // Vertical: jump and gravity over the terrain
  const ground = Math.max(walkHeight(P.x, P.z), WATER_Y - 2.6) + PLAYER_EYE;
  if (P.jump && P.grounded) { P.vy = JUMP_VELOCITY; P.grounded = false; }
  P.jump = false;
  P.vy -= GRAVITY * dt;
  const eyeTarget = P.crouch ? 0.95 : PLAYER_EYE;
  P.eyeH += (eyeTarget - P.eyeH) * Math.min(1, dt * 10);
  let y = P.y + P.vy * dt;
  const floor = ground - PLAYER_EYE + P.eyeH;
  if (y <= floor) {
    // ease up steps instead of popping
    y = P.grounded && floor - P.y > 0.05 ? P.y + (floor - P.y) * Math.min(1, dt * 14) : floor; P.vy = 0; P.grounded = true;
  }
  P.y = y;

  // Footsteps and slips
  P.stepAcc += Math.hypot(P.vx, P.vz) * dt;
  if (P.stepAcc > (P.sprint ? 2.2 : 1.7) && P.grounded && P.moving > 0.05) { ev.footstep = true; P.stepAcc = 0; }
  P.slipCd = Math.max(0, P.slipCd - dt);
  if (P.sprint && grade > 0.45 && P.slipCd <= 0 && Math.random() < dt * 0.08) {
    ev.slip = true; P.slipCd = 12;
  }
  if (P.depth > 0.9 && P.slipCd <= 0 && Math.random() < dt * 0.25) {
    ev.swim = true; P.slipCd = 4;
  }
  return ev;
}
