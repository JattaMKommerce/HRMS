import React, { useCallback, useEffect, useState } from 'react';
import { X, Mail, Phone, FileText, Link2, ArrowRight, Ban, CheckCircle2, AlertTriangle, Users, CalendarClock, Pencil, Trash2, Loader2 } from 'lucide-react';
import { recruitmentApi } from '../../../services/recruitmentApi';
import AiInterviewPanel from './AiInterviewPanel';
import { getFileUrl } from '../../../services/api';
import { Avatar, Stars, StagePill, STAGE_INFO, stageVar, nextStage, displayName, firstName, dateTime, money, copyText } from './parts';

function Proof({ row }) {
  const [open, setOpen] = useState(false);
  if (!row.intimation) return null;
  if (row.intimation === 'email') {
    const ok = row.email_status === 'sent';
    return (
      <div className="rq-proof">
        <div className="rq-proof-row">
          {ok ? <CheckCircle2 size={14} color="var(--rq-good)" /> : <AlertTriangle size={14} color="var(--rq-bad)" />}
          <b>{ok ? 'Email delivered to mail server' : 'Email failed'}</b>
          <span>· {row.email_to} · {dateTime(row.email_sent_at || row.created_at)}</span>
        </div>
        {row.email_message_id && <div style={{ marginTop: 4 }}><code>Receipt: {row.email_message_id}</code></div>}
        {row.email_error && <div style={{ marginTop: 4, color: 'var(--rq-bad)' }}>{row.email_error}</div>}
        <button className="rq-link" style={{ marginTop: 6 }} onClick={() => setOpen(o => !o)}>{open ? 'Hide email' : 'View the email that was sent'}</button>
        {open && <pre><b>{row.email_subject}</b>{'\n\n'}{row.email_body}</pre>}
      </div>
    );
  }
  if (row.intimation === 'none') return <div className="rq-proof"><div className="rq-proof-row"><AlertTriangle size={14} color="var(--rq-warn)" /> Candidate not informed</div></div>;
  return (
    <div className="rq-proof">
      <div className="rq-proof-row">
        {row.intimation === 'phone' ? <Phone size={14} color="var(--rq-good)" /> : <Users size={14} color="var(--rq-good)" />}
        <b>Told {row.intimation === 'phone' ? 'by phone' : 'in person'}</b>
        <span>· confirmed by {row.by_name || 'HR'}</span>
      </div>
    </div>
  );
}

