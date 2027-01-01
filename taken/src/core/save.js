// Settings, campaign progress, scenario records and manual save slots, all in localStorage with an in-memory fallback.
const K = 'taken.v1.', mem = {}; let ls = null; try { const t = '__t'; localStorage.setItem(t, t); localStorage.removeItem(t); ls = localStorage; } catch {}
export const persistent = () => !!ls;
const get = (k, d) => { try { const v = ls ? ls.getItem(K + k) : mem[k]; return v ? JSON.parse(v) : d; } catch { return d; } };
const put = (k, v) => { const s = JSON.stringify(v); mem[k] = s; try { ls?.setItem(K + k, s); return true; } catch { return false; } };
export const DEF = { quality: 'auto', fov: 64, sens: 1, invert: false, master: .9, music: .55, sfx: .9, amb: .7, voice: 'off', subs: 1, view: 'first', shake: true, hints: true, ai: false, grain: true };
export const Store = {
  settings: { ...DEF, ...get('settings', {}) }, saveSettings() { put('settings', this.settings); },
  campaign: get('campaign', null), saveCampaign(c) { this.campaign = c; return put('campaign', c); },
  records: get('records', []), addRecord(r) { this.records.unshift({ ...r, at: Date.now() }); this.records = this.records.slice(0, 40); put('records', this.records); },
  ledger: get('ledger', {}), saveLedger(k, v) { this.ledger[k] = { ...this.ledger[k], ...v }; const ks = Object.keys(this.ledger); while (ks.length > 30) delete this.ledger[ks.shift()]; put('ledger', this.ledger); },
  slots: () => [0, 1, 2, 3, 4].map(i => get('slot' + i, null)), slot: i => get('slot' + i, null), saveSlot(i, d) { return put('slot' + i, { ...d, at: Date.now() }); }, clearSlot(i) { delete mem['slot' + i]; try { ls?.removeItem(K + 'slot' + i); } catch {} },
  custom: get('custom', []), saveCustom() { put('custom', this.custom.slice(0, 12)); },
};
