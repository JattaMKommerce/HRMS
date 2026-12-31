import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import OfficialPayslipModal from '../../components/payroll/OfficialPayslipModal';
import { Badge, Message, matches, rupees, useRecords } from '../../components/records/Records';
import { payrollApi } from '../../services/payrollApi';
import { formatDateTime } from '../../utils/dateTime';

/** Every payslip that has been generated, or those of one payroll run (?run=12). */
export default function EmployeePayroll() {
  const [params, setParams] = useSearchParams();
  const run = params.get('run') || undefined;
  const load = useCallback(() => payrollApi.getPayslips({ run_id: run }), [run]);
  const { rows, message } = useRecords(load);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const shown = (rows || []).filter(p => matches(search, `${p.first_name} ${p.last_name}`, p.employee_id, p.department, `${p.run_month} ${p.run_year}`));
  return (
    <>
      <div className="rec-head">
        <div><h1>Payslips</h1><p>{run && rows?.[0] ? `${rows[0].run_month} ${rows[0].run_year}` : 'All months'}</p></div>
        {run && <button type="button" className="rec-btn" onClick={() => setParams({})}>Show all months</button>}
      </div>
      <Message value={message} />
      <div className="rec-card">
        <div className="rec-filters"><input aria-label="Search" placeholder="Search by name, employee ID, department or month" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <div className="rec-scroll">
          <table className="rec-table">
            <thead><tr><th>Employee</th><th>Month</th><th className="num">Gross pay</th><th className="num">Deductions</th><th className="num">Net pay</th><th>Generated</th><th>Status</th><th /></tr></thead>
            <tbody>
              {!shown.length && <tr><td colSpan="8" className="rec-empty">{rows === null ? 'Loading…' : rows.length ? 'Nothing matches your search.' : 'No payslips yet. They appear here after a payroll run.'}</td></tr>}
              {shown.map(p => (
                <tr key={p.id}>
                  <td><b>{p.first_name} {p.last_name}</b><small>{p.employee_id}{p.department ? ` · ${p.department}` : ''}</small></td>
                  <td className="when">{p.run_month} {p.run_year}</td>
                  <td className="num">{rupees(p.gross_pay)}</td>
                  <td className="num">{rupees(p.deductions)}</td>
                  <td className="num"><b>{rupees(p.net_pay)}</b></td>
                  <td className="when">{formatDateTime(p.created_at)}</td>
                  <td><Badge>{p.status === 'Paid' ? 'Paid' : 'Payment pending'}</Badge></td>
                  <td><div className="rec-row-actions"><button type="button" className="rec-btn small" onClick={() => setOpen(p)}>View</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {open && <OfficialPayslipModal payslips={[open]} onClose={() => setOpen(null)} />}
    </>
  );
}
