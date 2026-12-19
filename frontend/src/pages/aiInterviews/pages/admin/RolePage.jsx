import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, UserPlus } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Badge, Loading, Notice, useLoad } from '../../components/ui';
import QuestionSetEditor from './QuestionSetEditor';
import { AddPerson, PeopleFilters, PeopleTable, SendInterview } from './Candidates';
import { roleState } from './Roles';

const B = '/app/ai-interviews';

/** One role: step 1 its questions, step 2 choose candidates for it and send them the link. */
export default function RolePage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const [set, setSet] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setSet(null);
    api(`/admin/question-sets/${id}`)
      .then((r) => setSet(r.set))
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!set) return <Loading />;

  const ready = set.questions.length > 0 && !set.problems.length;
  const step = params.get('step') || (ready ? 'candidates' : 'questions');
  const go = (s) => setParams({ step: s }, { replace: true });
  const role = set.job_role || set.title;
  const st = roleState(set, set.versions.length > 1 ? 1 : set.interview_count);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Link to={`${B}/roles`} className="small">
        <ArrowLeft size={14} style={{ verticalAlign: -2 }} /> Roles
      </Link>
      <div className="row">
        <h1>{role}</h1>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>

      <div className="role-steps">
        <button className={step === 'questions' ? 'on' : ''} onClick={() => go('questions')}>
          <span className={`dot ${ready ? 'ok' : ''}`}>{ready ? '✓' : 1}</span>
          <span>
            <b>Questions</b>
            <small>{set.questions.length ? `${set.questions.length} question${set.questions.length === 1 ? '' : 's'}${ready ? '' : ' · not finished'}` : 'Write them first'}</small>
          </span>
        </button>
        <span className="line" />
        <button className={step === 'candidates' ? 'on' : ''} onClick={() => go('candidates')}>
          <span className="dot">2</span>
          <span>
            <b>Choose candidates and send</b>
            <small>Tick the people, then send the link</small>
          </span>
        </button>
      </div>

      {step === 'questions' ? (
        <QuestionSetEditor id={set.id} embedded onSetChange={setSet} onNext={(s) => { setSet(s); go('candidates'); }} />
      ) : (
        <RoleCandidates set={set} role={role} ready={ready} onFix={() => go('questions')} />
      )}
    </div>
  );
}

function RoleCandidates({ set, role, ready, onFix }) {
  const { can } = useAuth();
  const [scope, setScope] = useState('role'); // role | all
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('');
  const [sending, setSending] = useState(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 350);
    return () => clearTimeout(t);
  }, [q]);
  const query = new URLSearchParams({ role: scope === 'role' ? role : '*', ...(show ? { show } : {}), ...(search ? { q: search } : {}) }).toString();
  const list = useLoad(() => api(`/admin/candidates/people?${query}`), [query]);
  const counts = useLoad(() => api(`/admin/candidates/people?${new URLSearchParams({ role, page_size: 10 })}`), [role]);

  if (!ready) {
    return (
      <div className="next-step warn">
        <div className="ns-text">
          <b>Finish the questions first</b>
          <span>{set.questions.length ? 'Some questions are not complete yet.' : `There are no questions for ${role} yet.`}</span>
        </div>
        <button className="btn primary" onClick={onFix}>
          <Pencil size={15} /> Write the questions
        </button>
      </div>
    );
  }
  if (set.status === 'archived') {
    return <Notice tone="info">You stopped hiring for this role, so it cannot be sent to new candidates. Open the questions and click “Change questions” to use it again.</Notice>;
  }

  const forRole = counts.data?.total ?? 0;
  return (
    <div className="stack">
      <div className="card pad stack" style={{ gap: 12 }}>
        <div className="row between">
          <div className="pills">
            <button className={scope === 'role' ? 'on' : ''} onClick={() => setScope('role')}>
              Applied for {role} <span className="n">{forRole}</span>
            </button>
            <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
              All candidates
            </button>
          </div>
          {can('invite') && (
            <div className="row">
              <Link className="btn sm" to={`${B}/candidates/import`}>
                Upload Excel sheet
              </Link>
              <button className="btn sm" onClick={() => setAdding(true)}>
                <UserPlus size={14} /> Add one person
              </button>
            </div>
          )}
        </div>
        <PeopleFilters q={q} setQ={setQ} show={show} setShow={setShow} />
      </div>
      <PeopleTable
        list={list}
        emptyTitle={scope === 'role' && !search && !show ? `No candidates have applied for ${role} yet` : 'Nobody here'}
        emptyText={scope === 'role' && !search && !show ? 'Upload the Excel sheet, add a person, or look in “All candidates”.' : 'Try another filter.'}
        onSend={setSending}
      />
      {sending && (
        <SendInterview
          people={sending}
          role={role}
          fixedSet={set}
          onClose={() => setSending(null)}
          onDone={() => {
            list.reload();
            counts.reload();
          }}
        />
      )}
      {adding && (
        <AddPerson
          role={role}
          onClose={() => setAdding(false)}
          onAdded={() => {
            list.reload();
            counts.reload();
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
