/* BDC persistence. All data lives in localStorage under one key; export/import produce a portable JSON backup. */

const BDC_KEY = 'bdc.v1';

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

const DB = (() => {
  const blank = () => ({
    version: 1,
    profile: {
      name: '', position: 'Guard', height: '', team: '', season: '',
      strengths: '', weaknesses: '',
      // Order = priority. Index 0 carries the most weight in recommendations.
      priorities: CATEGORIES.map(c => c.id)
    },
    settings: { minutes: 35, weeklyTarget: 4 },
    customDrills: [],     // custom and video-imported drills
    drillEdits: {},       // overrides for built-in drills, keyed by id
    drillLevels: {},      // progression level per drill, -2..3 (feedback driven)
    sessions: [],         // completed workouts
    workouts: [],         // saved custom workouts
    knowledge: [],        // approved knowledge items
    videos: [],           // Video Lab source records (pending review, saved, discarded)
    goals: [],
    milestones: [],
    readiness: [],        // { date, fatigue, soreness }
    schedule: [],         // { id, date, type, note }
    draft: null,          // builder draft
    todayPlan: null,      // { date, ...plan }
    active: null          // in-progress workout
  });

  const load = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(BDC_KEY) || 'null');
      return saved ? Object.assign(blank(), saved) : blank();
    } catch (e) {
      console.error('BDC: saved data could not be read', e);
      return blank();
    }
  };

  return {
    s: load(),
    blank,
    save() {
      try {
        localStorage.setItem(BDC_KEY, JSON.stringify(this.s));
        return true;
      } catch (e) {
        console.error('BDC: save failed', e);
        return false;
      }
    },
    exportJSON() {
      return JSON.stringify({ app: 'BDC', exportedAt: new Date().toISOString(), data: this.s }, null, 2);
    },
    importJSON(text) {
      const obj = JSON.parse(text);
      if (!obj || obj.app !== 'BDC' || !obj.data) throw new Error('This file is not a BDC backup.');
      this.s = Object.assign(blank(), obj.data);
      this.save();
    },
    reset() {
      this.s = blank();
      this.save();
    }
  };
})();
