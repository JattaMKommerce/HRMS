import { useNavigate } from 'react-router-dom';
import { ChevronRight, ClipboardList, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { Badge, Empty, Loading, Notice, useAction, useLoad } from '../../components/ui';

const B = '/app/ai-interviews';
export const SET_STATE = {
  draft: { label: 'Ready to send', tone: 'blue' },
  published: { label: 'Sent to candidates', tone: 'green' },
  archived: { label: 'Not used any more', tone: 'grey' },
};

export default function QuestionSets() {
  const nav = useNavigate();
  const { can } = useAuth();
  const { data, error, loading } = useLoad(() => api('/admin/question-sets'));
  const [run, busy] = useAction();

  const create = () =>
    run(async () => {
      const r = await api('/admin/question-sets', { method: 'POST', body: { title: 'New question set', questions: [] } });
      nav(`${B}/question-sets/${r.set.id}`);
    });

  // One card per set: its live version (or the newest), plus a note when a draft of changes exists.
  const families = new Map();
  for (const s of data?.sets || []) {
    const f = families.get(s.family_id) || [];
    f.push(s);
    families.set(s.family_id, f);
  }
  const list = [...families.values()].map((versions) => {
    const main = versions.find((v) => v.status === 'published') || versions.find((v) => v.status === 'draft') || versions[0];
    const draft = main.status !== 'draft' && versions.find((v) => v.status === 'draft');
    return { main, draft, interviews: versions.reduce((n, v) => n + v.interview_count, 0) };
  });
  list.sort((a, b) => ['published', 'draft', 'archived'].indexOf(a.main.status) - ['published', 'draft', 'archived'].indexOf(b.main.status));

  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      <div className="page-head">
        <div>
          <h1>Questions</h1>
          <p>Make one set of questions for each job role: type each question and the answer you expect. Then send it to candidates from the Candidates page.</p>
        </div>
        {can('manage_sets') && (
          <button className="btn primary" onClick={create} disabled={busy}>
            <Plus size={15} /> New question set
          </button>
        )}
      </div>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <Notice tone="error">{error.message}</Notice>
      ) : !list.length ? (
        <div className="card">
          <Empty icon={ClipboardList} title="No questions yet">
            {can('manage_sets') ? 'Click “New question set” to write the questions for a job.' : 'An admin needs to write them first.'}
          </Empty>
        </div>
      ) : (
        <div className="stack tight" style={{ gap: 10 }}>
          {list.map(({ main, draft, interviews }) => (
            <div key={main.family_id} className="card pad row click" style={{ cursor: 'pointer' }} onClick={() => nav(`${B}/question-sets/${main.id}`)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 8 }}>
                  <b style={{ fontSize: 16 }}>{main.title}</b>
                  <Badge tone={SET_STATE[main.status].tone}>{SET_STATE[main.status].label}</Badge>
                  {draft && (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        nav(`${B}/question-sets/${draft.id}`);
                      }}
                    >
                      <Badge tone="amber">Changed version waiting</Badge>
                    </span>
                  )}
                </div>
                <div className="small muted" style={{ marginTop: 4 }}>
                  {[main.job_role, main.job_title && `Opening: ${main.job_title}`, `${main.question_count} question${main.question_count === 1 ? '' : 's'}`, `${interviews} candidate${interviews === 1 ? '' : 's'}`, `updated ${fmtDate(main.updated_at || main.published_at)}`]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <ChevronRight size={18} color="var(--ink-3)" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
