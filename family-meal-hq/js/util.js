/* Shared helpers: escaping, dates, quantities, icons, modal, confirm, toast. */
(function () {
  const F = (window.FMHQ = window.FMHQ || {});
  const U = (F.util = {});

  // Shared registries: views return HTML; buttons/forms/inputs use data-act / data-form / data-input / data-change.
  F.views = {};
  F.handlers = { click: {}, submit: {}, input: {}, change: {} };
  F.register = (kind, map) => Object.assign(F.handlers[kind], map);

  U.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  U.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  U.DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  // ---- Dates (all local time, Monday-first weeks) ----
  U.pad = (n) => String(n).padStart(2, '0');
  U.ymd = (d) => `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`;
  U.parseYmd = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  U.today = () => U.ymd(new Date());
  U.addDays = (s, n) => { const d = U.parseYmd(s); d.setDate(d.getDate() + n); return U.ymd(d); };
  U.weekStartOf = (s) => { const d = U.parseYmd(s || U.today()); const dow = (d.getDay() + 6) % 7; return U.addDays(U.ymd(d), -dow); };
  U.fmtShort = (s) => U.parseYmd(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  U.weekLabel = (ws) => `${U.fmtShort(ws)} – ${U.fmtShort(U.addDays(ws, 6))}`;
  U.daysBetween = (a, b) => Math.round((U.parseYmd(b) - U.parseYmd(a)) / 86400000);
  U.isExpired = (p) => !!p.expires && p.expires < U.today();
  U.expiringSoon = (p) => !!p.expires && !U.isExpired(p) && U.daysBetween(U.today(), p.expires) <= 3;

  // ---- Quantities ----
  const FRAC = [[0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']];
  U.fmtNum = (n) => {
    if (n == null || !isFinite(n)) return '';
    const whole = Math.floor(n + 1e-9);
    const frac = n - whole;
    let glyph = null;
    for (const [v, g] of FRAC) if (Math.abs(frac - v) < 0.03) glyph = g;
    if (glyph) return whole ? `${whole}${glyph}` : glyph;
    return String(Math.round(n * 100) / 100);
  };
  U.parseQty = (str) => {
    if (str == null) return null;
    const uni = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
    const s = String(str).trim().replace(/,/g, '.').replace(/([¼½¾⅓⅔⅛])/g, ' $1 ').trim();
    if (!s) return null;
    let total = 0;
    for (const p of s.split(/\s+/)) {
      if (uni[p] != null) total += uni[p];
      else if (/^\d+\/\d+$/.test(p)) { const [a, b] = p.split('/').map(Number); if (!b) return null; total += a / b; }
      else if (/^\d*\.?\d+$/.test(p)) total += parseFloat(p);
      else return null;
    }
    return total;
  };
  U.num = (v) => { const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : null; };

  // ---- Icons (stroke icons, 24px grid) ----
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    book: '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H19"/>',
    cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
    jar: '<path d="M8 2h8M9 2v3M15 2v3M6 7h12l1 4v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-9z"/><path d="M5 11h14"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M16 3a4 4 0 0 1 0 8M22 21v-1a6 6 0 0 0-4-5.6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    left: '<path d="M15 18l-6-6 6-6"/>',
    right: '<path d="M9 18l6-6-6-6"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
    alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users2: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
    arrows: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.3L21 8"/><path d="M21 3v5h-5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    flag: '<path d="M4 22V4M4 4h12l-2 4 2 4H4"/>',
    cook: '<path d="M6 13a6 6 0 0 1 12 0"/><path d="M4 13h16v2a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z"/><path d="M9 6c0-1 1-2 1-3M13 6c0-1 1-2 1-3"/>',
  };
  U.icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  // ---- Presentational pieces ----
  U.thumb = (r, cls = '') => r.image
    ? `<div class="thumb ${cls}"><img src="${r.image}" alt="${U.esc(r.name)}" loading="lazy"></div>`
    : `<div class="thumb placeholder ${cls}" aria-hidden="true"><span>${U.esc((r.name || '?').trim().charAt(0).toUpperCase())}</span></div>`;
  U.empty = (icon, title, text, actions = '') => `
    <div class="card empty">
      <div class="empty-ico">${U.icon(icon)}</div>
      <h3>${U.esc(title)}</h3>
      <p class="muted">${text}</p>
      ${actions ? `<div class="btn-row">${actions}</div>` : ''}
    </div>`;
  U.pageHead = (eyebrow, title, sub = '', actions = '') => `
    <header class="page-head">
      <div>
        ${eyebrow ? `<div class="eyebrow">${U.esc(eyebrow)}</div>` : ''}
        <h1>${U.esc(title)}</h1>
        ${sub ? `<div class="sub">${sub}</div>` : ''}
      </div>
      ${actions ? `<div class="actions">${actions}</div>` : ''}
    </header>`;

  // ---- Modal ----
  U.openModal = (html, opts = {}) => {
    const root = document.getElementById('modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="${U.esc(opts.title || 'Dialog')}">
        <div class="modal-head">
          <h2>${U.esc(opts.title || '')}</h2>
          <button class="icon-btn" data-close aria-label="Close">${U.icon('x')}</button>
        </div>
        <div class="modal-body">${html}</div>
      </div>`;
    root.appendChild(wrap);
    let closed = false;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      wrap.remove();
      if (opts.onClose) opts.onClose();
    };
    wrap._close = close;
    wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    const first = wrap.querySelector('input, select, textarea, button:not([data-close])');
    if (first && !opts.noFocus) setTimeout(() => first.focus({ preventScroll: true }), 30);
    return { el: wrap.querySelector('.modal-body'), wrap, close };
  };
  U.closeModal = () => {
    const root = document.getElementById('modal-root');
    const top = root.lastElementChild;
    if (top && top._close) top._close();
  };
  U.confirm = (message, opts = {}) => new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); m.close(); };
    const m = U.openModal(`
      <p class="muted">${U.esc(message)}</p>
      <div class="btn-row end" style="margin-top:18px">
        <button class="btn ghost" data-close>Cancel</button>
        <button class="btn ${opts.danger ? 'danger' : 'primary'}" data-confirm-ok>${U.esc(opts.ok || 'Confirm')}</button>
      </div>`, { title: opts.title || 'Please confirm', onClose: () => finish(false), noFocus: true });
    m.el.querySelector('[data-confirm-ok]').addEventListener('click', () => finish(true));
  });

  // ---- Toast ----
  U.toast = (msg, type = 'ok') => {
    const host = document.getElementById('toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    host.appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3000);
  };

  // ---- Image helper: resize a picked file to a JPEG data URL ----
  U.readImage = (file, maxSide = 1000) => new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) return reject(new Error('Please choose an image file.'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That image could not be opened.'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
})();
