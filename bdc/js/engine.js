/* BDC engine: recommendations, progression, analytics and transcript analysis.
   Pure logic over DB.s. Nothing here is estimated unless labelled as an estimate. */

const E = (() => {
  const DAY = 864e5;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const pctOf = (m, a) => (a ? Math.round((m / a) * 100) : null);

  const catName = id => (CATEGORIES.find(c => c.id === id) || { name: id || 'General' }).name;
  const dayKey = t => new Date(t).toLocaleDateString('en-CA');
  const dayLabel = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const todayKey = () => dayKey(Date.now());
  const win = (days, back = 0) => [Date.now() - (back + days) * DAY, Date.now() - back * DAY];
  const ALL = () => [0, Date.now() + DAY];

  const allDrills = () => [
    ...BUILT_IN_DRILLS.map(d => ({
      ...d, ...(DB.s.drillEdits[d.id] || {}), id: d.id,
      builtIn: true, edited: !!DB.s.drillEdits[d.id], source: BUILT_IN_SOURCE
    })),
    ...DB.s.customDrills
  ];
  const getDrill = id => allDrills().find(d => d.id === id) || null;

  // Seconds per set, used for time estimates. Makes ~2.5 s per attempt, reps ~3 s each.
  const setSec = (mode, target) => (mode === 'time' ? target : mode === 'makes' ? target * 2.5 : target * 3);
  const blockMinutes = b => (b.sets * (setSec(b.mode, b.target) + b.rest)) / 60;

  const sessionsIn = ([from, to]) => DB.s.sessions.filter(s => { const t = new Date(s.date).getTime(); return t >= from && t < to; });
  const sessionsSince = days => sessionsIn(win(days));

  function categoryMinutes(range) {
    const out = {};
    sessionsIn(range).forEach(s => s.blocks.forEach(b => { if (b.minutes) out[b.cat] = (out[b.cat] || 0) + b.minutes; }));
    return out;
  }

  function recentDrillUse(days) {
    const out = {};
    sessionsSince(days).forEach(s => s.blocks.forEach(b => { if (!b.skipped) out[b.drillId] = (out[b.drillId] || 0) + 1; }));
    return out;
  }

  const priorityWeight = id => { const i = DB.s.profile.priorities.indexOf(id); return i < 0 ? 0.4 : Math.max(0.4, 1 - i * 0.09); };
  const priorityRank = id => DB.s.profile.priorities.indexOf(id) + 1;
  const readinessToday = () => DB.s.readiness.find(r => r.date === todayKey()) || null;
  const gameSoon = () => { const a = todayKey(), b = dayKey(Date.now() + DAY); return DB.s.schedule.some(x => x.date === a || x.date === b); };
  const levelFor = id => DB.s.drillLevels[id] || 0;
  const adjustLevel = (id, delta) => { DB.s.drillLevels[id] = clamp(levelFor(id) + delta, -2, 3); };
  const scaledTarget = d => Math.max(1, Math.round(d.target * (1 + 0.2 * levelFor(d.id))));
  const progressionText = d => { const list = d.prog || []; return list.length ? list[clamp(levelFor(d.id), 0, list.length - 1)] : ''; };

  const knowledgeFor = cat => DB.s.knowledge
    .filter(k => k.category === cat || (cat === 'shooting' && k.category === 'shot_creation'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null;

  function explain(d) {
    const mins = categoryMinutes(win(14))[d.cat] || 0;
    const name = catName(d.cat).toLowerCase();
    const parts = [
      `Priority #${priorityRank(d.cat)} (${catName(d.cat)}).`,
      mins ? `${Math.round(mins)} min of ${name} in the last 14 days.` : `No ${name} work logged in the last 14 days.`
    ];
    const lv = levelFor(d.id);
    if (lv > 0) parts.push(`Progressed to level ${lv} after feedback that it was easy.`);
    if (lv < 0) parts.push(`Simplified to level ${lv} after feedback that it was hard.`);
    const k = knowledgeFor(d.cat);
    if (k) parts.push(`Informed by your saved knowledge: "${k.title}".`);
    return parts.join(' ');
  }

  // Shooting volume: a shooting session is ~250-300 attempts, in drills of ~40 attempts each,
  // mostly catch-and-shoot with some off-the-dribble work.
  const SHOOT_TOTAL = 275, PER_DRILL = 40, SHOOT_SETS = 4, CS_SHARE = 0.6;
  const isCatchShoot = d => ['catch-and-shoot', 'spot-up'].includes(d.shot) || d.id === 'transition-catch-shoot';

  function makeBlock(d, secBudget, forced) {
    const target = forced ? forced.target : scaledTarget(d);
    const perSet = setSec(d.mode, target) + d.rest;
    const sets = forced ? forced.sets : Math.min(d.sets + 2, Math.max(3, Math.floor(secBudget / perSet)));
    const why = forced ? `${explain(d)} Volume block: ${sets} × ${target} = ${sets * target} attempts.` : explain(d);
    return { uid: uid(), drillId: d.id, sets, target, rest: d.rest, mode: d.mode, level: levelFor(d.id), why };
  }

  // Shooting blocks for a full session: ~7 drills of 4 sets × 10 attempts (scaled by level), 60% catch-and-shoot.
  function shootingBlocks(lastIds, recent, drillCount) {
    const pool = allDrills().filter(d => d.mode === 'makes' && d.shot && ['shooting', 'off_ball', 'pick_roll'].includes(d.cat));
    const score = d => (recent[d.id] || 0) * 2 + (lastIds.has(d.id) ? 3 : 0) + Math.random();
    const byScore = arr => arr.slice().sort((a, b) => score(a) - score(b));
    const csWanted = Math.round(drillCount * CS_SHARE);
    const cs = byScore(pool.filter(isCatchShoot)).slice(0, csWanted);
    const od = byScore(pool.filter(d => !isCatchShoot(d) && !cs.includes(d))).slice(0, drillCount - cs.length);
    const extra = byScore(pool.filter(d => !cs.includes(d) && !od.includes(d))).slice(0, drillCount - cs.length - od.length);
    return [...cs, ...od, ...extra].map(d => makeBlock(d, 0, {
      sets: SHOOT_SETS,
      target: Math.max(4, Math.round((PER_DRILL / SHOOT_SETS) * (1 + 0.2 * levelFor(d.id))))
    }));
  }

  /* Session generator.
     - Full sessions: a shooting block of ~275 attempts (about 7 drills of ~40), then the other
       categories share the remaining time, weighted toward what you have trained least.
     - Drills rotate: recently used and last-session drills are deprioritized.
     - Fatigue, game days and time budget cap the volume. */
  function recommend(opts = {}) {
    let budget = clamp(opts.minutes || DB.s.settings.minutes, 20, 150);
    const notes = [];
    const r = readinessToday();
    if (gameSoon()) { budget = Math.min(budget, 25); notes.push('A game or practice is today or tomorrow: capped at 25 minutes with no max-effort athletic work.'); }
    if (r && r.fatigue >= 4) { budget = Math.min(budget, 25); notes.push(`Fatigue logged at ${r.fatigue}/5 today: volume reduced.`); }
    const capped = budget <= 25;

    // opts.focus: array of up to 3 category ids; empty or 'all' means a full session.
    const focusList = (Array.isArray(opts.focus) ? opts.focus : (opts.focus && opts.focus !== 'all' ? [opts.focus] : []))
      .filter(id => !HIDDEN_CATS.includes(id)).slice(0, 3);
    const focused = focusList.length > 0;
    const focusSet = new Set(focusList);
    const vol = categoryMinutes(win(14));
    const total = Object.values(vol).reduce((a, b) => a + b, 0);
    const ranked = CATEGORIES.filter(c => !HIDDEN_CATS.includes(c.id)).map(c => ({ id: c.id, score: priorityWeight(c.id) * (1 - (total ? (vol[c.id] || 0) / total : 0)) }))
      .sort((a, b) => b.score - a.score).map(x => x.id);

    const last = DB.s.sessions[DB.s.sessions.length - 1];
    const lastIds = new Set(((last && last.blocks) || []).map(b => b.drillId));
    const recent = recentDrillUse(14);
    const easyDay = notes.length > 0;
    const blocks = [];
    const used = new Set();

    // Shooting block (first, top priority)
    if (!focused || focusSet.has('shooting')) {
      const count = capped ? 3 : 7;
      const shot = shootingBlocks(lastIds, recent, count);
      shot.forEach(b => used.add(b.drillId));
      blocks.push(...shot);
      if (focusList.length === 1 && focusSet.has('shooting')) {
        return finishPlan(blocks, 'Shooting session', budget, ranked, ['shooting'], notes);
      }
    }

    // Other categories share the rest of the time
    const shootMin = blocks.reduce((a, b) => a + blockMinutes(b), 0);
    const remaining = Math.max(10, budget - shootMin);
    const others = focused ? focusList.filter(id => id !== 'shooting') : ranked.filter(id => id !== 'shooting').slice(0, budget >= 45 ? 3 : 2);
    others.forEach(catId => {
      const secBudget = remaining * 60 / others.length;
      const perCat = secBudget > 900 ? 2 : 1;
      const picks = allDrills()
        .filter(d => d.cat === catId && !used.has(d.id))
        .map(d => ({ d, score: (recent[d.id] || 0) * 2 + (lastIds.has(d.id) ? 3 : 0) + (easyDay && d.diff > 3 ? 2 : 0) + Math.random() }))
        .sort((a, b) => a.score - b.score)
        .slice(0, perCat);
      picks.forEach(({ d }) => { used.add(d.id); blocks.push(makeBlock(d, secBudget / picks.length)); });
    });

    const label = focused ? focusList.map(catName).join(' + ') : 'Recommended session';
    return finishPlan(blocks, label, budget, ranked, focused ? focusList : ['shooting', ...others], notes);
  }

  function finishPlan(blocks, name, budget, ranked, chosen, notes) {
    const attempts = blocks.reduce((a, b) => a + (b.mode === 'time' ? 0 : b.sets * b.target), 0);
    const primary = chosen.length && chosen[0] === 'shooting' ? 'shooting' : ranked.find(id => chosen.includes(id));
    return {
      id: uid(), v: 2, name, createdAt: new Date().toISOString(), budget,
      minutes: Math.round(blocks.reduce((a, b) => a + blockMinutes(b), 0)),
      reps: attempts, blocks, primary,
      notes: attempts ? [...notes, `About ${attempts} total reps planned.`] : notes
    };
  }

  function priorityGaps(n = 2) {
    const m = categoryMinutes(win(14));
    return CATEGORIES.map(c => c.id)
      .sort((a, b) => ((m[a] || 0) / priorityWeight(a)) - ((m[b] || 0) / priorityWeight(b)))
      .slice(0, n);
  }

  /* ---------- Shooting analytics (only recorded makes/attempts) ---------- */
  function shotSummary(sessions) {
    const out = { makes: 0, attempts: 0, byShot: {}, byZone: {} };
    sessions.forEach(s => s.blocks.forEach(b => {
      if (b.skipped || b.mode !== 'makes' || !b.attempts) return;
      out.makes += b.makes; out.attempts += b.attempts;
      if (b.shot) { const x = (out.byShot[b.shot] ||= { makes: 0, attempts: 0 }); x.makes += b.makes; x.attempts += b.attempts; }
      if (b.zone) { const z = (out.byZone[b.zone] ||= { makes: 0, attempts: 0 }); z.makes += b.makes; z.attempts += b.attempts; }
    }));
    out.pct = pctOf(out.makes, out.attempts);
    return out;
  }

  // Makes and attempts per court spot (drills built from the court carry a `spot` id).
  function spotSummary(sessions) {
    const out = {};
    sessions.forEach(s => s.blocks.forEach(b => {
      const d = getDrill(b.drillId);
      if (b.skipped || !d || !d.spot || b.mode !== 'makes' || !b.attempts) return;
      const x = (out[d.spot] ||= { makes: 0, attempts: 0 });
      x.makes += b.makes; x.attempts += b.attempts;
    }));
    return out;
  }

  function shotPct(range, shot = null) {
    let m = 0, a = 0;
    sessionsIn(range).forEach(s => s.blocks.forEach(b => {
      if (!b.skipped && b.mode === 'makes' && (!shot || b.shot === shot)) { m += b.makes; a += b.attempts; }
    }));
    return a ? { pct: pctOf(m, a), makes: m, attempts: a } : null;
  }

  function shotPoints(sessions) {
    return sessions.map(s => {
      const mk = s.blocks.filter(b => !b.skipped && b.mode === 'makes');
      const a = mk.reduce((x, b) => x + b.attempts, 0), k = mk.reduce((x, b) => x + b.makes, 0);
      return a ? { x: dayLabel(s.date), y: pctOf(k, a), a } : null;
    }).filter(Boolean);
  }

  // Standard deviation of the last 10 session percentages. Lower = more consistent.
  function spread(points) {
    const v = points.slice(-10).map(p => p.y);
    if (v.length < 3) return null;
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  }

  function weeklyCounts(n = 8) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const to = Date.now() - i * 7 * DAY, from = to - 7 * DAY;
      out.push({ label: dayLabel(from), value: sessionsIn([from, to]).length });
    }
    return out;
  }

  function trendFor(cat) {
    const cur = categoryMinutes(win(14))[cat] || 0, prev = categoryMinutes(win(14, 14))[cat] || 0;
    if (!cur && !prev) return 'No data';
    if (!prev) return 'Starting';
    if (cur > prev * 1.15) return 'Increasing';
    if (cur < prev * 0.85) return 'Declining';
    return 'Steady';
  }

  function insights() {
    const strengths = [], weaknesses = [];
    const all = shotSummary(DB.s.sessions);
    SHOT_TYPES.forEach(t => {
      const x = all.byShot[t.id];
      if (!x || x.attempts < 20) return;
      const p = pctOf(x.makes, x.attempts);
      if (p >= 45) strengths.push(`${t.name} at ${p}% on ${x.attempts} attempts`);
      else if (p <= 35) weaknesses.push(`${t.name} at ${p}% on ${x.attempts} attempts`);
    });
    const recentMins = categoryMinutes(win(14));
    CATEGORIES.forEach(c => {
      const rank = priorityRank(c.id);
      if (rank <= 4 && !recentMins[c.id]) weaknesses.push(`${c.name}: no work in the last 14 days (priority #${rank})`);
      const n = sessionsSince(30).filter(s => s.blocks.some(b => b.cat === c.id && !b.skipped)).length;
      if (n >= 3) strengths.push(`${c.name}: trained in ${n} sessions over 30 days`);
    });
    const now = shotPct(win(14)), prev = shotPct(win(14, 14));
    if (now && prev && now.attempts >= 10 && prev.attempts >= 10) {
      const d = now.pct - prev.pct;
      if (d >= 3) strengths.push(`Shooting up ${d} pts vs the prior 14 days`);
      else if (d <= -3) weaknesses.push(`Shooting down ${-d} pts vs the prior 14 days`);
    }
    return { strengths, weaknesses };
  }

  function goalCurrent(g) {
    if (g.metric === 'shot_pct') { const r = shotPct(ALL(), g.shot); return r ? r.pct : null; }
    if (g.metric === 'sessions_week') return sessionsSince(7).length;
    return g.current ?? null;
  }

  /* ---------- Video Lab: local, keyword-based analysis of supplied text ----------
     This never watches video. It only reads the text the user supplies. Every item carries an origin. */
  const CAT_HINTS = [
    ['shooting', /\b(shot|shoot|shooting|release|rim|make|arc|three|catch and shoot)\b/i],
    ['ball_handling', /\b(dribbl\w*|handle|handling|crossover|pound|hesitation|separation)\b/i],
    ['finishing', /\b(finish\w*|layup|lay-up|hanger|euro|hook|reverse|floater)\b/i],
    ['pick_roll', /\b(screen\w*|pick|roll|hedge|ice|drop coverage)\b/i],
    ['defense', /\b(defen[cs]e|slide|closeout|stance|contest\w*)\b/i],
    ['off_ball', /\b(cut\w*|curl|pindown|flare|corner|off-ball|off ball)\b/i],
    ['basketball_iq', /\b(read\w*|decid\w*|decision|reaction|vision|pass\w*|iq)\b/i],
    ['athletic', /\b(jump\w*|sprint\w*|speed|strength|explosive\w*|athlet\w*|bound\w*)\b/i]
  ];
  function guessCat(text, fallback = null) {
    const hit = CAT_HINTS.find(([, re]) => re.test(text));
    return hit ? hit[0] : fallback;
  }

  function detectPlatform(url) {
    const u = (url || '').toLowerCase();
    if (!u) return 'Pasted text';
    if (/youtu\.?be/.test(u)) return 'YouTube';
    if (/instagram\.com/.test(u)) return 'Instagram';
    if (/tiktok\.com/.test(u)) return 'TikTok';
    return 'Web source';
  }

  const matchNum = (s, re) => { const m = s.match(re); return m ? Number(m[1]) : null; };

  function missingFor(d) {
    const miss = [];
    if (d.sets == null) miss.push('sets');
    if (d.reps == null && d.seconds == null) miss.push('reps or duration');
    if (!d.equip) miss.push('equipment');
    if (d.diff == null) miss.push('difficulty');
    if (!d.cues.length) miss.push('cues');
    if (!d.prog.length) miss.push('progressions');
    return miss;
  }

  function analyzeText(raw) {
    const text = (raw || '').replace(/\r/g, '').trim();
    const words = text ? text.split(/\s+/).length : 0;
    const sentences = text.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(s => s.length > 12);
    const lower = text.toLowerCase();

    // Drills already in the library and named in the text
    const known = allDrills().filter(d => lower.includes(d.name.toLowerCase())).map(d => ({
      name: d.name, cat: d.cat, sets: d.sets,
      reps: d.mode === 'time' ? null : d.target, seconds: d.mode === 'time' ? d.target : null,
      equip: d.equip, diff: d.diff, cues: d.cues, prog: d.prog, instr: d.instr,
      origin: 'stated', existing: true
    }));

    // Sentences that carry a number of sets, reps, makes, or time, or a drill-like word
    const numRe = /\b\d+\s*(reps?|sets?|makes?|attempts?|seconds?|secs?|minutes?|mins?|yards?)\b/i;
    const drillRe = /\b(drill|ladder|series|circuit|workout)\b/i;
    const unnamed = sentences
      .filter(s => (numRe.test(s) || drillRe.test(s)) && !known.some(k => s.toLowerCase().includes(k.name.toLowerCase())))
      .slice(0, 8)
      .map(s => {
        let seconds = matchNum(s, /(\d+)\s*(?:seconds?|secs?)\b/i);
        const mins = matchNum(s, /(\d+)\s*(?:minutes?|mins?)\b/i);
        if (mins && !seconds) seconds = mins * 60;
        return {
          name: s.split(/\s+/).slice(0, 5).join(' ').replace(/[,:;]$/, ''), nameApprox: true,
          cat: guessCat(s, 'basketball_iq'),
          sets: matchNum(s, /(\d+)\s*sets?\b/i),
          reps: matchNum(s, /(\d+)\s*(?:reps?|makes?|attempts?)\b/i),
          seconds, equip: null, diff: null, cues: [], prog: [], instr: s,
          origin: 'stated', existing: false
        };
      });

    const drills = [...known, ...unnamed].map(d => ({ ...d, missing: missingFor(d) }));

    // Key sentences become concepts (origin: stated; the category is a guess)
    const keyRe = /\b(key|important|remember|focus|always|never|most|secret|mistake|make sure|goal|should|the trick)\b/i;
    const concepts = sentences.filter(s => keyRe.test(s)).slice(0, 10).map(s => ({
      title: s.split(/\s+/).slice(0, 6).join(' '),
      text: s, category: guessCat(s, 'general'), origin: 'stated'
    }));

    const summary = concepts.slice(0, 3).map(c => c.text).join(' ') || sentences.slice(0, 3).join(' ');
    const limitations = ['Keyword analysis only: BDC cannot watch the video or hear audio, so demonstrations, tempo and on-screen details are not captured.'];
    if (!text) limitations.push('No transcript or notes supplied.');
    if (words && words < 150) limitations.push('Short source text: few drills or concepts can be identified.');
    if (drills.some(d => d.nameApprox)) limitations.push('Some drill names were approximated from sentences and need your review.');

    return {
      method: 'keyword',
      summary,
      takeaways: concepts.slice(0, 6).map(c => c.text),
      drills, concepts,
      confidence: words >= 150 ? 'medium' : 'low',
      limitations,
      wordCount: words
    };
  }

  return {
    CATEGORIES_BY_ID: id => CATEGORIES.find(c => c.id === id),
    catName, dayKey, dayLabel, todayKey, pctOf, win, ALL, clamp,
    allDrills, getDrill, setSec, blockMinutes, sessionsIn, sessionsSince,
    categoryMinutes, priorityWeight, priorityRank, readinessToday, gameSoon,
    levelFor, adjustLevel, scaledTarget, progressionText, knowledgeFor,
    makeBlock, recommend, priorityGaps,
    shotSummary, spotSummary, shotPct, shotPoints, spread, weeklyCounts, trendFor, insights, goalCurrent,
    guessCat, detectPlatform, analyzeText
  };
})();
