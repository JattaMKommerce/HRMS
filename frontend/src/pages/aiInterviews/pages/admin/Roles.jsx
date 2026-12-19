import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, ChevronRight, ClipboardList, Plus, Send } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Badge, Empty, Field, Loading, Modal, Notice, useLoad } from '../../components/ui';

const B = '/app/ai-interviews';
const norm = (x) => String(x || '').trim().toLowerCase();
/** Where a role stands, in plain words. */
export function roleState(main, interviews) {
  if (main.status === 'archived') return { label: 'Stopped', tone: 'grey' };
  if (main.status === 'published') return { label: 'Hiring', tone: 'green' };
  return interviews ? { label: 'Changed questions, not sent yet', tone: 'amber' } : { label: 'Ready to send', tone: 'blue' };
}

/** One row per role (a question set family): its live version, or the newest one. */
export function rolesFrom(sets) {
  const fam = new Map();
  for (const s of sets || []) {
    const f = fam.get(s.family_id) || [];
    f.push(s);
    fam.set(s.family_id, f);
  }
  return [...fam.values()].map((versions) => {
    const main = versions.find((v) => v.status === 'draft' && versions.every((x) => x.status !== 'published')) || versions.find((v) => v.status === 'published') || versions[0];
    return { main, versions, interviews: versions.reduce((n, v) => n + v.interview_count, 0) };
  });
}

/** The roles the company is hiring for. Start here: add a role, write its questions, pick candidates, send. */
export default function Roles() {
  const nav = useNavigate();
  const { can } = useAuth();
  const data = useLoad(() => Promise.all([api('/admin/question-sets'), api('/admin/candidates/people/roles')]));
  const [adding, setAdding] = useState(false);
  const [sets, people] = data.data || [{ sets: [] }, { roles: [] }];

  const roles = useMemo(() => {
    const list = rolesFrom(sets.sets);
    list.sort((a, b) => (a.main.status === 'archived') - (b.main.status === 'archived') || a.main.title.localeCompare(b.main.title));
    return list;
  }, [sets]);
  const countFor = (role) => people.roles.filter((r) => norm(r.role) === norm(role)).reduce((acc, r) => ({ total: acc.total + r.total, notSent: acc.notSent + r.not_sent }), { total: 0, notSent: 0 });
  // Roles candidates applied for that have no questions yet.
  const missing = people.roles.filter((r) => r.role && !roles.some((x) => norm(x.main.job_role || x.main.title) === norm(r.role)));

  return (
    <div className="stack" style={{ maxWidth: 1000 }}>
      <div className="page-head">
        <div>
          <h1>Roles</h1>
          <p>Add each role you are hiring for, write its questions, then choose the candidates for it and send them the interview link.</p>
        </div>
        {can('manage_sets') && (
          <button className="btn primary" onClick={() => setAdding(true)}>
            <Plus size={15} /> Add a role
          </button>
        )}
      </div>

      {data.loading && !data.data ? (
        <Loading />
      ) : data.error ? (
        <Notice tone="error">{data.error.message}</Notice>
      ) : (
        <>
          {!roles.length ? (
            <div className="card">
              <Empty icon={Briefcase} title="No roles yet">
                {can('manage_sets') ? 'Click “Add a role” and type the job you are hiring for, for example “Delivery Executive”.' : 'An admin needs to add one first.'}
              </Empty>
            </div>
          ) : (
            <div className="stack tight" style={{ gap: 10 }}>
              {roles.map(({ main, interviews }) => {
                const name = main.job_role || main.title;
                const c = countFor(name);
                const st = roleState(main, interviews);
                return (
                  <div key={main.family_id} className="card pad row" style={{ gap: 16 }}>
                    <div style={{ flex: 1, minWidth: 220, cursor: 'pointer' }} onClick={() => nav(`${B}/roles/${main.id}`)}>
                      <div className="row" style={{ gap: 8 }}>
                        <b style={{ fontSize: 17 }}>{name}</b>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                      <div className="small muted" style={{ marginTop: 4 }}>
                        {main.question_count} question{main.question_count === 1 ? '' : 's'} · {c.total} candidate{c.total === 1 ? '' : 's'} applied
                        {c.notSent > 0 ? ` (${c.notSent} not sent yet)` : ''} · {interviews} interview{interviews === 1 ? '' : 's'} sent
                        {main.job_title ? ` · Opening: ${main.job_title}` : ''}
                      </div>
                    </div>
                    <div className="row">
                      <button className="btn" onClick={() => nav(`${B}/roles/${main.id}?step=questions`)}>
                        <ClipboardList size={15} /> Questions
                      </button>
                      {main.status !== 'archived' && (
                        <button className={`btn ${main.question_count && c.notSent ? 'primary' : ''}`} onClick={() => nav(`${B}/roles/${main.id}?step=candidates`)}>
                          <Send size={15} /> Choose candidates
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {missing.length > 0 && can('manage_sets') && (
            <div className="card pad stack tight">
              <b>Candidates applied for these roles, which have no questions yet:</b>
              <div className="pills">
                {missing.map((r) => (
                  <button key={r.role} onClick={() => setAdding(r.role)}>
                    <Plus size={13} style={{ verticalAlign: -2 }} /> {r.role} <span className="n">{r.total}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {adding !== false && <AddRole initial={typeof adding === 'string' ? adding : ''} suggestions={people.roles.map((r) => r.role).filter(Boolean)} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddRole({ initial, suggestions, onClose }) {
  const nav = useNavigate();
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    // Use the spelling candidates applied with ("office assistant" -> "Office Assistant").
    const role = suggestions.find((x) => norm(x) === norm(name)) || name.trim().replace(/\s+/g, ' ');
    if (!role) return;
    setBusy(true);
    setError('');
    try {
      const r = await api('/admin/question-sets', { method: 'POST', body: { title: role, job_role: role, questions: [] } });
      nav(`${B}/roles/${r.set.id}?step=questions`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Add a role"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" form="add-role" disabled={busy || !name.trim()}>
            Next: write the questions
          </button>
        </>
      }
    >
      <form id="add-role" className="stack" onSubmit={submit}>
        {error && <Notice tone="error">{error}</Notice>}
        <Field label="Which role are you hiring for?" hint="as written in the Excel “Job Applied” column">
          <input className="input" list="aib-add-roles" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Delivery Executive" autoFocus required />
          <datalist id="aib-add-roles">
            {suggestions.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </Field>
        <p className="help">Candidates whose “Job applied” is this role are shown for it. You can also pick anyone else.</p>
      </form>
    </Modal>
  );
}
