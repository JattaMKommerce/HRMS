import { formatDay } from '../../utils/dateTime';
import React, { useState } from 'react';
import { Clock, CheckCircle } from 'lucide-react';
import { confirmProbation, extendProbation } from '../../services/employeeApi';

const fmt = d => formatDay(d);

/** On an employee's profile while they are on probation: when it ends, and Confirm / Extend in one click. */
export default function ProbationCard({ employee, onChanged }) {
  const [months, setMonths] = useState('1');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  if (!employee || employee.status !== 'probation') return msg ? <Note msg={msg} /> : null;

  const end = employee.probation_end_date ? new Date(employee.probation_end_date) : null;
  const daysLeft = end ? Math.ceil((end.setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000) : null;
  const ended = daysLeft !== null && daysLeft <= 0;
  const soon = daysLeft !== null && daysLeft <= 7;

  const run = async (kind) => {
    setBusy(kind); setMsg(null);
    try {
      const res = kind === 'confirm' ? await confirmProbation(employee.id) : await extendProbation(employee.id, Number(months));
      setMsg({ ok: true, text: res.message });
      onChanged?.();
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.message || 'Something went wrong. Please try again.' });
    } finally { setBusy(''); }
  };

  const tone = ended ? { bg: 'var(--bg-fef2f2)', border: 'var(--line-fecaca)', fg: '#b91c1c' } : soon ? { bg: 'var(--bg-fffbeb)', border: 'var(--line-fde68a)', fg: '#b45309' } : { bg: 'var(--bg-eff6ff)', border: 'var(--line-bfdbfe)', fg: '#1d4ed8' };
  return (
    <div className="card" style={{ padding: '16px 20px', marginBottom: '16px', background: tone.bg, border: `1px solid ${tone.border}`,
      display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
      <Clock size={22} color={tone.fg} />
      <div style={{ flex: 1, minWidth: '220px' }}>
        <div style={{ fontWeight: 700, color: tone.fg }}>
          {end ? (ended ? `Probation ended on ${fmt(employee.probation_end_date)}` : `On probation until ${fmt(employee.probation_end_date)}`) : 'On probation'}
        </div>
        <div style={{ fontSize: '13px', color: 'var(--ink-475569)', marginTop: '2px' }}>
          {ended ? 'Confirm their employment or extend the probation.'
            : daysLeft !== null ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} left. You will be reminded a week before it ends.` : 'No end date set.'}
        </div>
        {msg && <div style={{ fontSize: '13px', marginTop: '6px', color: msg.ok ? 'var(--ink-047857)' : 'var(--ink-b91c1c)' }}>{msg.text}</div>}
      </div>
      <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => run('confirm')}>
        <CheckCircle size={16} /> {busy === 'confirm' ? 'Confirming…' : 'Confirm employment'}
      </button>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        <select className="input-control" style={{ width: 'auto', padding: '8px' }} value={months} onChange={e => setMonths(e.target.value)} aria-label="Extend by">
          {[1, 2, 3, 6].map(m => <option key={m} value={m}>{m} {m === 1 ? 'month' : 'months'}</option>)}
        </select>
        <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => run('extend')}>
          {busy === 'extend' ? 'Extending…' : 'Extend'}
        </button>
      </div>
    </div>
  );
}

function Note({ msg }) {
  return (
    <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', fontSize: '13px', color: msg.ok ? 'var(--ink-047857)' : 'var(--ink-b91c1c)', background: msg.ok ? 'var(--bg-ecfdf5)' : 'var(--bg-fef2f2)' }}>
      {msg.text}
    </div>
  );
}
