/**
 * The name of the person using this browser. While the company tests the HRMS, several people share
 * one admin login, so each person types their name once; it is sent with every request
 * (X-Actor-Name) for the activity log, and shown to the others as a coloured marker.
 */
const NAME_KEY = 'jmk_actor_name';
const SESSION_KEY = 'jmk_presence_session';
export const ACTOR_CHANGED = 'jmk:actor-changed';
export const PRESENCE_DETAIL = 'jmk:presence-detail';

export function getActorName() {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function setActorName(name) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  try {
    if (clean) localStorage.setItem(NAME_KEY, clean);
    else localStorage.removeItem(NAME_KEY);
  } catch {
    /* storage unavailable: the name lasts until the page reloads */
  }
  window.dispatchEvent(new CustomEvent(ACTOR_CHANGED, { detail: clean }));
  return clean;
}

/** One id per browser tab, so two tabs of the same person show as two markers. */
export function presenceSessionId() {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id = (crypto.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, '');
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return 'tab-unknown';
  }
}

/** A page can name what is open, e.g. the employee's name on their profile. */
export function setPresenceDetail(detail) {
  window.dispatchEvent(new CustomEvent(PRESENCE_DETAIL, { detail: detail || '' }));
}

// Distinct colours, readable with white text, like the markers in a shared spreadsheet.
const COLOURS = ['#db2777', '#2563eb', '#16a34a', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626', '#4f46e5', '#0d9488'];

export function colourFor(name) {
  let h = 0;
  for (const ch of String(name || '').toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return COLOURS[h % COLOURS.length];
}

export function initialsOf(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** "APPROVE_LEAVE_REQUEST" → "approve leave request" */
export function describeAction(action) {
  return String(action || '').replace(/_/g, ' ').toLowerCase();
}
