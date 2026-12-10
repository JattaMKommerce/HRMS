import React, { useState } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { recruitmentApi } from '../../../services/recruitmentApi';
import { Modal } from './parts';

const EMPTY = {
  title: '', location: '', employment_type: 'Full-Time', experience_required: '', openings_count: 1,
  salary_min: '', salary_max: '', priority: 'Medium', deadline: '',
  description: '', responsibilities: '', requirements: '', skills: '', benefits: ''
};

/** Create or edit a job opening. "Write with AI" turns the basics into a complete post for job boards. */
export default function JobModal({ job, onClose, onSaved }) {
  const [form, setForm] = useState(() => (job ? {
    ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map(k => [k, job[k] ?? EMPTY[k]])),
    deadline: job.deadline ? String(job.deadline).slice(0, 10) : '',
    salary_min: job.salary_min ? Number(job.salary_min) : '', salary_max: job.salary_max ? Number(job.salary_max) : ''
  } : EMPTY));
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const draft = async () => {
    setError('');
    if (!form.title.trim()) { setError('Enter the job title first, then AI can write the rest.'); return; }
    setDrafting(true);
    try {
      const res = await recruitmentApi.draftJob(form);
      const d = res.data.data;
      setForm(f => ({ ...f, description: d.description, responsibilities: d.responsibilities, requirements: d.requirements, skills: d.skills || f.skills, benefits: d.benefits }));
      setDraftNote(d.source === 'ai' ? 'Written by AI. Read it once and adjust anything that is not right.' : 'AI is busy right now, so a standard template was filled in. Adjust it to the role.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not write the job post.');
    } finally { setDrafting(false); }
  };

  const save = async () => {
    setError('');
    if (!form.title.trim()) { setError('Job title is required.'); return; }
    setSaving(true);
    const payload = { ...form, salary_min: form.salary_min || null, salary_max: form.salary_max || null, deadline: form.deadline || null };
    try {
      if (job) await recruitmentApi.updateJob(job.id, payload);
      else await recruitmentApi.createJob(payload);
      onSaved(job ? 'Job opening updated' : 'Job opening created. Next: post it on job boards.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the job.');
      setSaving(false);
    }
  };

  return (
    <Modal wide onClose={onClose} title={job ? 'Edit job opening' : 'New job opening'} subtitle="Fill the basics, let AI write the post, then share it on job boards."
      footer={<>
        <span className="rq-note">Open jobs get a public apply page. Applications land straight in your pipeline.</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="rq-btn" onClick={onClose}>Cancel</button>
          <button className="rq-btn primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : job ? 'Save changes' : 'Create job'}</button>
        </div>
      </>}>
      <label className="rq-field">Job title *<input value={form.title} onChange={set('title')} placeholder="e.g. Field Sales Executive" autoFocus /></label>
      <div className="rq-grid3">
        <label className="rq-field">Location<input value={form.location} onChange={set('location')} placeholder="e.g. Bengaluru" /></label>
        <label className="rq-field">Type
          <select value={form.employment_type} onChange={set('employment_type')}>{['Full-Time', 'Part-Time', 'Contract', 'Internship', 'Freelance'].map(t => <option key={t}>{t}</option>)}</select>
        </label>
        <label className="rq-field">Experience<input value={form.experience_required} onChange={set('experience_required')} placeholder="e.g. 1–3 years" /></label>
      </div>
      <div className="rq-grid3">
        <label className="rq-field">Salary from (₹/year)<input type="number" min="0" value={form.salary_min} onChange={set('salary_min')} placeholder="300000" /></label>
        <label className="rq-field">Salary to (₹/year)<input type="number" min="0" value={form.salary_max} onChange={set('salary_max')} placeholder="450000" /></label>
        <label className="rq-field">Openings<input type="number" min="1" value={form.openings_count} onChange={set('openings_count')} /></label>
      </div>
      <div className="rq-grid2">
        <label className="rq-field">Priority
          <select value={form.priority} onChange={set('priority')}>{['Low', 'Medium', 'High', 'Urgent'].map(p => <option key={p}>{p}</option>)}</select>
        </label>
        <label className="rq-field">Apply by<input type="date" value={form.deadline} onChange={set('deadline')} /></label>
      </div>

      <div className="rq-ai">
        <p><b>Write the job post with AI.</b> Uses the title and details above to write the summary, responsibilities, requirements, skills and benefits.</p>
        <button className="rq-btn primary" onClick={draft} disabled={drafting}>{drafting ? <><Loader2 size={15} className="rq-spin" /> Writing…</> : <><Sparkles size={15} /> Write with AI</>}</button>
      </div>
      {draftNote && <div className="rq-alert good">{draftNote}</div>}

      <label className="rq-field">About the role<textarea rows={3} value={form.description} onChange={set('description')} placeholder="2–3 sentences about the role" /></label>
      <div className="rq-grid2">
        <label className="rq-field">What they will do <small>One per line</small><textarea rows={6} value={form.responsibilities} onChange={set('responsibilities')} /></label>
        <label className="rq-field">What you are looking for <small>One per line</small><textarea rows={6} value={form.requirements} onChange={set('requirements')} /></label>
      </div>
      <div className="rq-grid2">
        <label className="rq-field">Skills <small>Comma separated</small><textarea rows={2} value={form.skills} onChange={set('skills')} /></label>
        <label className="rq-field">Benefits <small>One per line</small><textarea rows={2} value={form.benefits} onChange={set('benefits')} /></label>
      </div>
      {error && <div className="rq-alert bad">{error}</div>}
    </Modal>
  );
}
