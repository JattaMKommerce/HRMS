import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Calendar, Download, TrendingUp, TrendingDown, 
  Target, ClipboardList, Clock, AlertTriangle, 
  Star, Award, BarChart2, Plus, RefreshCw,
  X, CheckCircle, User, ArrowLeft
} from 'lucide-react';
import { performanceApi } from '../../../services/performanceApi';
import { getEmployees } from '../../../services/employeeApi';
import './Performance.css';

function Toast({ msg, type = 'success', onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3000); return () => clearTimeout(t); }, [onClose]);
  const bg = type === 'success' ? '#dcfce7' : '#fee2e2';
  const color = type === 'success' ? '#059669' : '#ef4444';
  return (
    <div style={{ position:'fixed', top:'20px', right:'24px', zIndex:9999, padding:'12px 20px',
      borderRadius:'8px', fontSize:'14px', fontWeight:500, backgroundColor:bg, color,
      border:`1px solid ${type === 'success' ? '#6ee7b7' : '#fca5a5'}`, boxShadow:'0 4px 12px rgba(0,0,0,0.1)',
      display:'flex', alignItems:'center', gap:'8px' }}>
      <CheckCircle size={16} /> {msg}
    </div>
  );
}

function CreateCycleModal({ onSave, onClose }) {
  const [form, setForm] = useState({ name: '', cycle_type: 'Annual', start_date: '', end_date: '', description: '' });
  const s = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const is = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid #d1d5db', borderRadius:'6px', fontSize:'13px', outline:'none' };
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'480px', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <h3 style={{ margin:0 }}>Create Review Cycle</h3>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding:'24px', display:'grid', gap:'14px' }}>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Cycle Name *</label>
            <input style={is} placeholder="e.g. Q3 2026 Performance Review" value={form.name} onChange={e => s('name', e.target.value)} /></div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Type</label>
            <select style={is} value={form.cycle_type} onChange={e => s('cycle_type', e.target.value)}>
              {['Annual','Semi-Annual','Quarterly','Monthly','Probation'].map(t => <option key={t}>{t}</option>)}</select></div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Start Date *</label>
              <input type="date" style={is} value={form.start_date} onChange={e => s('start_date', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>End Date *</label>
              <input type="date" style={is} value={form.end_date} onChange={e => s('end_date', e.target.value)} /></div>
          </div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Description</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={2} value={form.description} onChange={e => s('description', e.target.value)} /></div>
        </div>
        <div style={{ padding:'16px 24px', borderTop:'1px solid #e5e7eb', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid #d1d5db', borderRadius:'8px', background:'#fff', cursor:'pointer' }}>Cancel</button>
          <button onClick={() => { if (!form.name || !form.start_date || !form.end_date) { alert('Name and dates required'); return; } onSave(form); }}
            style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontWeight:600 }}>Create Cycle</button>
        </div>
      </div>
    </div>
  );
}

