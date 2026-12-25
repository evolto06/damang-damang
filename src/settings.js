// Browsers may block storage entirely; preferences then last for the session.
const KEYS = Object.freeze({
  hints: 'damang-button-hints',
  muted: 'damang-muted',
  coachingDone: 'damang-coaching-done',
});
export function loadSetting(name, fallback) {
  try {
    const value = localStorage.getItem(KEYS[name]);
    return value === null ? fallback : value === 'on';
  } catch {
    return fallback;
  }
}
export function saveSetting(name, value) {
  try {
    localStorage.setItem(KEYS[name], value ? 'on' : 'off');
  } catch {
    /* Losing a preference must never interrupt play. */
  }
}
