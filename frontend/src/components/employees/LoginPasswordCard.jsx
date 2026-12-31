import { formatDateTime } from '../../utils/dateTime';
import React, { useContext, useState } from 'react';
import { KeyRound, Eye, EyeOff, Copy, Check, Loader2 } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { getLoginPassword } from '../../services/employeeApi';

const HR_ROLES = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'];
const when = (d) => formatDateTime(d);

/**
 * HR's view of an employee's sign-in password. Fetched only when HR clicks "Show", and every view
 * is written to the activity log on the server. Give it a new `key` after issuing a new password
 * so the old value is not left on screen.
 */
export default function LoginPasswordCard({ employeeId }) {
  const { user } = useContext(AuthContext);
  const [info, setInfo] = useState(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  if (!user || !user.roles?.some(r => HR_ROLES.includes(r))) return null;

  const reveal = async () => {
    if (visible) { setVisible(false); return; }
    setBusy(true);
    setError('');
    try {
      const r = await getLoginPassword(employeeId);
      setInfo(r.data);
      setVisible(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the password.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };

  let status = 'Click Show to see the current sign-in password. Each view is logged.';
  if (info && !info.has_account) status = 'This employee has no sign-in account yet. Use "Send Onboarding Email Again" to create one.';
  else if (info && !info.password) status = 'Not stored for this account (set before this feature). Send the onboarding email again to issue a new password.';
  else if (info && info.is_temporary) status = `Temporary password${info.set_at ? ` issued ${when(info.set_at)}` : ''}. The employee must create their own at next sign-in.`;
  else if (info) status = `Set by the employee${info.changed_by_employee_at ? ` on ${when(info.changed_by_employee_at)}` : ''}.`;

  return (
    <div className="card" style={{ padding: '16px 20px', marginBottom: 24, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
      <div style={{ width: 38, height: 38, borderRadius: 10, background: 'var(--bg-fef3c7)', color: 'var(--ink-b45309)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <KeyRound size={18} />
      </div>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink-0f172a)' }}>Sign-in password</div>
        <div style={{ fontSize: 12.5, color: error ? 'var(--ink-b91c1c)' : 'var(--ink-64748b)', marginTop: 2 }}>{error || status}</div>
      </div>
      {visible && info?.password && (
        <code style={{ fontSize: 15, fontWeight: 700, padding: '6px 10px', borderRadius: 8, background: 'var(--bg-f8fafc)', border: '1px solid var(--line-e2e8f0)', letterSpacing: 0.5 }}>
          {info.password}
        </code>
      )}
      {visible && info?.password && (
        <button type="button" className="btn btn-secondary" onClick={copy} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {copied ? <Check size={14} color="#16a34a" /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
        </button>
      )}
      <button type="button" className="btn btn-secondary" onClick={reveal} disabled={busy} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {busy ? <Loader2 size={14} /> : visible ? <EyeOff size={14} /> : <Eye size={14} />} {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
