// Small DOM helpers. No framework; views build nodes directly.
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'value') node.value = v;
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const $ = (sel, root = document) => root.querySelector(sel);

export function toast(message, kind = 'info') {
  let host = $('#toasts');
  if (!host) {
    host = h('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(host);
  }
  const t = h('div', { class: `toast toast-${kind}` }, message);
  host.append(t);
  setTimeout(() => t.remove(), 3200);
}

export function modal({ title, body, actions = [] }) {
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'modal-wrap', onclick: (e) => e.target === wrap && close() },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h3', {}, title), h('button', { class: 'btn ghost', onclick: close, 'aria-label': 'Close' }, '×')),
      h('div', { class: 'modal-body' }, body),
      h('div', { class: 'modal-foot' }, ...actions.map((a) => h('button', { class: `btn ${a.primary ? 'primary' : a.danger ? 'danger' : 'ghost'}`, onclick: () => a.onClick(close) }, a.label)), h('button', { class: 'btn ghost', onclick: close }, 'Cancel')),
    ),
  );
  document.body.append(wrap);
  return { close };
}

// Field helpers return { node, get() } so forms read values without querying the DOM again.
export function field(label, input, hint = '') {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

export function textInput(value = '', attrs = {}) {
  return h('input', { type: 'text', value, ...attrs });
}

export function textArea(value = '', attrs = {}) {
  const t = h('textarea', { rows: 3, ...attrs });
  t.value = value;
  return t;
}

export function select(options, value, attrs = {}) {
  const s = h('select', attrs, ...options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  s.value = value ?? '';
  return s;
}

export function ratingInput(value = 5) {
  return h('input', { type: 'number', min: 1, max: 10, step: 1, value: String(value) });
}

export function empty(message, action = null) {
  return h('div', { class: 'empty' }, h('p', {}, message), action);
}

export function badge(status) {
  const map = { live: 'Live', partial: 'Partial', rule: 'Rule-based', planned: 'Planned' };
  return h('span', { class: `badge badge-${status}` }, map[status] || status);
}

export function section(title, ...children) {
  return h('section', { class: 'panel' }, h('header', { class: 'panel-head' }, h('h2', {}, title)), ...children);
}
