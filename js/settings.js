const KEY = "stageplay-settings";

const DEFAULTS = {
  transientRiseDb: 4,
  volumeStepDb: 1.5,
};

let current = { ...DEFAULTS };

function clampRise(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULTS.transientRiseDb;
  return Math.min(18, Math.max(1, Math.round(n * 2) / 2));
}

function clampStep(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULTS.volumeStepDb;
  return Math.min(6, Math.max(0.5, Math.round(n * 2) / 2));
}

export function getSettings() {
  return { ...current };
}

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    current = {
      transientRiseDb: clampRise(raw.transientRiseDb),
      volumeStepDb: clampStep(raw.volumeStepDb),
    };
  } catch {
    current = { ...DEFAULTS };
  }
  return getSettings();
}

export function saveSettings(patch) {
  current = {
    transientRiseDb: clampRise(patch.transientRiseDb ?? current.transientRiseDb),
    volumeStepDb: clampStep(patch.volumeStepDb ?? current.volumeStepDb),
  };
  localStorage.setItem(KEY, JSON.stringify(current));
  return getSettings();
}
