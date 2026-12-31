import React, { useContext, useState } from 'react';
import { Plus } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import EmployeePicker from '../../components/common/EmployeePicker';
import { Badge, Facts, Field, History, Kpis, Message, Panel, matches, rupees, useRecords } from '../../components/records/Records';
import { lifecycleApi } from '../../services/lifecycleApi';
import { formatDateTime, formatDay } from '../../utils/dateTime';
import { today, usePeople } from './lifecycleHelper';

const TYPES = ['Promotion', 'Transfer', 'Salary Revision', 'Role Change'];
const currentOf = (type, e) => {
  if (!e) return '';
  if (type === 'Transfer') return e.department_name || 'Not set';
  if (type === 'Salary Revision') return e.gross_salary ? `${rupees(e.gross_salary)} per month` : 'Kept private';
  return e.designation_name || 'Not set';
};

/** Promotions, transfers, salary revisions and role changes. An approved one updates the employee on its date. */
export default function EmployeeActions() {
  const { user } = useContext(AuthContext);
  const canDecide = user?.roles?.some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'].includes(r));
  const { rows, message, busy, save } = useRecords(lifecycleApi.actions);
  const people = usePeople();
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(null);
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState({ type: '', department: '', search: '' });
  const list = rows || [];
  const shown = list.filter(r => (!filter.type || r.type === filter.type) && (!filter.department || r.department === filter.department)
    && matches(filter.search, r.name, r.id, r.reference, r.proposed));

  const submit = async () => {
    const { employee, ...rest } = form;
    if (await save(() => lifecycleApi.createAction({ ...rest, employeeId: employee?.id }), `${form.type} for ${employee?.first_name || 'the employee'} is saved and waiting for approval.`)) setForm(null);
  };
  const decide = async (status) => {
    const saved = await save(() => lifecycleApi.decideAction(open.recordId, status, note),
      status === 'Approved' ? 'Approved. The employee has been told, and their record changes on the effective date.' : 'Rejected.');
    if (saved) setOpen(null);
  };

  return (
    <div className="rec">
      <div className="rec-head">
        <div><h1>Employee Actions</h1><p>Promotions, transfers, salary revisions and role changes</p></div>
        <button type="button" className="rec-btn primary" onClick={() => setForm({ employee: null, type: 'Promotion', proposed: '', effective: today(), reason: '' })}><Plus size={16} /> New action</button>
      </div>
      {!form && !open && <Message value={message} />}
      <Kpis items={[['All actions', list.length], ['Waiting for approval', list.filter(r => r.status === 'Pending Approval').length], ...TYPES.map(t => [t, list.filter(r => r.type === t).length])]} />
      <div className="rec-card">
        <div className="rec-filters">
          <select aria-label="Department" value={filter.department} onChange={e => setFilter({ ...filter, department: e.target.value })}><option value="">All departments</option>{people.departments.map(d => <option key={d}>{d}</option>)}</select>
          <select aria-label="Type" value={filter.type} onChange={e => setFilter({ ...filter, type: e.target.value })}><option value="">All types</option>{TYPES.map(t => <option key={t}>{t}</option>)}</select>
          <input aria-label="Search" placeholder="Search by name, employee ID or reference" value={filter.search} onChange={e => setFilter({ ...filter, search: e.target.value })} />
        </div>
        <div className="rec-scroll">
          <table className="rec-table">
            <thead><tr><th>Employee</th><th>Action</th><th>Change</th><th>Effective date</th><th>Status</th><th /></tr></thead>
            <tbody>
              {!shown.length && <tr><td colSpan="6" className="rec-empty">{rows === null ? 'Loading…' : list.length ? 'Nothing matches these filters.' : 'No employee actions yet.'}</td></tr>}
              {shown.map(r => (
                <tr key={r.recordId}>
                  <td><b>{r.name}</b><small>{r.id}{r.department ? ` · ${r.department}` : ''}</small></td>
                  <td>{r.type}<small>{r.reference}</small></td>
                  <td>{r.proposed}<small>from {r.current}</small></td>
                  <td className="when">{formatDay(r.effective)}</td>
                  <td><Badge>{r.status}</Badge>{r.status === 'Approved' && !r.appliedAt && <small>Takes effect on the date</small>}</td>
                  <td><div className="rec-row-actions"><button type="button" className="rec-btn small" onClick={() => { setNote(''); setOpen(r); }}>View</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <Panel title="New employee action" sub="HR approves it before anything changes." onClose={() => setForm(null)} onSubmit={submit}
          foot={<><button type="button" className="rec-btn" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="rec-btn primary" disabled={busy || !form.employee}>{busy ? 'Saving…' : 'Send for approval'}</button></>}>
          {message?.error && <Message value={message} />}
          <div className="rec-form">
            <div className="wide"><EmployeePicker label="Employee" people={people.employees} selectedEmployee={form.employee} onSelect={employee => setForm({ ...form, employee })} onClear={() => setForm({ ...form, employee: null })} /></div>
            <Field label="Action"><select className="rec-input" value={form.type} onChange={e => setForm({ ...form, type: e.target.value, proposed: '' })}>{TYPES.map(t => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Effective date"><input type="date" className="rec-input" required value={form.effective} onChange={e => setForm({ ...form, effective: e.target.value })} /></Field>
            <Field label="Now"><input className="rec-input" readOnly value={currentOf(form.type, form.employee)} /></Field>
            {form.type === 'Transfer' ? (
              <Field label="New department"><select className="rec-input" required value={form.proposed} onChange={e => setForm({ ...form, proposed: e.target.value })}><option value="">Choose…</option>{people.departments.map(d => <option key={d}>{d}</option>)}</select></Field>
            ) : form.type === 'Salary Revision' ? (
              <Field label="New gross salary per month (₹)"><input type="number" min="1" step="0.01" className="rec-input" required value={form.proposed} onChange={e => setForm({ ...form, proposed: e.target.value })} /></Field>
            ) : (
              <Field label="New designation"><input className="rec-input" required maxLength={100} list="rec-designations" value={form.proposed} onChange={e => setForm({ ...form, proposed: e.target.value })} /><datalist id="rec-designations">{people.designations.map(d => <option key={d} value={d} />)}</datalist></Field>
            )}
            <Field label="Reason" wide><textarea className="rec-input" rows="3" required maxLength={1000} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
          </div>
        </Panel>
      )}

      {open && (
        <Panel side title={open.name} sub={`${open.reference} · ${open.type}`} onClose={() => setOpen(null)}
          foot={canDecide && open.status === 'Pending Approval' ? <><button type="button" className="rec-btn danger" disabled={busy} onClick={() => decide('Rejected')}>Reject</button><button type="button" className="rec-btn primary" disabled={busy} onClick={() => decide('Approved')}>Approve</button></> : null}>
          {message?.error && <Message value={message} />}
          <Facts items={[['Status', <Badge key="s">{open.status}</Badge>], ['Effective date', formatDay(open.effective)], ['Now', open.current], ['New', open.proposed],
            ['Reason', open.reason, true], open.appliedAt && ['Employee record updated', formatDateTime(open.appliedAt), true]]} />
          {canDecide && open.status === 'Pending Approval' && <div style={{ marginBottom: 20 }}><Field label="Note (optional)"><input className="rec-input" maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></Field></div>}
          <History entries={open.history} />
        </Panel>
      )}
    </div>
  );
}
