import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Download, Search } from 'lucide-react';
import { api, download } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, fmtScore } from '../../lib/format';
import { Badge, DecisionBadge, Empty, Loading, Notice, RoutingBadge, useAction, useLoad } from '../../components/ui';
import { AnsweredBy } from './InterviewReport';

const B = '/app/ai-interviews';
const VIEWS = [
  { key: '', label: 'All completed', status: 'submitted,review_required,reviewed,closed,needs_support' },
  { key: 'to_check', label: 'Ready to check', status: 'submitted,review_required,needs_support' },
  { key: 'checked', label: 'Checked', status: 'reviewed,closed' },
];

/** Every finished interview: answers, recordings and scores are one click away. */
export default function Completed() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [run, busy] = useAction();
  const view = VIEWS.find((v) => v.key === (params.get('view') || '')) || VIEWS[0];
  const sort = params.get('sort') || 'submitted';
  const page = Number(params.get('page')) || 1;
  const query = new URLSearchParams({ status: view.status, sort, ...(params.get('q') ? { q: params.get('q') } : {}), ...(page > 1 ? { page: String(page) } : {}) }).toString();
  const list = useLoad(() => api(`/admin/candidates?${query}`), [query]);

  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') || '') !== q) update({ q, page: '' });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  function update(patch) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  }

  const data = list.data;
  // Only interviews the candidate actually finished (not ones stopped for support before the end).
  const rows = (data?.rows || []).filter((r) => r.submitted_at);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Completed interviews</h1>
          <p>Everyone who finished the AI interview. Open one to watch their video, read the answers, check the AI's rating and decide.</p>
        </div>
        {can('view_reports') && (
          <button className="btn" disabled={busy} onClick={() => run(() => download('/admin/export.csv', 'ai-interviews.csv'))}>
            <Download size={15} /> Download as Excel (CSV)
          </button>
        )}
      </div>

      <div className="card pad stack" style={{ gap: 12 }}>
        <div className="row">
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--ink-3)' }} />
            <input className="input" style={{ paddingLeft: 32 }} placeholder="Search by name, email or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input" style={{ width: 'auto' }} value={sort} onChange={(e) => update({ sort: e.target.value, page: '' })} aria-label="Sort">
            <option value="submitted">Latest first</option>
            <option value="score">Highest score first</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
        <div className="pills">
          {VIEWS.map((v) => (
            <button key={v.key} className={view.key === v.key ? 'on' : ''} onClick={() => update({ view: v.key, page: '' })}>
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        {list.loading && !data ? (
          <Loading />
        ) : list.error ? (
          <div className="card-body"><Notice tone="error">{list.error.message}</Notice></div>
        ) : !rows.length ? (
          <Empty icon={CheckCircle2} title="No completed interviews here yet">
            When a candidate finishes the AI interview, it appears here.
          </Empty>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Questions</th>
                    <th>Answered by</th>
                    <th>Finished</th>
                    <th>Attention</th>
                    <th>Score</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const score = r.validated_score ?? r.ai_score;
                    const checking = ['pending', 'running', 'retrying'].includes(r.ai_status);
                    const toCheck = ['submitted', 'review_required', 'needs_support'].includes(r.status);
                    return (
                      <tr key={r.id} className="click" onClick={() => nav(`${B}/interviews/${r.id}`)}>
                        <td>
                          <div className="name">{r.name}</div>
                          <div className="tiny muted">
                            {r.email}
                            {r.phone ? ` · ${r.phone}` : ''}
                          </div>
                        </td>
                        <td>{r.set_title}</td>
                        <td>
                          <AnsweredBy mode={r.answer_mode} />
                        </td>
                        <td className="nowrap">
                          {fmtDateTime(r.submitted_at)}
                          {r.ended_reason === 'left_tab' && (
                            <div>
                              <Badge tone="amber">Ended: left the page</Badge>
                            </div>
                          )}
                        </td>
                        <td className="nowrap">
                          {r.attention_pct == null ? (
                            <span className="muted">—</span>
                          ) : (
                            <b style={{ color: r.attention_pct >= 80 ? 'var(--green)' : r.attention_pct >= 60 ? 'var(--amber)' : 'var(--red)' }}>{Math.round(r.attention_pct)}%</b>
                          )}
                          {r.people_seen > 0 && (
                            <div>
                              <Badge tone="red">Another person seen</Badge>
                            </div>
                          )}
                          {!r.people_seen && r.face_missing > 0 && (
                            <div>
                              <Badge tone="amber">Face not visible {r.face_missing}×</Badge>
                            </div>
                          )}
                        </td>
                        <td>
                          {checking ? (
                            <span className="small muted">AI is checking…</span>
                          ) : (
                            <div className="row" style={{ gap: 6 }}>
                              <b>{score == null ? '—' : fmtScore(score)}</b>
                              <RoutingBadge routing={r.routing} />
                            </div>
                          )}
                        </td>
                        <td>
                          {r.decision && r.decision !== 'pending' ? (
                            <DecisionBadge decision={r.decision} />
                          ) : toCheck ? (
                            <Badge tone="violet">Ready to check</Badge>
                          ) : (
                            <Badge tone="green">Checked</Badge>
                          )}
                        </td>
                        <td className="right nowrap">
                          <button className={`btn sm ${toCheck ? 'primary' : ''}`} onClick={(e) => { e.stopPropagation(); nav(`${B}/interviews/${r.id}`); }}>
                            {toCheck ? 'Check' : 'Open'} <ChevronRight size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {data.total > data.page_size && (
              <div className="pager">
                {data.total} interviews
                <button className="btn sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>Previous</button>
                <span>Page {page} of {Math.ceil(data.total / data.page_size)}</span>
                <button className="btn sm" disabled={page * data.page_size >= data.total} onClick={() => update({ page: String(page + 1) })}>Next</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
