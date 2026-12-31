import { employeePortalApi } from './employeePortalApi';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** True while the last session of an attendance record has no punch-out. */
export function isPunchedIn(record) {
  let sessions = record?.sessions;
  if (typeof sessions === 'string') { try { sessions = JSON.parse(sessions); } catch { sessions = null; } }
  if (Array.isArray(sessions) && sessions.length) return !sessions[sessions.length - 1].out;
  return Boolean(record?.check_in_time && !record?.check_out_time);
}

// No answer, or the server was restarting: the punch may or may not have been saved.
const isUnclear = (err) => !err.response || err.response.status >= 500 || err.response.status === 429;

async function currentRecord() {
  const res = await employeePortalApi.getTodayAttendance();
  if (!res.data?.success) throw new Error('No attendance status');
  return res.data.data;
}

let inFlight = null;

/**
 * Save a punch ('in' or 'out') and return { success, message, data }. When the connection drops, the
 * server is asked whether the punch was saved before trying again, so people never see an error for a
 * punch that went through, and never get two. The server allows one open session, so a repeat is safe.
 */
export function savePunch(type, payload) {
  if (inFlight) return inFlight; // a second tap waits for the first
  inFlight = run(type, payload).finally(() => { inFlight = null; });
  return inFlight;
}

async function run(type, payload) {
  const send = type === 'out' ? employeePortalApi.checkOut : employeePortalApi.checkIn;
  const wanted = type !== 'out';
  let unclear = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await send(payload);
      return res.data;
    } catch (err) {
      if (!isUnclear(err)) {
        // "Already punched in/out" after a dropped reply means our earlier try was the one saved.
        if (unclear && err.response.status === 400) {
          const record = await currentRecord().catch(() => undefined);
          if (record !== undefined && isPunchedIn(record) === wanted) return saved(type, record);
        }
        throw err;
      }
      unclear = true;
      await wait(attempt * 1500);
      const record = await currentRecord().catch(() => undefined);
      if (record !== undefined && isPunchedIn(record) === wanted) return saved(type, record);
    }
  }
  throw new Error(`Your punch-${type} could not be confirmed. Check your internet connection and try again.`);
}

const saved = (type, data) => ({ success: true, message: `Punched ${type}. Your punch is saved.`, data });

/** The message to show for a failed punch. */
export const punchError = (err) => err.response?.data?.message || (err.response ? 'Could not save your punch. Please try again.' : err.message);
