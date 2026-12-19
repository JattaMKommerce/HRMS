// Plain words for HR (what the candidate is doing, or what HR has to do next).
export const STATUS_LABEL = {
  invited: 'Not started',
  consented: 'Opened the link',
  in_progress: 'Taking it now',
  paused: 'On a break',
  submitted: 'Finished',
  review_required: 'Ready to check',
  reviewed: 'Checked',
  closed: 'Decision made',
  expired: 'Link expired',
  withdrawn: 'Withdrew',
  needs_support: 'Needs help',
  cancelled: 'Cancelled',
};
export const STATUS_TONE = {
  invited: 'grey',
  consented: 'blue',
  in_progress: 'blue',
  paused: 'amber',
  submitted: 'blue',
  review_required: 'violet',
  reviewed: 'green',
  closed: 'grey',
  expired: 'grey',
  withdrawn: 'grey',
  needs_support: 'red',
  cancelled: 'grey',
};
export const ROUTING_LABEL = {
  PRIORITY_REVIEW: 'Strong match',
  REVIEW: 'Average match',
  LOW_MATCH_REVIEW: 'Weak match',
  INCOMPLETE: 'Needs your rating',
};
export const ROUTING_TONE = { PRIORITY_REVIEW: 'green', REVIEW: 'blue', LOW_MATCH_REVIEW: 'amber', INCOMPLETE: 'red' };
export const DECISION_LABEL = { shortlisted: 'Shortlisted', on_hold: 'On hold', selected: 'Selected', rejected: 'Rejected' };
export const DECISION_TONE = { shortlisted: 'blue', on_hold: 'amber', selected: 'green', rejected: 'red' };
export const EMAIL_LABEL = { pending: 'Sending email…', sent: 'Email sent', failed: 'Email failed', skipped: 'Link only (no email)', not_configured: 'Email not set up' };
export const LANG_LABEL = {
  'en-IN': 'English (India)',
  'hi-IN': 'Hindi',
  'en-US': 'English (US)',
  'en-GB': 'English (UK)',
  'mr-IN': 'Marathi',
  'kn-IN': 'Kannada',
  'ta-IN': 'Tamil',
  'te-IN': 'Telugu',
  'bn-IN': 'Bengali',
  'gu-IN': 'Gujarati',
  'ml-IN': 'Malayalam',
};
export const FLAG_LABEL = {
  passes_disagree: 'AI passes disagreed by 2+ points',
  passes_disagree_on_assessability: 'AI passes disagreed on whether it could be rated',
  evaluator_output_rejected: 'An AI pass gave quotes not found in the answer',
  needs_human_rating: 'Needs your rating',
  no_transcript: 'No speech captured',
  no_answer: 'Not answered',
  ended_early: 'Interview ended before this question',
  recording_incomplete: 'Recording incomplete',
  ai_off: 'AI rating is off',
  insufficient_evidence: 'Not enough evidence',
  off_topic: 'Off topic',
  possible_reading: 'Possibly reading',
  prompt_injection_attempt: 'Answer tried to instruct the AI',
};

const IST = { timeZone: 'Asia/Kolkata' };
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-IN', { ...IST, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '—';
export const fmtScore = (n) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toFixed(1));
export const fmtMs = (ms) => {
  if (ms == null) return '';
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const fmtSec = (s) => fmtMs(s * 1000);
export const fmtBytes = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 1e3 ? `${Math.round(b / 1e3)} KB` : `${b || 0} B`);

/** Moments the face and eye tracking records (see faceTracker.js). */
export const EPISODE_LABEL = {
  no_face: 'Face not visible',
  multiple_faces: 'Another person in view',
  looking_away: 'Looking away from the screen',
  eyes_closed: 'Eyes closed',
};
