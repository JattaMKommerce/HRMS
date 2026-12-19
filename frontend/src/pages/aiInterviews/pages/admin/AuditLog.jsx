import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { Loading, Notice, useLoad } from '../../components/ui';

export default function AuditLog() {
  const [action, setAction] = useState('');
  const { data, loading, error } = useLoad(() => api(`/admin/audit?limit=300${action ? `&action=${encodeURIComponent(action)}` : ''}`), [action]);
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Audit log</h1>
          <p>Who viewed reports and recordings, changed ratings, made decisions or changed question sets. Entries cannot be edited.</p>
        </div>
        <select className="input" style={{ width: 'auto' }} value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">Everything</option>
          <option value="report.">Report views</option>
          <option value="media.">Recording views and deletions</option>
          <option value="video.">Video reveals</option>
          <option value="rating.">Rating changes</option>
          <option value="decision.">Decisions</option>
          <option value="set.">Question sets</option>
          <option value="candidate">Invites and imports</option>
          <option value="auth.">Sign-ins</option>
          <option value="user.">Team changes</option>
        </select>
      </div>
      <div className="card">
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <div className="card-body"><Notice tone="error">{error.message}</Notice></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Action</th>
                  <th>On</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap small">{fmtDateTime(e.created_at)}</td>
                    <td className="small">{e.user_name || e.actor_type}</td>
                    <td className="mono">{e.action}</td>
                    <td className="small">
                      {e.entity_type === 'interview' ? <Link to={`/app/ai-interviews/interviews/${e.entity_id}`}>Interview {e.entity_id}</Link> : e.entity_type ? `${e.entity_type.replace('_', ' ')} ${e.entity_id ?? ''}` : ''}
                    </td>
                    <td className="mono tiny muted">{e.details ? JSON.stringify(e.details) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
