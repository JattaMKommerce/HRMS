import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { MapPin, Briefcase, Clock, IndianRupee, Users, CheckCircle2, Upload, Loader2 } from 'lucide-react';
import { getApiBaseUrl } from '../../services/api';
import './JobApply.css';

const lines = (v) => String(v || '').split(/\n+/).map(s => s.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean);
const lakhs = (n) => {
  const v = Number(n);
  if (!v) return null;
  return v >= 100000 ? `₹${(v / 100000).toFixed(v % 100000 ? 1 : 0)} L` : `₹${v.toLocaleString('en-IN')}`;
};

/** Public page for one job opening. HR shares this link on job boards; ?src= records where the applicant came from. */
export default function JobApply() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const src = params.get('src') || 'website';
  const [job, setJob] = useState(null);
  const [state, setState] = useState('loading');
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', location: '', notice_period: '', linkedin_url: '', note: '', website: '' });
  const [resume, setResume] = useState(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    fetch(`${getApiBaseUrl()}/public/jobs/${id}`)
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok || !d.success) { setState('closed'); return; }
        setJob(d.data);
        setState('ready');
        document.title = `${d.data.title} at ${d.data.company}`;
      })
      .catch(() => setState('error'));
  }, [id]);

  const salary = useMemo(() => {
    if (!job) return null;
    const a = lakhs(job.salary_min), b = lakhs(job.salary_max);
    return a && b ? `${a} – ${b} a year` : a || b ? `${a || b} a year` : null;
  }, [job]);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.full_name.trim() || !form.email.trim() || !form.phone.trim()) { setError('Please fill in your name, email and phone.'); return; }
    setSending(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append('role', job.title);
      fd.append('job_id', job.id);
      fd.append('src', src);
      if (resume) fd.append('resume', resume);
      const r = await fetch(`${getApiBaseUrl()}/public/careers/apply`, { method: 'POST', body: fd });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.message || 'Could not send your application.');
      setDone(d.reference);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  if (state === 'loading') return <div className="ja-shell"><div className="ja-center"><Loader2 className="ja-spin" size={28} /></div></div>;
  if (state !== 'ready') {
    return (
      <div className="ja-shell"><div className="ja-center ja-closed">
        <h1>{state === 'closed' ? 'This job is no longer open' : 'Something went wrong'}</h1>
        <p>{state === 'closed' ? 'The position has been filled or closed. Thank you for your interest.' : 'Please check your connection and try again.'}</p>
        <a href="https://jattamkommerce.com/careers.html">See other openings</a>
      </div></div>
    );
  }

  const sections = [
    ['What you will do', lines(job.responsibilities)],
    ['What we are looking for', lines(job.requirements)],
    ['What you get', lines(job.benefits)]
  ].filter(([, items]) => items.length);
  const skills = String(job.skills || '').split(',').map(s => s.trim()).filter(Boolean);

  return (
    <div className="ja-shell">
      <header className="ja-hero">
        <div className="ja-wrap">
          <span className="ja-company">{job.company}{job.department ? ` · ${job.department}` : ''}</span>
          <h1>{job.title}</h1>
          <div className="ja-chips">
            {job.location && <span><MapPin size={14} />{job.location}</span>}
            {job.employment_type && <span><Briefcase size={14} />{job.employment_type}</span>}
            {job.experience_required && <span><Clock size={14} />{job.experience_required}</span>}
            {salary && <span><IndianRupee size={14} />{salary.replace(/₹/g, '')}</span>}
            {Number(job.openings_count) > 1 && <span><Users size={14} />{job.openings_count} openings</span>}
          </div>
        </div>
      </header>

      <main className="ja-wrap ja-grid">
        <article className="ja-body">
          {job.description && <section><h2>About the role</h2><p>{job.description}</p></section>}
          {sections.map(([title, items]) => (
            <section key={title}><h2>{title}</h2><ul>{items.map(i => <li key={i}>{i}</li>)}</ul></section>
          ))}
          {skills.length > 0 && (
            <section><h2>Skills</h2><div className="ja-skills">{skills.map(s => <span key={s}>{s}</span>)}</div></section>
          )}
        </article>

        <aside className="ja-apply" id="apply">
          {done ? (
            <div className="ja-done">
              <CheckCircle2 size={40} />
              <h2>Application sent</h2>
              <p>Thank you, {form.full_name.split(' ')[0]}. Your reference is <b>{done}</b>. We have emailed you a confirmation and will contact you if your profile matches.</p>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <h2>Apply for this job</h2>
              <p className="ja-muted">Takes about 2 minutes.</p>
              <label>Full name *<input value={form.full_name} onChange={set('full_name')} autoComplete="name" /></label>
              <label>Email *<input type="email" value={form.email} onChange={set('email')} autoComplete="email" /></label>
              <label>Phone *<input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
              <div className="ja-row">
                <label>City<input value={form.location} onChange={set('location')} /></label>
                <label>Notice period
                  <select value={form.notice_period} onChange={set('notice_period')}>
                    <option value="">Select</option>
                    {['Immediate', '15 days', '30 days', '60 days', '90 days'].map(o => <option key={o}>{o}</option>)}
                  </select>
                </label>
              </div>
              <label>LinkedIn profile<input value={form.linkedin_url} onChange={set('linkedin_url')} placeholder="https://linkedin.com/in/…" /></label>
              <label className="ja-file">
                <Upload size={16} />
                <span>{resume ? resume.name : 'Upload resume (PDF or Word)'}</span>
                <input type="file" accept=".pdf,.doc,.docx,.rtf,.odt,.txt" onChange={e => setResume(e.target.files?.[0] || null)} />
              </label>
              <label>Anything you'd like us to know<textarea rows={3} value={form.note} onChange={set('note')} /></label>
              <input className="ja-hp" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} aria-hidden="true" />
              {error && <div className="ja-error">{error}</div>}
              <button type="submit" disabled={sending}>{sending ? <><Loader2 className="ja-spin" size={16} /> Sending…</> : 'Send application'}</button>
            </form>
          )}
        </aside>
      </main>
      <footer className="ja-foot">{job.company} · Powered by JMK HRMS</footer>
    </div>
  );
}
