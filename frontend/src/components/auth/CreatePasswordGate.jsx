import React, { useContext, useState } from 'react';
import { KeyRound, Eye, EyeOff, Loader2, LogOut } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import './CreatePasswordGate.css';

/**
 * Shown over the whole app while the person is still on the temporary password HR emailed them.
 * The server refuses everything else until they set their own, so this cannot be skipped.
 */
export default function CreatePasswordGate() {
  const { user, setOwnPassword, hasSignInPassword, logout } = useContext(AuthContext);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!user || !user.must_change_password) return null;

  const needCurrent = !hasSignInPassword();
  const rules = [
    { ok: next.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Za-z]/.test(next) && /\d/.test(next), label: 'A letter and a number' },
    { ok: next.length > 0 && next === confirm, label: 'Both entries match' }
  ];
  const ready = rules.every(r => r.ok) && (!needCurrent || current.length > 0);

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    const r = await setOwnPassword(next, needCurrent ? current : undefined);
    setBusy(false);
    if (!r.success) setError(r.message);
  };

  const type = show ? 'text' : 'password';

  return (
    <div className="cpg-overlay" role="dialog" aria-modal="true" aria-labelledby="cpg-title">
      <form className="cpg-card" onSubmit={submit}>
        <div className="cpg-icon"><KeyRound size={22} /></div>
        <h2 id="cpg-title">Create your password</h2>
        <p className="cpg-lead">
          Hi {user.first_name || 'there'}, you signed in with the temporary password from your welcome email.
          Choose your own password to continue.
        </p>

        {error && <div className="cpg-error">{error}</div>}

        {/* Tells the browser which login this password is for, so it replaces the saved temporary one. */}
        <input type="email" name="username" value={user.email || ''} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" className="cpg-username" />

        {needCurrent && (
          <label className="cpg-field">
            <span>Temporary password (from the email)</span>
            <input type={type} value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password" />
          </label>
        )}
        <label className="cpg-field">
          <span>New password</span>
          <div className="cpg-input">
            <input type={type} value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" autoFocus />
            <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>
        <label className="cpg-field">
          <span>Type it again</span>
          <input type={type} value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" />
        </label>

        <ul className="cpg-rules">
          {rules.map(r => <li key={r.label} className={r.ok ? 'ok' : ''}>{r.ok ? '✓' : '•'} {r.label}</li>)}
        </ul>

        <button type="submit" className="cpg-submit" disabled={!ready || busy}>
          {busy ? <Loader2 size={16} className="cpg-spin" /> : null} Save and continue
        </button>
        <button type="button" className="cpg-signout" onClick={logout}>
          <LogOut size={14} /> Sign out
        </button>
      </form>
    </div>
  );
}
