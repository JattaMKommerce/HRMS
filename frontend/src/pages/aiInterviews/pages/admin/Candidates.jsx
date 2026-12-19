import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Copy, FileSpreadsheet, Mail, MessageCircle, Search, Send, UserPlus, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate, fmtScore } from '../../lib/format';
import { Badge, Empty, Field, Loading, Modal, Notice, RoutingBadge, useAction, useLoad, useToast } from '../../components/ui';

const B = '/app/ai-interviews';

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt('Copy this:', text);
    return false;
  }
}

/** Opens WhatsApp with the invite text (the link is renewed, so the old one stops working). */
export async function shareWhatsApp(id, toast) {
  const r = await api(`/admin/interviews/${id}/whatsapp`, { method: 'POST' });
  if (r.whatsapp_url) window.open(r.whatsapp_url, '_blank', 'noopener');
  else {
    await copyText(r.text);
    toast('No mobile number saved. The invite message was copied: paste it into WhatsApp.');
  }
}

const SHOW = [
  { key: '', label: 'Everyone' },
  { key: 'not_sent', label: 'Not sent yet' },
  { key: 'sent', label: 'Interview sent' },
  { key: 'completed', label: 'Completed' },
];
const OPEN = ['invited', 'consented', 'in_progress', 'paused'];
const DONE = ['submitted', 'review_required', 'reviewed', 'closed', 'needs_support'];

/** Where one person is, in plain words. */
function Progress({ r }) {
  if (!r.interview_id || ['cancelled', 'expired', 'withdrawn'].includes(r.interview_status)) {
    return (
      <span className="muted">
        Not sent yet
        {r.interview_status === 'expired' && <div className="tiny">(last link expired)</div>}
      </span>
    );
  }
  if (DONE.includes(r.interview_status) && r.submitted_at) {
    const score = r.validated_score ?? r.ai_score;
    return (
      <div className="row" style={{ gap: 6 }}>
        <Badge tone="green">
          <CheckCircle2 size={12} /> Completed
        </Badge>
        {score != null && <b>{fmtScore(score)}</b>}
        {r.ended_reason === 'left_tab' && <Badge tone="amber">Left the page</Badge>}
        <RoutingBadge routing={r.routing} />
      </div>
    );
  }
  const label = { invited: 'Link sent · not opened', consented: 'Opened the link', in_progress: 'Doing it now', paused: 'On a break', needs_support: 'Needs help' }[r.interview_status] || r.interview_status;
  return (
    <div>
      <Badge tone={r.interview_status === 'needs_support' ? 'red' : 'blue'}>{label}</Badge>
      <div className="tiny muted" style={{ marginTop: 3 }}>
        {r.email_status === 'failed' ? <span style={{ color: 'var(--red)' }}>Email failed</span> : r.email_status === 'sent' ? 'Email sent' : r.email_status === 'skipped' ? 'Link only' : 'Sending email…'} · until {fmtDate(r.expires_at)}
      </div>
    </div>
  );
}

/**
 * The candidate table with tick boxes and the "Send AI interview" bar. Used on the Candidates page and on
 * a role's page. onSend(people) opens the send window for the people chosen.
 */
