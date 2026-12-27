// 3D Play Laboratory renderer (Three.js). Renders the timeline produced by engine.js.
// World mapping: x = court x (feet), z = court y (feet), y = height. Baseline at z=0, hoop at z=5.25.
import * as THREE from 'three';
import { OrbitControls } from '../../vendor/OrbitControls.js';
import { sampleAt, pathsFor } from './engine.js';
import { COURT } from '../core/geometry.js';

const COLORS = {
  court: 0x1a2129,
  lines: 0xc9d1dc,
  offense: 0x5aa9ff,
  defense: 0x8b94a7,
  ball: 0xd9893a,
  path: 0x5aa9ff,
  defPath: 0x8b94a7,
  screen: 0xe0c15a,
  selected: 0xffffff,
};

const CAMERAS = {
  perspective: { pos: [0, 24, -22], target: [0, 0, 18] },
  overhead: { pos: [0, 62, 19], target: [0, 0, 19] },
  sideline: { pos: [-44, 16, 22], target: [0, 0, 20] },
};

function labelSprite(text, color = '#e6ebf2') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(12,16,22,0.85)';
  g.beginPath();
  g.arc(64, 64, 52, 0, Math.PI * 2);
  g.fill();
  g.font = 'bold 56px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, 64, 68);
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set(3.2, 3.2, 1);
  s.renderOrder = 10;
  return s;
}

