import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Plus, Trash2, X, User, Briefcase, Search,
  Calendar, Mail, Phone, Star, ChevronRight, RefreshCw,
  MapPin, DollarSign, Clock, Edit2, CheckCircle
} from 'lucide-react';
import { recruitmentApi } from '../../../services/recruitmentApi';
import { getFileUrl } from '../../../services/api';

const STAGES = ['Sourced', 'Screening', 'Interview', 'Offered', 'Hired'];
const STAGE_COLORS = {
  Sourced:    { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  Screening:  { bg: '#eff6ff', color: '#2563eb', border: '#bfdbfe' },
  Interview:  { bg: '#fef3c7', color: '#d97706', border: '#fde68a' },
  Offered:    { bg: '#f0fdf4', color: '#059669', border: '#6ee7b7' },
  Hired:      { bg: '#dcfce7', color: '#047857', border: '#6ee7b7' },
};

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

function AddJobModal({ onSave, onClose }) {
  const [form, setForm] = useState({ title: '', department: '', location: '', employment_type: 'Full-Time', experience_required: '', description: '', salary_min: '', salary_max: '', openings_count: 1, priority: 'Medium', deadline: '' });
  const s = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const is = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid #d1d5db', borderRadius:'6px', fontSize:'13px', outline:'none' };
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'560px', maxHeight:'90vh', overflowY:'auto', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <h3 style={{ margin:0 }}>Create Job Opening</h3>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding:'24px', display:'grid', gap:'14px' }}>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Job Title *</label>
            <input style={is} placeholder="e.g. Senior React Developer" value={form.title} onChange={e => s('title', e.target.value)} /></div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Location</label>
              <input style={is} placeholder="e.g. Bangalore / Remote" value={form.location} onChange={e => s('location', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Employment Type</label>
              <select style={is} value={form.employment_type} onChange={e => s('employment_type', e.target.value)}>
                {['Full-Time','Part-Time','Contract','Internship','Freelance'].map(t => <option key={t}>{t}</option>)}</select></div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Experience Required</label>
              <input style={is} placeholder="e.g. 3+ years" value={form.experience_required} onChange={e => s('experience_required', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>No. of Openings</label>
              <input type="number" style={is} value={form.openings_count} min={1} onChange={e => s('openings_count', e.target.value)} /></div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Min Salary (₹)</label>
              <input type="number" style={is} placeholder="500000" value={form.salary_min} onChange={e => s('salary_min', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Max Salary (₹)</label>
              <input type="number" style={is} placeholder="1200000" value={form.salary_max} onChange={e => s('salary_max', e.target.value)} /></div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Priority</label>
              <select style={is} value={form.priority} onChange={e => s('priority', e.target.value)}>
                {['Low','Medium','High','Urgent'].map(p => <option key={p}>{p}</option>)}</select></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Application Deadline</label>
              <input type="date" style={is} value={form.deadline} onChange={e => s('deadline', e.target.value)} /></div>
          </div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Description</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={3} placeholder="Job description…" value={form.description} onChange={e => s('description', e.target.value)} /></div>
        </div>
        <div style={{ padding:'16px 24px', borderTop:'1px solid #e5e7eb', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid #d1d5db', borderRadius:'8px', background:'#fff', cursor:'pointer' }}>Cancel</button>
          <button onClick={() => { if (!form.title.trim()) { alert('Job title required'); return; } onSave(form); }}
            style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontWeight:600 }}>Create Job</button>
        </div>
      </div>
    </div>
  );
}

function AddCandidateModal({ jobs, onSave, onClose, defaultJobId }) {
  const [form, setForm] = useState({ name:'', email:'', phone:'', current_company:'', current_role:'', experience_years:'', expected_salary:'', source:'Direct', notes:'', stage:'Sourced', job_opening_id: defaultJobId || '' });
  const s = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const is = { width:'100%', boxSizing:'border-box', padding:'9px 12px', border:'1px solid #d1d5db', borderRadius:'6px', fontSize:'13px', outline:'none' };
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'#fff', borderRadius:'12px', width:'100%', maxWidth:'520px', maxHeight:'90vh', overflowY:'auto', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding:'20px 24px', borderBottom:'1px solid #e5e7eb', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <h3 style={{ margin:0 }}>Add Candidate</h3>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding:'24px', display:'grid', gap:'14px' }}>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Full Name *</label>
            <input style={is} placeholder="Candidate name" value={form.name} onChange={e => s('name', e.target.value)} /></div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Email</label>
              <input type="email" style={is} value={form.email} onChange={e => s('email', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Phone</label>
              <input style={is} value={form.phone} onChange={e => s('phone', e.target.value)} /></div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Current Company</label>
              <input style={is} value={form.current_company} onChange={e => s('current_company', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Current Role</label>
              <input style={is} value={form.current_role} onChange={e => s('current_role', e.target.value)} /></div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Experience (years)</label>
              <input type="number" style={is} value={form.experience_years} onChange={e => s('experience_years', e.target.value)} /></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Expected Salary (₹)</label>
              <input type="number" style={is} value={form.expected_salary} onChange={e => s('expected_salary', e.target.value)} /></div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' }}>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Source</label>
              <select style={is} value={form.source} onChange={e => s('source', e.target.value)}>
                {['Direct','LinkedIn','Naukri','Indeed','Referral','Campus','Agency','Other'].map(src => <option key={src}>{src}</option>)}</select></div>
            <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Stage</label>
              <select style={is} value={form.stage} onChange={e => s('stage', e.target.value)}>
                {STAGES.map(st => <option key={st}>{st}</option>)}</select></div>
          </div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Job Opening</label>
            <select style={is} value={form.job_opening_id} onChange={e => s('job_opening_id', e.target.value)}>
              <option value="">— Not linked to a job —</option>
              {jobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}</select></div>
          <div><label style={{ fontSize:'13px', fontWeight:600, display:'block', marginBottom:'5px' }}>Notes</label>
            <textarea style={{ ...is, resize:'vertical' }} rows={2} value={form.notes} onChange={e => s('notes', e.target.value)} /></div>
        </div>
        <div style={{ padding:'16px 24px', borderTop:'1px solid #e5e7eb', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid #d1d5db', borderRadius:'8px', background:'#fff', cursor:'pointer' }}>Cancel</button>
          <button onClick={() => { if (!form.name.trim()) { alert('Candidate name required'); return; } onSave(form); }}
            style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontWeight:600 }}>Add Candidate</button>
        </div>
      </div>
    </div>
  );
}

export default function Recruitment() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [stats, setStats] = useState({ stages: [], jobs: [] });
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('pipeline');
  const [search, setSearch] = useState('');
  const [activeJob, setActiveJob] = useState(null);
  const [draggedId, setDraggedId] = useState(null);
  const [showAddJob, setShowAddJob] = useState(false);
  const [showAddCandidate, setShowAddCandidate] = useState(false);
  const [toast, setToast] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchData = useCallback(async () => {
    try {
      setRefreshing(true);
      const [jobsRes, candidatesRes, statsRes] = await Promise.all([
        recruitmentApi.getJobs(),
        recruitmentApi.getCandidates(activeJob ? { job_opening_id: activeJob } : {}),
        recruitmentApi.getStats(),
      ]);
      if (jobsRes.data.success) setJobs(jobsRes.data.data || []);
      if (candidatesRes.data.success) setCandidates(candidatesRes.data.data || []);
      if (statsRes.data.success) setStats(statsRes.data.data || { stages: [], jobs: [] });
    } catch (err) {
      console.error('Recruitment fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeJob]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleAddJob = async (form) => {
    try {
      await recruitmentApi.createJob(form);
      setShowAddJob(false);
      showToast('Job opening created!');
      fetchData();
    } catch (err) { showToast(err.response?.data?.message || 'Error creating job', 'error'); }
  };

  const handleAddCandidate = async (form) => {
    try {
      await recruitmentApi.createCandidate(form);
      setShowAddCandidate(false);
      showToast('Candidate added!');
      fetchData();
    } catch (err) { showToast(err.response?.data?.message || 'Error adding candidate', 'error'); }
  };

  const handleStageChange = async (candidateId, newStage) => {
    try {
      await recruitmentApi.updateStage(candidateId, newStage);
      setCandidates(prev => prev.map(c => c.id === candidateId ? { ...c, stage: newStage } : c));
    } catch (err) { showToast('Failed to update stage', 'error'); }
  };

  const handleDeleteCandidate = async (id) => {
    if (!window.confirm('Delete this candidate?')) return;
    try {
      await recruitmentApi.deleteCandidate(id);
      setCandidates(prev => prev.filter(c => c.id !== id));
      showToast('Candidate deleted');
    } catch (err) { showToast('Failed to delete', 'error'); }
  };

  const handleDeleteJob = async (id) => {
    if (!window.confirm('Delete this job opening?')) return;
    try {
      await recruitmentApi.deleteJob(id);
      setJobs(prev => prev.filter(j => j.id !== id));
      showToast('Job opening deleted');
    } catch (err) { showToast('Failed to delete', 'error'); }
  };

  // Drag & Drop
  const handleDragStart = (e, id) => { setDraggedId(id); e.dataTransfer.effectAllowed = 'move'; };
  const handleDrop = async (e, stage) => {
    e.preventDefault();
    if (!draggedId || candidates.find(c => c.id === draggedId)?.stage === stage) { setDraggedId(null); return; }
    await handleStageChange(draggedId, stage);
    setDraggedId(null);
  };

  const filtered = candidates.filter(c => {
    if (!search) return true;
    const q = search.toLowerCase();
    return c.name?.toLowerCase().includes(q) || c.email?.toLowerCase().includes(q) || c.current_role?.toLowerCase().includes(q);
  });


  const fmtSalary = (n) => !n ? '—' : (Number.isFinite(Number(n)) ? `₹${Number(n).toLocaleString('en-IN')}` : n);

  return (
    <div style={{ padding:'24px', fontFamily:'"Inter",sans-serif', background:'#f8fafc', minHeight:'100vh' }}>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      {showAddJob && <AddJobModal onSave={handleAddJob} onClose={() => setShowAddJob(false)} />}
      {showAddCandidate && <AddCandidateModal jobs={jobs} onSave={handleAddCandidate} onClose={() => setShowAddCandidate(false)} defaultJobId={activeJob} />}

      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:'24px', flexWrap:'wrap', gap:'16px' }}>
        <div style={{ display:'flex', alignItems:'center', gap:'12px' }}>
          <button onClick={() => navigate(-1)} style={{ display:'inline-flex', alignItems:'center', gap:'6px', padding:'7px 14px', border:'1px solid #e2e8f0', borderRadius:'8px', background:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:500 }}>
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <h1 style={{ margin:'0 0 4px', fontSize:'24px', fontWeight:800, color:'#0f172a', display:'flex', alignItems:'center', gap:'10px' }}>
              <Briefcase size={24} color="#2563eb" /> Recruitment
            </h1>
            <p style={{ margin:0, color:'#64748b', fontSize:'14px' }}>Manage job openings and track your entire hiring pipeline.</p>
          </div>
        </div>
        <div style={{ display:'flex', gap:'8px' }}>
          <button onClick={fetchData} style={{ padding:'9px 14px', border:'1px solid #e2e8f0', borderRadius:'8px', background:'#fff', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', fontSize:'13px' }}>
            <RefreshCw size={14} className={refreshing ? 'spinning' : ''} /> Refresh
          </button>
          <button onClick={() => setShowAddJob(true)} style={{ padding:'9px 16px', border:'none', borderRadius:'8px', background:'#f1f5f9', color:'#374151', cursor:'pointer', fontSize:'13px', fontWeight:600, display:'flex', alignItems:'center', gap:'6px' }}>
            <Plus size={14} /> Job Opening
          </button>
          <button onClick={() => setShowAddCandidate(true)} style={{ padding:'9px 16px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:600, display:'flex', alignItems:'center', gap:'6px' }}>
            <Plus size={14} /> Add Candidate
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', gap:'4px', marginBottom:'20px', borderBottom:'1px solid #e5e7eb', paddingBottom:'12px' }}>
        {['pipeline', 'jobs', 'candidates'].map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            style={{ padding:'8px 18px', border:'none', borderRadius:'6px', cursor:'pointer', fontSize:'13px', fontWeight:600,
              background: activeTab === tab ? '#2563eb' : 'transparent',
              color: activeTab === tab ? '#fff' : '#64748b' }}>
            {tab === 'pipeline' ? 'Pipeline' : tab === 'jobs' ? `Job Openings (${jobs.filter(j => j.status === 'Open').length} open)` : `All Candidates (${candidates.length})`}
          </button>
        ))}
      </div>

      {/* Search */}
      <div style={{ position:'relative', marginBottom:'20px', maxWidth:'380px' }}>
        <Search size={15} style={{ position:'absolute', left:'12px', top:'50%', transform:'translateY(-50%)', color:'#9ca3af' }} />
        <input type="text" placeholder="Search candidates…" value={search} onChange={e => setSearch(e.target.value)}
          style={{ width:'100%', boxSizing:'border-box', padding:'9px 12px 9px 36px', border:'1px solid #d1d5db', borderRadius:'8px', fontSize:'13px', outline:'none' }} />
      </div>

      {/* PIPELINE TAB — Kanban */}
      {activeTab === 'pipeline' && (
        <div style={{ display:'grid', gridTemplateColumns:`repeat(${STAGES.length},1fr)`, gap:'12px', overflowX:'auto' }}>
          {STAGES.map(stage => {
            const sc = STAGE_COLORS[stage];
            const stageCandidates = filtered.filter(c => c.stage === stage);
            return (
              <div key={stage}
                onDragOver={e => e.preventDefault()}
                onDrop={e => handleDrop(e, stage)}
                style={{ background:'#f8fafc', borderRadius:'10px', border:`1px solid ${sc.border}`, minHeight:'400px', display:'flex', flexDirection:'column' }}>
                <div style={{ padding:'12px 14px', borderBottom:`2px solid ${sc.border}`, background:sc.bg, borderRadius:'10px 10px 0 0' }}>
                  <div style={{ fontSize:'13px', fontWeight:700, color:sc.color }}>{stage}</div>
                  <div style={{ fontSize:'11px', color:'#94a3b8', marginTop:'2px' }}>{stageCandidates.length} candidate{stageCandidates.length !== 1 ? 's' : ''}</div>
                </div>
                <div style={{ flex:1, padding:'8px', display:'flex', flexDirection:'column', gap:'8px' }}>
                  {loading ? (
                    <div style={{ textAlign:'center', padding:'32px 0', color:'#94a3b8', fontSize:'13px' }}>Loading…</div>
                  ) : stageCandidates.length === 0 ? (
                    <div style={{ textAlign:'center', padding:'32px 0', color:'#cbd5e1', fontSize:'12px' }}>Drop here</div>
                  ) : stageCandidates.map(c => (
                    <div key={c.id} draggable
                      onDragStart={e => handleDragStart(e, c.id)}
                      style={{ background:'#fff', borderRadius:'8px', padding:'12px', border:'1px solid #e5e7eb', cursor:'grab', boxShadow:'0 1px 3px rgba(0,0,0,0.05)' }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:'6px' }}>
                        <div style={{ fontWeight:700, fontSize:'13px', color:'#0f172a' }}>{c.name}</div>
                        <button onClick={() => handleDeleteCandidate(c.id)} style={{ background:'none', border:'none', cursor:'pointer', color:'#ef4444', padding:'2px' }}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                      {(c.current_role || c.applied_role) && <div style={{ fontSize:'12px', color:'#64748b', marginBottom:'4px' }}>{c.current_role || `Applied: ${c.applied_role}`}</div>}
                      {c.current_company && <div style={{ fontSize:'11px', color:'#94a3b8' }}>{c.current_company}</div>}
                      {(c.location || c.notice_period) && (
                        <div style={{ fontSize:'11px', color:'#94a3b8' }}>{[c.location, c.notice_period && `Notice: ${c.notice_period}`].filter(Boolean).join(' · ')}</div>
                      )}
                      {(c.resume_url || c.phone) && (
                        <div style={{ display:'flex', gap:'10px', marginTop:'6px', fontSize:'11px' }}>
                          {c.resume_url && <a href={getFileUrl(c.resume_url)} target="_blank" rel="noreferrer" style={{ color:'#2563eb', fontWeight:600 }}>Resume</a>}
                          {c.phone && <a href={`tel:${c.phone}`} style={{ color:'#64748b' }}>{c.phone}</a>}
                        </div>
                      )}
                      <div style={{ display:'flex', gap:'6px', marginTop:'8px', flexWrap:'wrap' }}>
                        {c.experience_years && (
                          <span style={{ fontSize:'10px', padding:'2px 6px', background:'#f1f5f9', borderRadius:'4px', color:'#64748b' }}>
                            {c.experience_years}y exp
                          </span>
                        )}
                        {c.source && (
                          <span style={{ fontSize:'10px', padding:'2px 6px', background:'#f0fdf4', borderRadius:'4px', color:'#059669' }}>
                            {c.source}
                          </span>
                        )}
                      </div>
                      {/* Quick stage advance */}
                      {stage !== 'Hired' && stage !== 'Rejected' && (
                        <div style={{ marginTop:'8px', display:'flex', gap:'4px' }}>
                          <button onClick={() => handleStageChange(c.id, STAGES[STAGES.indexOf(stage) + 1])}
                            style={{ flex:1, padding:'5px', border:'none', borderRadius:'5px', background:'#eff6ff', color:'#2563eb', fontSize:'11px', cursor:'pointer', fontWeight:600 }}>
                            Move to {STAGES[STAGES.indexOf(stage) + 1]} →
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* JOBS TAB */}
      {activeTab === 'jobs' && (
        <div style={{ background:'#fff', border:'1px solid #e5e7eb', borderRadius:'12px', overflow:'hidden' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
            <thead>
              <tr style={{ background:'#f9fafb', borderBottom:'1px solid #e5e7eb' }}>
                {['Job Title', 'Location', 'Type', 'Experience', 'Salary Range', 'Openings', 'Candidates', 'Status', 'Actions'].map(h => (
                  <th key={h} style={{ padding:'12px 16px', textAlign:'left', color:'#6b7280', fontWeight:600 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 ? (
                <tr><td colSpan="9" style={{ textAlign:'center', padding:'48px', color:'#9ca3af' }}>No job openings yet. Click "Job Opening" to create one.</td></tr>
              ) : jobs.map(j => (
                <tr key={j.id} style={{ borderBottom:'1px solid #f3f4f6' }}>
                  <td style={{ padding:'12px 16px', fontWeight:600, color:'#0f172a' }}>{j.title}</td>
                  <td style={{ padding:'12px 16px', color:'#64748b' }}>{j.location || '—'}</td>
                  <td style={{ padding:'12px 16px' }}><span style={{ padding:'3px 8px', background:'#f1f5f9', borderRadius:'4px', fontSize:'12px' }}>{j.employment_type || '—'}</span></td>
                  <td style={{ padding:'12px 16px', color:'#64748b' }}>{j.experience_required || '—'}</td>
                  <td style={{ padding:'12px 16px', color:'#64748b' }}>
                    {j.salary_min || j.salary_max ? `${fmtSalary(j.salary_min)} – ${fmtSalary(j.salary_max)}` : '—'}
                  </td>
                  <td style={{ padding:'12px 16px', textAlign:'center' }}>{j.openings_count || 1}</td>
                  <td style={{ padding:'12px 16px', textAlign:'center' }}>{j.candidate_count || 0}</td>
                  <td style={{ padding:'12px 16px' }}>
                    <span style={{ padding:'4px 10px', borderRadius:'20px', fontSize:'12px', fontWeight:600,
                      background: j.status === 'Open' ? '#dcfce7' : '#f1f5f9',
                      color: j.status === 'Open' ? '#059669' : '#6b7280' }}>{j.status}</span>
                  </td>
                  <td style={{ padding:'12px 16px' }}>
                    <div style={{ display:'flex', gap:'6px' }}>
                      <button onClick={() => { setActiveJob(j.id); setShowAddCandidate(true); }}
                        style={{ padding:'5px 10px', border:'1px solid #e5e7eb', borderRadius:'6px', background:'#fff', cursor:'pointer', fontSize:'12px' }}>+ Candidate</button>
                      <button onClick={() => handleDeleteJob(j.id)}
                        style={{ padding:'5px 8px', border:'1px solid #fca5a5', borderRadius:'6px', background:'#fff', cursor:'pointer', color:'#ef4444' }}><Trash2 size={13} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ALL CANDIDATES TAB */}
      {activeTab === 'candidates' && (
        <div style={{ background:'#fff', border:'1px solid #e5e7eb', borderRadius:'12px', overflow:'hidden' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
            <thead>
              <tr style={{ background:'#f9fafb', borderBottom:'1px solid #e5e7eb' }}>
                {['Candidate', 'Current Role', 'Experience', 'Expected CTC', 'Source', 'Job Role', 'Stage', 'Actions'].map(h => (
                  <th key={h} style={{ padding:'12px 16px', textAlign:'left', color:'#6b7280', fontWeight:600 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan="8" style={{ textAlign:'center', padding:'48px', color:'#9ca3af' }}>No candidates found.</td></tr>
              ) : filtered.map(c => {
                const sc = STAGE_COLORS[c.stage] || STAGE_COLORS.Sourced;
                return (
                  <tr key={c.id} style={{ borderBottom:'1px solid #f3f4f6' }}>
                    <td style={{ padding:'12px 16px' }}>
                      <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                        <div style={{ width:'34px', height:'34px', borderRadius:'50%', background:'#eff6ff', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:700, color:'#2563eb', fontSize:'14px', flexShrink:0 }}>
                          {c.name?.charAt(0) || '?'}
                        </div>
                        <div>
                          <div style={{ fontWeight:600, color:'#0f172a' }}>{c.name}</div>
                          <div style={{ fontSize:'11px', color:'#94a3b8' }}>{c.email || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding:'12px 16px', color:'#64748b' }}>{c.current_role || '—'}{c.current_company ? ` @ ${c.current_company}` : ''}{c.resume_url && <div><a href={getFileUrl(c.resume_url)} target="_blank" rel="noreferrer" style={{ color:'#2563eb', fontSize:'12px', fontWeight:600 }}>Resume</a></div>}</td>
                    <td style={{ padding:'12px 16px', color:'#64748b' }}>{c.experience_years ? `${c.experience_years}y` : '—'}</td>
                    <td style={{ padding:'12px 16px', color:'#64748b' }}>{fmtSalary(c.expected_salary)}</td>
                    <td style={{ padding:'12px 16px' }}><span style={{ padding:'3px 8px', background:'#f0fdf4', borderRadius:'4px', fontSize:'12px', color:'#059669' }}>{c.source || '—'}</span></td>
                    <td style={{ padding:'12px 16px', color:'#64748b' }}>{c.job_title || c.applied_role || '—'}</td>
                    <td style={{ padding:'12px 16px' }}>
                      <select value={c.stage} onChange={e => handleStageChange(c.id, e.target.value)}
                        style={{ padding:'4px 8px', border:`1px solid ${sc.border}`, borderRadius:'6px', background:sc.bg, color:sc.color, fontSize:'12px', cursor:'pointer', fontWeight:600 }}>
                        {[...STAGES, 'Rejected'].map(s => <option key={s}>{s}</option>)}
                      </select>
                    </td>
                    <td style={{ padding:'12px 16px' }}>
                      <button onClick={() => handleDeleteCandidate(c.id)}
                        style={{ padding:'5px 8px', border:'1px solid #fca5a5', borderRadius:'6px', background:'#fff', cursor:'pointer', color:'#ef4444' }}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
