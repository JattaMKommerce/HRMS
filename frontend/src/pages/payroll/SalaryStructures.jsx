import React, { useState, useEffect } from 'react';
import { payrollApi } from '../../services/payrollApi';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle, X } from 'lucide-react';

function Toast({ msg, type = 'success', onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div style={{ position:'fixed', top:'20px', right:'24px', zIndex:9999, padding:'12px 20px',
      borderRadius:'8px', fontSize:'14px', fontWeight:500,
      backgroundColor: type === 'success' ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)',
      color: type === 'success' ? 'var(--ink-059669)' : 'var(--ink-ef4444)',
      boxShadow:'0 4px 12px rgba(0,0,0,0.1)', display:'flex', alignItems:'center', gap:'8px',
      border:`1px solid ${type === 'success' ? '#6ee7b7' : 'var(--line-fca5a5)'}` }}>
      <CheckCircle size={16} /> {msg}
    </div>
  );
}

export default function SalaryStructures() {
  const [salaries, setSalaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [editEmployee, setEditEmployee] = useState(null);
  const [form, setForm] = useState({ ctc: '', base_salary: '', bank_name: '', account_no: '', ifsc_code: '', bank_verification_status: 'Pending' });
  const [saving, setSaving] = useState(false);
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') || '');

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  useEffect(() => {
    payrollApi.getSalaries().then(res => {
      if (res.data.success) setSalaries(res.data.data || []);
    }).catch(err => console.error(err))
    .finally(() => setLoading(false));
  }, []);

  const handleEdit = (emp) => {
    setEditEmployee(emp);
    setForm({
      ctc: emp.ctc || '',
      base_salary: emp.base_salary || '',
      bank_name: emp.bank_name || '',
      account_no: emp.account_no || '',
      ifsc_code: emp.ifsc_code || '',
      bank_verification_status: emp.bank_verification_status || 'Pending',
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await payrollApi.updateSalary({ user_id: editEmployee.user_id, ...form });
      // Update local state
      setSalaries(prev => prev.map(s => s.user_id === editEmployee.user_id ? { ...s, ...form } : s));
      setEditEmployee(null);
      showToast(`Salary updated for ${editEmployee.first_name} ${editEmployee.last_name}`);
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to save', 'error');
    } finally {
      setSaving(false);
    }
  };

  const fmtCurrency = (n) => n != null && n != 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '—';

  const filtered = salaries.filter(s => {
    if (!search) return true;
    const q = search.toLowerCase();
    return `${s.first_name} ${s.last_name}`.toLowerCase().includes(q) ||
      (s.employee_id || '').toLowerCase().includes(q) ||
      (s.department || '').toLowerCase().includes(q);
  });

  const statusBadge = (status) => {
    if (status === 'Verified') return { background:'var(--bg-dcfce7)', color:'var(--ink-059669)' };
    if (status === 'Rejected') return { background:'var(--bg-fee2e2)', color:'var(--ink-ef4444)' };
    return { background:'var(--bg-fef3c7)', color:'var(--ink-d97706)' };
  };

  const inputStyle = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px', outline:'none' };

  return (
    <div>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      {/* Edit Salary Modal */}
      {editEmployee && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={() => setEditEmployee(null)}>
          <div style={{ background:'var(--bg-ffffff)', borderRadius:'12px', width:'100%', maxWidth:'500px', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
            <div style={{ padding:'20px 24px', borderBottom:'1px solid var(--line-e5e7eb)', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <h3 style={{ margin:0 }}>Edit Salary — {editEmployee.first_name} {editEmployee.last_name}</h3>
              <button onClick={() => setEditEmployee(null)} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
            </div>
            <div style={{ padding:'24px', display:'grid', gap:'16px' }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px' }}>
                <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Annual CTC (₹)</label>
                  <input type="number" style={inputStyle} value={form.ctc} onChange={e => setForm(f => ({ ...f, ctc: e.target.value }))} placeholder="Annual CTC" /></div>
                <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Basic Salary/month (₹)</label>
                  <input type="number" style={inputStyle} value={form.base_salary} onChange={e => setForm(f => ({ ...f, base_salary: e.target.value }))} placeholder="Monthly basic" /></div>
              </div>
              <div style={{ background:'var(--bg-f8fafc)', borderRadius:'8px', padding:'16px', display:'grid', gap:'12px' }}>
                <div style={{ fontSize:'13px', fontWeight:700, color:'var(--ink-374151)' }}>Bank Details</div>
                <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Bank Name</label>
                  <input style={inputStyle} value={form.bank_name} onChange={e => setForm(f => ({ ...f, bank_name: e.target.value }))} placeholder="e.g. HDFC Bank" /></div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px' }}>
                  <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Account Number</label>
                    <input style={inputStyle} value={form.account_no} onChange={e => setForm(f => ({ ...f, account_no: e.target.value }))} /></div>
                  <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>IFSC Code</label>
                    <input style={inputStyle} value={form.ifsc_code} onChange={e => setForm(f => ({ ...f, ifsc_code: e.target.value }))} /></div>
                </div>
                <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Bank Verification Status</label>
                  <select style={inputStyle} value={form.bank_verification_status} onChange={e => setForm(f => ({ ...f, bank_verification_status: e.target.value }))}>
                    <option>Pending</option><option>Verified</option><option>Rejected</option>
                  </select></div>
              </div>
            </div>
            <div style={{ padding:'16px 24px', borderTop:'1px solid var(--line-e5e7eb)', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
              <button onClick={() => setEditEmployee(null)} style={{ padding:'10px 20px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer' }}>Cancel</button>
              <button onClick={handleSave} disabled={saving}
                style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor: saving ? 'not-allowed' : 'pointer', fontWeight:600, opacity: saving ? 0.7 : 1 }}>
                {saving ? 'Saving…' : 'Save Salary'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display:'flex', justifyContent:'space-between', marginBottom:'16px', alignItems:'center', gap:'12px', flexWrap:'wrap' }}>
        <input type="text" placeholder="Search employee…" value={search} onChange={e => setSearch(e.target.value)}
          style={{ padding:'9px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', fontSize:'13px', outline:'none', flex:'1', maxWidth:'320px' }} />
        <div style={{ fontSize:'13px', color:'var(--ink-64748b)' }}>{filtered.length} employees</div>
      </div>

      <div className="v2-card">
        <table className="v2-table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Department</th>
              <th>Designation</th>
              <th>Annual CTC</th>
              <th>Basic/month</th>
              <th>Bank Status</th>
              <th style={{ textAlign:'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" style={{ textAlign:'center', padding:'40px', color:'#94a3b8' }}>Loading salary data…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign:'center', padding:'40px', color:'#94a3b8' }}>No salary data found.</td></tr>
            ) : filtered.map(emp => {
              const sc = statusBadge(emp.bank_verification_status);
              return (
                <tr key={emp.user_id}>
                  <td style={{ fontWeight:600, color:'var(--ink-0f172a)' }}>{emp.first_name} {emp.last_name}
                    <div style={{ fontSize:'11px', color:'#94a3b8', fontWeight:400 }}>{emp.employee_id}</div>
                  </td>
                  <td>{emp.department || '—'}</td>
                  <td>{emp.designation || '—'}</td>
                  <td style={{ fontWeight:600 }}>{fmtCurrency(emp.ctc)}</td>
                  <td>{fmtCurrency(emp.base_salary)}</td>
                  <td><span style={{ padding:'3px 8px', borderRadius:'4px', fontSize:'12px', fontWeight:600, ...sc }}>{emp.bank_verification_status || 'Pending'}</span></td>
                  <td style={{ textAlign:'right' }}>
                    <button className="btn-v2 primary" onClick={() => handleEdit(emp)}>Edit Salary</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
