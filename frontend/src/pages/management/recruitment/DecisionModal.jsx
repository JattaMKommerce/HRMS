import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Ban, Mail, Phone, Users, Star, Loader2, RotateCcw, ShieldCheck, CheckCircle2, AlertTriangle } from 'lucide-react';
import { recruitmentApi } from '../../../services/recruitmentApi';
import { Modal, Avatar, StagePill, STAGES, RATING_LABELS, displayName, firstName, nextStage } from './parts';

/**
 * Moving a candidate is a decision with proof: a star rating, a reason, and how the candidate was told.
 * Email is the default; the exact email and the mail server's receipt are saved to the candidate's timeline.
 */
export default function DecisionModal({ candidate, initialDecision = 'advance', initialStage, onClose, onDone }) {
  const name = displayName(candidate);
  const first = firstName(candidate);
  const from = candidate.stage;
  const [decision, setDecision] = useState(initialDecision);
  const [toStage, setToStage] = useState(initialStage && STAGES.indexOf(initialStage) > STAGES.indexOf(from) ? initialStage : nextStage(from));
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [intimation, setIntimation] = useState(candidate.email ? 'email' : 'phone');
  const [interview, setInterview] = useState({ date: '', mode: 'In-person', location: '' });
  const [mail, setMail] = useState({ subject: '', body: '' });
  const [edited, setEdited] = useState(false);
  const [loadingMail, setLoadingMail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const reqId = useRef(0);
  const rateRef = useRef(null);
  const reasonRef = useRef(null);
  const mailRef = useRef(null);
  const [missing, setMissing] = useState('');
  // Whether the Gmail account that sends candidate emails is connected (null while checking).
  const [mailState, setMailState] = useState(null);
  const checkMail = async (fresh = false) => {
    setMailState(null);
    try {
      const res = await recruitmentApi.mailStatus(fresh);
      setMailState(res.data.data);
    } catch {
      setMailState({ connected: false, error: "Could not check the mail connection." });
    }
  };
  useEffect(() => { checkMail(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const mailBlocked = intimation === "email" && mailState && mailState.connected === false;

  const target = decision === 'reject' ? 'Rejected' : toStage;
  const forwardStages = STAGES.slice(STAGES.indexOf(from) + 1);
  const needsInterview = decision === 'advance' && toStage === 'Interview';
  // datetime-local is the HR person's own clock; send it with its zone so the email and the record agree.
  const interviewPayload = needsInterview && interview.date && !Number.isNaN(new Date(interview.date).getTime())
    ? { ...interview, date: new Date(interview.date).toISOString() } : undefined;

  // The draft email follows the decision; once HR edits it, it is theirs until they reset it.
  useEffect(() => {
    if (edited || intimation !== 'email') return undefined;
    const id = ++reqId.current;
    setLoadingMail(true);
    const t = setTimeout(async () => {
      try {
        const res = await recruitmentApi.previewDecision(candidate.id, {
          decision, to_stage: toStage, interview: interviewPayload
        });
        if (id === reqId.current) setMail({ subject: res.data.data.subject, body: res.data.data.body });
      } catch (err) {
        if (id === reqId.current) setError(err.response?.data?.message || 'Could not prepare the email.');
      } finally {
        if (id === reqId.current) setLoadingMail(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [candidate.id, decision, toStage, interviewPayload?.date, interviewPayload?.mode, interviewPayload?.location, edited, intimation]); // eslint-disable-line react-hooks/exhaustive-deps

  const problems = useMemo(() => {
    const p = [];
    if (!rating) p.push('rating');
    if (feedback.trim().length < 5) p.push('reason');
    if (intimation === 'email' && (!mail.subject.trim() || !mail.body.trim())) p.push('email');
    return p;
  }, [rating, feedback, intimation, mail]);

  const submit = async () => {
    setError('');
    if (problems.length) {
      const which = problems.includes('rating') ? 'rating' : problems.includes('reason') ? 'reason' : 'mail';
      setError(which === 'rating' ? 'Give a star rating first.' : which === 'reason' ? 'Write a short reason (at least a few words).' : 'The email needs a subject and a message.');
      setMissing(which);
      const el = { rating: rateRef, reason: reasonRef, mail: mailRef }[which].current;
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (which === 'reason') el.querySelector('textarea')?.focus(); }
      return;
    }
    setMissing('');
    setSaving(true);
    try {
      const res = await recruitmentApi.decide(candidate.id, {
        decision, to_stage: toStage, rating, feedback: feedback.trim(), intimation,
        email_subject: intimation === 'email' ? mail.subject : undefined,
        email_body: intimation === 'email' ? mail.body : undefined,
        interview: interviewPayload
      });
      onDone(res.data.data, intimation);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the decision.');
      setSaving(false);
    }
  };

  const shown = hover || rating;
  const rateFor = from === 'Sourced' ? 'profile fit' : from === 'Screening' ? 'the screening' : from === 'Interview' ? 'the interview' : 'this stage';
  const cta = `${decision === 'reject' ? 'Reject' : `Move to ${toStage}`}${intimation === 'email' ? ' & send email' : ''}`;

  return (
    <Modal
      wide
      onClose={onClose}
      title={decision === 'reject' ? `Reject ${first}?` : `Move ${first} forward`}
      subtitle={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><StagePill stage={from} /> <ArrowRight size={14} /> <StagePill stage={target} /></span>}
      footer={<>
        {error || mailBlocked ? <span className="rq-foot-error" role="alert">{error || 'Gmail is not connected, so the email cannot be sent. Choose Phone call or In person.'}</span> : <span className="rq-note"><ShieldCheck size={13} style={{ verticalAlign: '-2px' }} /> Your rating, reason{intimation === 'email' ? ', the exact email and the mail server receipt' : ' and how they were told'} are saved to {first}'s timeline as proof.</span>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="rq-btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button className={`rq-btn ${decision === 'reject' ? 'danger solid' : 'primary'}`} onClick={submit} disabled={saving || mailBlocked}>
            {saving ? <><Loader2 size={15} className="rq-spin" /> {intimation === 'email' ? 'Sending…' : 'Saving…'}</> : cta}
          </button>
        </div>
      </>}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Avatar name={name} size={42} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>{name}</div>
          <div style={{ fontSize: 13, color: 'var(--rq-ink-2)' }}>{candidate.job_title || candidate.applied_role || 'No job linked'}{candidate.email ? ` · ${candidate.email}` : ''}</div>
        </div>
      </div>

      <div className="rq-seg">
        <button className={decision === 'advance' ? 'on' : ''} onClick={() => setDecision('advance')}><ArrowRight size={15} /> Move forward</button>
        <button className={decision === 'reject' ? 'on bad' : ''} onClick={() => setDecision('reject')}><Ban size={15} /> Reject</button>
      </div>

      {decision === 'advance' && forwardStages.length > 1 && (
        <label className="rq-field">Move to
          <select value={toStage} onChange={e => setToStage(e.target.value)}>
            {forwardStages.map((s, i) => <option key={s} value={s}>{s}{i === 0 ? ' (next step)' : ' (skip ahead)'}</option>)}
          </select>
        </label>
      )}

      <div className={`rq-field${missing === 'rating' && !rating ? ' rq-missing' : ''}`} ref={rateRef}>
        <span>How did {first} do in {rateFor}? *</span>
        <div className="rq-rate" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map(i => (
            <button key={i} type="button" className={i <= shown ? 'on' : ''} onMouseEnter={() => setHover(i)} onClick={() => { setRating(i); setError(''); setMissing(''); }} aria-label={`${i} star${i > 1 ? 's' : ''}`}>
              <Star size={26} fill="currentColor" strokeWidth={0} />
            </button>
          ))}
          <span>{shown ? RATING_LABELS[shown] : 'Tap to rate'}</span>
        </div>
      </div>

      <label className={`rq-field${missing === 'reason' && feedback.trim().length < 5 ? ' rq-missing' : ''}`} ref={reasonRef}>{decision === 'reject' ? 'Why not moving forward? *' : 'Why move forward? *'}
        <textarea rows={3} value={feedback} onChange={e => { setFeedback(e.target.value); setError(''); setMissing(''); }}
          placeholder={decision === 'reject' ? 'e.g. Strong communication but not enough experience with B2B sales.' : 'e.g. Good answers on customer handling, confident, 2 years in a similar role.'} />
        <small>Only your team sees this. It stays on the candidate's timeline.</small>
      </label>

      {needsInterview && (
        <div className="rq-field">
          <span>Interview details <small>(optional; added to the email and the interview list)</small></span>
          <div className="rq-grid3">
            <input type="datetime-local" value={interview.date} onChange={e => setInterview(v => ({ ...v, date: e.target.value }))} />
            <select value={interview.mode} onChange={e => setInterview(v => ({ ...v, mode: e.target.value }))}>
              {['In-person', 'Video call', 'Phone'].map(m => <option key={m}>{m}</option>)}
            </select>
            <input placeholder={interview.mode === 'Video call' ? 'Meeting link' : interview.mode === 'Phone' ? 'Who will call' : 'Office address'} value={interview.location} onChange={e => setInterview(v => ({ ...v, location: e.target.value }))} />
          </div>
        </div>
      )}

      <div className="rq-field">
        <span>How will {first} be told? *</span>
        <div className="rq-seg">
          <button className={intimation === 'email' ? 'on' : ''} disabled={!candidate.email} title={candidate.email ? '' : 'No email address on file'} onClick={() => setIntimation('email')}><Mail size={15} /> Email</button>
          <button className={intimation === 'phone' ? 'on' : ''} onClick={() => setIntimation('phone')}><Phone size={15} /> Phone call</button>
          <button className={intimation === 'in_person' ? 'on' : ''} onClick={() => setIntimation('in_person')}><Users size={15} /> In person</button>
        </div>
        {!candidate.email && <small>No email address on file, so pick how you told them. Add their email from the candidate panel to send emails.</small>}
      </div>

      {intimation === 'email' && (
        mailState === null ? (
          <div className="rq-mailstat"><Loader2 size={13} className="rq-spin" /> Checking the Gmail connection…</div>
        ) : mailState.connected ? (
          <div className="rq-mailstat ok"><CheckCircle2 size={14} /> {mailState.provider || "Gmail"} connected · sends from <b>{mailState.from_email}</b></div>
        ) : (
          <div className="rq-alert bad">
            <AlertTriangle size={14} style={{ verticalAlign: "-2px" }} /> Gmail is not connected{mailState.error ? `: ${mailState.error}` : "."} The email cannot be sent right now.
            Choose Phone call or In person, or ask the admin to update the Gmail app password.{" "}
            <button className="rq-link" onClick={() => checkMail(true)}>Check again</button>
          </div>
        )
      )}

      {intimation === 'email' ? (
        <div className={`rq-mail${missing === 'mail' ? ' rq-missing' : ''}`} ref={mailRef}>
          <div className="rq-mail-head">
            <span>{mailState?.from_email && <>From: <b>{mailState.from_email}</b> · </>}To: <b>{candidate.email}</b></span>
            {edited ? <button className="rq-link" onClick={() => setEdited(false)}><RotateCcw size={12} style={{ verticalAlign: '-1px' }} /> Use template</button>
              : loadingMail ? <span><Loader2 size={12} className="rq-spin" style={{ verticalAlign: '-1px' }} /> Preparing…</span> : <span>Edit anything before sending</span>}
          </div>
          <input value={mail.subject} onChange={e => { setEdited(true); setMail(m => ({ ...m, subject: e.target.value })); }} placeholder="Subject" />
          <textarea rows={9} value={mail.body} onChange={e => { setEdited(true); setMail(m => ({ ...m, body: e.target.value })); }} />
        </div>
      ) : (
        <div className="rq-alert">You confirm that {first} was told by {intimation === 'phone' ? 'phone' : 'meeting them in person'}. This is recorded with your name and the time.</div>
      )}

    </Modal>
  );
}
