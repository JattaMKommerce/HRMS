import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { formatDateTime } from '../../utils/dateTime';
import { describeAction } from '../../utils/actorIdentity';
import './TeamActivity.css';

const sentence = (a) => {
  const text = describeAction(a.action);
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${a.entity_name ? `: ${a.entity_name}` : a.entity_id ? ` #${a.entity_id}` : ''}`;
};

/** Developer only: who is online now and everything each login has changed. */
export default function TeamActivity() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [userId, setUserId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [date, setDate] = useState('');
  const [older, setOlder] = useState([]);
  const [more, setMore] = useState(false);

  const fetchPage = useCallback((before) => api.get('/activity-logs/team', { params: {
    ...(userId && { user_id: userId }), ...(companyId && { company_id: companyId }), ...(date && { date }), ...(before && { before })
  } }).then(r => r.data.data), [userId, companyId, date]);

  const load = useCallback(() => fetchPage()
    .then(d => { setData(d); setOlder([]); setMore(d.more); setError(''); })
    .catch(e => setError(e.response?.data?.message || 'Could not load the activity. Please try again.')), [fetchPage]);

  useEffect(() => { load(); }, [load]);

  const actions = [...(data?.actions || []), ...older];
  const loadMore = () => fetchPage(actions.at(-1).id)
    .then(d => { setOlder(o => [...o, ...d.actions]); setMore(d.more); })
    .catch(() => setError('Could not load more. Please try again.'));

  return (
    <div className="ta">
      <div className="ta-head">
        <div><h1>Team Activity</h1><p>What everyone is doing in the HRMS. Only developer logins can see this page.</p></div>
        <button type="button" className="ta-btn" onClick={load}><RefreshCw size={15} /> Refresh</button>
      </div>
      {error && <div className="ta-error" role="alert">{error}</div>}

      <section className="ta-card">
        <h2>Online now ({data?.online.length || 0})</h2>
        {data && !data.online.length && <p className="ta-muted">Nobody is online right now.</p>}
        <ul className="ta-online">
          {data?.online.map(p => <li key={p.session_id}><b>{p.display_name}</b><span>{p.email}</span><span>{p.company}</span><span>On: {p.page_label || 'Dashboard'}</span></li>)}
        </ul>
      </section>

      <section className="ta-card">
        <div className="ta-filters">
          <h2>Actions</h2>
          <label>Company
            <select value={companyId} onChange={e => setCompanyId(e.target.value)}>
              <option value="">All companies</option>
              {data?.companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Person
            <select value={userId} onChange={e => setUserId(e.target.value)}>
              <option value="">Everyone</option>
              {data?.people.map(p => <option key={p.id} value={p.id}>{p.name || p.email} ({p.email})</option>)}
            </select>
          </label>
          <label>Date <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        </div>
        {!data && !error && <p className="ta-muted">Loading…</p>}
        {data && !actions.length && <p className="ta-muted">No actions found.</p>}
        {actions.length > 0 && (
          <div className="ta-scroll">
            <table>
              <thead><tr><th>When</th><th>Who</th><th>Company</th><th>What</th></tr></thead>
              <tbody>{actions.map(a => (
                <tr key={a.id}><td className="ta-when">{formatDateTime(a.created_at)}</td><td><b>{a.actor_name || 'System'}</b><small>{a.email}</small></td><td>{a.company}</td><td>{sentence(a)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {more && <button type="button" className="ta-btn" onClick={loadMore}>Show older</button>}
      </section>
    </div>
  );
}
