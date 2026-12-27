import { store } from './core/store.js';
import { h, $, modal, toast, badge } from './ui/dom.js';
import { renderHQ, renderIdentity, renderSystems, renderPlaybook, renderCreator } from './ui/views-core.js';
import { renderLab, renderCounters, teardownLab } from './ui/views-lab.js';
import { renderPersonnel, renderScouting, renderGamePlan, renderCalling, renderSituational, renderAnalytics, renderDefense, renderChat } from './ui/views-ops.js';

// Navigation. Status tells the user what is live, rule-based, partial, or planned.
const NAV = [
  { group: 'Command', items: [
    { key: 'hq', label: 'Offensive Headquarters', status: 'live', render: renderHQ },
    { key: 'chat', label: 'Coordinator Chat', status: 'rule', render: renderChat },
  ] },
  { group: 'Identity & library', items: [
    { key: 'identity', label: 'Offensive Identity', status: 'live', render: renderIdentity },
    { key: 'systems', label: 'Systems Library', status: 'live', render: renderSystems },
  ] },
  { group: 'Plays', items: [
    { key: 'creator', label: 'AI Play Creator', status: 'rule', render: renderCreator },
    { key: 'playbook', label: 'Playbook', status: 'live', render: renderPlaybook },
    { key: 'lab', label: '3D Play Laboratory', status: 'live', hidden: true, render: renderLab },
    { key: 'counters', label: 'Counter Generator', status: 'rule', hidden: true, render: renderCounters },
    { key: 'defense', label: 'Defensive Intelligence', status: 'partial', render: renderDefense },
  ] },
  { group: 'Personnel & scouting', items: [
    { key: 'personnel', label: 'Personnel & Lineups', status: 'live', render: renderPersonnel },
    { key: 'scouting', label: 'Opponent Scouting', status: 'live', render: renderScouting },
  ] },
  { group: 'Game operations', items: [
    { key: 'gameplan', label: 'Game Planning', status: 'live', render: renderGamePlan },
    { key: 'calling', label: 'Play Calling', status: 'rule', render: renderCalling },
    { key: 'situational', label: 'Situational Offense', status: 'live', render: renderSituational },
    { key: 'analytics', label: 'Offensive Analytics', status: 'partial', render: renderAnalytics },
  ] },
];

const ROUTES = Object.fromEntries(NAV.flatMap((g) => g.items).map((i) => [i.key, i]));

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, qs = ''] = raw.split('?');
  const [name, id] = pathPart.split('/');
  const params = Object.fromEntries(new URLSearchParams(qs));
  if (id) params.id = decodeURIComponent(id);
  return { name: name || 'hq', params };
}

function renderNav(active) {
  const nav = $('#nav');
  nav.replaceChildren(...NAV.map((g) => h('div', { class: 'nav-group' },
    h('div', { class: 'nav-title' }, g.group),
    ...g.items.filter((i) => !i.hidden).map((i) => h('a', { href: `#/${i.key}`, class: `nav-item ${active === i.key ? 'on' : ''}`, 'aria-current': active === i.key ? 'page' : null },
      h('span', {}, i.label), badge(i.status))))));
}

export function rerender() {
  render();
}
window.addEventListener('boc:rerender', rerender);

function render() {
  teardownLab();
  const { name, params } = parseHash();
  const route = ROUTES[name] || ROUTES.hq;
  const key = ROUTES[name] ? name : 'hq';
  renderNav(key);
  const root = $('#view');
  root.replaceChildren();
  root.dataset.route = key;
  try {
    route.render(root, params);
  } catch (err) {
    console.error(err);
    root.append(h('div', { class: 'panel error-panel' }, h('h2', {}, 'This page hit an error'), h('p', {}, err.message), h('p', { class: 'muted small' }, 'Your saved data is untouched. Try another page or reload.')));
  }
  root.focus({ preventScroll: true });
  const crumb = $('#crumb');
  if (crumb) crumb.textContent = route.label;
  document.title = `${route.label} · Offensive Coordinator`;
}

// Data tools
function exportData() {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `offensive-coordinator-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Exported.', 'success');
}

function importData() {
  const input = h('input', { type: 'file', accept: 'application/json,.json', 'aria-label': 'Choose export file' });
  modal({
    title: 'Import data',
    body: h('div', {}, h('p', {}, 'Importing replaces everything saved in this browser. Export first if you want a backup.'), input),
    actions: [{ label: 'Replace data', danger: true, onClick: async (close) => {
      const file = input.files?.[0];
      if (!file) return toast('Choose a file first.', 'error');
      try {
        store.importJSON(await file.text());
        close();
        toast('Imported.', 'success');
        rerender();
      } catch (err) {
        toast(err.message, 'error');
      }
    } }],
  });
}

function resetData() {
  modal({
    title: 'Reset all data?',
    body: h('p', {}, 'This deletes every identity, play, player, note, plan and run saved in this browser.'),
    actions: [{ label: 'Reset everything', danger: true, onClick: (close) => { store.reset(); close(); toast('Data cleared.'); location.hash = '#/hq'; } }],
  });
}

function boot() {
  $('#tools').replaceChildren(
    h('button', { class: 'btn ghost small', onclick: exportData }, 'Export'),
    h('button', { class: 'btn ghost small', onclick: importData }, 'Import'),
    h('button', { class: 'btn ghost small danger', onclick: resetData }, 'Reset'),
  );
  window.addEventListener('hashchange', render);
  store.onChange(() => {
    // Views re-render themselves after explicit actions. The lab keeps its own state.
  });
  if (!location.hash) location.hash = '#/hq';
  render();
}

boot();
