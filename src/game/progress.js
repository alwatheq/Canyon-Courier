// Local save. Prediction, control, explanation and transfer are recorded separately per chapter;
// a delivery (control) never implies mastery on its own.

export const SAVE_KEY = 'canyon-courier-v2';
export const KINDS = ['prediction', 'control', 'explanation', 'transfer'];

function blank() {
  return {
    version: 2, created: null,
    missions: {},            // id → { done, bestTune?, attempts }
    mastery: {},             // chapter → { prediction: {ok, tries}, ... }
    deliveries: 0,
    comparisons: [],         // learner's saved A/B comparisons (latest 20)
    lab: null,               // last Lab configuration
    expedition: null, exam: null,
    settings: { muted: false, speed: 1 },
    legacy: null,
  };
}

export function createProgress(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  let data = blank();
  const read = () => {
    if (!storage) return;
    try {
      const raw = storage.getItem(SAVE_KEY);
      if (raw) data = { ...blank(), ...JSON.parse(raw) };
      else {
        // First run of v2: carry over the settings and progress the original game kept.
        const school = Number(storage.getItem('pid-school') || 0), won = Number(storage.getItem('pid-won') || 0);
        if (school || won) data.legacy = { schoolChapters: school, seasonsWon: won };
        if (storage.getItem('pid-muted') === '1') data.settings.muted = true;
      }
    } catch { data = blank(); }
  };
  const write = () => { if (!storage) return; try { storage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ } };
  read();

  const api = {
    get data() { return data; },
    reload() { read(); },
    save: write,
    reset() { data = blank(); write(); },
    missionDone: (id) => !!data.missions[id]?.done,
    completeMission(id, extra = {}) { data.missions[id] = { ...(data.missions[id] || {}), done: true, ...extra }; write(); },
    touchMission(id) { data.missions[id] = { ...(data.missions[id] || {}), attempts: (data.missions[id]?.attempts || 0) + 1 }; write(); },
    // ok counts only when `firstTry` (for prediction/explanation) — revisions are logged as tries.
    record(chapter, kind, ok, { firstTry = true } = {}) {
      const ch = (data.mastery[chapter] ||= {});
      const k = (ch[kind] ||= { ok: 0, tries: 0 });
      k.tries++;
      const counts = kind === 'control' || kind === 'transfer' ? ok : ok && firstTry;
      if (counts) k.ok++;
      write();
      return counts;
    },
    mastery(chapter) {
      const ch = data.mastery[chapter] || {};
      const out = {}; for (const k of KINDS) out[k] = (ch[k]?.ok || 0) > 0;
      out.mastered = KINDS.every((k) => out[k]);
      return out;
    },
    deliver() { data.deliveries++; write(); },
    saveComparison(c) { data.comparisons.unshift({ ...c, at: c.at ?? data.comparisons.length }); data.comparisons = data.comparisons.slice(0, 20); write(); },
    set(key, v) { data[key] = v; write(); },
    setting(key, v) { if (v === undefined) return data.settings[key]; data.settings[key] = v; write(); return v; },
    export() { return JSON.stringify(data); },
    import(json) { data = { ...blank(), ...JSON.parse(json) }; write(); },
  };
  return api;
}
