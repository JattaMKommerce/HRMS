import { Link, useNavigate } from 'react-router-dom';
import { Briefcase, CheckCircle2, ChevronRight, FileSpreadsheet, Inbox, Send } from 'lucide-react';
import { rolesFrom } from './Roles';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, fmtScore } from '../../lib/format';
import { Badge, Empty, Loading, Notice, RoutingBadge, StepCard, useLoad } from '../../components/ui';

const B = '/app/ai-interviews';

/** Home: the four steps, in the order the hiring team works, and the interviews waiting to be checked. */
export default function Dashboard() {
  const nav = useNavigate();
  const { can } = useAuth();
  const { data, error, loading } = useLoad(() => Promise.all([api('/admin/dashboard'), api('/admin/question-sets'), api('/admin/candidates/people/roles')]));
  if (loading && !data) return <Loading />;
  if (error) return <Notice tone="error">{error.message}</Notice>;
  const [dash, sets, roles] = data;
  const s = dash.by_status;
  const count = (keys) => keys.reduce((n, k) => n + (s[k] || 0), 0);
  const people = roles.roles.reduce((n, r) => n + r.total, 0);
  const notSent = roles.roles.reduce((n, r) => n + r.not_sent, 0);
  const activeRoles = rolesFrom(sets.sets).filter((r) => r.main.status !== 'archived');
  const sent = Object.values(s).reduce((a, b) => a + b, 0);
  const completed = count(['submitted', 'review_required', 'reviewed', 'closed']);
  const toCheck = count(['submitted', 'review_required']) + (s.needs_support || 0);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>AI Interviews</h1>
          <p>Add the role you are hiring for, upload the candidates, choose the ones for that role and send them the interview link. Results come here.</p>
        </div>
      </div>

      <div className="steps4">
        <StepCard
          n={1}
          title="Add the role"
          done={activeRoles.length > 0}
          status={activeRoles.length ? `${activeRoles.length} role${activeRoles.length > 1 ? 's' : ''}: ${activeRoles.slice(0, 2).map((r) => r.main.job_role || r.main.title).join(', ')}${activeRoles.length > 2 ? '…' : ''}` : 'Not done yet'}
          actions={
            <Link className={`btn ${activeRoles.length ? '' : 'primary'}`} to={`${B}/roles`}>
              <Briefcase size={15} /> {activeRoles.length ? 'Roles' : 'Add a role'}
            </Link>
          }
        >
          The job you are hiring for, and its questions with the expected answers.
        </StepCard>
        <StepCard
          n={2}
          title="Upload the candidates"
          done={people > 0}
          status={people ? `${people} candidate${people > 1 ? 's' : ''} in the list` : 'Not done yet'}
          actions={
            can('invite') && (
              <Link className={`btn ${activeRoles.length && !people ? 'primary' : ''}`} to={`${B}/candidates/import`}>
                <FileSpreadsheet size={15} /> Upload Excel
              </Link>
            )
          }
        >
          The Excel sheet of matched candidates from Apna.
        </StepCard>
        <StepCard
          n={3}
          title="Choose candidates and send"
          done={sent > 0 && notSent === 0}
          status={notSent ? `${notSent} not sent yet` : sent ? 'Everyone has a link' : 'Nobody yet'}
          actions={
            can('invite') && (
              <Link className={`btn ${activeRoles.length && people && notSent ? 'primary' : ''}`} to={`${B}/roles`}>
                <Send size={15} /> Choose by role
              </Link>
            )
          }
        >
          Open a role, tick the candidates for it, and email them the link.
        </StepCard>
        <StepCard
          n={4}
          title="Completed interviews"
          done={completed > 0 && toCheck === 0}
          status={completed ? `${completed} completed${toCheck ? ` · ${toCheck} to check` : ''}` : 'None yet'}
          actions={
            <Link className={`btn ${toCheck ? 'primary' : ''}`} to={`${B}/completed`}>
              <CheckCircle2 size={15} /> See results
            </Link>
          }
        >
          Answers, recordings and scores come here.
        </StepCard>
      </div>

      {(s.needs_support || 0) > 0 && (
        <Notice tone="warn">
          {s.needs_support} candidate{s.needs_support > 1 ? 's need' : ' needs'} help (their interview stopped, or the AI could not rate it). <Link to={`${B}/completed`}>See who</Link>
        </Notice>
      )}
      {dash.email_failed > 0 && (
        <Notice tone="warn">
          {dash.email_failed} invite email{dash.email_failed > 1 ? 's' : ''} could not be sent. <Link to={`${B}/candidates?show=sent`}>Open the list</Link> and copy their link or send it on WhatsApp.
        </Notice>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Just completed · ready for you to check</h2>
          <Link className="small" to={`${B}/completed`}>All completed interviews</Link>
        </div>
        {dash.review_queue.length === 0 ? (
          <Empty icon={Inbox} title="Nothing to check right now">
            When a candidate finishes the interview, they show up here.
          </Empty>
        ) : (
          <div>
            {dash.review_queue.slice(0, 8).map((r) => (
              <div key={r.id} className="queue-row" onClick={() => nav(`${B}/interviews/${r.id}`)}>
                <div className="who">
                  <b>{r.name}</b>
                  <span>
                    {r.set_title} · finished {fmtDateTime(r.submitted_at)}
                  </span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  {['pending', 'running', 'retrying'].includes(r.ai_status) ? (
                    <span className="small muted">AI is checking…</span>
                  ) : r.ai_score != null ? (
                    <span className="score-pill">
                      {fmtScore(r.validated_score ?? r.ai_score)} <small>/ 100</small>
                    </span>
                  ) : null}
                  <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    {r.ended_reason === 'left_tab' && <Badge tone="amber">Left the page</Badge>}
                    <RoutingBadge routing={r.routing} />
                  </div>
                </div>
                <button className="btn primary sm">
                  Check <ChevronRight size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