export function PeopleTable({ list, emptyTitle, emptyText, onSend }) {
  const nav = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const [picked, setPicked] = useState(new Set());
  const [run, busy] = useAction();
  const rows = list.data?.rows || [];
  useEffect(() => setPicked(new Set()), [list.data]);
  const pickedRows = useMemo(() => rows.filter((r) => picked.has(r.id)), [rows, picked]);
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggle = (id) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const canInvite = can('invite');

  return (
    <>
      <div className="card">
        {list.loading && !list.data ? (
          <Loading />
        ) : list.error ? (
          <div className="card-body"><Notice tone="error">{list.error.message}</Notice></div>
        ) : !rows.length ? (
          <Empty icon={Users} title={emptyTitle}>
            {emptyText}
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {canInvite && (
                    <th className="pick">
                      <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Select everyone shown" />
                    </th>
                  )}
                  <th>Candidate</th>
                  <th>Job applied</th>
                  <th>AI interview</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const open = r.interview_id && OPEN.includes(r.interview_status);
                  const done = r.interview_id && DONE.includes(r.interview_status) && r.submitted_at;
                  return (
                    <tr key={r.id} className={canInvite ? 'click' : ''} onClick={() => canInvite && toggle(r.id)}>
                      {canInvite && (
                        <td className="pick" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} />
                        </td>
                      )}
                      <td>
                        <div className="name">{r.name}</div>
                        <div className="tiny muted">
                          {r.email || 'no email'}
                          {r.phone ? ` · ${r.phone}` : ''}
                        </div>
                      </td>
                      <td>
                        {r.applied_role || <span className="muted">—</span>}
                        <div className="tiny muted">{[r.location, r.experience_years != null ? `${Number(r.experience_years)} yrs` : null].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td>
                        <Progress r={r} />
                      </td>
                      <td className="nowrap right" onClick={(e) => e.stopPropagation()}>
                        {done ? (
                          <button className="btn primary sm" onClick={() => nav(`${B}/interviews/${r.interview_id}`)}>
                            See answers <ChevronRight size={14} />
                          </button>
                        ) : open ? (
                          <div className="row" style={{ gap: 4, justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                            {canInvite && (
                              <>
                                <button className="btn sm" disabled={busy} title="Copy their interview link" onClick={() => run(async () => copyText((await api(`/admin/interviews/${r.interview_id}/link`, { method: 'POST' })).link), 'Link copied')}>
                                  <Copy size={14} />
                                </button>
                                <button className="btn sm" disabled={busy} title="Send the link on WhatsApp" onClick={() => run(() => shareWhatsApp(r.interview_id, toast))}>
                                  <MessageCircle size={14} />
                                </button>
                              </>
                            )}
                            <button className="btn ghost sm" onClick={() => nav(`${B}/interviews/${r.interview_id}`)}>
                              Open
                            </button>
                          </div>
                        ) : (
                          canInvite && (
                            <button className="btn sm" onClick={() => onSend([r])}>
                              <Send size={14} /> Send interview
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canInvite && picked.size > 0 && (
        <div className="select-bar">
          <b>
            {picked.size} candidate{picked.size > 1 ? 's' : ''} selected
          </b>
          <button className="btn ghost sm" onClick={() => setPicked(new Set())}>
            Clear
          </button>
          <button className="btn primary" onClick={() => onSend(pickedRows)}>
            <Send size={15} /> Send AI interview
          </button>
        </div>
      )}
    </>
  );
}

/** Search box and the Everyone / Not sent yet / Interview sent / Completed buttons. */
export function PeopleFilters({ q, setQ, show, setShow }) {
  return (
    <>
      <div style={{ position: 'relative' }}>
        <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--ink-3)' }} />
        <input className="input" style={{ paddingLeft: 32 }} placeholder="Search by name, email or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="pills">
        {SHOW.map((f) => (
          <button key={f.key} className={show === f.key ? 'on' : ''} onClick={() => setShow(f.key)}>
            {f.label}
          </button>
        ))}
      </div>
    </>
  );
}

/** Everyone in the list, sorted by the job they applied for. */
export default function Candidates() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [sending, setSending] = useState(null); // people to send to
  const [adding, setAdding] = useState(false);

  const role = params.has('role') ? params.get('role') : null; // null = all roles
  const show = params.get('show') || '';
  const roles = useLoad(() => api('/admin/candidates/people/roles'));
  const query = new URLSearchParams({ role: role === null ? '*' : role, ...(show ? { show } : {}), ...(params.get('q') ? { q: params.get('q') } : {}) }).toString();
  const list = useLoad(() => api(`/admin/candidates/people?${query}`), [query]);

  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') || '') !== q) update({ q });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  function update(patch) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined || (v === '' && k !== 'role')) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  }

  const allRoles = roles.data?.roles || [];
  const total = allRoles.reduce((n, r) => n + r.total, 0);
  const reload = () => {
    list.reload();
    roles.reload();
  };
  const canInvite = can('invite');

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Candidates</h1>
          <p>Everyone you uploaded or added. To send interviews for a job, it is easiest to start from <Link to={`${B}/roles`}>Roles</Link>.</p>
        </div>
        {canInvite && (
          <div className="row">
            <Link className="btn" to={`${B}/candidates/import`}>
              <FileSpreadsheet size={15} /> Upload Excel sheet
            </Link>
            <button className="btn" onClick={() => setAdding(true)}>
              <UserPlus size={15} /> Add one person
            </button>
          </div>
        )}
      </div>

      <div className="people-layout">
        <div className="card pad">
          <div className="small muted" style={{ fontWeight: 600, margin: '0 0 6px 12px' }}>Job applied for</div>
          <div className="role-list">
            <button className={role === null ? 'on' : ''} onClick={() => update({ role: null })}>
              All roles <span className="n">{total}</span>
            </button>
            {allRoles.map((r) => (
              <button key={r.role || '(none)'} className={role === r.role ? 'on' : ''} onClick={() => update({ role: r.role })}>
                <span>{r.role || 'No role given'}</span>
                <span className="n">
                  {r.total}
                  {r.not_sent > 0 && r.not_sent !== r.total ? ` · ${r.not_sent} new` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="stack">
          <div className="card pad stack" style={{ gap: 12 }}>
            <h2>{role === null ? 'All roles' : role || 'No role given'}</h2>
            <PeopleFilters q={q} setQ={setQ} show={show} setShow={(v) => update({ show: v })} />
          </div>
          <PeopleTable
            list={list}
            emptyTitle={total ? 'Nobody here' : 'No candidates yet'}
            emptyText={total ? 'Try another role or filter.' : canInvite ? 'Upload the Excel sheet of matched candidates to start.' : ''}
            onSend={setSending}
          />
        </div>
      </div>

      {sending && <SendInterview people={sending} role={role} onClose={() => setSending(null)} onDone={reload} />}
      {adding && (
        <AddPerson
          role={role}
          onClose={() => setAdding(false)}
          onAdded={(person) => {
            // Show the person who was just added, whatever list was open before.
            setQ('');
            const next = new URLSearchParams();
            next.set('role', person.applied_role || '');
            setParams(next, { replace: true });
            reload();
          }}
          onSend={(person) => {
            setAdding(false);
            setSending([person]);
          }}
        />
      )}
    </div>
  );
}

/**
 * Choose the role's questions and how to send, then send to everyone selected. On a role's page the
 * questions are fixed (fixedSet) and only the way to send is chosen.
 */
export function SendInterview({ people, role, fixedSet, onClose, onDone }) {
  const sets = useLoad(() => (fixedSet ? Promise.resolve({ sets: [fixedSet] }) : api('/admin/question-sets')));
  const [setId, setSetId] = useState(fixedSet ? String(fixedSet.id) : '');
  const [byEmail, setByEmail] = useState(true);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [run, busy] = useAction();
  const roleOfPeople = role || people[0]?.applied_role || '';

  // One choice per question set: the live version, or the draft when it has never been sent.
  const choices = useMemo(() => {
    const fam = new Map();
    for (const s of sets.data?.sets || []) {
      if (s.status === 'archived') continue;
      const cur = fam.get(s.family_id);
      if (!cur || (s.status === 'published' && cur.status !== 'published')) fam.set(s.family_id, s);
    }
    const norm = (x) => String(x || '').trim().toLowerCase();
    return [...fam.values()].sort((a, b) => (norm(b.job_role) === norm(roleOfPeople)) - (norm(a.job_role) === norm(roleOfPeople)) || a.title.localeCompare(b.title));
  }, [sets.data, roleOfPeople]);
  useEffect(() => {
    if (!setId && choices[0]) setSetId(String(choices[0].id));
  }, [choices, setId]);

  const noEmail = people.filter((p) => !p.email).length;
  const send = (ids = people.map((p) => p.id), retake = false) =>
    run(async () => {
      setError('');
      try {
        const r = await api('/admin/candidates/people/invite', { method: 'POST', body: { candidate_ids: ids, question_set_id: Number(setId), send_email: byEmail, retake } });
        // A retake adds to what was sent the first time.
        setResult((prev) => (retake && prev ? { ...r, sent: [...prev.sent, ...r.sent], skipped: [...prev.skipped.filter((x) => !ids.includes(x.candidate_id)), ...r.skipped] } : r));
        onDone();
      } catch (err) {
        setError(err.body?.problems?.length ? `${err.message} ${err.body.problems.join(' ')}` : err.message);
      }
    });

  if (result) {
    const links = result.sent.filter((x) => x.link);
    const didIt = result.skipped.filter((x) => x.already === 'done');
    return (
      <Modal title={result.sent.length ? 'Sent!' : 'Nothing was sent'} onClose={onClose} wide footer={<button className="btn primary" onClick={onClose}>Done</button>}>
        {result.sent.length > 0 && (
          <Notice tone="ok">
            <b>
              {result.sent.length} candidate{result.sent.length > 1 ? 's' : ''}
            </b>{' '}
            {result.send_email ? 'will get the interview link by email in the next few minutes.' : 'got an interview link. Copy the links below and send them on WhatsApp or SMS.'}
          </Notice>
        )}
        {links.length > 0 && (
          <div className="stack tight">
            <div className="row between">
              <b className="small">Interview links</b>
              <button className="btn sm" onClick={() => copyText(links.map((l) => `${l.name}: ${l.link}`).join('\n'))}>
                <Copy size={13} /> Copy all
              </button>
            </div>
            <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--line-2)', borderRadius: 8 }}>
              <table className="table">
                <tbody>
                  {links.map((l) => (
                    <tr key={l.interview_id}>
                      <td className="name">{l.name}</td>
                      <td className="mono small" style={{ wordBreak: 'break-all' }}>{l.link}</td>
                      <td>
                        <button className="btn ghost sm" onClick={() => copyText(l.link)} aria-label={`Copy ${l.name}'s link`}>
                          <Copy size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {result.skipped.length > 0 && (
          <div className="stack tight">
            <b className="small">Not sent ({result.skipped.length})</b>
            <ul className="problems small">
              {result.skipped.map((x) => (
                <li key={x.candidate_id}>
                  {x.name || `#${x.candidate_id}`}: {x.reason}
                </li>
              ))}
            </ul>
            {didIt.length > 0 && (
              <div className="row" style={{ marginTop: 6 }}>
                <span className="small muted">
                  {didIt.length === 1 ? `${didIt[0].name} already did` : `${didIt.length} people already did`} these questions. Their earlier answers stay saved.
                </span>
                <button className="btn sm" disabled={busy} onClick={() => send(didIt.map((x) => x.candidate_id), true)}>
                  <Send size={13} /> Send again (second attempt)
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title={`Send the AI interview to ${people.length === 1 ? people[0].name : `${people.length} candidates`}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !setId || !choices.length} onClick={() => send()}>
            <Send size={15} /> {busy ? 'Sending…' : byEmail ? `Email ${people.length === 1 ? 'the link' : `${people.length} links`}` : 'Create the links'}
          </button>
        </>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      {sets.loading && !sets.data ? (
        <Loading />
      ) : !choices.length ? (
        <Notice tone="warn">
          No role has questions yet. <Link to={`${B}/roles`}>Add the role{roleOfPeople ? ` ${roleOfPeople}` : ''} and its questions</Link> first.
        </Notice>
      ) : (
        <>
          {fixedSet ? (
            <p>
              They will answer the <b>{fixedSet.job_role || fixedSet.title}</b> questions ({fixedSet.questions?.length ?? fixedSet.question_count} question
              {(fixedSet.questions?.length ?? fixedSet.question_count) === 1 ? '' : 's'}).
            </p>
          ) : (
          <Field label="Which role's interview?">
            <select className="input" value={setId} onChange={(e) => setSetId(e.target.value)}>
              {choices.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                  {s.job_role && s.job_role !== s.title ? ` (${s.job_role})` : ''} · {s.question_count} question{s.question_count === 1 ? '' : 's'}
                </option>
              ))}
            </select>
          </Field>
          )}
          <div className="stack tight">
            <span className="small" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>How should they get it?</span>
            <div className="choice-cards">
              <button type="button" className={`choice-card ${byEmail ? 'on' : ''}`} onClick={() => setByEmail(true)}>
                <b><Mail size={16} /> Email</b>
                <span>We email each candidate their own link</span>
              </button>
              <button type="button" className={`choice-card ${!byEmail ? 'on' : ''}`} onClick={() => setByEmail(false)}>
                <b><Copy size={16} /> I'll send it myself</b>
                <span>Get the links to send on WhatsApp or SMS</span>
              </button>
            </div>
          </div>
          {byEmail && noEmail > 0 && (
            <Notice tone="warn">
              {noEmail} of them {noEmail === 1 ? 'has' : 'have'} no email address and will be skipped. Use “I'll send it myself” for them.
            </Notice>
          )}
          <p className="help">Each candidate gets a personal link that works for 7 days. Anyone who already has these questions is skipped.</p>
        </>
      )}
    </Modal>
  );
}

export function AddPerson({ role, onClose, onAdded, onSend }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', applied_role: role || '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { created, person }
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await api('/admin/candidates/people', { method: 'POST', body: form });
      setDone(r);
      onAdded(r.person);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const p = done.person;
    const hasInterview = p.interview_id && !['cancelled', 'expired', 'withdrawn'].includes(p.interview_status);
    return (
      <Modal
        title={done.created ? `${p.name} was added` : `${p.name} is already in the list`}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>Close</button>
            <button className="btn primary" onClick={() => onSend(p)}>
              <Send size={15} /> {hasInterview ? 'Send an interview' : 'Send the AI interview now'}
            </button>
          </>
        }
      >
        {done.created ? (
          <Notice tone="ok">
            Added under <b>{p.applied_role || 'No role given'}</b>. They are shown in the list now.
          </Notice>
        ) : (
          <Notice tone="info">
            Someone with the email <b>{p.email}</b> was already in the list, so nobody new was added. They are shown under <b>{p.applied_role || 'No role given'}</b>.
            {hasInterview && (
              <>
                {' '}
                They already have an interview ({p.set_title}). To give them the same questions again, send them and choose “Send again”.
              </>
            )}
          </Notice>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title="Add one person"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" form="add-person" disabled={busy}>Add to the list</button>
        </>
      }
    >
      <form id="add-person" className="stack" onSubmit={submit}>
        {error && <Notice tone="error">{error}</Notice>}
        <Field label="Name">
          <input className="input" value={form.name} onChange={set('name')} required autoFocus />
        </Field>
        <div className="grid2">
          <Field label="Email">
            <input className="input" type="email" value={form.email} onChange={set('email')} required />
          </Field>
          <Field label="Mobile" hint="optional">
            <input className="input" value={form.phone} onChange={set('phone')} placeholder="98765 43210" />
          </Field>
        </div>
        <Field label="Job applied for">
          <input className="input" value={form.applied_role} onChange={set('applied_role')} placeholder="e.g. IT Coordinator" />
        </Field>
      </form>
    </Modal>
  );
}
