import { formatDay } from '../../utils/dateTime';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderOpen, Search, CheckCircle2, AlertCircle, Upload, Bell, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { documentApi } from '../../services/documentApi';
import { getFileUrl } from '../../services/api';

// Document type saved when HR uploads a missing item from this screen.
const UPLOAD_TYPE = { aadhaar: 'id_proof', pan: 'pan', resume: 'resume', education: 'educational', bank: 'bank_proof', experience: 'experience', photo: null };

/**
 * Onboarding documents for every employee: what is submitted (green) and what is still pending (red).
 * HR can upload a missing document straight from here or send the employee a reminder.
 */
export default function Documents() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('pending');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState('');
  const fileInput = useRef(null);
  const uploadFor = useRef(null);

  const say = (text, ok = true) => { setToast({ text, ok }); setTimeout(() => setToast(null), 3500); };

  const load = useCallback(async () => {
    try {
      const res = await documentApi.getChecklist();
      setRows(res.data?.data || []);
      setSummary(res.data?.summary || null);
    } catch {
      say('Could not load documents', false);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(r => (filter === 'pending' ? r.pending > 0 : true)
      && (!q || `${r.name} ${r.employee_code} ${r.department_name || ''}`.toLowerCase().includes(q)));
  }, [rows, filter, query]);

  const remind = async (r) => {
    setBusy(`remind-${r.employee_id}`);
    try { const res = await documentApi.remind(r.employee_id); say(res.data?.message || 'Reminder sent'); }
    catch (err) { say(err.response?.data?.message || 'Could not send the reminder', false); }
    finally { setBusy(''); }
  };

  const pickFile = (r, item) => {
    if (item.key === 'photo') { navigate(`/app/employees/${r.employee_id}`); return; }
    uploadFor.current = { r, item };
    fileInput.current?.click();
  };
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = uploadFor.current;
    if (!file || !target) return;
    setBusy(`up-${target.r.employee_id}-${target.item.key}`);
    try {
      await documentApi.upload(target.r.employee_id, UPLOAD_TYPE[target.item.key], file, `${target.item.label} - ${target.r.name}`);
      say(`${target.item.label} uploaded for ${target.r.name}`);
      await load();
    } catch (err) { say(err.response?.data?.message || 'Upload failed', false); }
    finally { setBusy(''); }
  };

  const fmt = d => (d ? formatDay(d) : '—');

  return (
    <div style={{ padding: '24px', maxWidth: '1200px', margin: '0 auto' }}>
      <input ref={fileInput} type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" style={{ display: 'none' }} onChange={onFile} />
      {toast && (
        <div style={{ position: 'fixed', top: '20px', right: '24px', zIndex: 9999, padding: '12px 18px', borderRadius: '8px', fontSize: '14px', fontWeight: 500,
          background: toast.ok ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)', color: toast.ok ? 'var(--ink-047857)' : 'var(--ink-b91c1c)', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>{toast.text}</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
        <FolderOpen size={22} color="#2563eb" />
        <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--ink-0f172a)' }}>Documents</h1>
      </div>
      <p style={{ margin: '0 0 18px', color: 'var(--ink-64748b)', fontSize: '14px' }}>Onboarding documents for each employee. Red means still pending.</p>

      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '18px' }}>
          {[
            { label: 'Employees', value: summary.employees, color: 'var(--ink-2563eb)', bg: 'var(--bg-eff6ff)' },
            { label: 'With pending documents', value: summary.with_pending, color: 'var(--ink-dc2626)', bg: 'var(--bg-fef2f2)' },
            { label: 'Documents pending', value: summary.pending_items, color: 'var(--ink-dc2626)', bg: 'var(--bg-fef2f2)' },
            { label: 'Fully complete', value: summary.employees - summary.with_pending, color: 'var(--ink-059669)', bg: 'var(--bg-ecfdf5)' }
          ].map(k => (
            <div key={k.label} style={{ background: 'var(--bg-ffffff)', border: '1px solid var(--line-e5e7eb)', borderRadius: '12px', padding: '14px 16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--ink-64748b)' }}>{k.label}</div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: k.color }}>{k.value}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search employee, code or department"
            style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px 9px 32px', border: '1px solid var(--line-d1d5db)', borderRadius: '8px', fontSize: '13px' }} />
        </div>
        <div style={{ display: 'flex', gap: '4px', background: 'var(--bg-f1f5f9)', padding: '3px', borderRadius: '8px' }}>
          {[['pending', 'Pending only'], ['all', 'All employees']].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setFilter(k)}
              style={{ border: 'none', borderRadius: '6px', padding: '6px 12px', fontSize: '12px', cursor: 'pointer', fontWeight: filter === k ? 700 : 500,
                background: filter === k ? 'var(--bg-ffffff)' : 'transparent', color: filter === k ? 'var(--ink-0f172a)' : 'var(--ink-64748b)' }}>{label}</button>
          ))}
        </div>
      </div>

      <div style={{ background: 'var(--bg-ffffff)', border: '1px solid var(--line-e5e7eb)', borderRadius: '12px', overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: '48px', textAlign: 'center', color: '#94a3b8' }}>Loading…</div>
        ) : shown.length === 0 ? (
          <div style={{ padding: '48px', textAlign: 'center', color: 'var(--ink-64748b)', fontSize: '14px' }}>
            {filter === 'pending' ? 'Every employee has submitted all their documents.' : 'No employees found.'}
          </div>
        ) : shown.map(r => {
          const expanded = open === r.employee_id;
          return (
            <div key={r.employee_id} style={{ borderBottom: '1px solid var(--line-f1f5f9)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '14px 16px', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setOpen(expanded ? null : r.employee_id)} aria-label="Show details"
                  style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, color: 'var(--ink-64748b)' }}>
                  {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </button>
                <div style={{ minWidth: '200px', flex: '0 0 220px', cursor: 'pointer' }} onClick={() => setOpen(expanded ? null : r.employee_id)}>
                  <div style={{ fontWeight: 700, color: 'var(--ink-0f172a)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {r.pending > 0 && <AlertCircle size={15} color="#dc2626" />}{r.name}
                  </div>
                  <div style={{ fontSize: '12px', color: '#94a3b8' }}>{r.employee_code}{r.department_name ? ` · ${r.department_name}` : ''} · joined {fmt(r.joining_date)}</div>
                </div>
                <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {r.items.map(i => (
                    <span key={i.key} title={i.done ? 'Submitted' : 'Pending'}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 9px', borderRadius: '999px', fontSize: '12px', fontWeight: 600,
                        background: i.done ? 'var(--bg-ecfdf5)' : 'var(--bg-fef2f2)', color: i.done ? 'var(--ink-047857)' : 'var(--ink-dc2626)', border: `1px solid ${i.done ? 'var(--line-a7f3d0)' : 'var(--line-fecaca)'}` }}>
                      {i.done ? <CheckCircle2 size={12} /> : <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#dc2626' }} />}
                      {i.label}{i.done ? '' : ' · pending'}
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: r.pending ? 'var(--ink-dc2626)' : 'var(--ink-059669)' }}>{r.total - r.pending}/{r.total}</span>
                  {r.pending > 0 && (
                    <button type="button" onClick={() => remind(r)} disabled={busy === `remind-${r.employee_id}`}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 10px', border: '1px solid var(--line-d1d5db)', borderRadius: '6px', background: 'var(--bg-ffffff)', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>
                      <Bell size={13} /> {busy === `remind-${r.employee_id}` ? 'Sending…' : 'Remind'}
                    </button>
                  )}
                </div>
              </div>

              {expanded && (
                <div style={{ padding: '0 16px 16px 48px', display: 'grid', gap: '6px' }}>
                  {r.items.map(i => (
                    <div key={i.key} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px', borderRadius: '8px', background: i.done ? 'var(--bg-f8fafc)' : 'var(--bg-fef2f2)', fontSize: '13px' }}>
                      {i.done ? <CheckCircle2 size={16} color="#059669" /> : <AlertCircle size={16} color="#dc2626" />}
                      <span style={{ flex: 1, color: i.done ? 'var(--ink-334155)' : 'var(--ink-b91c1c)', fontWeight: i.done ? 500 : 600 }}>{i.label}{i.done ? '' : ' (pending)'}</span>
                      {i.done && i.file_url && (
                        <a href={getFileUrl(i.file_url)} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--ink-2563eb)', fontSize: '12px', fontWeight: 600 }}>
                          View <ExternalLink size={12} /></a>
                      )}
                      {!i.done && (
                        <button type="button" onClick={() => pickFile(r, i)} disabled={busy === `up-${r.employee_id}-${i.key}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', border: 'none', borderRadius: '6px', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>
                          <Upload size={12} /> {busy === `up-${r.employee_id}-${i.key}` ? 'Uploading…' : i.key === 'photo' ? 'Add on profile' : 'Upload'}
                        </button>
                      )}
                    </div>
                  ))}
                  {r.other_documents.length > 0 && (
                    <div style={{ fontSize: '12px', color: 'var(--ink-64748b)', marginTop: '4px' }}>
                      Other documents: {r.other_documents.map((d, n) => (
                        <span key={d.id}>{n ? ', ' : ''}<a href={getFileUrl(d.file_url)} target="_blank" rel="noreferrer" style={{ color: 'var(--ink-2563eb)' }}>{d.title}</a></span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
