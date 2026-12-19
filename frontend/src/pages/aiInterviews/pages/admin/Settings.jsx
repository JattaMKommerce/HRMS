import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Badge, Loading, useAction, useLoad } from '../../components/ui';

export default function Settings() {
  const { can } = useAuth();
  const { data, loading } = useLoad(() => api('/admin/settings'));
  const [testTo, setTestTo] = useState('');
  const [run, busy] = useAction();


  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>How AI interviews are set up. Email, AI and server settings are shared with the rest of the HRMS (the server's environment); the company name comes from your organisation.</p>
        </div>
      </div>

      {loading || !data ? (
        <Loading />
      ) : (
        <div className="card">
          <div className="card-head"><h2>System</h2></div>
          <div className="card-body">
            <table className="table">
              <tbody>
                <tr><td className="muted">Company</td><td>{data.company}</td></tr>
                <tr><td className="muted">Candidate links point to</td><td className="mono">{data.app_url}</td></tr>
                <tr>
                  <td className="muted">Invite email</td>
                  <td>{data.email_connected ? (
                      <Badge tone="green">Working · {data.email_from}</Badge>
                    ) : data.email_configured ? (
                      <Badge tone="red">Set up but not working{data.email_error ? `: ${data.email_error}` : ''}</Badge>
                    ) : (
                      <Badge tone="amber">Not set up: copy links or use WhatsApp</Badge>
                    )}</td>
                </tr>
                <tr><td className="muted">Email code check for candidates</td><td>{data.otp_required ? 'On' : 'Off (needs email)'}</td></tr>
                <tr>
                  <td className="muted">AI answer rating</td>
                  <td>{data.ai_provider ? `${data.ai_provider.name} · ${data.ai_provider.model || ''} · ${data.ai_provider.passes} pass${data.ai_provider.passes > 1 ? 'es' : ''} per answer` : <Badge tone="amber">Off: HR rates spoken answers</Badge>}</td>
                </tr>
                <tr><td className="muted">Recordings kept for</td><td>{data.media_retention_days} days after the decision</td></tr>
                <tr><td className="muted">Days to complete an interview</td><td>{data.invite_expiry_days}</td></tr>
                <tr><td className="muted">Candidate notice version</td><td>{data.consent_version}</td></tr>
                <tr><td className="muted">Contact shown to candidates</td><td>{data.hr_contact || <span className="muted">not set (AIB_HR_CONTACT_EMAIL or CAREERS_NOTIFY_EMAIL)</span>}</td></tr>
              </tbody>
            </table>
            {can('manage_settings') && data.email_configured && (
              <div className="row" style={{ marginTop: 12 }}>
                <input className="input" style={{ maxWidth: 280 }} placeholder="Your email (leave empty)" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                <button className="btn" disabled={busy} onClick={() => run(() => api('/admin/settings/test-email', { method: 'POST', body: { to: testTo || undefined } }), 'Test email sent')}>
                  Send a test email
                </button>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
