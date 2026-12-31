import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Settings as SettingsIcon, Building, Clock, IndianRupee,
  Bell, Shield, Trash2, Plus, ArrowLeft, Save, CheckCircle, X, Users
} from 'lucide-react';
import { settingsApi } from '../../services/settingsApi';

function Toast({ msg, type = 'success', onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div style={{ position:'fixed', top:'20px', right:'24px', zIndex:9999, padding:'12px 20px',
      borderRadius:'8px', fontSize:'14px', fontWeight:500, backgroundColor: type === 'success' ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)',
      color: type === 'success' ? 'var(--ink-059669)' : 'var(--ink-ef4444)', boxShadow:'0 4px 12px rgba(0,0,0,0.1)',
      display:'flex', alignItems:'center', gap:'8px', border:`1px solid ${type === 'success' ? '#6ee7b7' : 'var(--line-fca5a5)'}` }}>
      <CheckCircle size={16} /> {msg}
    </div>
  );
}

const SECTIONS = [
  { id: 'company', label: 'Company Profile', icon: Building },
  { id: 'working', label: 'Working Hours', icon: Clock },
  { id: 'payroll', label: 'Payroll Config', icon: IndianRupee },
  { id: 'departments', label: 'Departments', icon: Users },
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

export default function Settings() {
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState('company');
  const [toast, setToast] = useState(null);
  const [saving, setSaving] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [settings, setSettings] = useState({
    name: '', industry: '', size: '', website: '', address: '',
    working_days_per_week: 5, working_hours_per_day: 8,
    default_currency: 'INR', financial_year_start: 'April', timezone: 'Asia/Kolkata',
    payroll_cycle: 'Monthly', pay_date: 'Last day of the month',
    pf_percentage: 12, esic_percentage: 0.75, professional_tax: 200,
    overtime_multiplier: 1.5, late_deduction_after_minutes: 15,
    smtp_host: '', smtp_port: 587, smtp_user: '', smtp_from_name: '',
  });

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchData = useCallback(async () => {
    try {
      const [settingsRes, deptsRes] = await Promise.all([
        settingsApi.getSettings(),
        settingsApi.getDepartments(),
      ]);
      if (settingsRes.data.success) {
        const d = settingsRes.data.data;
        const extra = d.settings_data || {};
        setSettings(prev => ({ ...prev, ...d, ...extra }));
      }
      if (deptsRes.data.success) setDepartments(deptsRes.data.data || []);
    } catch (err) { console.error('Settings fetch error:', err); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await settingsApi.updateSettings(settings);
      showToast('Settings saved successfully!');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDept = async (id) => {
    if (!window.confirm('Delete this department? All employees must be reassigned first.')) return;
    try {
      await settingsApi.deleteDepartment(id);
      setDepartments(prev => prev.filter(d => d.id !== id));
      showToast('Department deleted');
    } catch (err) {
      showToast(err.response?.data?.message || 'Cannot delete department with employees', 'error');
    }
  };

  const s = (k, v) => setSettings(prev => ({ ...prev, [k]: v }));

  const inputStyle = { width:'100%', boxSizing:'border-box', padding:'10px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', fontSize:'14px', outline:'none', fontFamily:'inherit' };
  const labelStyle = { display:'block', marginBottom:'6px', fontWeight:600, fontSize:'13px', color:'var(--ink-374151)' };

  return (
    <div style={{ padding:'24px', fontFamily:'"Inter",sans-serif', background:'var(--bg-f8fafc)', minHeight:'100vh' }}>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'24px', flexWrap:'wrap', gap:'16px' }}>
        <div style={{ display:'flex', alignItems:'center', gap:'12px' }}>
          <button onClick={() => navigate(-1)} style={{ display:'inline-flex', alignItems:'center', gap:'6px', padding:'7px 14px', border:'1px solid var(--line-e2e8f0)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer', fontSize:'13px' }}>
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <h1 style={{ margin:'0 0 4px', fontSize:'24px', fontWeight:800, color:'var(--ink-0f172a)', display:'flex', alignItems:'center', gap:'10px' }}>
              <SettingsIcon size={24} color="#2563eb" /> Settings
            </h1>
            <p style={{ margin:0, color:'var(--ink-64748b)', fontSize:'14px' }}>Configure your organization's preferences and defaults.</p>
          </div>
        </div>
        <button onClick={handleSave} disabled={saving}
          style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontSize:'14px', fontWeight:600, display:'flex', alignItems:'center', gap:'8px', opacity: saving ? 0.7 : 1 }}>
          <Save size={16} /> {saving ? 'Saving…' : 'Save Changes'}
        </button>
      </div>

      <div style={{ display:'grid', gridTemplateColumns:'220px 1fr', gap:'20px' }}>
        {/* Left nav */}
        <div style={{ display:'flex', flexDirection:'column', gap:'4px' }}>
          {SECTIONS.map(sec => (
            <button key={sec.id} onClick={() => setActiveSection(sec.id)}
              style={{ display:'flex', alignItems:'center', gap:'10px', padding:'10px 14px', border:'none', borderRadius:'8px', cursor:'pointer', textAlign:'left', fontSize:'13px', fontWeight:600,
                background: activeSection === sec.id ? 'var(--bg-eff6ff)' : 'transparent',
                color: activeSection === sec.id ? 'var(--ink-2563eb)' : 'var(--ink-64748b)' }}>
              <sec.icon size={16} /> {sec.label}
            </button>
          ))}
        </div>

        {/* Right panel */}
        <div style={{ background:'var(--bg-ffffff)', border:'1px solid var(--line-e5e7eb)', borderRadius:'12px', padding:'24px' }}>
          
          {/* Company Profile */}
          {activeSection === 'company' && (
            <div style={{ display:'grid', gap:'20px' }}>
              <h3 style={{ margin:'0 0 4px', fontSize:'18px', fontWeight:700 }}>Company Profile</h3>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px' }}>
                <div><label style={labelStyle}>Company Name</label>
                  <input style={inputStyle} value={settings.name || ''} onChange={e => s('name', e.target.value)} placeholder="Your Company Name" /></div>
                <div><label style={labelStyle}>Industry</label>
                  <select style={inputStyle} value={settings.industry || ''} onChange={e => s('industry', e.target.value)}>
                    <option value="">Select Industry</option>
                    {['Technology','Retail','Manufacturing','Healthcare','Finance','Education','Logistics','Media','Hospitality','Other'].map(i => <option key={i}>{i}</option>)}
                  </select></div>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px' }}>
                <div><label style={labelStyle}>Company Size</label>
                  <select style={inputStyle} value={settings.size || ''} onChange={e => s('size', e.target.value)}>
                    <option value="">Select Size</option>
                    {['1-10','11-50','51-200','201-500','501-1000','1000+'].map(sz => <option key={sz}>{sz}</option>)}
                  </select></div>
                <div><label style={labelStyle}>Website</label>
                  <input style={inputStyle} value={settings.website || ''} onChange={e => s('website', e.target.value)} placeholder="https://yourcompany.com" /></div>
              </div>
              <div><label style={labelStyle}>Office Address</label>
                <textarea style={{ ...inputStyle, resize:'vertical' }} rows={3} value={settings.address || ''} onChange={e => s('address', e.target.value)} placeholder="Full office address" /></div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'20px' }}>
                <div><label style={labelStyle}>Currency</label>
                  <select style={inputStyle} value={settings.default_currency || 'INR'} onChange={e => s('default_currency', e.target.value)}>
                    {['INR','USD','EUR','GBP','AED','SGD'].map(c => <option key={c}>{c}</option>)}
                  </select></div>
                <div><label style={labelStyle}>Financial Year Start</label>
                  <select style={inputStyle} value={settings.financial_year_start || 'April'} onChange={e => s('financial_year_start', e.target.value)}>
                    {['January','April','July','October'].map(m => <option key={m}>{m}</option>)}
                  </select></div>
                <div><label style={labelStyle}>Timezone</label>
                  <select style={inputStyle} value={settings.timezone || 'Asia/Kolkata'} onChange={e => s('timezone', e.target.value)}>
                    {['Asia/Kolkata','UTC','Asia/Dubai','Asia/Singapore','Europe/London','America/New_York'].map(tz => <option key={tz}>{tz}</option>)}
                  </select></div>
              </div>
            </div>
          )}

          {/* Working Hours */}
          {activeSection === 'working' && (
            <div style={{ display:'grid', gap:'20px' }}>
              <h3 style={{ margin:'0 0 4px', fontSize:'18px', fontWeight:700 }}>Working Hours Configuration</h3>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px' }}>
                <div><label style={labelStyle}>Working Days per Week</label>
                  <select style={inputStyle} value={settings.working_days_per_week || 5} onChange={e => s('working_days_per_week', e.target.value)}>
                    {[5, 5.5, 6].map(d => <option key={d}>{d}</option>)}
                  </select></div>
                <div><label style={labelStyle}>Working Hours per Day</label>
                  <input type="number" style={inputStyle} value={settings.working_hours_per_day || 8} min={4} max={12} onChange={e => s('working_hours_per_day', e.target.value)} /></div>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px' }}>
                <div><label style={labelStyle}>Overtime Multiplier</label>
                  <input type="number" step="0.1" style={inputStyle} value={settings.overtime_multiplier || 1.5} min={1} max={3} onChange={e => s('overtime_multiplier', e.target.value)} /></div>
                <div><label style={labelStyle}>Late Deduction After (minutes)</label>
                  <input type="number" style={inputStyle} value={settings.late_deduction_after_minutes || 15} min={0} max={60} onChange={e => s('late_deduction_after_minutes', e.target.value)} /></div>
              </div>
              <div style={{ background:'var(--bg-f0fdf4)', border:'1px solid #6ee7b7', borderRadius:'8px', padding:'14px', fontSize:'13px', color:'var(--ink-059669)' }}>
                💡 Tip: Working days and hours are used for attendance tracking and LOP (Loss of Pay) calculations.
              </div>
            </div>
          )}

          {/* Payroll Config */}
          {activeSection === 'payroll' && (
            <div style={{ display:'grid', gap:'20px' }}>
              <h3 style={{ margin:'0 0 4px', fontSize:'18px', fontWeight:700 }}>Payroll Configuration</h3>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px' }}>
                <div><label style={labelStyle}>Payroll Cycle</label>
                  <select style={inputStyle} value={settings.payroll_cycle || 'Monthly'} onChange={e => s('payroll_cycle', e.target.value)}>
                    {['Monthly','Bi-Weekly','Weekly'].map(c => <option key={c}>{c}</option>)}
                  </select></div>
                <div><label style={labelStyle}>Pay Date</label>
                  <select style={inputStyle} value={settings.pay_date || 'Last day of the month'} onChange={e => s('pay_date', e.target.value)}>
                    {['Last day of the month','1st of the month','5th of the month','10th of the month','15th of the month'].map(d => <option key={d}>{d}</option>)}
                  </select></div>
              </div>
              <div style={{ background:'var(--bg-f8fafc)', borderRadius:'10px', padding:'16px', border:'1px solid var(--line-e5e7eb)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', paddingBottom: '12px', borderBottom: '1px solid var(--line-e2e8f0)' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--ink-374151)' }}>Provident Fund (PF) Compliance</h4>
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--ink-64748b)' }}>
                      Enable or disable statutory PF deductions (12% of basic) organization-wide. ESI, professional tax and overtime are switched on or off under Payroll → Settings → Deduction Rules.
                    </p>
                  </div>
                  <label style={{ position: 'relative', display: 'inline-block', width: '48px', height: '24px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false}
                      onChange={e => s('is_pf_enabled', e.target.checked ? 1 : 0)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? '#2563eb' : '#cbd5e1',
                      transition: '.3s', borderRadius: '24px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '18px', width: '18px',
                        left: settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? '26px' : '3px',
                        bottom: '3px', backgroundColor: 'var(--bg-ffffff)', transition: '.3s', borderRadius: '50%'
                      }} />
                    </span>
                  </label>
                </div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'16px' }}>
                  <div><label style={labelStyle}>PF Contribution (%)</label>
                    <input type="number" step="0.1" style={inputStyle} value={settings.pf_percentage || 12} min={0} max={20} disabled={settings.is_pf_enabled === 0 || settings.is_pf_enabled === false} onChange={e => s('pf_percentage', e.target.value)} /></div>
                  <div><label style={labelStyle}>ESIC Contribution (%)</label>
                    <input type="number" step="0.01" style={inputStyle} value={settings.esic_percentage || 0.75} min={0} max={5} onChange={e => s('esic_percentage', e.target.value)} /></div>
                  <div><label style={labelStyle}>Professional Tax (₹/month)</label>
                    <input type="number" style={inputStyle} value={settings.professional_tax || 200} min={0} onChange={e => s('professional_tax', e.target.value)} /></div>
                </div>
              </div>
              <div style={{ background:'var(--bg-eff6ff)', borderRadius:'10px', padding:'16px', border:'1px solid var(--line-bfdbfe)' }}>
                <h4 style={{ margin:'0 0 14px', fontSize:'14px', fontWeight:700, color:'var(--ink-2563eb)' }}>Email / SMTP Configuration</h4>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px' }}>
                  <div><label style={labelStyle}>SMTP Host</label>
                    <input style={inputStyle} value={settings.smtp_host || ''} onChange={e => s('smtp_host', e.target.value)} placeholder="smtp.gmail.com" /></div>
                  <div><label style={labelStyle}>SMTP Port</label>
                    <input type="number" style={inputStyle} value={settings.smtp_port || 587} onChange={e => s('smtp_port', e.target.value)} /></div>
                  <div><label style={labelStyle}>SMTP Username / Email</label>
                    <input style={inputStyle} value={settings.smtp_user || ''} onChange={e => s('smtp_user', e.target.value)} placeholder="noreply@yourcompany.com" /></div>
                  <div><label style={labelStyle}>From Name</label>
                    <input style={inputStyle} value={settings.smtp_from_name || ''} onChange={e => s('smtp_from_name', e.target.value)} placeholder="JMK HRMS" /></div>
                </div>
              </div>
            </div>
          )}

          {/* Departments */}
          {activeSection === 'departments' && (
            <div>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'20px' }}>
                <h3 style={{ margin:0, fontSize:'18px', fontWeight:700 }}>Departments & Designations</h3>
              </div>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
                <thead>
                  <tr style={{ background:'var(--bg-f9fafb)', borderBottom:'1px solid var(--line-e5e7eb)' }}>
                    {['Department', 'Employees', 'Actions'].map(h => <th key={h} style={{ padding:'12px 16px', textAlign:'left', color:'var(--ink-6b7280)', fontWeight:600 }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {departments.length === 0 ? (
                    <tr><td colSpan="3" style={{ textAlign:'center', padding:'32px', color:'#94a3b8' }}>No departments found. Add employees with departments to see them here.</td></tr>
                  ) : departments.map(d => (
                    <tr key={d.id} style={{ borderBottom:'1px solid var(--line-f3f4f6)' }}>
                      <td style={{ padding:'12px 16px', fontWeight:600, color:'var(--ink-0f172a)' }}>{d.name}</td>
                      <td style={{ padding:'12px 16px', color:'var(--ink-64748b)' }}>{d.employee_count || 0} employees</td>
                      <td style={{ padding:'12px 16px' }}>
                        <button onClick={() => handleDeleteDept(d.id)}
                          disabled={d.employee_count > 0}
                          style={{ padding:'5px 10px', border:'1px solid var(--line-fca5a5)', borderRadius:'6px', background:'var(--bg-ffffff)', cursor: d.employee_count > 0 ? 'not-allowed' : 'pointer', color:'var(--ink-ef4444)', opacity: d.employee_count > 0 ? 0.4 : 1, fontSize:'12px' }}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop:'16px', background:'var(--bg-fef9c3)', borderRadius:'8px', padding:'12px', fontSize:'13px', color:'var(--ink-854d0e)' }}>
                💡 To add new departments, go to <strong>Employees → Add Employee</strong> and type a new department name in the Department field.
              </div>
            </div>
          )}

          {/* Notifications */}
          {activeSection === 'notifications' && (
            <div style={{ display:'grid', gap:'16px' }}>
              <h3 style={{ margin:'0 0 4px', fontSize:'18px', fontWeight:700 }}>Notification Preferences</h3>
              {[
                { key: 'notify_leave_approval', label: 'Leave Approval Notifications', desc: 'Notify employees when their leave is approved or rejected' },
                { key: 'notify_payslip', label: 'Payslip Notifications', desc: 'Notify employees when their payslip is generated' },
                { key: 'notify_attendance', label: 'Attendance Reminders', desc: 'Send reminders for missing attendance or regularization' },
                { key: 'notify_asset', label: 'Asset Assignment Notifications', desc: 'Notify employees when assets are assigned or returned' },
                { key: 'notify_birthday', label: 'Birthday & Anniversary Notifications', desc: 'Auto-post birthday and work anniversary messages' },
                { key: 'notify_announcements', label: 'Announcement Notifications', desc: 'Push notifications for new HR announcements' },
              ].map(item => (
                <div key={item.key} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'14px', background:'var(--bg-f8fafc)', borderRadius:'8px', border:'1px solid var(--line-e5e7eb)' }}>
                  <div>
                    <div style={{ fontWeight:600, fontSize:'14px', color:'var(--ink-0f172a)' }}>{item.label}</div>
                    <div style={{ fontSize:'12px', color:'var(--ink-64748b)', marginTop:'2px' }}>{item.desc}</div>
                  </div>
                  <label style={{ position:'relative', display:'inline-block', width:'44px', height:'24px', flexShrink:0 }}>
                    <input type="checkbox" defaultChecked style={{ opacity:0, width:0, height:0 }} />
                    <span style={{ position:'absolute', cursor:'pointer', inset:0, background:'#2563eb', borderRadius:'24px' }}></span>
                  </label>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
