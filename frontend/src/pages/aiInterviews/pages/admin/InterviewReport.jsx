import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Ban, Check, CheckCircle2, Copy, Flag, Keyboard, Mail, MessageCircle, Mic, Pencil, PlayCircle, RefreshCw, Trash2, Unlock, Video,
} from 'lucide-react';
import { api, mediaUrl } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  DECISION_LABEL, EMAIL_LABEL, FLAG_LABEL, LANG_LABEL, fmtBytes, fmtDateTime, fmtMs, fmtScore,
} from '../../lib/format';
import { Badge, DecisionBadge, Loading, More, Notice, RatingDot, RoutingBadge, StatusBadge, Stepper, useAction, useToast } from '../../components/ui';
import { copyText, shareWhatsApp } from './Candidates';
import { EPISODE_LABEL } from '../../lib/format';

const OPEN = ['invited', 'consented', 'in_progress', 'paused', 'expired'];
const SUBMITTED = ['submitted', 'review_required', 'reviewed', 'closed', 'needs_support'];
const EVENT_LABEL = {
  session_opened: 'Opened the link and verified',
  session_reopened: 'Opened the link again',
  started: 'Started the interview',
  paused: 'Paused between questions',
  resumed: 'Resumed',
  question_restarted: 'A question was interrupted and restarted',
  answer_recorded_again: 'The candidate recorded an answer again',
  practice_done: 'Tried the practice question',
  restart_limit_reached: 'Stopped: too many interruptions on one question',
  clarification_given: 'Asked for a clarification',
  recording_incomplete: 'Part of a recording did not arrive',
  tab_hidden: 'Switched away from the interview tab',
  tab_visible: 'Came back to the tab',
  window_blur: 'Window lost focus',
  window_focus: 'Window focused again',
  offline: 'Went offline',
  online: 'Back online',
  recorder_error: 'Recording error',
  speech_error: 'Speech recognition error',
  speech_unavailable: 'Live captions not available in this browser',
  tts_unavailable: 'Questions could not be read aloud',
  permission_denied: 'Camera or microphone permission denied',
  upload_retry: 'Upload retried',
  question_repeated: 'Asked to hear the question again',
  device_check_passed: 'Passed the device check',
  support_allowed_continue: 'HR allowed the candidate to continue',
  ended_left_tab: 'Left the interview page: the interview ended',
};

