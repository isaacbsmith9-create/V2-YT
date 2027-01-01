import { App } from './ui/app.js';
const start = async data => {
  const canvas = document.getElementById('view'); let app; try { app = window.taken = new App(canvas); } catch (e) { document.getElementById('ui').innerHTML = '<div class="layer"><section class="scr" style="justify-content:center"><h2>TAKEN needs WebGL 2</h2><p class="lead">This browser or graphics driver could not start a 3D view. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration switched on.</p></section></div>'; console.error(e); return; }
  try { window.claude?.hot?.snapshot?.(() => ({ save: app.g.playing && app.g.mode?.ready ? app.g.mode.save() : null })); } catch {}
  try { await app.boot(); if (data?.save) app.resume(data.save); } catch (e) { console.error(e); app.fail(e); }
};
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
