import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus, Search, Briefcase, Users, CalendarClock, BadgeCheck, ArrowRight, X, MapPin, Clock,
  Share2, Pencil, Trash2, Mail, Phone, AlertTriangle, RefreshCw, Lock, Unlock
} from 'lucide-react';
import { recruitmentApi } from '../../../services/recruitmentApi';
import {
  STAGES, STAGE_INFO, stageVar, nextStage, Avatar, Stars, StagePill, Modal, Toast,
  displayName, daysSince, shortDate, money, parseIntimation, BOARD_NAMES
} from './parts';
import DecisionModal from './DecisionModal';
import CandidateDrawer from './CandidateDrawer';
import JobModal from './JobModal';
import JobShare from './JobShare';
import './rc.css';

const SOURCES = ['Direct', 'Referral', 'LinkedIn', 'Naukri', 'Indeed', 'Apna', 'Foundit', 'Campus', 'Agency', 'Walk-in', 'Other'];

function AddCandidateModal({ jobs, defaultJobId, onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', current_company: '', current_role: '', experience_years: '', expected_salary: '', source: 'Direct', notes: '', job_opening_id: defaultJobId || '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    if (!form.name.trim()) { setError('Candidate name is required.'); return; }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email)) { setError('That email address does not look right.'); return; }
    setSaving(true);
    try {
      await recruitmentApi.createCandidate({ ...form, stage: 'Sourced' });
      onSaved(`${form.name.trim()} added to Sourced`);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add the candidate.');
      setSaving(false);
    }
  };
  return (
    <Modal onClose={onClose} title="Add a candidate" subtitle="For referrals, walk-ins and profiles found on job boards. Website and job-board applications arrive by themselves."
      footer={<><span className="rq-note">New candidates start in Sourced. Add an email so you can send them updates.</span>
        <div style={{ display: 'flex', gap: 8 }}><button className="rq-btn" onClick={onClose}>Cancel</button><button className="rq-btn primary" onClick={save} disabled={saving}>{saving ? 'Adding…' : 'Add candidate'}</button></div></>}>
      <label className="rq-field">Full name *<input value={form.name} onChange={set('name')} autoFocus /></label>
      <div className="rq-grid2">
        <label className="rq-field">Email<input type="email" value={form.email} onChange={set('email')} /></label>
        <label className="rq-field">Phone<input value={form.phone} onChange={set('phone')} /></label>
      </div>
      <div className="rq-grid2">
        <label className="rq-field">Job
          <select value={form.job_opening_id} onChange={set('job_opening_id')}>
            <option value="">Not linked to a job</option>
            {jobs.filter(j => j.status === 'Open').map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
          </select>
        </label>
        <label className="rq-field">Source<select value={form.source} onChange={set('source')}>{SOURCES.map(s => <option key={s}>{s}</option>)}</select></label>
      </div>
      <div className="rq-grid2">
        <label className="rq-field">Current company<input value={form.current_company} onChange={set('current_company')} /></label>
        <label className="rq-field">Current role<input value={form.current_role} onChange={set('current_role')} /></label>
      </div>
      <div className="rq-grid2">
        <label className="rq-field">Experience (years)<input type="number" min="0" step="0.5" value={form.experience_years} onChange={set('experience_years')} /></label>
        <label className="rq-field">Expected pay (₹/year)<input type="number" min="0" value={form.expected_salary} onChange={set('expected_salary')} /></label>
      </div>
      <label className="rq-field">Notes<textarea rows={2} value={form.notes} onChange={set('notes')} /></label>
      {error && <div className="rq-alert bad">{error}</div>}
    </Modal>
  );
}

