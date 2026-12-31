import React, { useContext, useState } from 'react';
import { Plus } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import EmployeePicker from '../../components/common/EmployeePicker';
import { Badge, Facts, Field, History, Kpis, Message, Panel, matches, useRecords } from '../../components/records/Records';
import { lifecycleApi } from '../../services/lifecycleApi';
import { formatDateTime, formatDay } from '../../utils/dateTime';
import { today, usePeople } from './lifecycleHelper';

const TYPES = ['Policy Violation', 'Warning', 'Investigation', 'Misconduct', 'Attendance Issue'];
const STATUSES = ['Under Review', 'In Progress', 'Issued', 'Warning Issued', 'Closed'];

/** Employee relations cases. HR decides whether the employee is told; a formal warning always is. */
export default function EmployeeRelations() {
  const { user } = useContext(AuthContext);
  const myName = user?.name || [user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'HR';
  const { rows, message, busy, save } = useRecords(lifecycleApi.cases);
  const people = usePeople();
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(null);
  const [next, setNext] = useState({ status: '', note: '' });
  const [filter, setFilter] = useState({ status: '', department: '', search: '' });
  const list = rows || [];
  const shown = list.filter(r => (!filter.status || r.status === filter.status) && (!filter.department || r.department === filter.department)
    && matches(filter.search, r.name, r.id, r.reference, r.reason));
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const show = (r) => { setNext({ status: r.status, note: '' }); setOpen(r); };

  const submit = async () => {
    const { employee, ...rest } = form;
    if (await save(() => lifecycleApi.createCase({ ...rest, employeeId: employee?.id }), form.notifyEmployee ? 'Case recorded and the employee has been told.' : 'Case recorded. The employee has not been told.')) setForm(null);
  };
  const update = async () => {
    const saved = await save(() => lifecycleApi.updateCase(open.recordId, next), 'Case updated.');
    if (saved) show(saved);
  };

  return (
    <div className="rec">
      <div className="rec-head">
        <div><h1>Employee Relations</h1><p>Warnings, investigations and other cases</p></div>
        <button type="button" className="rec-btn primary" onClick={() => setForm({ employee: null, caseType: 'Policy Violation', date: today(), reason: '', description: '', assignedTo: myName, notifyEmployee: false })}><Plus size={16} /> Record a case</button>
      </div>
      {!form && !open && <Message value={message} />}
      <Kpis items={[['All cases', list.length], ['Open', list.filter(r => r.status !== 'Closed').length], ['Warnings issued', list.filter(r => r.status === 'Warning Issued').length],
        ['Investigations', list.filter(r => r.caseType === 'Investigation').length], ['Closed', list.filter(r => r.status === 'Closed').length]]} />
      <div className="rec-card">
        <div className="rec-filters">
          <select aria-label="Department" value={filter.department} onChange={e => setFilter({ ...filter, department: e.target.value })}><option value="">All departments</option>{people.departments.map(d => <option key={d}>{d}</option>)}</select>
          <select aria-label="Status" value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })}><option value="">All statuses</option>{STATUSES.map(t => <option key={t}>{t}</option>)}</select>
          <input aria-label="Search" placeholder="Search by name, case number or reason" value={filter.search} onChange={e => setFilter({ ...filter, search: e.target.value })} />
        </div>
        <div className="rec-scroll">
          <table className="rec-table">
            <thead><tr><th>Employee</th><th>Case</th><th>Reason</th><th>Incident date</th><th>Recorded</th><th>Status</th><th /></tr></thead>
            <tbody>
              {!shown.length && <tr><td colSpan="7" className="rec-empty">{rows === null ? 'Loading…' : list.length ? 'Nothing matches these filters.' : 'No cases recorded.'}</td></tr>}
              {shown.map(r => (
                <tr key={r.recordId}>
                  <td><b>{r.name}</b><small>{r.id}{r.department ? ` · ${r.department}` : ''}</small></td>
                  <td>{r.caseType}<small>{r.reference}</small></td>
                  <td>{r.reason}</td>
                  <td className="when">{formatDay(r.date)}</td>
                  <td className="when">{formatDateTime(r.createdAt)}</td>
                  <td><Badge>{r.status}</Badge></td>
                  <td><div className="rec-row-actions"><button type="button" className="rec-btn small" onClick={() => show(r)}>View</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <Panel title="Record a case" onClose={() => setForm(null)} onSubmit={submit}
          foot={<><button type="button" className="rec-btn" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="rec-btn primary" disabled={busy || !form.employee}>{busy ? 'Saving…' : 'Record case'}</button></>}>
          {message?.error && <Message value={message} />}
          <div className="rec-form">
            <div className="wide"><EmployeePicker label="Employee" people={people.employees} selectedEmployee={form.employee} onSelect={employee => setForm({ ...form, employee })} onClear={() => setForm({ ...form, employee: null })} /></div>
            <Field label="Type of case"><select className="rec-input" value={form.caseType} onChange={set('caseType')}>{TYPES.map(t => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Incident date"><input type="date" className="rec-input" required max={today()} value={form.date} onChange={set('date')} /></Field>
            <Field label="Reason" wide><input className="rec-input" required maxLength={255} value={form.reason} onChange={set('reason')} /></Field>
            <Field label="Handled by" wide><input className="rec-input" required maxLength={150} value={form.assignedTo} onChange={set('assignedTo')} /></Field>
            <Field label="What happened" wide><textarea className="rec-input" rows="4" maxLength={4000} value={form.description} onChange={set('description')} /></Field>
            <label className="rec-check wide"><input type="checkbox" checked={form.notifyEmployee} onChange={e => setForm({ ...form, notifyEmployee: e.target.checked })} /> Tell the employee about this case now</label>
          </div>
        </Panel>
      )}

      {open && (
        <Panel side title={open.name} sub={`${open.reference} · ${open.caseType}`} onClose={() => setOpen(null)} onSubmit={update}
          foot={<button type="submit" className="rec-btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save update'}</button>}>
          <Message value={message} />
          <Facts items={[['Status', <Badge key="s">{open.status}</Badge>], ['Incident date', formatDay(open.date)], ['Handled by', open.assignedTo], ['Employee told', open.shared ? 'Yes' : 'No'],
            ['Reason', open.reason, true], ['What happened', open.description, true]]} />
          <h3>Update this case</h3>
          <div className="rec-form" style={{ marginBottom: 20 }}>
            <Field label="Status" wide hint={next.status === 'Warning Issued' && open.status !== 'Warning Issued' ? 'The employee will receive a notification of this warning.' : ''}>
              <select className="rec-input" value={next.status} onChange={e => setNext({ ...next, status: e.target.value })}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Note" wide><textarea className="rec-input" rows="2" maxLength={1000} value={next.note} onChange={e => setNext({ ...next, note: e.target.value })} /></Field>
          </div>
          <History entries={open.history} />
        </Panel>
      )}
    </div>
  );
}
