import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { formatDateTime } from '../../utils/dateTime';
import './TeamActivity.css';

const ROLE_NAMES = { ORG_ADMIN: 'Admin', HR_ADMIN: 'HR admin', PAYROLL_MANAGER: 'Payroll', FINANCE: 'Finance', MANAGER: 'Manager', EMPLOYEE: 'Employee' };
const roleText = (l) => (l.developer ? 'Developer access' : l.roles.map(r => ROLE_NAMES[r] || r).join(', ') || 'No role');

/** Developer only: every login in every company, with its password on request. */
export default function Logins() {
  const [logins, setLogins] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState({});
  const [copied, setCopied] = useState(null);

  const load = useCallback(() => api.get('/logins')
    .then(r => { setLogins(r.data.data); setShown({}); setError(''); })
    .catch(e => setError(e.response?.data?.message || 'Could not load the logins. Please try again.')), []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (id) => {
    if (shown[id]) return setShown(s => ({ ...s, [id]: null }));
    try {
      const r = await api.get(`/logins/${id}/password`);
      setShown(s => ({ ...s, [id]: r.data.data.password }));
      setError('');
    } catch (e) {
      setError(e.response?.data?.message || 'Could not show this password. Please try again.');
    }
  };
  const copy = async (id) => {
    try {
      await navigator.clipboard.writeText(shown[id]);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError('Could not copy. Please select the password and copy it.');
    }
  };

  const q = search.trim().toLowerCase();
  const rows = (logins || []).filter(l => !q || `${l.name} ${l.email} ${l.company || ''}`.toLowerCase().includes(q));

  return (
    <div className="ta">
      <div className="ta-head">
        <div><h1>Logins &amp; Passwords</h1><p>Every login in every company. Only developer logins can see this page, and each password you view is recorded.</p></div>
        <button type="button" className="ta-btn" onClick={load}><RefreshCw size={15} /> Refresh</button>
      </div>
      {error && <div className="ta-error" role="alert">{error}</div>}
      <section className="ta-card">
        <div className="ta-filters">
          <h2>Logins ({rows.length})</h2>
          <label>Search <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, email or company" /></label>
        </div>
        {!logins && !error && <p className="ta-muted">Loading…</p>}
        {logins && !rows.length && <p className="ta-muted">No logins found.</p>}
        {rows.length > 0 && (
          <div className="ta-scroll">
            <table>
              <thead><tr><th>Who</th><th>Company</th><th>Access</th><th>Last sign-in</th><th>Password</th></tr></thead>
              <tbody>{rows.map(l => (
                <tr key={l.id}>
                  <td><b>{l.name || l.email}</b><small>{l.email}</small></td>
                  <td>{l.company || 'None'}</td>
                  <td>{roleText(l)}{l.status !== 'active' && <small>Switched off</small>}</td>
                  <td className="ta-when">{l.last_sign_in ? formatDateTime(l.last_sign_in) : 'Never'}</td>
                  <td>
                    {l.can_view ? (
                      <div className="ta-pass">
                        {shown[l.id] && <code>{shown[l.id]}</code>}
                        <button type="button" className="ta-btn" onClick={() => toggle(l.id)} aria-label={`${shown[l.id] ? 'Hide' : 'Show'} password for ${l.email}`}>
                          {shown[l.id] ? <EyeOff size={15} /> : <Eye size={15} />} {shown[l.id] ? 'Hide' : 'Show'}
                        </button>
                        {shown[l.id] && <button type="button" className="ta-btn" onClick={() => copy(l.id)} aria-label={`Copy password for ${l.email}`}><Copy size={15} /> {copied === l.id ? 'Copied' : 'Copy'}</button>}
                      </div>
                    ) : <span className="ta-muted">{l.developer ? 'Private' : 'Not saved'}</span>}
                    {!l.developer && <small>{l.is_temporary ? 'Temporary, not changed yet' : l.password_changed_at ? `Set by them on ${formatDateTime(l.password_changed_at)}` : ''}</small>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
