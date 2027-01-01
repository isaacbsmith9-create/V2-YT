// Capturing the mouse, and noticing when the page the game sits in will not allow it.
import { look } from './player';

let everLocked = false, refusals = 0;

/** Browsers also refuse for about a second after Esc, so only a page that has never allowed it, twice over, counts as one that will not. */
function refused() {
  if (everLocked || look.free) return;
  if (++refusals >= 2) { look.free = true; document.dispatchEvent(new Event('pointerlockchange')); }
}

export function watchPointer(): () => void {
  const change = () => { if (document.pointerLockElement) { everLocked = true; look.free = false; } };
  const leave = () => { look.over = false; };
  document.addEventListener('pointerlockchange', change);
  document.addEventListener('mouseleave', leave);
  window.addEventListener('blur', leave);
  return () => { document.removeEventListener('pointerlockchange', change); document.removeEventListener('mouseleave', leave); window.removeEventListener('blur', leave); };
}

export function lockPointer() {
  const c = document.querySelector<HTMLCanvasElement>('.scene canvas');
  // Inside a frame, a click that captures the mouse does not also bring the keyboard with it
  window.focus();
  if (!c || document.pointerLockElement) return;
  if (!c.requestPointerLock) { refusals = 2; refused(); return; }
  let settled = false; const fail = () => { if (!settled) { settled = true; refused(); } };
  try { (c.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(fail); } catch { fail(); }
  // Older browsers report a refusal by event or not at all
  setTimeout(() => { if (!document.pointerLockElement) fail(); else settled = true; }, 400);
}
