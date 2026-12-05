import React, { useState } from 'react';
import { X } from 'lucide-react';
import { leaveApi } from '../../services/leaveApi';

/** One employee's leave for this year, per leave type, with credit / debit right here. */
export default function LeaveBalanceModal({ employee, balance, onClose, onChanged }) {
  const [edit, setEdit] = useState(null); // { typeId, action }
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const name = `${employee.first_name || ''} ${employee.last_name || ''}`.trim();
  const types = balance?.types || [];

  const open = (typeId, action) => { setEdit({ typeId, action }); setAmount(''); setReason(''); setMsg(null); };

  const save = async (e) => {
    e.preventDefault();
    const days = parseFloat(amount);
    if (!days || days <= 0) { setMsg({ err: true, text: 'Enter the number of days.' }); return; }
    if (!reason.trim()) { setMsg({ err: true, text: 'Add a short reason.' }); return; }
    setBusy(true);
    try {
      await leaveApi.adjustBalance({ employeeId: employee.employee_id, leaveTypeId: edit.typeId, action: edit.action, amount: days, reason: reason.trim() });
      setMsg({ err: false, text: `${days} day(s) ${edit.action === 'credit' ? 'added' : 'deducted'}.` });
      setEdit(null);
      await onChanged();
    } catch (err) {
      setMsg({ err: true, text: err.response?.data?.message || 'Could not update the balance.' });
    } finally { setBusy(false); }
  };

  return (
    <div className="lbm-backdrop" onClick={onClose}>
      <div className="lbm" role="dialog" aria-modal="true" aria-label={`Leave balance for ${name}`} onClick={e => e.stopPropagation()}>
        <div className="lbm-head">
          <div>
            <div className="lbm-title">{name}</div>
            <div className="lbm-sub">{employee.employee_code} · Leave this year</div>
          </div>
          <button type="button" className="lbm-x" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <table className="lbm-table">
          <thead>
            <tr><th>Leave type</th><th>Allowed</th><th>Taken</th><th>Waiting</th><th>Left</th><th /></tr>
          </thead>
          <tbody>
            {types.map(t => (
              <React.Fragment key={t.leave_type_id}>
                <tr>
                  <td><span className="lbm-dot" style={{ background: t.color || '#94a3b8' }} />{t.name}</td>
                  <td>{t.allocated}</td>
                  <td>{t.used}</td>
                  <td>{t.pending || '—'}</td>
                  <td><strong>{t.left}</strong></td>
                  <td className="lbm-acts">
                    <button type="button" onClick={() => open(t.leave_type_id, 'credit')}>+ Add</button>
                    <button type="button" className="neg" onClick={() => open(t.leave_type_id, 'debit')}>− Deduct</button>
                  </td>
                </tr>
                {edit?.typeId === t.leave_type_id && (
                  <tr className="lbm-edit">
                    <td colSpan={6}>
                      <form onSubmit={save}>
                        <span>{edit.action === 'credit' ? 'Add' : 'Deduct'}</span>
                        <input type="number" min="0.5" step="0.5" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Days" autoFocus />
                        <input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason" maxLength={200} />
                        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
                        <button type="button" className="ghost" onClick={() => setEdit(null)}>Cancel</button>
                      </form>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
            {types.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center' }}>No leave types set up yet. Add them under Leave → Leave Types.</td></tr>}
          </tbody>
        </table>
        {msg && <div className={`lbm-msg ${msg.err ? 'err' : 'ok'}`}>{msg.text}</div>}
        <div className="lbm-foot">“Leave left” in the attendance sheet counts everyday paid leave; maternity, paternity and unpaid leave are listed here.</div>
      </div>
    </div>
  );
}