export class CourtLab {
  constructor(container, { onPlayerMove, onFloorClick, onTick } = {}) {
    this.container = container;
    this.onPlayerMove = onPlayerMove || (() => {});
    this.onFloorClick = onFloorClick || (() => {});
    this.onTick = onTick || (() => {});
    this.timeline = null;
    this.t = 0;
    this.playing = false;
    this.speed = 1;
    this.editable = false;
    this.selectedId = null;
    this.actors = new Map();
    this.pathLines = [];
    this.screenMarker = null;
    this.dragging = null;
    this.lastFrame = 0;
    this.pickMode = false;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x0d1218, 1);
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x0d1218, 90, 160);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
    this.cameraMode = 'perspective';

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.raycaster = new THREE.Raycaster();
    this.floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.pointer = new THREE.Vector2();

    this.buildCourt();
    this.setCamera('perspective', false);
    this.resize();
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.raf = requestAnimationFrame((ts) => this.loop(ts));
  }

  buildCourt() {
    const floorGeo = new THREE.PlaneGeometry(COURT.halfWidth * 2 + 12, COURT.halfLength + 14);
    const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ color: COLORS.court, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.02, COURT.halfLength / 2 - 3);
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.floor = floor;

    const lineMat = new THREE.LineBasicMaterial({ color: COLORS.lines });
    const line = (pts) => {
      const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p[0], 0.02, p[1])));
      return new THREE.Line(g, lineMat);
    };
    const rect = (x1, y1, x2, y2) => line([[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]);
    const circle = (cx, cy, r, a0 = 0, a1 = Math.PI * 2, n = 64) => {
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      return line(pts);
    };
    // Baseline and sidelines
    this.scene.add(rect(-COURT.halfWidth, 0, COURT.halfWidth, COURT.halfLength));
    // Paint and free-throw circle
    this.scene.add(rect(-8, 0, 8, COURT.ftLine));
    this.scene.add(circle(0, COURT.ftLine, 6, 0, Math.PI));
    this.scene.add(circle(0, COURT.ftLine, 6, Math.PI, Math.PI * 2));
    // Restricted area
    this.scene.add(circle(0, 5.25, COURT.restrictedRadius, 0, Math.PI));
    // Three-point line: straight corners then arc
    const cy = 5.25;
    const cornerY = 14;
    this.scene.add(line([[-22, 0], [-22, cornerY]]));
    this.scene.add(line([[22, 0], [22, cornerY]]));
    const a0 = Math.atan2(cornerY - cy, -22);
    const a1 = Math.atan2(cornerY - cy, 22);
    const arcPts = [];
    for (let i = 0; i <= 96; i++) {
      const a = a0 + ((a1 - a0) * i) / 96; // from left corner over the top to right corner
      arcPts.push([Math.cos(a) * COURT.threeRadius, cy + Math.sin(a) * COURT.threeRadius]);
    }
    this.scene.add(line(arcPts));
    // Half-court line
    this.scene.add(line([[-COURT.halfWidth, COURT.halfLength], [COURT.halfWidth, COURT.halfLength]]));

    // Backboard, rim and support
    const board = new THREE.Mesh(new THREE.BoxGeometry(6, 3.5, 0.2), new THREE.MeshStandardMaterial({ color: 0xdfe6ef, transparent: true, opacity: 0.5 }));
    board.position.set(0, 10.5, 4);
    this.scene.add(board);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.07, 8, 32), new THREE.MeshStandardMaterial({ color: 0xe0643a }));
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 10, 5.25 + 0.0);
    this.scene.add(rim);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3a4454 }));
    pole.position.set(0, 5, -2);
    this.scene.add(pole);

    const amb = new THREE.AmbientLight(0xffffff, 0.8);
    const dir = new THREE.DirectionalLight(0xffffff, 0.6);
    dir.position.set(10, 40, -10);
    this.scene.add(amb, dir);

    // Subtle grid of floor reference
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), new THREE.MeshStandardMaterial({ color: COLORS.ball, roughness: 0.6 }));
    this.scene.add(this.ball);

    this.screenMarker = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.15, 0.35), new THREE.MeshBasicMaterial({ color: COLORS.screen, transparent: true, opacity: 0 }));
    this.scene.add(this.screenMarker);
  }

  ensureActor(id, isOffense) {
    if (this.actors.has(id)) return this.actors.get(id);
    const group = new THREE.Group();
    const color = isOffense ? COLORS.offense : COLORS.defense;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 4.6, 14), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
    body.position.y = 2.3;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.78, 14, 10), new THREE.MeshStandardMaterial({ color: 0xe6ebf2, roughness: 0.6 }));
    head.position.y = 5.35;
    const label = labelSprite(id, isOffense ? '#0d1218' : '#e6ebf2');
    label.position.y = 7.4;
    const cap = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 24), new THREE.MeshBasicMaterial({ color: COLORS.selected, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    cap.rotation.x = -Math.PI / 2;
    cap.position.y = 0.05;
    group.add(body, head, label, cap);
    group.userData = { id, isOffense, body, cap, label };
    this.scene.add(group);
    this.actors.set(id, group);
    return group;
  }

  setTimeline(timeline) {
    this.timeline = timeline;
    const ids = [...timeline.offIds, ...timeline.defIds];
    for (const id of ids) this.ensureActor(id, timeline.offIds.includes(id));
    for (const [id, g] of this.actors) if (!ids.includes(id)) {
      this.scene.remove(g);
      this.actors.delete(id);
    }
    this.rebuildPaths();
    this.t = Math.min(this.t, timeline.duration);
    this.renderFrame();
  }

  rebuildPaths() {
    for (const l of this.pathLines) this.scene.remove(l);
    this.pathLines = [];
    if (!this.timeline) return;
    const paths = pathsFor(this.timeline);
    for (const [id, pts] of Object.entries(paths)) {
      if (pts.length < 2) continue;
      const isOff = this.timeline.offIds.includes(id);
      const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p[0], 0.3, p[1])));
      const mat = new THREE.LineDashedMaterial({ color: isOff ? COLORS.path : COLORS.defPath, dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: isOff ? 0.85 : 0.45 });
      const line = new THREE.Line(g, mat);
      line.computeLineDistances();
      this.scene.add(line);
      this.pathLines.push(line);
    }
  }

  setTime(t) {
    this.t = Math.max(0, Math.min(this.timeline?.duration || 0, t));
    this.renderFrame();
  }

  play() {
    if (!this.timeline) return;
    if (this.t >= this.timeline.duration) this.t = 0;
    this.playing = true;
  }
  pause() {
    this.playing = false;
  }
  replay() {
    this.t = 0;
    this.playing = true;
  }
  stepTo(index) {
    if (!this.timeline) return;
    const seg = this.timeline.segments[index];
    if (!seg) return;
    this.playing = false;
    this.t = seg.start;
    this.renderFrame();
  }
  setSpeed(s) {
    this.speed = s;
  }

  setCamera(mode, animate = true) {
    const c = CAMERAS[mode] || CAMERAS.perspective;
    this.cameraMode = mode;
    this.camera.position.set(...c.pos);
    this.controls.target.set(...c.target);
    this.controls.update();
    void animate;
  }

  setEditable(on) {
    this.editable = !!on;
    this.renderer.domElement.style.cursor = on ? 'grab' : 'default';
  }

  setPickMode(on) {
    this.pickMode = !!on;
    this.renderer.domElement.style.cursor = on ? 'crosshair' : this.editable ? 'grab' : 'default';
  }

  select(id) {
    this.selectedId = id;
    for (const [aid, g] of this.actors) g.userData.cap.material.opacity = aid === id ? 0.9 : 0;
  }

  bindEvents() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
  }

  toFloor(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.floorPlane, hit)) return null;
    return [Math.max(-COURT.halfWidth, Math.min(COURT.halfWidth, hit.x)), Math.max(0, Math.min(COURT.halfLength, hit.z))];
  }

  pickActor(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const meshes = [];
    for (const g of this.actors.values()) g.traverse((o) => o.isMesh && meshes.push(o));
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    let o = hit.object;
    while (o && !o.userData.id) o = o.parent;
    return o?.userData?.id ? o : null;
  }

  onDown(e) {
    if (this.pickMode) {
      const p = this.toFloor(e);
      if (p) this.onFloorClick(p);
      return;
    }
    if (!this.editable) return;
    const actor = this.pickActor(e);
    if (actor) {
      this.dragging = actor.userData.id;
      this.controls.enabled = false;
      this.renderer.domElement.style.cursor = 'grabbing';
      this.select(actor.userData.id);
    }
  }

  onMove(e) {
    if (!this.dragging) return;
    const p = this.toFloor(e);
    if (!p) return;
    this.onPlayerMove(this.dragging, p, false);
  }

  onUp(e) {
    if (!this.dragging) return;
    const p = this.toFloor(e);
    const id = this.dragging;
    this.dragging = null;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = this.editable ? 'grab' : 'default';
    if (p) this.onPlayerMove(id, p, true);
  }

  resize() {
    const w = this.container.clientWidth || 640;
    const h = this.container.clientHeight || 420;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  renderFrame() {
    if (!this.timeline) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const s = sampleAt(this.timeline, this.t);
    for (const [id, g] of this.actors) {
      const p = s.positions[id] || [0, 0];
      g.position.set(p[0], 0, p[1]);
      const hasBall = s.holder === id;
      g.userData.body.material.emissive = new THREE.Color(hasBall ? 0x2a4a6e : 0x000000);
    }
    this.ball.position.set(s.ball.pos[0], s.ball.z, s.ball.pos[1]);
    if (s.screen) {
      this.screenMarker.material.opacity = 0.9;
      this.screenMarker.position.set(s.screen.at[0], 0.1, s.screen.at[1]);
    } else {
      this.screenMarker.material.opacity = 0;
    }
    this.onTick({ t: this.t, sample: s });
    this.renderer.render(this.scene, this.camera);
  }

  loop(ts) {
    const dt = this.lastFrame ? Math.min(0.1, (ts - this.lastFrame) / 1000) : 0;
    this.lastFrame = ts;
    if (this.playing && this.timeline) {
      this.t += dt * 1000 * this.speed;
      if (this.t >= this.timeline.duration) {
        this.t = this.timeline.duration;
        this.playing = false;
        this.onTick({ t: this.t, ended: true });
      }
      this.renderFrame();
    }
    this.controls.update();
    if (!this.playing) this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame((x) => this.loop(x));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
