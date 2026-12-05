/**
 * storage.js — Progress, Spaced Repetition (SRS), Custom Units & Backup Export/Import
 */
(function () {
  const STORAGE_KEY = "echotech_studio_v1";
  const SRS_INTERVALS_DAYS = [1, 3, 7, 14, 30];

  function defaultState() {
    return {
      progress: {}, // { [unitId]: { reps, stepsDone: number[], completions, lastPracticedAt, nextReviewAt, srsStage } }
      customUnits: [],
      totalStudySeconds: 0,
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return {
        progress: parsed.progress || {},
        customUnits: Array.isArray(parsed.customUnits) ? parsed.customUnits : [],
        totalStudySeconds: Number(parsed.totalStudySeconds) || 0,
      };
    } catch {
      return defaultState();
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error("Failed to save state:", e);
    }
  }

  function getAllUnits(state) {
    const seeds = Array.isArray(window.SEED_UNITS) ? window.SEED_UNITS : [];
    const customs = (state.customUnits || []).map((u) => ({ ...u, isCustom: true }));
    return [...customs, ...seeds];
  }

  function getUnitProgress(state, unitId) {
    return (
      state.progress[unitId] || {
        reps: 0,
        stepsDone: [],
        completions: 0,
        lastPracticedAt: null,
        nextReviewAt: null,
        srsStage: 0,
      }
    );
  }

  function markStepDone(state, unitId, stepIndex) {
    const p = { ...getUnitProgress(state, unitId) };
    const set = new Set(p.stepsDone || []);
    set.add(stepIndex);
    p.stepsDone = Array.from(set).sort((a, b) => a - b);
    p.lastPracticedAt = Date.now();
    state.progress[unitId] = p;
    save(state);
    return p;
  }

  function incrementRep(state, unitId, delta = 1) {
    const p = { ...getUnitProgress(state, unitId) };
    p.reps = (p.reps || 0) + delta;
    p.lastPracticedAt = Date.now();
    state.progress[unitId] = p;
    save(state);
    return p;
  }

  function completeUnitFinish(state, unitId) {
    const p = { ...getUnitProgress(state, unitId) };
    const set = new Set(p.stepsDone || []);
    set.add(4);
    p.stepsDone = Array.from(set).sort((a, b) => a - b);
    p.completions = (p.completions || 0) + 1;
    p.reps = (p.reps || 0) + 1;
    const now = Date.now();
    p.lastPracticedAt = now;

    const stage = Math.min(p.srsStage || 0, SRS_INTERVALS_DAYS.length - 1);
    const days = SRS_INTERVALS_DAYS[stage];
    p.nextReviewAt = now + days * 24 * 60 * 60 * 1000;
    p.srsStage = Math.min(stage + 1, SRS_INTERVALS_DAYS.length - 1);

    state.progress[unitId] = p;
    save(state);
    return { progress: p, nextDays: days };
  }

  function getReviewStatus(progress) {
    if (!progress || !progress.lastPracticedAt) {
      return { status: "new", label: "未着手", isDue: false };
    }
    if (!progress.nextReviewAt) {
      return { status: "in_progress", label: "練習中", isDue: false };
    }
    const now = Date.now();
    const diffMs = progress.nextReviewAt - now;
    if (diffMs <= 0) {
      return { status: "due", label: "今日復習", isDue: true };
    }
    const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    return { status: "scheduled", label: `復習まで ${daysLeft}日`, isDue: false };
  }

  function addCustomUnit(state, unit) {
    state.customUnits = [unit, ...(state.customUnits || [])];
    save(state);
  }

  function deleteCustomUnit(state, unitId) {
    state.customUnits = (state.customUnits || []).filter((u) => u.id !== unitId);
    delete state.progress[unitId];
    save(state);
  }

  function exportBackupJson(state) {
    return JSON.stringify(
      {
        app: "EchoTech",
        version: 1,
        exportedAt: new Date().toISOString(),
        data: state,
      },
      null,
      2
    );
  }

  function importBackupJson(rawText) {
    const parsed = JSON.parse(rawText);
    const data = parsed && parsed.data ? parsed.data : parsed;
    if (!data || typeof data !== "object" || typeof data.progress !== "object") {
      throw new Error("バックアップJSONの形式が正しくありません。");
    }
    const nextState = {
      progress: data.progress || {},
      customUnits: Array.isArray(data.customUnits) ? data.customUnits : [],
      totalStudySeconds: Number(data.totalStudySeconds) || 0,
    };
    save(nextState);
    return nextState;
  }

  window.EchoStorage = {
    load,
    save,
    getAllUnits,
    getUnitProgress,
    markStepDone,
    incrementRep,
    completeUnitFinish,
    getReviewStatus,
    addCustomUnit,
    deleteCustomUnit,
    exportBackupJson,
    importBackupJson,
  };
})();