/** Side panel for one candidate: details, contact, next action, and the full proof trail. */
export default function CandidateDrawer({ candidate, onClose, onDecide, onChanged, onDelete }) {
  const [timeline, setTimeline] = useState(null);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState({ email: candidate.email || '', phone: candidate.phone || '' });
  const [saving, setSaving] = useState(false);
  const name = displayName(candidate);
  const next = nextStage(candidate.stage);
  const closed = candidate.stage === 'Hired' || candidate.stage === 'Rejected';

  const load = useCallback(() => {
    recruitmentApi.timeline(candidate.id).then(r => setTimeline(r.data.data || [])).catch(() => setTimeline([]));
  }, [candidate.id]);
  useEffect(() => { load(); }, [load, candidate.stage]);
  useEffect(() => { setForm({ email: candidate.email || '', phone: candidate.phone || '' }); }, [candidate.email, candidate.phone]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const saveContact = async () => {
    setSaving(true);
    try {
      await recruitmentApi.updateCandidate(candidate.id, { email: form.email.trim() || null, phone: form.phone.trim() || null });
      setEditing(false);
      onChanged?.({ ...candidate, email: form.email.trim() || null, phone: form.phone.trim() || null });
    } finally { setSaving(false); }
  };

  const facts = [
    ['Applied for', candidate.job_title || candidate.applied_role],
    ['Current role', [candidate.current_role, candidate.current_company].filter(Boolean).join(' at ')],
    ['Experience', candidate.experience_years ? `${Number(candidate.experience_years)} years` : null],
    ['Expected pay', money(candidate.expected_salary) || candidate.expected_salary],
    ['Notice period', candidate.notice_period],
    ['City', candidate.location],
    ['Source', candidate.source],
    ['Reference', candidate.reference_code]
  ].filter(([, v]) => v);

  return (
    <div className="rq-layer rq-drawer-wrap" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="rq-drawer" role="dialog" aria-modal="true" aria-label={name}>
        <div className="rq-drawer-head">
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <Avatar name={name} size={48} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>{name}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                <StagePill stage={candidate.stage} />
                <Stars value={candidate.avg_rating} />
              </div>
            </div>
            <button className="rq-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
          </div>
          {!closed && (
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="rq-btn primary" style={{ flex: 1 }} onClick={() => onDecide(candidate, 'advance')}>
                {STAGE_INFO[candidate.stage]?.action || 'Move forward'} <ArrowRight size={15} />
              </button>
              <button className="rq-btn danger" onClick={() => onDecide(candidate, 'reject')}><Ban size={15} /> Reject</button>
            </div>
          )}
          {!closed && next && <div style={{ fontSize: 12, color: 'var(--rq-ink-3)', marginTop: 8 }}>Next step: {next}. You'll rate {firstName(candidate)}, give a reason, and email them in one go.</div>}
        </div>

        <div className="rq-drawer-body">
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h4 className="rq-section-title">Contact</h4>
              {!editing && <button className="rq-link" onClick={() => setEditing(true)}><Pencil size={12} style={{ verticalAlign: '-1px' }} /> Edit</button>}
            </div>
            {editing ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="rq-grid2">
                  <label className="rq-field">Email<input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} /></label>
                  <label className="rq-field">Phone<input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} /></label>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="rq-btn sm primary" onClick={saveContact} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
                  <button className="rq-btn sm" onClick={() => setEditing(false)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="rq-contact">
                {candidate.email ? <button className="rq-btn sm" title="Copy email address (emails to candidates are sent from the HR Gmail with Move forward / Reject)" onClick={async () => { await copyText(candidate.email); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Mail size={13} /> {copied ? 'Copied' : candidate.email}</button> : <span className="rq-chip warn">No email: add one to send updates</span>}
                {candidate.phone && <a className="rq-btn sm" href={`tel:${candidate.phone}`}><Phone size={13} /> {candidate.phone}</a>}
                {candidate.resume_url && <a className="rq-btn sm" href={getFileUrl(candidate.resume_url)} target="_blank" rel="noreferrer"><FileText size={13} /> Resume</a>}
                {candidate.linkedin_url && <a className="rq-btn sm" href={candidate.linkedin_url} target="_blank" rel="noreferrer"><Link2 size={13} /> LinkedIn</a>}
                {candidate.portfolio_url && <a className="rq-btn sm" href={candidate.portfolio_url} target="_blank" rel="noreferrer"><Link2 size={13} /> Portfolio</a>}
              </div>
            )}
          </section>

          {facts.length > 0 && (
            <section>
              <h4 className="rq-section-title" style={{ marginBottom: 10 }}>Details</h4>
              <div className="rq-facts">{facts.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
            </section>
          )}

          {(candidate.cover_note || candidate.notes) && (
            <section>
              <h4 className="rq-section-title" style={{ marginBottom: 8 }}>{candidate.cover_note ? 'Note from candidate' : 'Notes'}</h4>
              <div style={{ fontSize: 13.5, lineHeight: 1.6, color: 'var(--rq-ink-2)', whiteSpace: 'pre-wrap' }}>{candidate.cover_note || candidate.notes}</div>
            </section>
          )}

          <AiInterviewPanel candidate={candidate} />

          <section>
            <h4 className="rq-section-title" style={{ marginBottom: 12 }}>Timeline and proof</h4>
            {timeline === null ? <div style={{ color: 'var(--rq-ink-3)', fontSize: 13 }}><Loader2 size={14} className="rq-spin" /> Loading…</div>
              : timeline.length === 0 ? <div style={{ color: 'var(--rq-ink-3)', fontSize: 13 }}>Nothing recorded yet.</div>
              : (
                <ul className="rq-timeline">
                  {timeline.map(row => (
                    <li key={row.id} className="rq-tl" style={{ '--stage': stageVar(row.stage) }}>
                      <span className="rq-tl-dot" />
                      <div className="rq-tl-title">
                        {row.decision === 'reject' ? <>Rejected{row.from_stage ? ` at ${row.from_stage}` : ''}</>
                          : row.from_stage ? <>{row.from_stage} <ArrowRight size={12} /> {row.stage}</>
                          : <>{row.notes && /applied|added/i.test(row.notes) ? row.notes : `Moved to ${row.stage}`}</>}
                        {row.rating ? <Stars value={row.rating} showValue={false} /> : null}
                      </div>
                      <div className="rq-tl-by">{dateTime(row.created_at)}{row.by_name ? ` · by ${row.by_name}` : ''}</div>
                      {row.decision && row.notes && <div className="rq-tl-note">“{row.notes}”</div>}
                      {row.interview_date && (
                        <div className="rq-tl-note"><CalendarClock size={13} style={{ verticalAlign: '-2px' }} /> Interview {dateTime(row.interview_date)} · {row.interview_type}{row.interview_place ? ` · ${row.interview_place}` : ''}</div>
                      )}
                      <Proof row={row} />
                    </li>
                  ))}
                </ul>
              )}
          </section>

          <section style={{ borderTop: '1px solid var(--rq-line-soft)', paddingTop: 14 }}>
            <button className="rq-btn sm danger" onClick={() => onDelete(candidate)}><Trash2 size={13} /> Delete candidate</button>
          </section>
        </div>
      </aside>
    </div>
  );
}
