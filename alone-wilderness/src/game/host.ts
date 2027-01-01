// When the game is hosted as a page that updates itself, a new version reloads it. Hand the trip in progress across.
import { restoreFrom, snapshot } from './actions';
import { useGame } from './store';

interface Hot { snapshot?: (f: () => object) => void; ready?: (f: (data: { trip?: Record<string, unknown> }) => void) => void }
let done = false;

export function carryOver() {
  if (done) return; done = true;
  try {
    const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
    hot?.snapshot?.(() => { const s = useGame.getState(); return s.inGame && !s.dead ? { trip: snapshot() } : {}; });
    hot?.ready?.((d) => { if (d?.trip && !useGame.getState().inGame && restoreFrom(d.trip)) useGame.setState({ screen: 'paused' }); });
  } catch { /* not hosted */ }
}