function CreateGoalModal({ employees, cycles, onSave, onClose }) {
  const [form, setForm] = useState({ user_id: '', cycle_id: '', title: '', description: '', target_value: '', unit: '', due_date: '', weight: 1 });
  const s = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const is = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid #d1d5db', borderRadius:'6px', fontSize:'13px', outline:'none' };
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'480px', maxHeight:'90vh', overflowY:'auto', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <h3 style={{ margin:0 }}>Set Goal</h3>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding:'24px', display:'grid', gap:'14px' }}>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Employee *</label>
            <select style={is} value={form.user_id} onChange={e => s('user_id', e.target.value)}>
              <option value="">Select employee…</option>
              {employees.map(e => <option key={e.id} value={e.id}>{e.first_name} {e.last_name}</option>)}</select></div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Review Cycle</label>
            <select style={is} value={form.cycle_id} onChange={e => s('cycle_id', e.target.value)}>
              <option value="">— No cycle —</option>
              {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Goal Title *</label>
            <input style={is} placeholder="e.g. Increase sales by 20%" value={form.title} onChange={e => s('title', e.target.value)} /></div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Description</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={2} value={form.description} onChange={e => s('description', e.target.value)} /></div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Target Value</label>
              <input type="number" style={is} value={form.target_value} onChange={e => s('target_value', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Unit</label>
              <input style={is} placeholder="%, ₹, items…" value={form.unit} onChange={e => s('unit', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Weight</label>
              <input type="number" style={is} min={1} max={10} value={form.weight} onChange={e => s('weight', e.target.value)} /></div>
          </div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Due Date</label>
            <input type="date" style={is} value={form.due_date} onChange={e => s('due_date', e.target.value)} /></div>
        </div>
        <div style={{ padding:'16px 24px', borderTop:'1px solid #e5e7eb', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid #d1d5db', borderRadius:'8px', background:'#fff', cursor:'pointer' }}>Cancel</button>
          <button onClick={() => { if (!form.user_id || !form.title) { alert('Employee and goal title required'); return; } onSave(form); }}
            style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontWeight:600 }}>Set Goal</button>
        </div>
      </div>
    </div>
  );
}


const COMPETENCIES = ['Quality of work', 'Communication', 'Teamwork', 'Punctuality & discipline', 'Ownership & initiative'];
const REVIEW_TYPES = ['Manager Review', 'Monthly Review', 'Quarterly Review', 'Annual Review', 'Probation Review'];

function StarInput({ value, onChange, size = 22 }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  return (
    <span style={{ display:'inline-flex', gap:'3px', alignItems:'center' }} onMouseLeave={() => setHover(0)}>
      {[1,2,3,4,5].map(i => (
        <button key={i} type="button" aria-label={`${i} star${i > 1 ? 's' : ''}`} onClick={() => onChange(i === value ? 0 : i)} onMouseEnter={() => setHover(i)}
          style={{ background:'none', border:'none', padding:0, cursor:'pointer', lineHeight:0 }}>
          <Star size={size} color="#f59e0b" fill={shown >= i ? '#f59e0b' : 'none'} />
        </button>
      ))}
    </span>
  );
}

function Stars({ value, size = 13 }) {
  const v = Number(value) || 0;
  return (
    <span style={{ display:'inline-flex', gap:'2px', alignItems:'center' }}>
      {[1,2,3,4,5].map(i => <Star key={i} size={size} color="#f59e0b" fill={v >= i ? '#f59e0b' : v >= i - 0.5 ? '#fde68a' : 'none'} />)}
      <strong style={{ marginLeft:'5px', fontSize:'12px' }}>{v ? v.toFixed(1) : '—'}</strong>
    </span>
  );
}

function GiveReviewModal({ employees, cycles, review, onSave, onClose }) {
  const [form, setForm] = useState({
    user_id: review?.user_id ? String(review.user_id) : '', cycle_id: review?.cycle_id ? String(review.cycle_id) : '',
    review_type: review?.review_type || 'Manager Review', overall_rating: 0,
    ratings: Object.fromEntries(COMPETENCIES.map(c => [c, 0])), strengths: '', improvements: '', comments: ''
  });
  const [saving, setSaving] = useState(false);
  const s = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const is = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid #d1d5db', borderRadius:'6px', fontSize:'13px', outline:'none' };
  const lab = { fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' };

  const submit = async () => {
    if (!form.user_id) { alert('Please choose the employee'); return; }
    if (!form.overall_rating) { alert('Please give an overall rating (1 to 5 stars)'); return; }
    setSaving(true);
    try {
      await onSave({
        reviewId: review?.id, user_id: form.user_id, cycle_id: form.cycle_id || null, review_type: form.review_type,
        overall_rating: form.overall_rating, strengths: form.strengths, improvements: form.improvements, comments: form.comments,
        competencies: COMPETENCIES.filter(c => form.ratings[c]).map(c => ({ name: c, rating: form.ratings[c] }))
      });
    } finally { setSaving(false); }
  };

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'560px', maxHeight:'92vh', display:'flex', flexDirection:'column', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            <h3 style={{ margin:0 }}>Give Performance Review</h3>
            <div style={{ fontSize:'12px', color:'#64748b', marginTop:'3px' }}>The employee is notified and can read it in their portal under My Performance.</div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding:'20px 24px', display:'grid', gap:'14px', overflowY:'auto' }}>
          <div><label style={lab}>Employee *</label>
            <select style={is} value={form.user_id} disabled={!!review} onChange={e => s('user_id', e.target.value)}>
              <option value="">Select employee…</option>
              {review && !employees.some(e => String(e.id) === String(review.user_id)) && (
                <option value={String(review.user_id)}>{review.employee_first} {review.employee_last}</option>
              )}
              {employees.map(e => <option key={e.id} value={e.id}>{e.first_name} {e.last_name}{e.employee_code ? ` (${e.employee_code})` : ''}</option>)}</select></div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={lab}>Review type</label>
              <select style={is} value={form.review_type} onChange={e => s('review_type', e.target.value)}>
                {REVIEW_TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
            <div><label style={lab}>Review cycle</label>
              <select style={is} value={form.cycle_id} onChange={e => s('cycle_id', e.target.value)}>
                <option value="">— No cycle —</option>
                {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          </div>
          <div><label style={lab}>Overall rating *</label>
            <StarInput value={form.overall_rating} onChange={v => s('overall_rating', v)} size={28} /></div>
          <div>
            <label style={lab}>Ratings by area <span style={{ fontWeight:400, color:'#94a3b8' }}>(optional)</span></label>
            <div style={{ display:'grid', gap:'6px', background:'#f8fafc', borderRadius:'8px', padding:'10px 12px' }}>
              {COMPETENCIES.map(c => (
                <div key={c} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', fontSize:'13px' }}>
                  <span>{c}</span>
                  <StarInput value={form.ratings[c]} size={18} onChange={v => setForm(f => ({ ...f, ratings: { ...f.ratings, [c]: v } }))} />
                </div>
              ))}
            </div>
          </div>
          <div><label style={lab}>Strengths</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={2} placeholder="What the employee does well" value={form.strengths} onChange={e => s('strengths', e.target.value)} /></div>
          <div><label style={lab}>Areas to improve</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={2} placeholder="Where they can grow, with specific suggestions" value={form.improvements} onChange={e => s('improvements', e.target.value)} /></div>
          <div><label style={lab}>Overall comments</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={3} value={form.comments} onChange={e => s('comments', e.target.value)} /></div>
        </div>
        <div style={{ padding:'16px 24px', borderTop:'1px solid #e5e7eb', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid #d1d5db', borderRadius:'8px', background:'#fff', cursor:'pointer' }}>Cancel</button>
          <button onClick={submit} disabled={saving}
            style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor: saving ? 'wait' : 'pointer', fontWeight:600, opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Sending…' : 'Send review to employee'}</button>
        </div>
      </div>
    </div>
  );
}

function ViewReviewModal({ review, onClose }) {
  const block = (title, text) => text ? (
    <div><div style={{ fontSize:'12px', fontWeight:700, color:'#64748b', textTransform:'uppercase', marginBottom:'3px' }}>{title}</div>
      <div style={{ fontSize:'14px', color:'#334155', whiteSpace:'pre-wrap', lineHeight:1.6 }}>{text}</div></div>
  ) : null;
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'540px', maxHeight:'90vh', overflowY:'auto', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb', display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
          <div>
            <h3 style={{ margin:0 }}>{review.employee_first} {review.employee_last}</h3>
            <div style={{ fontSize:'12px', color:'#64748b', marginTop:'3px' }}>{review.review_type}{review.cycle_name ? ` · ${review.cycle_name}` : ''} · by {review.reviewer_first} {review.reviewer_last}</div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding:'20px 24px', display:'grid', gap:'14px' }}>
          <div style={{ display:'flex', alignItems:'center', gap:'10px' }}><strong style={{ fontSize:'13px' }}>Overall</strong><Stars value={review.overall_rating} size={16} /></div>
          {review.competencies?.length > 0 && (
            <div style={{ display:'grid', gap:'6px', background:'#f8fafc', borderRadius:'8px', padding:'10px 12px' }}>
              {review.competencies.map(c => (
                <div key={c.name} style={{ display:'flex', justifyContent:'space-between', fontSize:'13px' }}><span>{c.name}</span><Stars value={c.rating} /></div>
              ))}
            </div>
          )}
          {block('Strengths', review.strengths)}
          {block('Areas to improve', review.improvements)}
          {block('Comments', review.comments)}
          <div style={{ padding:'10px 12px', borderRadius:'8px', fontSize:'13px', background: review.employee_acknowledged_at ? '#ecfdf5' : '#fffbeb', color: review.employee_acknowledged_at ? '#047857' : '#b45309' }}>
            {review.employee_acknowledged_at
              ? <>Employee acknowledged this review.{review.employee_comment && <div style={{ color:'#334155', marginTop:'4px' }}>Their reply: "{review.employee_comment}"</div>}</>
              : 'Sent to the employee. Not acknowledged yet.'}
          </div>
        </div>
      </div>
    </div>
  );
}

const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

function StartPipModal({ employees, onSave, onClose }) {
  const [form, setForm] = useState({ user_id: '', reason: '', expectations: '', review_date: inDays(30) });
  const [saving, setSaving] = useState(false);
  const s = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const is = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid #d1d5db', borderRadius:'6px', fontSize:'13px', outline:'none' };
  const lab = { fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' };
  const submit = async () => {
    if (!form.user_id || !form.expectations.trim() || !form.review_date) { alert('Choose the employee, say what needs to improve, and pick a review date'); return; }
    setSaving(true);
    try { await onSave(form); } finally { setSaving(false); }
  };
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'520px', maxHeight:'92vh', overflowY:'auto', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            <h3 style={{ margin:0 }}>Start Improvement Plan (PIP)</h3>
            <div style={{ fontSize:'12px', color:'#64748b', marginTop:'3px' }}>The employee is informed. You are reminded on the review date.</div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding:'20px 24px', display:'grid', gap:'14px' }}>
          <div><label style={lab}>Employee *</label>
            <select style={is} value={form.user_id} onChange={e => s('user_id', e.target.value)}>
              <option value="">Select employee…</option>
              {employees.map(e => <option key={e.id} value={e.id}>{e.first_name} {e.last_name}{e.employee_code ? ` (${e.employee_code})` : ''}</option>)}</select></div>
          <div><label style={lab}>Why (what has not been working)</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={2} value={form.reason} onChange={e => s('reason', e.target.value)} placeholder="e.g. Sales targets missed for 3 months" /></div>
          <div><label style={lab}>What must improve *</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={3} value={form.expectations} onChange={e => s('expectations', e.target.value)} placeholder="Clear, measurable goals, e.g. reach 80% of monthly target; submit daily reports on time" /></div>
          <div><label style={lab}>Review on *</label>
            <div style={{ display:'flex', gap:'8px', alignItems:'center', flexWrap:'wrap' }}>
              {[30, 60, 90].map(n => (
                <button key={n} type="button" onClick={() => s('review_date', inDays(n))}
                  style={{ padding:'7px 12px', borderRadius:'6px', fontSize:'12px', cursor:'pointer', fontWeight:600,
                    border: form.review_date === inDays(n) ? '1px solid #2563eb' : '1px solid #d1d5db',
                    background: form.review_date === inDays(n) ? '#eff6ff' : '#fff', color: form.review_date === inDays(n) ? '#2563eb' : '#334155' }}>{n} days</button>
              ))}
              <input type="date" style={{ ...is, width:'auto' }} value={form.review_date} onChange={e => s('review_date', e.target.value)} />
            </div></div>
        </div>
        <div style={{ padding:'16px 24px', borderTop:'1px solid #e5e7eb', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid #d1d5db', borderRadius:'8px', background:'#fff', cursor:'pointer' }}>Cancel</button>
          <button onClick={submit} disabled={saving} style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#dc2626', color:'#fff', cursor:'pointer', fontWeight:600, opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Starting…' : 'Start PIP'}</button>
        </div>
      </div>
    </div>
  );
}

function SeparateModal({ pip, onSave, onClose }) {
  const [form, setForm] = useState({ last_working_date: inDays(30), note: '' });
  const [saving, setSaving] = useState(false);
  const is = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid #d1d5db', borderRadius:'6px', fontSize:'13px', outline:'none' };
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'460px', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb' }}>
          <h3 style={{ margin:0 }}>Start separation: {pip.first_name} {pip.last_name}</h3>
          <div style={{ fontSize:'12px', color:'#64748b', marginTop:'3px' }}>Closes the PIP and opens their exit checklist in Separation &amp; Offboarding.</div>
        </div>
        <div style={{ padding:'20px 24px', display:'grid', gap:'14px' }}>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Last working day *</label>
            <input type="date" style={is} value={form.last_working_date} onChange={e => setForm(f => ({ ...f, last_working_date: e.target.value }))} /></div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Note (for HR records)</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={2} value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} /></div>
        </div>
        <div style={{ padding:'16px 24px', borderTop:'1px solid #e5e7eb', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid #d1d5db', borderRadius:'8px', background:'#fff', cursor:'pointer' }}>Cancel</button>
          <button disabled={saving || !form.last_working_date} onClick={async () => { setSaving(true); try { await onSave(form); } finally { setSaving(false); } }}
            style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#dc2626', color:'#fff', cursor:'pointer', fontWeight:600, opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Starting…' : 'Start separation'}</button>
        </div>
      </div>
    </div>
  );
}

const Performance = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [cycles, setCycles] = useState([]);
  const [goals, setGoals] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'overview');
  const [pips, setPips] = useState([]);
  const [showStartPip, setShowStartPip] = useState(false);
  const [separating, setSeparating] = useState(null);
  const [toast, setToast] = useState(null);
  const [showCreateCycle, setShowCreateCycle] = useState(false);
  const [showCreateGoal, setShowCreateGoal] = useState(false);
  const [reviewing, setReviewing] = useState(null); // {} for a new review, or a pending review to complete
  const [viewing, setViewing] = useState(null);

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchData = useCallback(async () => {
    try {
      performanceApi.getPips().then(r => setPips(r.data?.data || [])).catch(() => {});
      const [statsRes, cyclesRes, goalsRes, reviewsRes, empRes] = await Promise.all([
        performanceApi.getStats(),
        performanceApi.getCycles(),
        performanceApi.getGoals(),
        performanceApi.getReviews(),
        getEmployees(),
      ]);
      if (statsRes.data.success) setStats(statsRes.data.data);
      if (cyclesRes.data.success) setCycles(cyclesRes.data.data || []);
      if (goalsRes.data.success) setGoals(goalsRes.data.data || []);
      if (reviewsRes.data.success) setReviews(reviewsRes.data.data || []);
      if (empRes.success) setEmployees(empRes.data?.employees || []);
    } catch (err) {
      console.error('Performance fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleCreateCycle = async (form) => {
    try {
      await performanceApi.createCycle(form);
      setShowCreateCycle(false);
      showToast('Review cycle created!');
      fetchData();
    } catch (err) { showToast(err.response?.data?.message || 'Error', 'error'); }
  };

  const handleCreateGoal = async (form) => {
    try {
      await performanceApi.createGoal(form);
      setShowCreateGoal(false);
      showToast('Goal created!');
      fetchData();
    } catch (err) { showToast(err.response?.data?.message || 'Error', 'error'); }
  };

  const handleGiveReview = async ({ reviewId, ...data }) => {
    try {
      if (reviewId) await performanceApi.submitReview(reviewId, data);
      else await performanceApi.createReview(data);
      setReviewing(null);
      setActiveTab('reviews');
      showToast('Review sent. The employee has been notified.');
      fetchData();
    } catch (err) { showToast(err.response?.data?.message || 'Could not send the review', 'error'); }
  };

  const handleStartPip = async (form) => {
    try {
      const res = await performanceApi.createPip(form);
      setShowStartPip(false); setActiveTab('pip');
      showToast(res.data?.message || 'Improvement plan started');
      fetchData();
    } catch (err) { showToast(err.response?.data?.message || 'Could not start the plan', 'error'); }
  };

  const handleClosePip = async (pip, outcome, extra = {}) => {
    if (outcome === 'improved' && !window.confirm(`Close ${pip.first_name}'s improvement plan as improved?`)) return;
    try {
      const res = await performanceApi.closePip(pip.id, { outcome, ...extra });
      setSeparating(null);
      showToast(res.data?.message || 'Done');
      fetchData();
      if (outcome === 'separate') setTimeout(() => navigate('/app/offboarding'), 1200);
    } catch (err) { showToast(err.response?.data?.message || 'Could not update the plan', 'error'); }
  };

  const handleUpdateGoalProgress = async (id, progress) => {
    try {
      await performanceApi.updateGoal(id, { progress, status: progress >= 100 ? 'Completed' : 'Active' });
      setGoals(prev => prev.map(g => g.id === id ? { ...g, progress } : g));
    } catch (err) { showToast('Failed to update goal', 'error'); }
  };

  const fmtDate = (d) => { try { return d ? new Date(d).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' }) : '—'; } catch { return d || '—'; } };

  const kpis = stats ? [
    { label: 'Active Cycles', value: stats.cycles || 0, icon: Calendar, color: '#2563eb', bg: '#eff6ff' },
    { label: 'Total Goals', value: stats.goals?.total || 0, icon: Target, color: '#059669', bg: '#dcfce7' },
    { label: 'Goals Completed', value: stats.goals?.completed || 0, icon: CheckCircle, color: '#10b981', bg: '#d1fae5' },
    { label: 'Reviews Total', value: stats.reviews?.total || 0, icon: ClipboardList, color: '#7c3aed', bg: '#ede9fe' },
    { label: 'Reviews Completed', value: stats.reviews?.completed || 0, icon: Star, color: '#f59e0b', bg: '#fef3c7' },
    { label: 'Pending Reviews', value: stats.reviews?.pending || 0, icon: Clock, color: '#ef4444', bg: '#fee2e2' },
  ] : [];

  return (
    <div className="perf-dashboard">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      {showCreateCycle && <CreateCycleModal onSave={handleCreateCycle} onClose={() => setShowCreateCycle(false)} />}
      {reviewing && <GiveReviewModal employees={employees} cycles={cycles} review={reviewing.id ? reviewing : null} onSave={handleGiveReview} onClose={() => setReviewing(null)} />}
      {showStartPip && <StartPipModal employees={employees} onSave={handleStartPip} onClose={() => setShowStartPip(false)} />}
      {separating && <SeparateModal pip={separating} onSave={(f) => handleClosePip(separating, 'separate', f)} onClose={() => setSeparating(null)} />}
      {viewing && <ViewReviewModal review={viewing} onClose={() => setViewing(null)} />}
      {showCreateGoal && <CreateGoalModal employees={employees} cycles={cycles} onSave={handleCreateGoal} onClose={() => setShowCreateGoal(false)} />}

      {/* Header */}
      <div className="perf-header" style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'12px' }}>
        <div style={{ display:'flex', alignItems:'center', gap:'12px' }}>
          <button onClick={() => navigate(-1)} style={{ display:'inline-flex', alignItems:'center', gap:'5px', padding:'6px 12px', fontSize:'13px', borderRadius:'6px', border:'1px solid #cbd5e1', background:'#fff', cursor:'pointer' }}>
            <ArrowLeft size={14} /> Back
          </button>
          <h1 className="perf-title" style={{ margin:0 }}>Performance Management</h1>
        </div>
        <div style={{ display:'flex', gap:'8px' }}>
          <button onClick={() => setReviewing({})}
            style={{ padding:'8px 16px', border:'none', borderRadius:'8px', background:'#f59e0b', color:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:600, display:'flex', alignItems:'center', gap:'6px' }}>
            <Star size={14} /> Give Review
          </button>
          <button onClick={() => setShowCreateGoal(true)}
            style={{ padding:'8px 16px', border:'1px solid #e2e8f0', borderRadius:'8px', background:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:600, display:'flex', alignItems:'center', gap:'6px' }}>
            <Plus size={14} /> Set Goal
          </button>
          <button onClick={() => setShowCreateCycle(true)}
            style={{ padding:'8px 16px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:600, display:'flex', alignItems:'center', gap:'6px' }}>
            <Plus size={14} /> New Cycle
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      {loading ? (
        <div style={{ textAlign:'center', padding:'48px', color:'#94a3b8' }}>Loading performance data…</div>
      ) : (
        <>
          <div className="perf-kpi-row" style={{ gridTemplateColumns: 'repeat(6, 1fr)' }}>
            {kpis.map(k => (
              <div key={k.label} className="perf-kpi-card" style={{ padding:'16px' }}>
                <div className="perf-kpi-top">
                  <div className="perf-kpi-icon" style={{ background: k.bg }}><k.icon size={18} color={k.color} /></div>
                  <div>
                    <div className="perf-kpi-label">{k.label}</div>
                    <div className="perf-kpi-value">{k.value}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Tabs */}
          <div style={{ display:'flex', gap:'4px', marginBottom:'20px', borderBottom:'1px solid #e5e7eb', paddingBottom:'12px', marginTop:'24px' }}>
            {['overview', 'reviews', 'goals', 'pip', 'cycles'].map(tab => (
              <button key={tab} onClick={() => setActiveTab(tab)}
                style={{ padding:'8px 18px', border:'none', borderRadius:'6px', cursor:'pointer', fontSize:'13px', fontWeight:600,
                  background: activeTab === tab ? '#2563eb' : 'transparent',
                  color: activeTab === tab ? '#fff' : '#64748b', textTransform:'capitalize' }}>
                {tab === 'overview' ? 'Overview' : tab === 'cycles' ? 'Review Cycles' : tab === 'goals' ? 'Goals' : tab === 'pip' ? `PIP${pips.filter(p => p.status === 'Active').length ? ` (${pips.filter(p => p.status === 'Active').length})` : ''}` : 'Reviews'}
              </button>
            ))}
          </div>

          {/* Overview Tab — Dept Stats */}
          {activeTab === 'overview' && (
            <div className="perf-panel">
              <div className="perf-panel-header"><h3>Department Performance Overview</h3></div>
              {!stats?.deptStats?.length ? (
                <div style={{ textAlign:'center', padding:'32px', color:'#94a3b8' }}>No performance data yet. Create review cycles and complete reviews to see stats here.</div>
              ) : (
                <table className="perf-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Employees</th>
                      <th>Total Reviews</th>
                      <th>Completed Reviews</th>
                      <th>Avg Rating</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.deptStats.map((d, i) => (
                      <tr key={i}>
                        <td><strong>{d.department}</strong></td>
                        <td>{d.employees}</td>
                        <td>{d.review_count || 0}</td>
                        <td>
                          <div style={{ display:'flex', alignItems:'center', gap:'8px' }}>
                            <div style={{ flex:1, height:'6px', background:'#e5e7eb', borderRadius:'4px', overflow:'hidden' }}>
                              <div style={{ height:'100%', width:`${d.review_count > 0 ? Math.round((d.completed_reviews / d.review_count) * 100) : 0}%`, background:'#2563eb', borderRadius:'4px' }} />
                            </div>
                            <span style={{ fontSize:'12px', color:'#64748b' }}>{d.completed_reviews || 0}/{d.review_count || 0}</span>
                          </div>
                        </td>
                        <td>
                          <div style={{ display:'flex', alignItems:'center', gap:'4px' }}>
                            {d.avg_rating ? (
                              <><strong>{parseFloat(d.avg_rating).toFixed(1)}</strong> <Star size={12} fill="#f59e0b" color="#f59e0b" /></>
                            ) : <span style={{ color:'#94a3b8' }}>—</span>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Cycles Tab */}
          {activeTab === 'cycles' && (
            <div style={{ background:'#fff', border:'1px solid #e5e7eb', borderRadius:'12px', overflow:'hidden' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
                <thead>
                  <tr style={{ background:'#f9fafb', borderBottom:'1px solid #e5e7eb' }}>
                    {['Cycle Name', 'Type', 'Period', 'Reviews', 'Completed', 'Status'].map(h => (
                      <th key={h} style={{ padding:'12px 16px', textAlign:'left', color:'#6b7280', fontWeight:600 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cycles.length === 0 ? (
                    <tr><td colSpan="6" style={{ textAlign:'center', padding:'48px', color:'#9ca3af' }}>No review cycles yet. Click "New Cycle" to create one.</td></tr>
                  ) : cycles.map(c => (
                    <tr key={c.id} style={{ borderBottom:'1px solid #f3f4f6' }}>
                      <td style={{ padding:'12px 16px', fontWeight:600, color:'#0f172a' }}>{c.name}</td>
                      <td style={{ padding:'12px 16px' }}><span style={{ padding:'3px 8px', background:'#f1f5f9', borderRadius:'4px', fontSize:'12px' }}>{c.cycle_type}</span></td>
                      <td style={{ padding:'12px 16px', color:'#64748b' }}>{fmtDate(c.start_date)} – {fmtDate(c.end_date)}</td>
                      <td style={{ padding:'12px 16px', textAlign:'center' }}>{c.review_count || 0}</td>
                      <td style={{ padding:'12px 16px', textAlign:'center' }}>{c.completed_count || 0}</td>
                      <td style={{ padding:'12px 16px' }}>
                        <span style={{ padding:'4px 10px', borderRadius:'20px', fontSize:'12px', fontWeight:600,
                          background: c.status === 'Active' ? '#dcfce7' : '#f1f5f9',
                          color: c.status === 'Active' ? '#059669' : '#6b7280' }}>{c.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Goals Tab */}
          {activeTab === 'goals' && (
            <div style={{ background:'#fff', border:'1px solid #e5e7eb', borderRadius:'12px', overflow:'hidden' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
                <thead>
                  <tr style={{ background:'#f9fafb', borderBottom:'1px solid #e5e7eb' }}>
                    {['Employee', 'Goal', 'Target', 'Progress', 'Due Date', 'Status', 'Update'].map(h => (
                      <th key={h} style={{ padding:'12px 16px', textAlign:'left', color:'#6b7280', fontWeight:600 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {goals.length === 0 ? (
                    <tr><td colSpan="7" style={{ textAlign:'center', padding:'48px', color:'#9ca3af' }}>No goals set yet. Click "Set Goal" to assign goals to employees.</td></tr>
                  ) : goals.map(g => (
                    <tr key={g.id} style={{ borderBottom:'1px solid #f3f4f6' }}>
                      <td style={{ padding:'12px 16px' }}>
                        <div style={{ fontWeight:600, color:'#0f172a' }}>{g.first_name} {g.last_name}</div>
                        <div style={{ fontSize:'11px', color:'#94a3b8' }}>{g.department_name || ''}</div>
                      </td>
                      <td style={{ padding:'12px 16px', fontWeight:500, color:'#0f172a' }}>{g.title}</td>
                      <td style={{ padding:'12px 16px', color:'#64748b' }}>{g.target_value ? `${g.target_value} ${g.unit || ''}` : '—'}</td>
                      <td style={{ padding:'12px 16px', minWidth:'120px' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:'8px' }}>
                          <div style={{ flex:1, height:'6px', background:'#e5e7eb', borderRadius:'4px', overflow:'hidden' }}>
                            <div style={{ height:'100%', width:`${g.progress || 0}%`,
                              background: g.progress >= 100 ? '#059669' : g.progress > 50 ? '#f59e0b' : '#2563eb',
                              borderRadius:'4px' }} />
                          </div>
                          <span style={{ fontSize:'12px', color:'#64748b', minWidth:'32px' }}>{g.progress || 0}%</span>
                        </div>
                      </td>
                      <td style={{ padding:'12px 16px', color:'#64748b' }}>{fmtDate(g.due_date)}</td>
                      <td style={{ padding:'12px 16px' }}>
                        <span style={{ padding:'4px 10px', borderRadius:'20px', fontSize:'12px', fontWeight:600,
                          background: g.status === 'Completed' ? '#dcfce7' : g.status === 'Active' ? '#eff6ff' : '#f1f5f9',
                          color: g.status === 'Completed' ? '#059669' : g.status === 'Active' ? '#2563eb' : '#6b7280' }}>{g.status}</span>
                      </td>
                      <td style={{ padding:'12px 16px' }}>
                        <input type="range" min={0} max={100} value={g.progress || 0}
                          onChange={e => handleUpdateGoalProgress(g.id, parseInt(e.target.value))}
                          style={{ width:'80px', cursor:'pointer' }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* PIP Tab */}
          {activeTab === 'pip' && (
            <div style={{ display:'grid', gap:'12px' }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:'12px', flexWrap:'wrap' }}>
                <div style={{ fontSize:'13px', color:'#64748b' }}>Start a PIP, review it on the date set, then close it as improved or start separation.</div>
                <button onClick={() => setShowStartPip(true)} style={{ padding:'8px 16px', border:'none', borderRadius:'8px', background:'#dc2626', color:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:600, display:'flex', alignItems:'center', gap:'6px' }}>
                  <Plus size={14} /> Start PIP
                </button>
              </div>
              <div style={{ background:'#fff', border:'1px solid #e5e7eb', borderRadius:'12px', overflow:'hidden' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
                  <thead>
                    <tr style={{ background:'#f9fafb', borderBottom:'1px solid #e5e7eb' }}>
                      {['Employee', 'What must improve', 'Started', 'Review on', 'Status', ''].map(h => (
                        <th key={h} style={{ padding:'12px 16px', textAlign:'left', color:'#6b7280', fontWeight:600 }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pips.length === 0 ? (
                      <tr><td colSpan="6" style={{ textAlign:'center', padding:'48px', color:'#9ca3af' }}>No improvement plans. Click "Start PIP" when an employee needs one.</td></tr>
                    ) : pips.map(p => {
                      const overdue = p.status === 'Active' && new Date(p.review_date) <= new Date();
                      return (
                        <tr key={p.id} style={{ borderBottom:'1px solid #f3f4f6', verticalAlign:'top' }}>
                          <td style={{ padding:'12px 16px' }}>
                            <div style={{ fontWeight:600, color:'#0f172a' }}>{p.first_name} {p.last_name}</div>
                            <div style={{ fontSize:'11px', color:'#94a3b8' }}>{p.employee_code}{p.department_name ? ` · ${p.department_name}` : ''}</div>
                          </td>
                          <td style={{ padding:'12px 16px', color:'#334155', maxWidth:'360px', whiteSpace:'pre-wrap' }}>{p.expectations}</td>
                          <td style={{ padding:'12px 16px', color:'#64748b' }}>{fmtDate(p.start_date)}</td>
                          <td style={{ padding:'12px 16px', color: overdue ? '#dc2626' : '#64748b', fontWeight: overdue ? 700 : 400 }}>{fmtDate(p.review_date)}{overdue ? ' · due' : ''}</td>
                          <td style={{ padding:'12px 16px' }}>
                            <span style={{ padding:'4px 10px', borderRadius:'20px', fontSize:'12px', fontWeight:600,
                              background: p.status === 'Active' ? '#fef3c7' : p.status === 'Improved' ? '#dcfce7' : '#fee2e2',
                              color: p.status === 'Active' ? '#b45309' : p.status === 'Improved' ? '#059669' : '#b91c1c' }}>
                              {p.status === 'Separated' ? 'Moved to separation' : p.status}</span>
                          </td>
                          <td style={{ padding:'12px 16px', textAlign:'right', whiteSpace:'nowrap' }}>
                            {p.status === 'Active' ? (
                              <div style={{ display:'inline-flex', gap:'6px' }}>
                                <button onClick={() => handleClosePip(p, 'improved')} style={{ padding:'5px 10px', border:'1px solid #86efac', borderRadius:'6px', background:'#f0fdf4', color:'#047857', cursor:'pointer', fontSize:'12px', fontWeight:600 }}>Improved</button>
                                <button onClick={() => setSeparating(p)} style={{ padding:'5px 10px', border:'1px solid #fca5a5', borderRadius:'6px', background:'#fef2f2', color:'#b91c1c', cursor:'pointer', fontSize:'12px', fontWeight:600 }}>Start separation</button>
                              </div>
                            ) : p.status === 'Separated' ? (
                              <button onClick={() => navigate('/app/offboarding')} style={{ padding:'5px 10px', border:'1px solid #d1d5db', borderRadius:'6px', background:'#fff', cursor:'pointer', fontSize:'12px', fontWeight:600 }}>Open offboarding</button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Reviews Tab */}
          {activeTab === 'reviews' && (
            <div style={{ background:'#fff', border:'1px solid #e5e7eb', borderRadius:'12px', overflow:'hidden' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
                <thead>
                  <tr style={{ background:'#f9fafb', borderBottom:'1px solid #e5e7eb' }}>
                    {['Employee', 'Reviewer', 'Cycle', 'Type', 'Date', 'Rating', 'Status', ''].map(h => (
                      <th key={h} style={{ padding:'12px 16px', textAlign:'left', color:'#6b7280', fontWeight:600 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {reviews.length === 0 ? (
                    <tr><td colSpan="8" style={{ textAlign:'center', padding:'48px', color:'#9ca3af' }}>No performance reviews yet. Click "Give Review" to write one.</td></tr>
                  ) : reviews.map(r => (
                    <tr key={r.id} style={{ borderBottom:'1px solid #f3f4f6' }}>
                      <td style={{ padding:'12px 16px', fontWeight:600, color:'#0f172a' }}>{r.employee_first} {r.employee_last}</td>
                      <td style={{ padding:'12px 16px', color:'#64748b' }}>{r.reviewer_first} {r.reviewer_last}</td>
                      <td style={{ padding:'12px 16px', color:'#64748b' }}>{r.cycle_name || '—'}</td>
                      <td style={{ padding:'12px 16px' }}><span style={{ padding:'3px 8px', background:'#f1f5f9', borderRadius:'4px', fontSize:'12px' }}>{r.review_type}</span></td>
                      <td style={{ padding:'12px 16px', color:'#64748b' }}>{fmtDate(r.submitted_at || r.due_date)}</td>
                      <td style={{ padding:'12px 16px' }}>
                        {r.overall_rating ? (
                          <div style={{ display:'flex', alignItems:'center', gap:'4px' }}>
                            <strong>{parseFloat(r.overall_rating).toFixed(1)}</strong>
                            <Star size={12} fill="#f59e0b" color="#f59e0b" />
                          </div>
                        ) : <span style={{ color:'#94a3b8' }}>Pending</span>}
                      </td>
                      <td style={{ padding:'12px 16px' }}>
                        <span style={{ padding:'4px 10px', borderRadius:'20px', fontSize:'12px', fontWeight:600,
                          background: r.status === 'Completed' ? '#dcfce7' : '#fef3c7',
                          color: r.status === 'Completed' ? '#059669' : '#d97706' }}>{r.status === 'Completed' ? (r.employee_acknowledged_at ? 'Acknowledged' : 'Sent') : r.status}</span>
                      </td>
                      <td style={{ padding:'12px 16px', textAlign:'right' }}>
                        {r.status === 'Completed' ? (
                          <button onClick={() => setViewing(r)} style={{ padding:'5px 12px', border:'1px solid #d1d5db', borderRadius:'6px', background:'#fff', cursor:'pointer', fontSize:'12px', fontWeight:600 }}>View</button>
                        ) : (
                          <button onClick={() => setReviewing(r)} style={{ padding:'5px 12px', border:'none', borderRadius:'6px', background:'#2563eb', color:'#fff', cursor:'pointer', fontSize:'12px', fontWeight:600 }}>Write review</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Performance;
