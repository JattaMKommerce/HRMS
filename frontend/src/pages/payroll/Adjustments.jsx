import React, { useCallback, useContext, useState } from 'react';
import { Plus } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import EmployeePicker from '../../components/common/EmployeePicker';
import { Badge, Field, Kpis, Message, Panel, matches, rupees, useRecords } from '../../components/records/Records';
import { payrollApi } from '../../services/payrollApi';
import { formatDateTime } from '../../utils/dateTime';
import { usePeople } from '../lifecycle/lifecycleHelper';
import { MONTHS, payrollYears, thisMonth } from './payrollMonths';

const TYPES = ['Bonus', 'Incentive', 'Overtime', 'Arrears', 'Retro Pay', 'Off-cycle Payment', 'Other Earning', 'Advance Recovery', 'Other Deduction'];

/** One-off amounts paid (or recovered) with a month's payroll. `only` limits the screen to one type. */
export default function Adjustments({ only = '' }) {
  const { user } = useContext(AuthContext);
  const canApprove = user?.roles?.some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'PAYROLL_MANAGER'].includes(r));
  const load = useCallback(() => payrollApi.getAdjustments(only), [only]);
  const { rows, message, busy, save } = useRecords(load);
  const people = usePeople();
  const [form, setForm] = useState(null);
  const [filter, setFilter] = useState({ status: '', type: '', search: '' });
  const list = rows || [];
  const shown = list.filter(r => (!filter.status || r.status === filter.status) && (!filter.type || r.type === filter.type) && matches(filter.search, r.employee_name, r.employee_code, r.reason));
  const amount = (status) => rupees(list.filter(r => r.status === status).reduce((t, r) => t + (r.kind === 'earning' ? r.amount : -r.amount), 0));
  const what = only ? only.toLowerCase() : 'adjustment';

  const start = () => { const now = thisMonth(); setForm({ employee: null, type: only || 'Bonus', amount: '', reason: '', run_month: now.month, run_year: now.year }); };
  const edit = (r) => setForm({ ...r, reason: r.reason || '', employee: { id: r.employee_id, name: r.employee_name, employee_code: r.employee_code } });
  const submit = async () => {
    const body = { employee_id: form.employee?.id, type: form.type, amount: form.amount, reason: form.reason, run_month: form.run_month, run_year: form.run_year };
    if (await save(() => (form.id ? payrollApi.updateAdjustment(form.id, body) : payrollApi.createAdjustment(body)), 'Saved. It is paid with payroll once approved.')) setForm(null);
  };
  const review = (r, status) => save(() => payrollApi.reviewAdjustment(r.id, status),
    status === 'Approved' ? `Approved. It will be in the ${r.run_month} ${r.run_year} payroll and ${r.employee_name} has been told.` : 'Rejected.');
  const remove = (r) => { if (window.confirm(`Delete this ${r.type.toLowerCase()} of ${rupees(r.amount)} for ${r.employee_name}?`)) save(() => payrollApi.deleteAdjustment(r.id), 'Deleted.'); };

  return (
    <div className={only ? 'rec' : ''}>
      <div className="rec-head">
        <div><h1>{only ? 'Incentives' : 'Bonuses & adjustments'}</h1><p>Approved amounts are added to the payroll of the month you choose</p></div>
        <button type="button" className="rec-btn primary" onClick={start}><Plus size={16} /> Add {what}</button>
      </div>
      {!form && <Message value={message} />}
      <Kpis items={[['Waiting for approval', amount('Pending')], ['Approved for payroll', amount('Approved')], ['Included in payroll', amount('Processed')]]} />
      <div className="rec-card">
        <div className="rec-filters">
          {!only && <select aria-label="Type" value={filter.type} onChange={e => setFilter({ ...filter, type: e.target.value })}><option value="">All types</option>{TYPES.map(t => <option key={t}>{t}</option>)}</select>}
          <select aria-label="Status" value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })}><option value="">All statuses</option>{['Pending', 'Approved', 'Processed', 'Rejected'].map(s => <option key={s}>{s}</option>)}</select>
          <input aria-label="Search" placeholder="Search by name, employee ID or reason" value={filter.search} onChange={e => setFilter({ ...filter, search: e.target.value })} />
        </div>
        <div className="rec-scroll">
          <table className="rec-table">
            <thead><tr><th>Employee</th>{!only && <th>Type</th>}<th className="num">Amount</th><th>Payroll month</th><th>Added</th><th>Status</th><th /></tr></thead>
            <tbody>
              {!shown.length && <tr><td colSpan="7" className="rec-empty">{rows === null ? 'Loading…' : list.length ? 'Nothing matches these filters.' : `No ${what}s added yet.`}</td></tr>}
              {shown.map(r => (
                <tr key={r.id}>
                  <td><b>{r.employee_name}</b><small>{r.employee_code}{r.reason ? ` · ${r.reason}` : ''}</small></td>
                  {!only && <td>{r.type}</td>}
                  <td className="num"><b>{r.kind === 'deduction' ? '− ' : ''}{rupees(r.amount)}</b></td>
                  <td className="when">{r.run_month} {r.run_year}</td>
                  <td className="when">{formatDateTime(r.created_at)}<small>by {r.created_by_name || 'HR'}</small></td>
                  <td><Badge>{r.status}</Badge>{r.reviewed_at && <small>{r.reviewed_by_name}, {formatDateTime(r.reviewed_at)}</small>}</td>
                  <td><div className="rec-row-actions">
                    {r.status === 'Pending' && canApprove && <button type="button" className="rec-btn small primary" disabled={busy} onClick={() => review(r, 'Approved')}>Approve</button>}
                    {['Pending', 'Approved'].includes(r.status) && canApprove && <button type="button" className="rec-btn small" disabled={busy} onClick={() => review(r, 'Rejected')}>Reject</button>}
                    {r.status === 'Pending' && <button type="button" className="rec-btn small" onClick={() => edit(r)}>Edit</button>}
                    {['Pending', 'Rejected'].includes(r.status) && <button type="button" className="rec-btn small danger" disabled={busy} onClick={() => remove(r)}>Delete</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {form && (
        <Panel title={form.id ? `Edit ${what}` : `Add ${what}`} onClose={() => setForm(null)} onSubmit={submit}
          foot={<><button type="button" className="rec-btn" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="rec-btn primary" disabled={busy || !form.employee}>{busy ? 'Saving…' : 'Save'}</button></>}>
          {message?.error && <Message value={message} />}
          <div className="rec-form">
            <div className="wide"><EmployeePicker label="Employee" people={people.employees} selectedEmployee={form.employee} onSelect={employee => setForm({ ...form, employee })} onClear={() => setForm({ ...form, employee: null })} /></div>
            {!only && <Field label="Type"><select className="rec-input" value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>{TYPES.map(t => <option key={t}>{t}</option>)}</select></Field>}
            <Field label="Amount (₹)" wide={Boolean(only)}><input type="number" min="0.01" step="0.01" className="rec-input" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></Field>
            <Field label="Payroll month"><select className="rec-input" value={form.run_month} onChange={e => setForm({ ...form, run_month: e.target.value })}>{MONTHS.map(m => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Year"><select className="rec-input" value={form.run_year} onChange={e => setForm({ ...form, run_year: Number(e.target.value) })}>{payrollYears().map(y => <option key={y}>{y}</option>)}</select></Field>
            <Field label="Reason" wide><input className="rec-input" maxLength={500} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
          </div>
        </Panel>
      )}
    </div>
  );
}
