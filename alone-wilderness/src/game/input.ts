// Ways to play: with a mouse or trackpad, or with the keyboard alone. Both work at any time.
import { useSyncExternalStore } from 'react';
import { cancelBuild, meleeAttack, placeStructure, releaseDraw, startDraw, throwSpear, treeChop } from './actions';
import { P } from './player';
import { sim } from './sim';
import { useGame } from './store';

export type Mode = 'mouse' | 'keys';
export const input = { mode: 'mouse' as Mode };
const subs = new Set<() => void>();
export function setMode(m: Mode) { if (input.mode === m) return; input.mode = m; subs.forEach((f) => f()); }
export const useMode = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => input.mode);

/** What a click does: build, draw the bow, chop or strike. */
export function primary() {
  const s = useGame.getState();
  if (s.screen !== 'playing' || s.sleeping) return;
  if (s.buildPlan) { placeStructure(); return; }
  if (s.held === 'bow') { startDraw(); return; }
  const t = sim.target;
  if (t?.kind === 'tree' && t.tree) { treeChop(t.tree); return; }
  meleeAttack();
}
export function primaryUp() { if (P.drawing) releaseDraw(); }
/** What a right click does: put a building plan away, or throw the spear. */
export function secondary() {
  const s = useGame.getState();
  if (s.screen !== 'playing' || s.sleeping) return;
  if (s.buildPlan) cancelBuild(); else throwSpear();
}

let last: HTMLElement | null = null;
const canScroll = (e: Element, way: number) => e.scrollHeight > e.clientHeight + 2 && (way > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 2 : e.scrollTop > 2);
/** Arrow keys walk between the buttons of whatever menu is open; Enter presses the one in focus. */
export function moveFocus(code: string): boolean {
  const page = code === 'PageDown' ? 1 : code === 'PageUp' ? -1 : 0;
  if (page) { const box = [...document.querySelectorAll('.journal-list, .panel-body, .menu')].find((e) => canScroll(e, page)); box?.scrollBy({ top: page * box.clientHeight * 0.8 }); return !!box; }
  const dir = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[code];
  if (!dir) return false;
  // A button that went grey when it was pressed loses focus: carry on from where it stands
  const active = document.activeElement as HTMLElement | null, now = active === document.body && last?.isConnected && last.getClientRects().length ? last : active;
  if (now && /^(TEXTAREA|SELECT)$/.test(now.tagName)) return false;
  if (now instanceof HTMLInputElement && ((now.type === 'text' && dir[0]) || (now.type === 'range' && dir[0]))) return false;
  const all = [...document.querySelectorAll<HTMLElement>('.app button:not(:disabled), .app input, .app summary, .app textarea')].filter((e) => e.getClientRects().length);
  if (!all.length) return false;
  const inside = now && (all.includes(now) || now === last);
  let best: HTMLElement | null = inside ? null : all.find((e) => e.classList.contains('btn-primary')) ?? all[0];
  if (inside) {
    const a = now.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let score = 1e9;
    for (const e of all) {
      if (e === now) continue;
      const b = e.getBoundingClientRect(), gapX = Math.max(b.left - a.right, a.left - b.right, 0), gapY = Math.max(b.top - a.bottom, a.top - b.bottom, 0);
      const ahead = dir[0] ? (b.left + b.width / 2 - ax) * dir[0] : (b.top + b.height / 2 - ay) * dir[1]; if (ahead < 4) continue;
      const k = dir[0] ? gapX + gapY * 6 : gapY + gapX * 3 + Math.abs(b.left - a.left) * 0.02; if (dir[0] && gapY > 4) continue;
      if (k < score) { score = k; best = e; }
    }
  }
  // Nothing further in this list: scroll on through it before leaving
  const box = dir[1] ? now?.closest('.journal-list, .panel-body, .menu') ?? document.querySelector('.panel-body') : null;
  if (inside && box && canScroll(box, dir[1]) && (!best || (box.contains(now) && !box.contains(best)))) { box.scrollBy({ top: dir[1] * 90 }); return true; }
  last = best ?? last; best?.focus(); best?.scrollIntoView({ block: 'nearest' });
  return true;
}
