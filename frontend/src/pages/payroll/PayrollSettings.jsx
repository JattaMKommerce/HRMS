import React, { useState, useEffect } from 'react';
import { settingsApi } from '../../services/settingsApi';
import { CheckCircle } from 'lucide-react';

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

/** A payroll rule with its enable/disable switch; its figures show while it is on. */
function Rule({ title, text, on, onChange, children }) {
  return (
    <div style={{ padding: '16px 20px', borderRadius: '10px', background: on ? 'var(--bg-eff6ff)' : 'var(--bg-f8fafc)', border: `1px solid ${on ? 'var(--line-bfdbfe)' : 'var(--line-e2e8f0)'}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--ink-0f172a)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            {title}
            <span style={{ padding: '2px 8px', borderRadius: '12px', fontSize: '11px', background: on ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)', color: on ? 'var(--ink-15803d)' : 'var(--ink-b91c1c)' }}>{on ? 'ENABLED' : 'DISABLED'}</span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--ink-64748b)' }}>{text}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label={title} onClick={() => onChange(on ? 0 : 1)}
          style={{ position: 'relative', width: '52px', height: '28px', flexShrink: 0, border: 0, borderRadius: '28px', cursor: 'pointer', backgroundColor: on ? '#2563eb' : '#94a3b8', transition: 'background-color .2s' }}>
          <span style={{ position: 'absolute', top: '3px', left: on ? '27px' : '3px', width: '22px', height: '22px', borderRadius: '50%', backgroundColor: '#ffffff', transition: 'left .2s' }} />
        </button>
      </div>
      {on && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '16px', marginTop: '14px' }}>{children}</div>}
    </div>
  );
}

export default function PayrollSettings() {
  const [activeTab, setActiveTab] = useState('Payroll Cycle');
  const [toast, setToast] = useState(null);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState({
    payroll_cycle: 'Monthly',
    pay_date: 'Last day of the month',
    pf_percentage: 12,
    esic_percentage: 0.75,
    professional_tax: 200,
    overtime_multiplier: 1.5,
    late_deduction_after_minutes: 15,
    working_hours_per_day: 8,
    working_days_per_week: 5,
  });

  useEffect(() => {
    settingsApi.getSettings().then(res => {
      if (res.data.success) {
        const d = res.data.data;
        const extra = d.settings_data || {};
        setSettings(prev => ({ ...prev, ...d, ...extra }));
      }
    }).catch(() => {});
  }, []);

  const s = (k, v) => setSettings(prev => ({ ...prev, [k]: v }));

  const handleSave = async () => {
    setSaving(true);
    try {
      await settingsApi.updateSettings(settings);
      setToast({ msg: 'Payroll settings saved!', type: 'success' });
    } catch (err) {
      setToast({ msg: err.response?.data?.message || 'Failed to save', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = { width:'100%', boxSizing:'border-box', padding:'10px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px', outline:'none' };
  const labelStyle = { display:'block', marginBottom:'6px', fontWeight:600, fontSize:'13px', color:'var(--ink-374151)' };

  const isOn = (k) => [true, 1, '1'].includes(settings[k]);

  const TABS = ['Payroll Cycle', 'Salary Components', 'Deduction Rules', 'Tax Settings'];

  return (
    <div style={{ display:'flex', gap:'24px 32px', flexWrap:'wrap' }}>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div style={{ flex:'1 1 180px', maxWidth:'100%', display:'flex', flexDirection:'column', gap:'4px' }}>
        {TABS.map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className="btn-v2 secondary" style={{ justifyContent:'flex-start',
              background: activeTab === tab ? 'var(--bg-eff6ff)' : undefined,
              color: activeTab === tab ? 'var(--ink-2563eb)' : undefined,
              borderColor: activeTab === tab ? 'var(--line-bfdbfe)' : undefined }}>
            {tab}
          </button>
        ))}
      </div>

      <div className="v2-card" style={{ flex:'4 1 300px', minWidth:0, padding:'24px' }}>
        {activeTab === 'Payroll Cycle' && (
          <>
            <h3 style={{ margin:'0 0 24px', fontSize:'18px' }}>Payroll Cycle Configuration</h3>
            <div style={{ display:'grid', gap:'20px' }}>
              <div>
                <label style={labelStyle}>Payment Frequency</label>
                <select style={inputStyle} value={settings.payroll_cycle || 'Monthly'} onChange={e => s('payroll_cycle', e.target.value)}>
                  <option>Monthly</option><option>Bi-Weekly</option><option>Weekly</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Pay Date</label>
                <select style={inputStyle} value={settings.pay_date || 'Last day of the month'} onChange={e => s('pay_date', e.target.value)}>
                  <option>Last day of the month</option>
                  <option>1st of the month</option>
                  <option>5th of the month</option>
                  <option>10th of the month</option>
                  <option>15th of the month</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Working Days per Week</label>
                <select style={inputStyle} value={settings.working_days_per_week || 5} onChange={e => s('working_days_per_week', e.target.value)}>
                  <option value={5}>5 days</option><option value={5.5}>5.5 days</option><option value={6}>6 days</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Working Hours per Day</label>
                <input type="number" style={inputStyle} value={settings.working_hours_per_day || 8} min={4} max={12} onChange={e => s('working_hours_per_day', e.target.value)} />
              </div>
            </div>
          </>
        )}

        {activeTab === 'Deduction Rules' && (
          <>
            <h3 style={{ margin:'0 0 24px', fontSize:'18px' }}>Deduction Rules</h3>
            <div style={{ display:'grid', gap:'20px' }}>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '16px 20px',
                background: settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? 'var(--bg-eff6ff)' : 'var(--bg-f8fafc)',
                borderRadius: '10px',
                border: `1px solid ${settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? 'var(--line-bfdbfe)' : 'var(--line-e2e8f0)'}`
              }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--ink-0f172a)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>Provident Fund (PF) Compliance</span>
                    <span style={{
                      padding: '2px 8px',
                      borderRadius: '12px',
                      fontSize: '11px',
                      fontWeight: 700,
                      backgroundColor: settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)',
                      color: settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? 'var(--ink-15803d)' : 'var(--ink-b91c1c)'
                    }}>
                      {settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--ink-64748b)' }}>
                    When enabled, EPFO statutory contributions (12% Employee + 12% Employer split into 8.33% EPS and 3.67% EPF) are applied. When disabled, PF deduction is ₹0 across all payroll runs.
                  </p>
                </div>
                <label style={{ position: 'relative', display: 'inline-block', width: '52px', height: '28px', flexShrink: 0, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    id="pf-enable-toggle"
                    checked={settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false}
                    onChange={e => s('is_pf_enabled', e.target.checked ? 1 : 0)}
                    style={{ opacity: 0, width: 0, height: 0 }}
                  />
                  <span style={{
                    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? '#2563eb' : '#cbd5e1',
                    transition: '.3s', borderRadius: '28px'
                  }}>
                    <span style={{
                      position: 'absolute', content: '""', height: '22px', width: '22px',
                      left: settings.is_pf_enabled !== 0 && settings.is_pf_enabled !== false ? '26px' : '4px',
                      bottom: '3px', backgroundColor: 'var(--bg-ffffff)', transition: '.3s', borderRadius: '50%',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                    }} />
                  </span>
                </label>
              </div>

              <div>
                <label style={labelStyle}>PF Employee Contribution (%)</label>
                <input type="number" step="0.1" style={inputStyle} value={settings.pf_percentage || 12} disabled={settings.is_pf_enabled === 0 || settings.is_pf_enabled === false} onChange={e => s('pf_percentage', e.target.value)} />
                <p style={{ margin:'4px 0 0', fontSize:'12px', color:'#94a3b8' }}>Deducted from employee salary. Default: 12% of Basic Salary (capped at ₹15,000 basic)</p>
              </div>
              <Rule title="ESI" on={isOn('is_esi_enabled')} onChange={v => s('is_esi_enabled', v)}
                text="When enabled, ESI is deducted from employees whose salary is ₹21,000 a month or less.">
                <label style={labelStyle}>Employee contribution (%)
                  <input type="number" step="0.01" min={0} max={100} style={{ ...inputStyle, marginTop: 6 }} value={settings.esic_percentage ?? 0.75} onChange={e => s('esic_percentage', e.target.value)} /></label>
              </Rule>
              <Rule title="Professional Tax" on={isOn('is_professional_tax_enabled')} onChange={v => s('is_professional_tax_enabled', v)}
                text="When enabled, a fixed amount is deducted each month from salaries at or above the limit. Both depend on your state.">
                <label style={labelStyle}>Amount per month (₹)
                  <input type="number" min={0} style={{ ...inputStyle, marginTop: 6 }} value={settings.professional_tax ?? 200} onChange={e => s('professional_tax', e.target.value)} /></label>
                <label style={labelStyle}>For salaries from (₹ per month)
                  <input type="number" min={0} style={{ ...inputStyle, marginTop: 6 }} value={settings.professional_tax_min_salary ?? 25000} onChange={e => s('professional_tax_min_salary', e.target.value)} /></label>
              </Rule>
              <Rule title="Overtime Pay" on={isOn('is_overtime_enabled')} onChange={v => s('is_overtime_enabled', v)}
                text="When enabled, time worked beyond the full shift is paid, once it is 30 minutes or more in a day. If HR adds overtime under Bonuses & adjustments, only that amount is paid.">
                <label style={labelStyle}>Rate (1.5 = one and a half times the hourly pay)
                  <input type="number" step="0.1" min={1} max={5} style={{ ...inputStyle, marginTop: 6 }} value={settings.overtime_multiplier ?? 1.5} onChange={e => s('overtime_multiplier', e.target.value)} /></label>
              </Rule>
              <div>
                <label style={labelStyle}>Late Deduction After (minutes)</label>
                <input type="number" style={inputStyle} value={settings.late_deduction_after_minutes || 15} min={0} max={60} onChange={e => s('late_deduction_after_minutes', e.target.value)} />
                <p style={{ margin:'4px 0 0', fontSize:'12px', color:'#94a3b8' }}>Minutes of grace before marking attendance as late</p>
              </div>
            </div>
          </>
        )}

        {activeTab === 'Tax Settings' && (
          <>
            <h3 style={{ margin:'0 0 24px', fontSize:'18px' }}>Tax Configuration</h3>
            <div style={{ background:'var(--bg-eff6ff)', borderRadius:'10px', padding:'16px', marginBottom:'20px', fontSize:'13px', color:'var(--ink-2563eb)' }}>
              ℹ️ TDS and income tax calculations are based on applicable Indian tax slabs. Contact your CA for customization.
            </div>
            <div style={{ display:'grid', gap:'16px' }}>
              {[
                { label:'Tax Regime', value:'New Tax Regime (2024-25)', note:'Old regime available on employee request' },
                { label:'TDS Calculation', value:'Monthly basis (annual projected)', note:'Calculated based on projected annual income' },
                { label:'Form 16 Generation', value:'End of Financial Year (April)', note:'Auto-generated at FY close' },
              ].map(item => (
                <div key={item.label} style={{ padding:'14px', background:'var(--bg-f8fafc)', borderRadius:'8px', border:'1px solid var(--line-e5e7eb)' }}>
                  <div style={{ fontWeight:600, fontSize:'14px', color:'var(--ink-0f172a)', marginBottom:'4px' }}>{item.label}</div>
                  <div style={{ fontSize:'13px', color:'var(--ink-2563eb)' }}>{item.value}</div>
                  <div style={{ fontSize:'12px', color:'#94a3b8', marginTop:'2px' }}>{item.note}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {activeTab === 'Salary Components' && (
          <>
            <h3 style={{ margin:'0 0 24px', fontSize:'18px' }}>Salary Components</h3>
            <div style={{ display:'grid', gap:'12px' }}>
              {[
                { name:'Basic Salary', pct:'40-50% of CTC', type:'Earning', taxable:'Partially' },
                { name:'House Rent Allowance (HRA)', pct:'20% of CTC', type:'Earning', taxable:'Partially (Section 10)' },
                { name:'Special Allowance', pct:'Remaining', type:'Earning', taxable:'Fully' },
                { name:'Medical Allowance', pct:'₹1,250/mo', type:'Earning', taxable:'Exempt up to ₹15,000/yr' },
                { name:'Provident Fund (PF)', pct:'12% of Basic', type:'Deduction', taxable:'Tax-exempt under 80C' },
                { name:'Professional Tax', pct:'₹200/mo', type:'Deduction', taxable:'Deductible' },
                { name:'Loss of Pay (LOP)', pct:'Per absent day', type:'Deduction', taxable:'N/A' },
              ].map(comp => (
                <div key={comp.name} style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(110px, 1fr))', gap:'12px', padding:'12px', border:'1px solid var(--line-e5e7eb)', borderRadius:'8px', fontSize:'13px', alignItems:'center' }}>
                  <div style={{ fontWeight:600, color:'var(--ink-0f172a)' }}>{comp.name}</div>
                  <div style={{ color:'var(--ink-64748b)' }}>{comp.pct}</div>
                  <div><span style={{ padding:'2px 8px', borderRadius:'4px', fontSize:'11px', fontWeight:600, background: comp.type === 'Earning' ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)', color: comp.type === 'Earning' ? 'var(--ink-059669)' : 'var(--ink-ef4444)' }}>{comp.type}</span></div>
                  <div style={{ color:'#94a3b8', fontSize:'12px' }}>{comp.taxable}</div>
                </div>
              ))}
            </div>
          </>
        )}

        <div style={{ display:'flex', gap:'12px', justifyContent:'flex-end', marginTop:'32px', paddingTop:'24px', borderTop:'1px solid var(--line-e5e7eb)' }}>
          <button className="btn-v2 secondary" onClick={() => window.location.reload()}>Reset</button>
          <button className="btn-v2 primary" onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save Changes'}</button>
        </div>
      </div>
    </div>
  );
}