export default function InterviewReport() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [run, busy] = useAction();

  const load = () =>
    api(`/admin/interviews/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // While the AI is still rating, check back every few seconds.
  useEffect(() => {
    if (!data || !['pending', 'running', 'retrying'].includes(data.interview.ai_status)) return undefined;
    const t = setTimeout(load, 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const { interview: iv, candidate, set, score, questions } = data;
  const submitted = SUBMITTED.includes(iv.status) && iv.submitted_at;
  const post = (path, body, ok) => run(async () => {
    const r = await api(`/admin/interviews/${id}/${path}`, { method: 'POST', body });
    await load();
    return r;
  }, ok);

  const first = String(candidate.name || '').split(/\s+/)[0] || 'The candidate';
  const reviewed = !!iv.reviewed_at;
  const decided = iv.decision && iv.decision !== 'pending';
  const journey = decided ? 4 : reviewed ? 3 : submitted ? 2 : 1;
  const aiBusy = ['pending', 'running', 'retrying'].includes(iv.ai_status);
  const v = score?.validated;
  const left = v?.not_assessed?.length || 0;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Link to={submitted ? '/app/ai-interviews/completed' : '/app/ai-interviews/candidates'} className="small">
        <ArrowLeft size={14} style={{ verticalAlign: -2 }} /> {submitted ? 'Completed interviews' : 'Candidates'}
      </Link>

      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <div className="row">
            <h1>{candidate.name}</h1>
            <StatusBadge status={iv.status} />
            <DecisionBadge decision={iv.decision} />
            {iv.answer_mode && <AnsweredBy mode={iv.answer_mode} />}
          </div>
          <p>
            {set.job_role || set.title} · {candidate.email}
            {candidate.phone && ` · ${candidate.phone}`}
            {candidate.hrms_stage && (
              <>
                {' '}· In Recruitment: <b>{candidate.hrms_stage}</b> (<Link to="/app/recruitment">open</Link>)
              </>
            )}
          </p>
        </div>
      </div>

      <Stepper steps={['Invited', 'Answered', 'Checked', 'Decision']} current={journey} />

      {/* What to do next, in one place */}
      {!submitted && iv.status === 'needs_support' ? (
        <div className="next-step warn">
          <div className="ns-text">
            <b>{first}'s interview stopped</b>
            <span>A question was interrupted several times. Talk to them, then let them continue from where they were.</span>
          </div>
          {can('invite') && (
            <button className="btn primary" disabled={busy} onClick={() => post('allow-continue', undefined, 'They can continue from the same link.')}>
              <Unlock size={15} /> Let them continue
            </button>
          )}
        </div>
      ) : !submitted ? (
        <div className="next-step">
          <div className="ns-text">
            <b>{OPEN.includes(iv.status) ? `Waiting for ${first} to do the interview` : `This interview is ${STATUS_TEXT[iv.status] || iv.status}`}</b>
            <span>
              {iv.started_at ? `${Math.min(iv.current_position, iv.question_count)} of ${iv.question_count} questions answered. ` : 'Not started yet. '}
              {OPEN.includes(iv.status) && `The link works until ${fmtDateTime(iv.expires_at)}. `}
              {EMAIL_LABEL[iv.email_status]}
              {iv.email_error && <span style={{ color: 'var(--red)' }}> ({iv.email_error})</span>}
            </span>
          </div>
          {can('invite') && OPEN.includes(iv.status) && (
            <div className="row">
              <button className="btn primary" disabled={busy} onClick={() => run(async () => copyText((await api(`/admin/interviews/${id}/link`, { method: 'POST' })).link), 'Link copied. Send it to the candidate.')}>
                <Copy size={15} /> Copy link
              </button>
              <button className="btn" disabled={busy} onClick={() => run(() => shareWhatsApp(id, toast))}>
                <MessageCircle size={15} /> WhatsApp
              </button>
              <button className="btn" disabled={busy} onClick={() => post('resend', undefined, 'The email is on its way')}>
                <Mail size={15} /> Email again
              </button>
              <button className="btn ghost danger" disabled={busy} onClick={() => window.confirm('Cancel this interview? The link stops working.') && post('cancel', undefined, 'Cancelled')}>
                <Ban size={15} /> Cancel
              </button>
            </div>
          )}
        </div>
      ) : aiBusy ? (
        <div className="next-step">
          <div className="ns-text">
            <b>The AI is checking {first}'s answers…</b>
            <span>This takes a minute. The page updates by itself.</span>
          </div>
          <span className="spinner" />
        </div>
      ) : !reviewed ? (
        <div className="next-step">
          <div className="ns-text">
            <b>{decided ? 'The decision is recorded, but the answers are not marked as checked yet' : 'Step 1 of 2: check the answers'}</b>
            <span>
              {iv.ai_status === 'failed'
                ? 'The AI could not rate this interview, so please rate the answers yourself. '
                : iv.ai_status === 'disabled'
                  ? 'AI rating is off, so rate the spoken answers yourself. Multiple-choice answers are marked automatically. '
                  : 'Go through each answer below. Agree with the AI’s rating, or change it. '}
              {left > 0 ? `${left} answer${left > 1 ? 's' : ''} still need${left > 1 ? '' : 's'} your rating.` : 'Every answer has a rating.'}
            </span>
          </div>
          {iv.ai_status === 'failed' && can('review') && (
            <button className="btn" disabled={busy} onClick={() => post('reevaluate', undefined, 'Asking the AI again…')}>
              <RefreshCw size={15} /> Try the AI again
            </button>
          )}
          {can('review') && (
            <button className="btn primary" disabled={busy || v?.status !== 'COMPLETE'} title={v?.status !== 'COMPLETE' ? 'Rate the answers marked “Needs your rating” first' : ''} onClick={() => post('complete-review', undefined, 'Checked. Next: the decision.')}>
              <CheckCircle2 size={15} /> I've checked all answers
            </button>
          )}
        </div>
      ) : !decided ? (
        <div className="next-step">
          <div className="ns-text">
            <b>Step 2 of 2: make a decision</b>
            <span>
              Answers checked by {iv.reviewed_by} on {fmtDateTime(iv.reviewed_at)}. {can('decide') ? 'Choose below what happens next.' : 'An admin makes the decision.'}
            </span>
          </div>
          {can('decide') && (
            <button className="btn primary" onClick={() => document.getElementById('decision')?.scrollIntoView({ behavior: 'smooth' })}>
              Make the decision
            </button>
          )}
        </div>
      ) : (
        <div className="next-step ok">
          <div className="ns-text">
            <b>
              Decision: {DECISION_LABEL[iv.decision]} · by {iv.decision_by} on {fmtDateTime(iv.decision_at)}
            </b>
            <span>{iv.decision_reason}</span>
          </div>
        </div>
      )}

      {iv.ended_reason === 'left_tab' && (
        <Notice tone="warn">
          <b>This interview ended early:</b> {first} left the interview page (opened another tab or app) during question {Math.min(iv.current_position + 1, iv.question_count)} of {iv.question_count}. As the terms said, the interview closed. Questions not answered count as 0.
        </Notice>
      )}
      {submitted && <ScoreCard data={data} />}
      {submitted && iv.face_tracking && <TrackingCard iv={iv} />}

      <h2 style={{ marginTop: 6 }}>The answers</h2>
      {questions.map((q) => (
        <QuestionCard key={q.position} q={q} iv={iv} canReview={can('review') && submitted} onRated={load} mediaDeleted={!!iv.media_deleted_at} />
      ))}

      {submitted && <DecisionPanel data={data} post={post} busy={busy} reload={load} />}

      <More title="More details (activity during the interview, candidate details, AI runs)">
        <div className="grid2">
          <ActivityPanel events={data.events} questions={questions} />
          <div className="stack">
            <DetailsPanel iv={iv} candidate={candidate} />
            <RunsPanel runs={data.runs} canRerun={can('review') && submitted} onRerun={() => post('reevaluate', undefined, 'The AI is rating the answers again. Earlier results are kept.')} busy={busy} />
            {can('delete_media') && !iv.media_deleted_at && submitted && (
              <div className="card pad row between">
                <span className="small muted">Recordings are deleted automatically after the hiring decision.</span>
                <button
                  className="btn danger sm"
                  disabled={busy}
                  onClick={() => {
                    const reason = window.prompt('Delete all recordings of this interview now? The written answers and ratings stay. Why?');
                    if (reason) post('delete-media', { reason }, 'Recordings deleted');
                  }}
                >
                  <Trash2 size={14} /> Delete recordings now
                </button>
              </div>
            )}
          </div>
        </div>
      </More>
    </div>
  );
}

const EP_TONE = { multiple_faces: 'red', no_face: 'amber', looking_away: 'amber', eyes_closed: 'grey' };
const EP_COLOR = { multiple_faces: '#d92d20', no_face: '#dc6803', looking_away: '#f4b400', eyes_closed: '#98a2b3' };
const secs = (ms) => `${Math.round((ms || 0) / 1000)} s`;

/** The whole interview: how much of the time the candidate looked at the screen, and what stood out. */
function TrackingCard({ iv }) {
  const p = iv.proctor;
  const a = iv.attention_pct;
  const tone = a == null ? 'grey' : a >= 80 ? 'green' : a >= 60 ? 'amber' : 'red';
  const item = (type, label) => {
    const x = p?.[type] || { times: 0, ms: 0 };
    return (
      <div className={`track-item ${x.times ? `t-${EP_TONE[type]}` : ''}`}>
        <b>{x.times ? `${x.times} time${x.times > 1 ? 's' : ''}` : 'Never'}</b>
        <span>{label}{x.times ? ` · ${secs(x.ms)} in total` : ''}</span>
      </div>
    );
  };
  return (
    <div className="card pad stack tight">
      <div className="row between">
        <h3>Face and eye tracking</h3>
        <span className="tiny muted">For a person to look at with the video. Not part of the score.</span>
      </div>
      {!p || !p.answers_measured ? (
        <Notice tone="warn">
          {p?.answers_without_tracking ? 'Face tracking could not run in the candidate’s browser, so there are no results. Watch the video instead.' : 'No tracking results for this interview.'}
        </Notice>
      ) : (
        <>
          <div className="row" style={{ gap: 22, alignItems: 'center' }}>
            <div>
              <div className="muted small">Looking at the screen</div>
              <div className="score-big" style={{ color: `var(--${tone === 'grey' ? 'ink' : tone})` }}>{a == null ? '—' : `${Math.round(a)}%`}</div>
              <div className="tiny muted">of the time spent answering</div>
            </div>
            <div className="track-grid">
              {item('multiple_faces', 'another person in view')}
              {item('no_face', 'face not visible')}
              {item('looking_away', 'looked away for 2 s or more')}
              {item('eyes_closed', 'eyes closed for a while')}
            </div>
          </div>
          {a != null && a < 99.5 && (
            <p className="small">
              <b>The other {Math.round(100 - a)}%:</b>{' '}
              {p.time
                ? [
                    p.time.away_pct ? `glancing away ${Math.round(p.time.away_pct)}%` : null,
                    p.time.no_face_pct ? `face not visible ${Math.round(p.time.no_face_pct)}%` : null,
                    p.time.multiple_faces_pct ? `another person in view ${Math.round(p.time.multiple_faces_pct)}%` : null,
                    p.time.eyes_closed_pct ? `eyes closed or blinking ${Math.round(p.time.eyes_closed_pct)}%` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'short glances away from the screen'}
              . The boxes count only moments that lasted 2 seconds or more{p.looking_away.times ? '' : ', so these were all short glances'}.
            </p>
          )}
          {!p.calibrated && <p className="tiny muted">The 3-second face check at the start did not finish for every answer, so “looking away” may be less exact.</p>}
          <p className="tiny muted">Looking away briefly while thinking is normal. Check the moments marked under each video before drawing conclusions.</p>
        </>
      )}
    </div>
  );
}

/** One answer: a bar along the video with the moments that stood out; click one to jump there. */
function AnswerTracking({ p, onSeek }) {
  if (!p) return <p className="tiny muted">No face tracking for this answer.</p>;
  if (p.unavailable || !p.frames) return <p className="tiny muted">Face tracking was not available in the candidate’s browser for this answer.</p>;
  const total = Math.max(p.duration_ms || 1, ...p.episodes.map((e) => e.end_ms));
  return (
    <div className="stack tight">
      <div className="row between small">
        <span>
          <b>Face and eye tracking</b> · looking at the screen <b>{Math.round(p.looking_pct ?? 0)}%</b>
          {p.away_pct ? ` · short glances away ${Math.round(p.away_pct)}%` : ''} · face visible {Math.round(p.face_visible_pct ?? 0)}%
        </span>
        {p.max_faces > 1 && <Badge tone="red">{p.max_faces} people seen</Badge>}
      </div>
      <div className="track-bar" title="Moments that stood out, along the recording">
        {p.episodes.map((e, k) => (
          <button
            key={k}
            style={{ left: `${(100 * e.start_ms) / total}%`, width: `${Math.max(1, (100 * (e.end_ms - e.start_ms)) / total)}%`, background: EP_COLOR[e.type] }}
            onClick={() => onSeek(e.start_ms)}
            aria-label={`${EPISODE_LABEL[e.type]} at ${fmtMs(e.start_ms)}`}
            title={`${EPISODE_LABEL[e.type]} · ${fmtMs(e.start_ms)}–${fmtMs(e.end_ms)}`}
          />
        ))}
      </div>
      {p.episodes.length ? (
        <div className="row" style={{ gap: 6 }}>
          {p.episodes.slice(0, 12).map((e, k) => (
            <button key={k} className="btn ghost sm" onClick={() => onSeek(e.start_ms)}>
              <span className="track-dot" style={{ background: EP_COLOR[e.type] }} /> {fmtMs(e.start_ms)} {EPISODE_LABEL[e.type]}
            </button>
          ))}
          {p.episodes.length > 12 && <span className="tiny muted">and {p.episodes.length - 12} more</span>}
        </div>
      ) : (
        <span className="tiny" style={{ color: 'var(--green)' }}>Nothing lasted 2 seconds or more: face visible, alone, no long looks away.</span>
      )}
    </div>
  );
}

/** How the candidate answered: video, voice only, or typed. */
export function AnsweredBy({ mode }) {
  const m = { video: [Video, 'Video', 'blue'], audio: [Mic, 'Voice only', 'violet'], text: [Keyboard, 'Typed', 'grey'] }[mode];
  if (!m) return null;
  const [Icon, label, tone] = m;
  return (
    <Badge tone={tone}>
      <Icon size={12} /> {label}
    </Badge>
  );
}

const STATUS_TEXT = { expired: 'expired', withdrawn: 'withdrawn by the candidate', cancelled: 'cancelled' };

function ScoreCard({ data }) {
  const { score } = data;
  const ai = score?.ai;
  const v = score?.validated;
  const checked = !!data.interview.reviewed_at;
  const main = v?.overall ?? ai?.overall;
  const routing = v?.routing || ai?.routing || data.interview.routing;
  return (
    <div className="card pad">
      <div className="row" style={{ alignItems: 'flex-start', gap: 28 }}>
        <div>
          <div className="muted small">{checked ? 'Score (checked by your team)' : 'Score so far'}</div>
          <div className="row" style={{ gap: 10, alignItems: 'baseline' }}>
            <div className="score-big">{main == null ? '—' : fmtScore(main)}</div>
            <span className="muted">/ 100</span>
          </div>
          <div style={{ marginTop: 6 }}>{routing && <RoutingBadge routing={routing} />}</div>
          <div className="tiny muted" style={{ marginTop: 8, maxWidth: 260 }}>
            {v?.status === 'INCOMPLETE'
              ? 'Some answers still need your rating before the score is final.'
              : ai?.overall != null && v?.overall != null && ai.overall !== v.overall
                ? `The AI suggested ${fmtScore(ai.overall)}; your team's ratings changed it.`
                : 'The AI suggests; your team decides. The AI never decides on its own.'}
          </div>
        </div>
        {v?.competencies?.length > 0 && (
          <div className="stack tight" style={{ flex: 1, minWidth: 240 }}>
            <div className="muted small">By skill</div>
            {v.competencies.map((c) => (
              <div key={c.name} className="small">
                <div className="row between">
                  <span>{c.name}</span>
                  <span className="muted">
                    {fmtScore(c.points)} of {c.weight}
                    {c.minimum != null && !c.meets_minimum && <span style={{ color: 'var(--red)' }}> · below the minimum ({c.minimum})</span>}
                  </span>
                </div>
                <div className="bar"><span style={{ width: `${c.weight ? (100 * (c.points || 0)) / c.weight : 0}%` }} /></div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const ROUNDS = ['Founder interview', 'Practical task', 'In-person interview', 'Phone call with HR'];

/** The next round's details; they go into the email the candidate gets automatically. */
function NextRoundForm({ next, setNext, notify, setNotify, email, first }) {
  const set = (k) => (e) => setNext({ ...next, [k]: e.target.value });
  return (
    <div className="next-round">
      <b className="small">Tell {first} about the next round</b>
      <div className="grid2">
        <label className="field">
          <span>Next round</span>
          <input className="input sm" list="aib-rounds" value={next.round} onChange={set('round')} placeholder="e.g. Founder interview" />
          <datalist id="aib-rounds">
            {ROUNDS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>
            When <span className="hint">optional</span>
          </span>
          <input className="input sm" value={next.when} onChange={set('when')} placeholder="e.g. Monday 29 Dec, 11:00 am" />
        </label>
      </div>
      <label className="field">
        <span>
          Where or how <span className="hint">optional: office address, video-call link or phone</span>
        </span>
        <input className="input sm" value={next.where} onChange={set('where')} placeholder="e.g. Head office, 2nd floor  or  a Google Meet link" />
      </label>
      <label className="field">
        <span>
          Message <span className="hint">optional</span>
        </span>
        <textarea className="input sm" rows={2} value={next.note} onChange={set('note')} placeholder="e.g. Please bring a copy of your CV and an ID proof." />
      </label>
      {email ? (
        <label className="check small">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email {first} now ({email})
        </label>
      ) : (
        <p className="help">No email address is saved for {first}, so no email is sent. After saving, use “WhatsApp” to send the message.</p>
      )}
    </div>
  );
}

const NR_STATUS = {
  pending: ['blue', 'Sending the email…'],
  sent: ['green', 'Emailed'],
  failed: ['red', 'The email could not be sent'],
  not_configured: ['amber', 'Not emailed: email is not set up on the server'],
  skipped: ['grey', 'Not emailed'],
};

/** Whether the next-round message reached the candidate, with "email again" and WhatsApp. */
function NextRoundStatus({ iv, candidate, post, busy }) {
  const toast = useToast();
  const [tone, label] = NR_STATUS[iv.next_round_email_status] || NR_STATUS.skipped;
  const whatsapp = async () => {
    try {
      const r = await api(`/admin/interviews/${iv.id}/next-round-whatsapp`, { method: 'POST' });
      if (r.whatsapp_url) window.open(r.whatsapp_url, '_blank', 'noopener');
      else {
        await copyText(r.text);
        toast('No mobile number saved. The message was copied: paste it into WhatsApp.');
      }
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  return (
    <div className={`nr-status ${tone}`}>
      <div>
        <b>
          <Mail size={14} /> Next-round message: {label}
          {iv.next_round_email_status === 'sent' && iv.next_round_email_sent_at ? ` on ${fmtDateTime(iv.next_round_email_sent_at)}` : ''}
        </b>
        {iv.next_round?.round && (
          <span>
            {[iv.next_round.round, iv.next_round.when, iv.next_round.where].filter(Boolean).join(' · ')}
          </span>
        )}
        {iv.next_round_email_status === 'failed' && iv.next_round_email_error && <span className="err">{iv.next_round_email_error}</span>}
      </div>
      <div className="row">
        {candidate.email && iv.next_round_email_status !== 'pending' && (
          <button className="btn sm" disabled={busy} onClick={() => post('next-round-email', {}, `Emailing ${candidate.email} again`)}>
            <Mail size={14} /> {iv.next_round_email_status === 'sent' ? 'Email again' : 'Send email'}
          </button>
        )}
        <button className="btn sm" disabled={busy} onClick={whatsapp}>
          <MessageCircle size={14} /> WhatsApp
        </button>
      </div>
    </div>
  );
}

function DecisionPanel({ data, post, busy, reload }) {
  const { can } = useAuth();
  const { interview: iv, score, set, stages } = data;
  const [stage, setStage] = useState({ founder: '', practical: '', founderNotes: '', practicalNotes: '' });
  const [decision, setDecision] = useState({ decision: iv.decision && iv.decision !== 'pending' ? iv.decision : '', reason: '' });
  const [notes, setNotes] = useState(iv.recruiter_notes || '');
  const [next, setNext] = useState({ round: 'Founder interview', when: '', where: '', note: '', ...(iv.next_round || {}) });
  const [notify, setNotify] = useState(true);
  const [run, savingNotes] = useAction();
  const sw = set.stage_weights;
  const first = String(data.candidate.name || '').split(/\s+/)[0] || 'the candidate';
  const nextRound = decision.decision === 'shortlisted';
  const emailOn = nextRound && notify && !!data.candidate.email;

  // While the email is on its way, look again in a few seconds.
  useEffect(() => {
    if (iv.next_round_email_status !== 'pending') return undefined;
    const t = setTimeout(() => reload?.(), 4000);
    return () => clearTimeout(t);
  }, [iv.next_round_email_status]);

  const save = () =>
    post('decision', { ...decision, ...(nextRound ? { next_round: next, notify: emailOn } : {}) }, emailOn ? `Decision saved. ${first} is being emailed about the next round.` : 'Decision saved').then(() =>
      setDecision({ ...decision, reason: '' }),
    );

  return (
    <div className="grid2" id="decision">
      <div className="card pad stack">
        <h3>Decision</h3>
        {iv.decision && iv.decision !== 'pending' && (
          <p className="small">
            <DecisionBadge decision={iv.decision} /> by {iv.decision_by} · {fmtDateTime(iv.decision_at)}
            <br />
            <span className="muted">{iv.decision_reason}</span>
          </p>
        )}
        {iv.decision === 'shortlisted' && <NextRoundStatus iv={iv} candidate={data.candidate} post={post} busy={busy} />}
        {can('decide') ? (
          <>
            <div className="seg">
              {Object.entries(DECISION_LABEL).map(([k, label]) => (
                <button key={k} className={decision.decision === k ? 'on' : ''} onClick={() => setDecision({ ...decision, decision: k })}>
                  {label}
                </button>
              ))}
            </div>
            <textarea className="input" rows={2} placeholder="Why? A short note for the record (needed)" value={decision.reason} onChange={(e) => setDecision({ ...decision, reason: e.target.value })} />
            {nextRound && <NextRoundForm next={next} setNext={setNext} notify={notify} setNotify={setNotify} email={data.candidate.email} first={first} />}
            <div className="row between">
              <span className="tiny muted">{!iv.reviewed_at ? 'Tip: check the answers first.' : ''}</span>
              <button className="btn primary" disabled={busy || !decision.decision || decision.reason.trim().length < 5} onClick={save}>
                {emailOn ? 'Save and email the candidate' : 'Save decision'}
              </button>
            </div>
          </>
        ) : (
          <p className="small muted">An admin makes the decision.</p>
        )}
        <More title="Later rounds (founder interview, practical task)">
          <p className="help">
            Optional. Add scores out of 100 from later rounds to get a final score: {sw.ai}% this interview + {sw.founder}% founder + {sw.practical}% practical. Final score:{' '}
            <b>{fmtScore(score?.combined)}</b>
            {score?.combined == null && ' (after the answers are checked and both rounds are scored)'}
          </p>
          {['founder', 'practical'].map((st) => {
            const latest = stages.latest[st];
            const allowed = can(st === 'founder' ? 'score_founder' : 'score_practical');
            return (
              <div key={st} className="small">
                <div className="row between">
                  <span>{st === 'founder' ? 'Founder interview' : 'Practical task'}</span>
                  <b>{latest ? fmtScore(latest.score) : '—'}</b>
                </div>
                {allowed && (
                  <div className="row" style={{ flexWrap: 'nowrap', marginTop: 4 }}>
                    <input className="input sm" type="number" min={0} max={100} placeholder="0–100" style={{ width: 80 }} value={stage[st]} onChange={(e) => setStage({ ...stage, [st]: e.target.value })} />
                    <input className="input sm" placeholder="Note" value={stage[`${st}Notes`]} onChange={(e) => setStage({ ...stage, [`${st}Notes`]: e.target.value })} />
                    <button className="btn sm" disabled={busy || stage[st] === ''} onClick={() => post('stage-scores', { stage: st, score: Number(stage[st]), notes: stage[`${st}Notes`] }, 'Saved').then(() => setStage({ ...stage, [st]: '', [`${st}Notes`]: '' }))}>
                      Save
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </More>
      </div>
      <div className="card pad stack">
        <h3>Private notes</h3>
        <textarea className="input" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!can('review')} placeholder="Notes for your hiring team. The candidate never sees these." />
        {can('review') && (
          <div className="row end">
            <button className="btn" disabled={savingNotes || notes === (iv.recruiter_notes || '')} onClick={() => run(() => api(`/admin/interviews/${iv.id}/notes`, { method: 'PATCH', body: { recruiter_notes: notes } }), 'Notes saved')}>
              Save notes
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function QuestionCard({ q, iv, canReview, onRated, mediaDeleted }) {
  const finals = q.attempts.filter((a) => a.is_final);
  const final = finals[0] || null;
  const earlier = q.attempts.filter((a) => !a.is_final);
  const ratedByHuman = !!q.human;
  const seen = useRef(false);
  const [activeSeg, setActiveSeg] = useState(null);
  const mediaRef = useRef(null);
  const evidenceIds = new Set((q.ai?.evidence || []).map((e) => e.segment_id));
  const isMcq = q.type === 'mcq';
  const videoUnlocked = true;

  const seek = (ms) => {
    const el = mediaRef.current;
    if (!el || ms == null) return;
    el.currentTime = ms / 1000;
    el.play().catch(() => {});
  };
  const onTime = () => {
    const t = (mediaRef.current?.currentTime || 0) * 1000;
    const seg = (final?.segments || []).find((s) => s.start_ms != null && t >= s.start_ms && t < (s.end_ms ?? s.start_ms + 5000));
    setActiveSeg(seg?.id || null);
  };

  // Note in the activity log that the video was watched (once per visit).
  const watched = () => {
    if (seen.current) return;
    seen.current = true;
    api(`/admin/interviews/${iv.id}/reveal-video`, { method: 'POST', body: { attempt_id: final?.id } }).catch(() => {});
  };

  return (
    <div className="qcard">
      <div className="qhead">
        <div className="qnum">{q.position + 1}</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600 }}>{q.prompt}</div>
          <div className="row small muted" style={{ marginTop: 4, gap: 8 }}>
            <span>{isMcq ? 'Multiple choice' : 'Spoken answer'}</span>
            {q.scored ? <span>· {+Number(q.weight).toFixed(2)} marks</span> : <Badge>No marks</Badge>}
            {q.competency && q.competency !== 'General' && <span>· {q.competency}</span>}
            {final && <span>· took {fmtMs(final.duration_ms)} with thinking time{final.timed_out ? ' (time ran out)' : ''}{final.late ? ' (late)' : ''}</span>}
            {final?.language && <span>· {LANG_LABEL[final.language] || final.language}</span>}
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {q.human ? (
            <>
              <span className="small muted">Your team</span>
              <RatingDot value={q.human.rating} />
            </>
          ) : q.ai ? (
            q.ai.status === 'NOT_ASSESSED' && q.scored && canReview ? (
              <Badge tone="red">Needs your rating</Badge>
            ) : (
              <>
                <span className="small muted">AI</span>
                <RatingDot value={q.ai.rating} />
              </>
            )
          ) : null}
        </div>
      </div>

      {!final ? (
        <div className="card-body muted small">{q.attempts.length ? 'Started but not finished.' : 'Not answered yet.'}</div>
      ) : (
        <div className="qbody">
          <div className="stack">
            {isMcq ? (
              <div className="stack tight">
                {(q.options || []).map((o, k) => (
                  <div key={k} className={`option ${k === q.correct_option ? 'correct' : ''} ${k === final.selected_option ? 'chosen' : ''} ${k === final.selected_option && k !== q.correct_option ? 'wrong' : ''}`}>
                    <b>{String.fromCharCode(65 + k)}</b> {o}
                    <span className="spacer" />
                    {k === final.selected_option && <Badge tone={k === q.correct_option ? 'green' : 'red'}>Chosen</Badge>}
                    {k === q.correct_option && k !== final.selected_option && <Badge tone="green">Correct</Badge>}
                  </div>
                ))}
                {final.selected_option == null && <p className="small muted">No choice made{final.timed_out ? ' before time ran out' : ''}.</p>}
              </div>
            ) : (
              <>
                {final.mode !== 'text' && (
                  <div className="stack tight">
                    <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>
                      {final.mode === 'video' ? <Video size={14} style={{ verticalAlign: -2 }} /> : <Mic size={14} style={{ verticalAlign: -2 }} />} {final.mode === 'video' ? 'Video recording' : 'Voice recording'}
                    </span>
                    {final.media_url ? (
                      final.mode === 'video' ? (
                        <video ref={mediaRef} className="player video" src={mediaUrl(final.media_url)} controls preload="metadata" playsInline onTimeUpdate={onTime} onPlay={watched} />
                      ) : (
                        <audio ref={mediaRef} className="player" src={mediaUrl(final.media_url)} controls preload="metadata" onTimeUpdate={onTime} />
                      )
                    ) : (
                      <div className="locked">{mediaDeleted ? 'This recording was deleted (recordings are kept for a limited time after the decision).' : 'No recording was received for this answer.'}</div>
                    )}
                  </div>
                )}
                {final.mode !== 'text' && final.audio && final.audio.heard_pct < 3 && (
                  <Notice tone="warn">
                    <b>The microphone picked up almost no sound during this answer.</b> It may have been muted, or the wrong microphone was selected. Watch the video to see whether the candidate was speaking.
                  </Notice>
                )}
                {final.mode === 'video' && iv.face_tracking && <AnswerTracking p={final.proctoring} onSeek={seek} />}
                {final.mode !== 'text' && final.manifest_ok === false && (
                  <Notice tone="warn">
                    Only {final.chunks_received} of {final.expected_chunks} parts of this recording arrived (connection trouble). What arrived is shown.
                  </Notice>
                )}
                {final.mode === 'text' && <Badge tone="blue">Typed answer</Badge>}
                {final.segments?.length ? (
                  <div className="transcript">
                    {final.segments.map((s) => (
                      <div key={s.id} className={`seg-line ${evidenceIds.has(s.id) ? 'hit' : ''} ${activeSeg === s.id ? 'active' : ''}`} onClick={() => seek(s.start_ms)}>
                        <span className="t">{s.start_ms != null ? fmtMs(s.start_ms) : ''}</span>
                        <span>{s.text}</span>
                      </div>
                    ))}
                  </div>
                ) : final.transcript ? (
                  <div className="transcript" style={{ padding: 10, whiteSpace: 'pre-wrap', fontSize: 14 }}>{final.transcript}</div>
                ) : (
                  <p className="small muted">No written text. {final.mode !== 'text' && 'Listen to the recording.'}</p>
                )}
                {final.mode !== 'text' && <p className="tiny muted">The written text is made automatically and can have mistakes. When in doubt, listen to the recording.</p>}
              </>
            )}
            {earlier.length > 0 && (
              <details className="small">
                <summary className="muted" style={{ cursor: 'pointer' }}>
                  {earlier.some((a) => a.status !== 'redone') && <AlertTriangle size={13} style={{ verticalAlign: -2, color: 'var(--amber)' }} />}{' '}
                  {earlier.length} earlier recording{earlier.length > 1 ? 's' : ''}
                  {' ('}
                  {[
                    earlier.filter((a) => a.status === 'redone').length && `${earlier.filter((a) => a.status === 'redone').length} recorded again by the candidate`,
                    earlier.filter((a) => a.status !== 'redone').length && `${earlier.filter((a) => a.status !== 'redone').length} interrupted`,
                  ].filter(Boolean).join(', ')}
                  {')'}
                </summary>
                <ul className="timeline" style={{ marginTop: 6 }}>
                  {earlier.map((a) => (
                    <li key={a.id}>
                      Try {a.attempt_no}: {a.status === 'redone' ? 'the candidate chose to record it again' : 'interrupted'} · started {fmtDateTime(a.started_at)} · {fmtBytes(a.recording_bytes)} received
                      {a.media_url && videoUnlocked && (
                        <>
                          {' · '}
                          <a href={mediaUrl(a.media_url)} target="_blank" rel="noreferrer">
                            <PlayCircle size={13} style={{ verticalAlign: -2 }} /> play
                          </a>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          <div className="stack">
            {q.ai && (
              <div className="stack tight">
                <div className="row between">
                  <h3>The AI's rating</h3>
                  <span className="small muted">{q.ai.passes?.length > 1 ? `passes: ${q.ai.passes.join(', ')}` : ''}</span>
                </div>
                {q.ai.status === 'NOT_ASSESSED' ? <Badge tone="red">The AI could not rate this</Badge> : <div className="row"><RatingDot value={q.ai.rating} /> <span className="small muted">out of 5</span></div>}
                {q.ai.reason && <p className="small">{q.ai.reason}</p>}
                {(q.ai.evidence || []).map((e, k) => (
                  <div key={k} className="quote" onClick={() => seek(e.start_ms)} title="Play from here">
                    “{e.quote}” {e.start_ms != null && <span className="tiny muted">· {fmtMs(e.start_ms)}</span>}
                  </div>
                ))}
                {q.ai.missing?.length > 0 && (
                  <div className="small">
                    <b>What was missing:</b> {q.ai.missing.join('; ')}
                  </div>
                )}
                {q.ai.follow_up && (
                  <div className="small">
                    <b>Ask in the next round:</b> {q.ai.follow_up}
                  </div>
                )}
                {q.ai.flags?.length > 0 && (
                  <div className="row" style={{ gap: 4 }}>
                    {q.ai.flags.map((f) => (
                      <Badge key={f} tone={f === 'needs_human_rating' || f.startsWith('passes_disagree') ? 'amber' : 'grey'}>
                        <Flag size={11} /> {FLAG_LABEL[f] || f.replace(/_/g, ' ')}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            )}
            {q.scored && (canReview || q.human_history.length > 0) && <HumanRating q={q} iv={iv} canReview={canReview} onRated={onRated} />}
          </div>
        </div>
      )}
    </div>
  );
}

function HumanRating({ q, iv, canReview, onRated }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(q.human?.rating ?? q.ai?.rating ?? null);
  const [notAssessed, setNotAssessed] = useState(false);
  const [reason, setReason] = useState('');
  const [run, busy] = useAction();
  const aiRated = q.ai?.status === 'ASSESSED';

  const send = (body, ok) =>
    run(async () => {
      await api(`/admin/interviews/${iv.id}/ratings`, { method: 'POST', body: { position: q.position, ...body } });
      setOpen(false);
      setReason('');
      await onRated();
    }, ok);
  const save = () => send({ status: notAssessed ? 'NOT_ASSESSED' : 'ASSESSED', rating: notAssessed ? null : rating, reason }, 'Rating saved');
  const agree = () => send({ status: 'ASSESSED', rating: q.ai.rating, reason: 'Agrees with the AI rating.' }, 'Saved');

  return (
    <div className="stack tight" style={{ borderTop: '1px solid var(--line-2)', paddingTop: 10 }}>
      <div className="row between">
        <h3>Your team's rating</h3>
        {q.human && (
          <span className="small muted">
            {q.human.reviewer} · {fmtDateTime(q.human.created_at)}
          </span>
        )}
      </div>
      {q.human && (
        <p className="small">
          <RatingDot value={q.human.rating} /> {q.human.reason}
          {q.human.ai_rating != null && q.human.ai_rating !== q.human.rating && <span className="muted"> (the AI said {q.human.ai_rating})</span>}
        </p>
      )}
      {q.human_history.length > 1 && (
        <details className="tiny muted">
          <summary style={{ cursor: 'pointer' }}>Earlier ratings ({q.human_history.length - 1})</summary>
          {q.human_history.slice(0, -1).map((h, k) => (
            <div key={k}>
              {h.status === 'ASSESSED' ? h.rating : 'could not be rated'} by {h.reviewer} · {fmtDateTime(h.created_at)}: {h.reason}
            </div>
          ))}
        </details>
      )}
      {canReview &&
        (!open ? (
          <div className="row">
            {!q.human && aiRated && (
              <button className="btn primary sm" disabled={busy} onClick={agree}>
                <Check size={14} /> Agree with the AI ({q.ai.rating}/5)
              </button>
            )}
            <button className={`btn sm ${!q.human && !aiRated ? 'primary' : ''}`} onClick={() => setOpen(true)}>
              <Pencil size={13} /> {q.human ? 'Change rating' : aiRated ? 'Give a different rating' : 'Rate this answer'}
            </button>
          </div>
        ) : (
          <div className="stack tight">
            <span className="small muted">0 = no real answer · 5 = excellent</span>
            <div className="row">
              <div className="rating-pills">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    className={!notAssessed && rating === n ? 'on' : ''}
                    onClick={() => {
                      setRating(n);
                      setNotAssessed(false);
                    }}
                    title={q.anchors?.[n] || ''}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <label className="check small">
                <input type="checkbox" checked={notAssessed} onChange={(e) => setNotAssessed(e.target.checked)} /> Can't be rated (e.g. no sound)
              </label>
            </div>
            {!notAssessed && rating != null && q.anchors?.[rating] && <p className="tiny muted">{rating}: {q.anchors[rating]}</p>}
            <textarea className="input" rows={2} placeholder="Why this rating? (a short note, needed)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="row end">
              <button className="btn sm" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn primary sm" disabled={busy || reason.trim().length < 5 || (!notAssessed && rating == null)} onClick={save}>
                Save rating
              </button>
            </div>
          </div>
        ))}
    </div>
  );
}

function ActivityPanel({ events, questions }) {
  const flagged = events.filter((e) => ['ended_left_tab', 'tab_hidden', 'question_restarted', 'restart_limit_reached', 'recording_incomplete', 'offline', 'permission_denied', 'recorder_error'].includes(e.type));
  const counts = flagged.reduce((m, e) => ({ ...m, [e.type]: (m[e.type] || 0) + 1 }), {});
  return (
    <div className="card">
      <div className="card-head">
        <h2>During the interview</h2>
      </div>
      <div className="card-body stack">
        <p className="small muted">
          What happened while they did the interview (they were told this is recorded). This is for context only, not part of the score: a lost connection or a switched tab usually has an innocent reason.
        </p>
        {Object.keys(counts).length > 0 && (
          <div className="row" style={{ gap: 6 }}>
            {Object.entries(counts).map(([t, n]) => (
              <Badge key={t} tone="amber">
                {EVENT_LABEL[t] || t} × {n}
              </Badge>
            ))}
          </div>
        )}
        <ul className="timeline">
          {events.map((e) => {
            const q = e.attempt_id ? questions.find((x) => x.attempts.some((a) => a.id === e.attempt_id)) : null;
            return (
              <li key={e.id}>
                <span className="muted tiny">{fmtDateTime(e.created_at)}</span> · {EVENT_LABEL[e.type] || e.type}
                {q && <span className="muted"> (question {q.position + 1})</span>}
              </li>
            );
          })}
          {!events.length && <li className="muted">Nothing yet.</li>}
        </ul>
      </div>
    </div>
  );
}

function DetailsPanel({ iv, candidate }) {
  const extra = Object.entries(candidate.extra || {});
  return (
    <div className="card">
      <div className="card-head">
        <h2>Details</h2>
      </div>
      <div className="card-body">
        <table className="table">
          <tbody>
            <tr><td className="muted">Answer mode</td><td>{{ video: 'Video', audio: 'Voice only', text: 'Typed' }[iv.answer_mode] || '—'}</td></tr>
            <tr><td className="muted">Language</td><td>{LANG_LABEL[iv.language] || iv.language || '—'}</td></tr>
            <tr><td className="muted">Agreed to notice</td><td>{iv.consent_at ? `${fmtDateTime(iv.consent_at)} (version ${iv.consent_version})` : '—'}</td></tr>
            <tr><td className="muted">Started / submitted</td><td>{fmtDateTime(iv.started_at)} / {fmtDateTime(iv.submitted_at)}</td></tr>
            {iv.device && <tr><td className="muted">Device</td><td className="small">{[iv.device.browser, iv.device.os, iv.device.mobile ? 'mobile' : null].filter(Boolean).join(' · ')}</td></tr>}
            {extra.map(([k, v]) => (
              <tr key={k}><td className="muted">{k}</td><td>{String(v)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RunsPanel({ runs, canRerun, onRerun, busy }) {
  return (
    <div className="card">
      <div className="card-head">
        <h2>AI ratings</h2>
        {canRerun && (
          <button className="btn sm" onClick={onRerun} disabled={busy}>
            <RefreshCw size={14} /> Rate again
          </button>
        )}
      </div>
      <div className="card-body small">
        {!runs.length ? (
          <span className="muted">None yet.</span>
        ) : (
          <ul className="timeline">
            {runs.map((r) => (
              <li key={r.id}>
                {fmtDateTime(r.started_at)} · {r.provider}
                {r.model ? ` ${r.model}` : ''} · {r.passes} pass{r.passes > 1 ? 'es' : ''} · {r.status}
                {r.is_active ? <Badge tone="blue">in use</Badge> : null}
                {r.error && <div className="tiny" style={{ color: 'var(--red)' }}>{r.error}</div>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
