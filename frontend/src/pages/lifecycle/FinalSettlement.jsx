import React, { useState } from 'react';
import { Calculator } from 'lucide-react';
import EmployeePicker from '../../components/common/EmployeePicker';
import { Badge, Facts, Field, History, Kpis, Message, Panel, errorText, matches, rupees, useRecords } from '../../components/records/Records';
import { lifecycleApi } from '../../services/lifecycleApi';
import { formatDay } from '../../utils/dateTime';
import { today, usePeople } from './lifecycleHelper';

const STATUSES = ['Pending', 'In Process', 'Approved', 'Completed', 'Rejected'];
const EARN = [['salary', 'Salary due'], ['leaveEncashment', 'Leave encashment'], ['bonus', 'Bonus / incentives']];
const CUT = [['lop', 'Loss of pay'], ['assetRecovery', 'Asset recovery'], ['otherDeductions', 'Advances / other']];
const sum = (form, keys) => keys.reduce((t, [k]) => t + (Number(form[k]) || 0), 0);
const label = (s) => (s === 'Completed' ? 'Paid' : s);

/** What an employee is owed when leaving. The starting figures come from their salary, leave and assets. */
export default function FinalSettlement() {
  const { rows, message, setMessage, busy, save } = useRecords(lifecycleApi.settlements);
  const people = usePeople();
  const [form, setForm] = useState(null);
  const [hint, setHint] = useState(null);
  const [open, setOpen] = useState(null);
  const [filter, setFilter] = useState({ status: '', department: '', search: '' });
  const list = rows || [];
  const shown = list.filter(r => (!filter.status || r.status === filter.status) && (!filter.department || r.department === filter.department) && matches(filter.search, r.name, r.id, r.reference));

  const suggest = async (employee, lastDay) => {
    setForm(f => ({ ...f, employee, ...(lastDay ? { lastWorkingDay: lastDay } : {}) }));
    if (!employee) return setHint(null);
    try {
      const { data } = await lifecycleApi.suggest(employee.id, lastDay);
      const { salary, leaveEncashment, otherDeductions, bankAccount, lastWorkingDay } = data.data;
      setHint(data.data);
      setMessage(null);
      setForm(f => ({ ...f, employee, salary, leaveEncashment, otherDeductions, bankAccount, lastWorkingDay }));
    } catch (e) { setMessage({ error: true, text: errorText(e) }); }
  };
  const start = () => { setHint(null); setForm({ employee: null, lastWorkingDay: today(), salary: 0, leaveEncashment: 0, bonus: 0, lop: 0, assetRecovery: 0, otherDeductions: 0, bankAccount: '' }); };
  const recalculate = () => { setHint(null); setForm({ ...open, employee: { id: open.rawId, name: open.name, employee_code: open.id } }); setOpen(null); };
  const submit = async () => {
    const { employee, recordId } = form;
    const body = { employeeId: employee?.id, lastWorkingDay: form.lastWorkingDay, bankAccount: form.bankAccount, ...Object.fromEntries([...EARN, ...CUT].map(([k]) => [k, form[k]])) };
    if (await save(() => (recordId ? lifecycleApi.editSettlement(recordId, body) : lifecycleApi.createSettlement(body)), 'Settlement saved.')) setForm(null);
  };
  const move = async (status, done) => { if (await save(() => lifecycleApi.moveSettlement(open.recordId, status), done)) setOpen(null); };
  const amount = ([key, text]) => (
    <Field key={key} label={`${text} (₹)`}><input type="number" min="0" step="0.01" className="rec-input" value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} /></Field>
  );

  return (
    <div className="rec">
      <div className="rec-head">
        <div><h1>Full &amp; Final Settlement</h1><p>Final salary, leave encashment and recoveries for employees who are leaving</p></div>
        <button type="button" className="rec-btn primary" onClick={start}><Calculator size={16} /> Calculate settlement</button>
      </div>
      {!form && !open && <Message value={message} />}
      <Kpis items={STATUSES.slice(0, 4).map(s => [label(s), list.filter(r => r.status === s).length])} />
      <div className="rec-card">
        <div className="rec-filters">
          <select aria-label="Department" value={filter.department} onChange={e => setFilter({ ...filter, department: e.target.value })}><option value="">All departments</option>{people.departments.map(d => <option key={d}>{d}</option>)}</select>
          <select aria-label="Status" value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })}><option value="">All statuses</option>{STATUSES.map(s => <option key={s} value={s}>{label(s)}</option>)}</select>
          <input aria-label="Search" placeholder="Search by name, employee ID or reference" value={filter.search} onChange={e => setFilter({ ...filter, search: e.target.value })} />
        </div>
        <div className="rec-scroll">
          <table className="rec-table">
            <thead><tr><th>Employee</th><th>Last working day</th><th>Dues</th><th className="num">Net payable</th><th>Status</th><th /></tr></thead>
            <tbody>
              {!shown.length && <tr><td colSpan="6" className="rec-empty">{rows === null ? 'Loading…' : list.length ? 'Nothing matches these filters.' : 'No settlements yet.'}</td></tr>}
              {shown.map(r => (
                <tr key={r.recordId}>
                  <td><b>{r.name}</b><small>{r.id} · {r.reference}</small></td>
                  <td className="when">{formatDay(r.lastWorkingDay)}</td>
                  <td>{r.dues}</td>
                  <td className="num"><b>{rupees(r.net)}</b></td>
                  <td><Badge>{label(r.status)}</Badge></td>
                  <td><div className="rec-row-actions"><button type="button" className="rec-btn small" onClick={() => setOpen(r)}>View</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <Panel title={form.recordId ? 'Recalculate settlement' : 'Calculate settlement'} sub="Check every figure before saving." onClose={() => setForm(null)} onSubmit={submit}
          foot={<><b style={{ marginRight: 'auto', alignSelf: 'center' }}>Net payable: {rupees(Math.max(0, sum(form, EARN) - sum(form, CUT)))}</b>
            <button type="button" className="rec-btn" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="rec-btn primary" disabled={busy || !form.employee}>{busy ? 'Saving…' : 'Save settlement'}</button></>}>
          {message?.error && <Message value={message} />}
          <div className="rec-form">
            <div className="wide"><EmployeePicker label="Employee" disabled={Boolean(form.recordId)} people={people.employees} selectedEmployee={form.employee} onSelect={e => suggest(e)} onClear={() => { if (!form.recordId) suggest(null); }} /></div>
            <Field label="Last working day" hint={hint?.salaryNote}><input type="date" className="rec-input" required value={form.lastWorkingDay} onChange={e => { const v = e.target.value; if (form.recordId || !v) setForm({ ...form, lastWorkingDay: v }); else suggest(form.employee, v); }} /></Field>
            <Field label="Bank account" hint={hint && !hint.bankAccount ? 'No bank account on the employee’s profile' : ''}><input className="rec-input" maxLength={150} value={form.bankAccount || ''} onChange={e => setForm({ ...form, bankAccount: e.target.value })} /></Field>
            {EARN.map(amount)}{CUT.map(amount)}
            {hint?.leaveDays > 0 && <small className="wide">Leave encashment covers {hint.leaveDays} unused earned leave day(s).</small>}
            {hint?.assets?.length > 0 && <small className="wide">Still assigned to this employee: {hint.assets.join(', ')}. Collect these, or enter their cost under Asset recovery.</small>}
          </div>
        </Panel>
      )}

      {open && (
        <Panel side title={open.name} sub={`${open.reference} · ${open.id}`} onClose={() => setOpen(null)}
          foot={open.status === 'Completed' ? null : <>
            {['Pending', 'In Process'].includes(open.status) && <button type="button" className="rec-btn danger" disabled={busy} onClick={() => move('Rejected', 'Settlement rejected.')}>Reject</button>}
            <button type="button" className="rec-btn" disabled={busy} onClick={recalculate}>Recalculate</button>
            {['Pending', 'In Process'].includes(open.status) && <button type="button" className="rec-btn primary" disabled={busy} onClick={() => move('Approved', 'Settlement approved and the employee has been told.')}>Approve</button>}
            {open.status === 'Approved' && <button type="button" className="rec-btn primary" disabled={busy} onClick={() => move('Completed', 'Marked as paid and the employee has been told.')}>Mark as paid</button>}
          </>}>
          {message?.error && <Message value={message} />}
          <Facts items={[['Status', <Badge key="s">{label(open.status)}</Badge>], ['Last working day', formatDay(open.lastWorkingDay)], ['Bank account', open.bankAccount, true]]} />
          <h3>Amounts</h3>
          <ul className="rec-lines">
            {EARN.map(([k, t]) => <li key={k}><span>{t}</span><b>{rupees(open[k])}</b></li>)}
            {CUT.map(([k, t]) => <li key={k}><span>{t}</span><b>− {rupees(open[k])}</b></li>)}
            <li className="total"><span>Net payable</span><b>{rupees(open.net)}</b></li>
          </ul>
          <h3>Exit clearance</h3>
          {open.clearance?.length ? <ul className="rec-lines">{open.clearance.map(c => <li key={c.label}><span>{c.label}</span><b>{c.done ? 'Done' : 'Pending'}</b></li>)}</ul>
            : <p style={{ marginBottom: 20, fontSize: 13.5 }}>No exit checklist yet. Start it under Separation &amp; Offboarding.</p>}
          <History entries={open.history} />
        </Panel>
      )}
    </div>
  );
}