function CandidateCard({ c, onOpen, onDecide, onDragStart, onDragEnd, dragging }) {
  const next = nextStage(c.stage);
  const told = parseIntimation(c.last_intimation);
  const days = daysSince(c.stage_since || c.created_at);
  return (
    <div className={`rq-card${dragging ? ' dragging' : ''}`} draggable={Boolean(next)} onDragStart={e => onDragStart(e, c)} onDragEnd={onDragEnd} onClick={() => onOpen(c)}>
      <div className="rq-card-top">
        <Avatar name={displayName(c)} size={32} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="rq-card-name">{displayName(c)}</div>
          <div className="rq-card-role">{c.job_title || c.applied_role || c.current_role || 'No job linked'}</div>
        </div>
      </div>
      <div className="rq-card-meta">
        {Number(c.avg_rating) > 0 && <span className="rq-chip"><Stars value={c.avg_rating} size={10} /></span>}
        {c.source && <span className="rq-chip">{c.source}</span>}
        {c.experience_years && <span className="rq-chip">{Number(c.experience_years)}y exp</span>}
        {told && (told.ok
          ? <span className="rq-chip good" title="The candidate was told about the last decision">{told.how === 'email' ? <Mail size={10} /> : <Phone size={10} />} Informed</span>
          : <span className="rq-chip bad"><AlertTriangle size={10} /> Not informed</span>)}
        {!told && c.stage === 'Sourced' && days !== null && days <= 2 && <span className="rq-chip accent">New</span>}
        {days !== null && days >= 5 && c.stage !== 'Hired' && <span className="rq-chip warn" title="Days in this stage"><Clock size={10} /> {days}d</span>}
      </div>
      {next && (
        <div className="rq-card-foot" onClick={e => e.stopPropagation()}>
          <button className="rq-move" onClick={() => onDecide(c, 'advance')} title={STAGE_INFO[c.stage].action}>{STAGE_INFO[c.stage].short} <ArrowRight size={12} /></button>
          <button className="rq-reject" onClick={() => onDecide(c, 'reject')} title="Reject" aria-label={`Reject ${displayName(c)}`}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}

export default function Recruitment() {
  const [params, setParams] = useSearchParams();
  const [jobs, setJobs] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState(params.get('tab') || 'pipeline');
  const [search, setSearch] = useState('');
  const [jobFilter, setJobFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('active');
  const [toast, setToast] = useState(null);
  const [decision, setDecision] = useState(null);
  const [openId, setOpenId] = useState(Number(params.get('candidate')) || null);
  const [jobModal, setJobModal] = useState(null);
  const [shareJob, setShareJob] = useState(null);
  const [addCandidate, setAddCandidate] = useState(null);
  const [dragged, setDragged] = useState(null);
  const [dropOn, setDropOn] = useState(null);

  const notify = useCallback((msg, type = 'ok') => setToast({ msg, type, at: Date.now() }), []);

  const load = useCallback(async (quiet) => {
    if (!quiet) setRefreshing(true);
    try {
      const [j, c, i] = await Promise.all([
        recruitmentApi.getJobs(), recruitmentApi.getCandidates(), recruitmentApi.getInterviews().catch(() => ({ data: { data: [] } }))
      ]);
      setJobs(j.data.data || []);
      setCandidates(c.data.data || []);
      setInterviews(i.data.data || []);
    } catch {
      notify('Could not load recruitment data', 'err');
    } finally { setLoading(false); setRefreshing(false); }
  }, [notify]);
  useEffect(() => { load(true); }, [load]);

  const switchTab = (t) => {
    setTab(t);
    const p = new URLSearchParams(params);
    if (t === 'pipeline') p.delete('tab'); else p.set('tab', t);
    setParams(p, { replace: true });
  };
  const openCandidate = (c) => {
    setOpenId(c ? c.id : null);
    const p = new URLSearchParams(params);
    if (c) p.set('candidate', c.id); else p.delete('candidate');
    setParams(p, { replace: true });
  };

  const q = search.trim().toLowerCase();
  const matches = useCallback((c) => {
    if (jobFilter && String(c.job_opening_id) !== String(jobFilter)) return false;
    if (!q) return true;
    return [displayName(c), c.email, c.phone, c.current_role, c.applied_role, c.job_title, c.source].some(v => String(v || '').toLowerCase().includes(q));
  }, [q, jobFilter]);
  const visible = useMemo(() => candidates.filter(matches), [candidates, matches]);
  const rejectedCount = visible.filter(c => c.stage === 'Rejected').length;
  const opened = candidates.find(c => c.id === openId) || null;

  const kpis = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      openJobs: jobs.filter(j => j.status === 'Open').length,
      active: candidates.filter(c => !['Hired', 'Rejected'].includes(c.stage)).length,
      upcoming: interviews.filter(i => i.interview_date && new Date(i.interview_date) >= now && i.status !== 'Cancelled').length,
      hired: candidates.filter(c => c.stage === 'Hired' && new Date(c.stage_since || c.updated_at || c.created_at) >= monthStart).length
    };
  }, [jobs, candidates, interviews]);

  const startDecision = (c, kind = 'advance', toStage) => setDecision({ candidate: c, kind, toStage });
  const decided = (res, how) => {
    const c = decision.candidate;
    setDecision(null);
    const what = res.to_stage === 'Rejected' ? 'rejected' : `moved to ${res.to_stage}`;
    notify(how === 'email'
      ? `${displayName(c)} ${what}. Email sent to ${res.email_to || c.email}${res.email_from ? ` from ${res.email_from}` : ''} via Gmail.`
      : `${displayName(c)} ${what} · recorded`);
    load(true);
  };

  const onDragStart = (e, c) => { setDragged(c); e.dataTransfer.effectAllowed = 'move'; };
  const onDrop = (e, stage) => {
    e.preventDefault();
    setDropOn(null);
    const c = dragged;
    setDragged(null);
    if (!c || c.stage === stage) return;
    if (STAGES.indexOf(stage) < STAGES.indexOf(c.stage)) { notify('Candidates only move forward. Use Reject if they are not a fit.', 'err'); return; }
    startDecision(c, 'advance', stage);
  };

  const deleteCandidate = async (c) => {
    if (!window.confirm(`Delete ${displayName(c)} and their history? This cannot be undone.`)) return;
    try {
      await recruitmentApi.deleteCandidate(c.id);
      openCandidate(null);
      notify('Candidate deleted');
      load(true);
    } catch { notify('Could not delete', 'err'); }
  };
  const toggleJob = async (j) => {
    await recruitmentApi.updateJob(j.id, { status: j.status === 'Open' ? 'Closed' : 'Open' });
    notify(j.status === 'Open' ? `“${j.title}” closed. Its apply page now says the job is filled.` : `“${j.title}” reopened`);
    load(true);
  };
  const deleteJob = async (j) => {
    if (!window.confirm(`Delete the job “${j.title}”? Candidates stay in the pipeline.`)) return;
    await recruitmentApi.deleteJob(j.id);
    notify('Job deleted');
    load(true);
  };

  const listRows = visible.filter(c => stageFilter === 'all' ? true : stageFilter === 'active' ? !['Hired', 'Rejected'].includes(c.stage) : c.stage === stageFilter);

  return (
    <div className="rc">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="rq-head">
        <div>
          <h1>Recruitment</h1>
          <p>Post jobs, review applicants, and move each candidate forward with a rating and an email they actually receive.</p>
        </div>
        <div className="rq-actions">
          <button className="rq-btn ghost" onClick={() => load()} title="Refresh"><RefreshCw size={15} className={refreshing ? 'rq-spin' : ''} /></button>
          <button className="rq-btn" onClick={() => setAddCandidate({ jobId: jobFilter })}><Plus size={15} /> Add candidate</button>
          <button className="rq-btn primary" onClick={() => setJobModal({})}><Plus size={15} /> New job</button>
        </div>
      </div>

      <div className="rq-kpis">
        <div className="rq-kpi"><span className="rq-kpi-icon"><Briefcase size={18} /></span><div><b>{kpis.openJobs}</b><span>Open jobs</span></div></div>
        <div className="rq-kpi"><span className="rq-kpi-icon"><Users size={18} /></span><div><b>{kpis.active}</b><span>Candidates in progress</span></div></div>
        <div className="rq-kpi"><span className="rq-kpi-icon"><CalendarClock size={18} /></span><div><b>{kpis.upcoming}</b><span>Upcoming interviews</span></div></div>
        <div className="rq-kpi"><span className="rq-kpi-icon"><BadgeCheck size={18} /></span><div><b>{kpis.hired}</b><span>Hired this month</span></div></div>
      </div>

      <div className="rq-bar">
        <div className="rq-tabs" role="tablist">
          <button className={`rq-tab${tab === 'pipeline' ? ' on' : ''}`} onClick={() => switchTab('pipeline')}>Pipeline</button>
          <button className={`rq-tab${tab === 'candidates' ? ' on' : ''}`} onClick={() => switchTab('candidates')}>Candidates <em>{candidates.length}</em></button>
          <button className={`rq-tab${tab === 'jobs' ? ' on' : ''}`} onClick={() => switchTab('jobs')}>Jobs <em>{kpis.openJobs} open</em></button>
        </div>
        {tab !== 'jobs' && (
          <div className="rq-tools">
            <label className="rq-search"><Search size={15} /><input placeholder="Search name, email, role, source" value={search} onChange={e => setSearch(e.target.value)} /></label>
            <select className="rq-select" value={jobFilter} onChange={e => setJobFilter(e.target.value)}>
              <option value="">All jobs</option>
              {jobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
            </select>
            {tab === 'candidates' && (
              <select className="rq-select" value={stageFilter} onChange={e => setStageFilter(e.target.value)}>
                <option value="active">In progress</option>
                <option value="all">Everyone</option>
                {[...STAGES, 'Rejected'].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
          </div>
        )}
      </div>

      {tab === 'pipeline' && (
        <>
          <div className="rq-board">
            {STAGES.map(stage => {
              const list = visible.filter(c => c.stage === stage);
              return (
                <section key={stage} className={`rq-col${dropOn === stage ? ' drop' : ''}`} style={{ '--stage': stageVar(stage) }}
                  onDragOver={e => { if (dragged) { e.preventDefault(); setDropOn(stage); } }}
                  onDragLeave={() => setDropOn(d => (d === stage ? null : d))}
                  onDrop={e => onDrop(e, stage)}>
                  <div className="rq-col-head">
                    <div className="rq-col-title"><strong>{stage}</strong><span className="rq-count">{list.length}</span></div>
                    <div className="rq-col-hint">{STAGE_INFO[stage].hint}</div>
                  </div>
                  <div className="rq-col-body">
                    {loading ? <div className="rq-col-empty">Loading…</div>
                      : list.length === 0 ? (
                        <div className="rq-col-empty">
                          {stage === 'Sourced' ? <>No new applicants.<br />Post a job to start getting them.</> : `Nobody in ${stage.toLowerCase()} yet`}
                        </div>
                      ) : list.map(c => (
                        <CandidateCard key={c.id} c={c} onOpen={openCandidate} onDecide={startDecision}
                          onDragStart={onDragStart} onDragEnd={() => { setDragged(null); setDropOn(null); }} dragging={dragged?.id === c.id} />
                      ))}
                  </div>
                </section>
              );
            })}
          </div>
          {rejectedCount > 0 && (
            <div className="rq-rejected-note">{rejectedCount} rejected candidate{rejectedCount > 1 ? 's are' : ' is'} hidden from the board. <button onClick={() => { setStageFilter('Rejected'); switchTab('candidates'); }}>View them</button></div>
          )}
        </>
      )}

      {tab === 'candidates' && (
        <div className="rq-panel">
          <table className="rq-table">
            <thead><tr><th>Candidate</th><th>Stage</th><th>Job</th><th>Rating</th><th>Source</th><th>Last update</th><th /></tr></thead>
            <tbody>
              {listRows.length === 0 ? (
                <tr><td colSpan={7}><div className="rq-empty">No candidates match.</div></td></tr>
              ) : listRows.map(c => {
                const told = parseIntimation(c.last_intimation);
                return (
                  <tr key={c.id} onClick={() => openCandidate(c)}>
                    <td><div className="rq-person"><Avatar name={displayName(c)} size={32} /><div style={{ minWidth: 0 }}><b>{displayName(c)}</b><small>{c.email || c.phone || 'No contact'}</small></div></div></td>
                    <td><StagePill stage={c.stage} /></td>
                    <td>{c.job_title || c.applied_role || '—'}</td>
                    <td>{Number(c.avg_rating) > 0 ? <Stars value={c.avg_rating} /> : <span style={{ color: 'var(--rq-ink-3)' }}>—</span>}</td>
                    <td>{c.source || '—'}</td>
                    <td>
                      <div>{shortDate(c.stage_since || c.created_at)}</div>
                      {told && <small style={{ color: told.ok ? 'var(--rq-good)' : 'var(--rq-bad)', fontSize: 12 }}>{told.ok ? 'Informed' : 'Not informed'}</small>}
                    </td>
                    <td onClick={e => e.stopPropagation()} style={{ textAlign: 'right' }}>
                      {nextStage(c.stage) && <button className="rq-btn sm" onClick={() => startDecision(c, 'advance')}>{STAGE_INFO[c.stage].action} <ArrowRight size={12} /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'jobs' && (
        jobs.length === 0 ? (
          <div className="rq-panel"><div className="rq-empty">No job openings yet.<br /><button className="rq-btn primary" style={{ marginTop: 12 }} onClick={() => setJobModal({})}><Plus size={15} /> Create your first job</button></div></div>
        ) : (
          <div className="rq-jobs">
            {jobs.map(j => {
              const postedOn = String(j.posted_on || '').split(',').filter(Boolean);
              const isOpen = j.status === 'Open';
              return (
                <article key={j.id} className={`rq-job${isOpen ? '' : ' closed'}`}>
                  <div className="rq-job-top">
                    <div style={{ minWidth: 0 }}>
                      <h3>{j.title}</h3>
                      <div className="rq-job-sub">
                        {j.location && <span><MapPin size={12} />{j.location}</span>}
                        {j.employment_type && <span><Briefcase size={12} />{j.employment_type}</span>}
                        {(j.salary_min || j.salary_max) && <span>{[money(j.salary_min), money(j.salary_max)].filter(Boolean).join(' – ')}</span>}
                      </div>
                    </div>
                    <span className={`rq-chip ${isOpen ? 'good' : ''}`}>{isOpen ? 'Open' : j.status}</span>
                  </div>
                  <div className="rq-job-stats">
                    <div><b>{j.candidate_count || 0}</b><span>Applicants</span></div>
                    <div><b>{j.active_count || 0}</b><span>In progress</span></div>
                    <div><b>{j.hired_count || 0}/{j.openings_count || 1}</b><span>Hired</span></div>
                  </div>
                  <div className="rq-job-posted">
                    {postedOn.length ? <>Posted on {postedOn.map(p => <span key={p} className="rq-chip accent">{BOARD_NAMES[p] || p}</span>)}</> : <span className="rq-chip warn">Not posted on any job board yet</span>}
                  </div>
                  <div className="rq-job-actions">
                    {isOpen && <button className="rq-btn sm primary" onClick={() => setShareJob(j)}><Share2 size={13} /> Post on job boards</button>}
                    <button className="rq-btn sm" onClick={() => { setJobFilter(String(j.id)); switchTab('pipeline'); }}>View pipeline</button>
                    <button className="rq-btn sm ghost" onClick={() => setJobModal({ job: j })} title="Edit"><Pencil size={13} /></button>
                    <button className="rq-btn sm ghost" onClick={() => toggleJob(j)} title={isOpen ? 'Close job' : 'Reopen job'}>{isOpen ? <Lock size={13} /> : <Unlock size={13} />}</button>
                    <button className="rq-btn sm ghost danger" onClick={() => deleteJob(j)} title="Delete"><Trash2 size={13} /></button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {opened && !decision && (
        <CandidateDrawer candidate={opened} onClose={() => openCandidate(null)} onDecide={startDecision} onDelete={deleteCandidate}
          onChanged={(c) => setCandidates(list => list.map(x => (x.id === c.id ? { ...x, ...c } : x)))} />
      )}
      {decision && (
        <DecisionModal candidate={decision.candidate} initialDecision={decision.kind} initialStage={decision.toStage}
          onClose={() => setDecision(null)} onDone={decided} />
      )}
      {jobModal && <JobModal job={jobModal.job} onClose={() => setJobModal(null)} onSaved={(msg) => { setJobModal(null); notify(msg); load(true); if (!jobModal.job) switchTab('jobs'); }} />}
      {shareJob && <JobShare job={shareJob} onClose={() => setShareJob(null)} onChanged={() => load(true)} notify={notify} />}
      {addCandidate && <AddCandidateModal jobs={jobs} defaultJobId={addCandidate.jobId} onClose={() => setAddCandidate(null)} onSaved={(msg) => { setAddCandidate(null); notify(msg); load(true); }} />}
    </div>
  );
}
