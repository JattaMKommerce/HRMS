import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { payrollApi } from '../../services/payrollApi';
import { formatDateTime, formatDay } from '../../utils/dateTime';
import { errorText, rupees } from '../records/Records';
import './OfficialPayslipModal.css';

const Lines = ({ title, rows, totalLabel, total }) => (
  <div>
    <h3>{title}</h3>
    <ul>{rows.map((r, i) => <li key={i}><span>{r.label}</span><span>{rupees(r.amount)}</span></li>)}
      <li className="total"><span>{totalLabel}</span><span>{rupees(total)}</span></li></ul>
  </div>
);

/** The payslip exactly as payroll saved it. Give it an employee, or payslips that are already loaded. */
export default function OfficialPayslipModal({ employeeId, payslipId, payslips: given, onClose }) {
  const [slips, setSlips] = useState(given || null);
  const [chosen, setChosen] = useState(payslipId || given?.[0]?.id || null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (given) return undefined;
    let live = true;
    payrollApi.getPayslips({ employee_id: employeeId })
      .then(r => { if (live) { setSlips(r.data.data); setChosen(c => c || r.data.data[0]?.id || null); } })
      .catch(e => { if (live) { setSlips([]); setError(errorText(e, 'Could not load the payslips.')); } });
    return () => { live = false; };
  }, [employeeId, given]);

  const p = slips?.find(s => s.id === chosen);
  return createPortal(
    <div className="rec-layer slip-layer" style={{ zIndex: 9999 }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="rec-panel" style={{ maxWidth: 760 }} role="dialog" aria-modal="true" aria-label="Payslip">
        <div className="rec-panel-head">
          <h2>Payslip</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            {slips?.length > 1 && <select aria-label="Month" className="rec-btn" value={chosen || ''} onChange={e => setChosen(Number(e.target.value))}>{slips.map(s => <option key={s.id} value={s.id}>{s.run_month} {s.run_year}</option>)}</select>}
            {p && <button type="button" className="rec-btn" onClick={() => window.print()}><Printer size={16} /> Print</button>}
            <button type="button" className="rec-close" aria-label="Close" onClick={onClose}><X size={20} /></button>
          </div>
        </div>
        <div className="rec-panel-body" style={{ padding: 0 }}>
          {!p ? <p className="rec-empty">{slips === null ? 'Loading…' : error || 'No payslip has been generated for this employee yet. Payslips are created when payroll is run.'}</p> : (
            <div className="slip">
              <div className="slip-head">
                <div><h2>{p.company_name}</h2>{p.company_address && <p>{p.company_address}</p>}</div>
                <div className="slip-month"><h2>{p.run_month} {p.run_year}</h2><p>Generated {formatDateTime(p.created_at)}</p></div>
              </div>
              <div className="slip-cols">
                <dl>{[['Employee', `${p.first_name} ${p.last_name}`], ['Employee ID', p.employee_id], ['Designation', p.designation], ['Department', p.department], ['Date of joining', formatDay(p.joining_date)]]
                  .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || 'Not recorded'}</dd></div>)}</dl>
                <dl>{[['Bank', p.bank_name], ['Account number', p.account_last4 ? `XXXX${p.account_last4}` : ''], ['PAN', p.pan_number], ['UAN', p.uan_number], ['Payable days', Number(p.payable_days)], ['Payment', p.status === 'Paid' ? 'Paid' : 'Pending']]
                  .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || 'Not recorded'}</dd></div>)}</dl>
              </div>
              <div className="slip-cols">
                <Lines title="Earnings" rows={p.lines.earnings} totalLabel="Gross pay" total={p.gross_pay} />
                <Lines title="Deductions" rows={p.lines.deductions} totalLabel="Total deductions" total={p.deductions} />
              </div>
              <div className="slip-net">Net pay <b>{rupees(p.net_pay)}</b><p>{p.net_in_words}</p></div>
              <p className="slip-note">This is a computer-generated payslip and does not need a signature. Please tell HR about any mistake within 7 working days.</p>
            </div>
          )}
        </div>
      </div>
    </div>, document.body);
}
