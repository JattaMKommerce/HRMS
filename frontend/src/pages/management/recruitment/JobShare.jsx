import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, ExternalLink, Check, Share2, Undo2, Loader2 } from 'lucide-react';
import { recruitmentApi } from '../../../services/recruitmentApi';
import { Modal, copyText, shortDate, money } from './parts';

// Employer pages where a recruiter posts a job (each needs the company's own recruiter login).
const BOARDS = [
  { key: 'linkedin', name: 'LinkedIn', letter: 'in', color: 'var(--ink-0a66c2)', url: 'https://www.linkedin.com/talent/post-a-job', hint: 'Post a job, or share on your company page' },
  { key: 'naukri', name: 'Naukri', letter: 'N', color: 'var(--ink-275df5)', url: 'https://recruit.naukri.com/', hint: 'Naukri recruiter login (RMS / Job Posting)' },
  { key: 'indeed', name: 'Indeed', letter: 'i', color: 'var(--ink-003a9b)', url: 'https://employers.indeed.com/', hint: 'Indeed for Employers' },
  { key: 'apna', name: 'Apna', letter: 'a', color: 'var(--ink-4d3594)', url: 'https://employer.apna.co/', hint: 'Best for sales, field and support roles' },
  { key: 'foundit', name: 'Foundit', letter: 'f', color: 'var(--ink-6c2bd9)', url: 'https://recruiter.foundit.in/', hint: 'Formerly Monster India' }
];

/** Where the public apply page lives (the app itself runs on localhost inside the phone). */
export function publicBase() {
  const { origin, hostname, port } = window.location;
  if (hostname === 'localhost' && !port) return 'https://hrms.jattamkommerce.com';
  return origin;
}
export const applyLink = (job, src) => `${publicBase()}/jobs/${job.id}${src ? `?src=${src}` : ''}`;

const bullets = (v) => String(v || '').split(/\n+/).map(s => s.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean).map(s => `• ${s}`).join('\n');

/** The post HR pastes on a job board: same content everywhere, with that board's own tracking link. */
export function postText(job, src) {
  const salary = job.salary_min || job.salary_max
    ? `Salary: ${[money(job.salary_min), money(job.salary_max)].filter(Boolean).join(' – ')} per year` : null;
  const head = [job.title, job.location, job.employment_type].filter(Boolean).join(' | ');
  return [
    head,
    job.description,
    job.responsibilities && `What you will do\n${bullets(job.responsibilities)}`,
    job.requirements && `What we are looking for\n${bullets(job.requirements)}`,
    job.skills && `Skills: ${job.skills}`,
    [job.experience_required && `Experience: ${job.experience_required}`, salary, Number(job.openings_count) > 1 && `Openings: ${job.openings_count}`].filter(Boolean).join('\n'),
    job.benefits && `What you get\n${bullets(job.benefits)}`,
    `Apply here: ${applyLink(job, src)}`
  ].filter(Boolean).join('\n\n');
}

export default function JobShare({ job, onClose, onChanged, notify }) {
  const [data, setData] = useState(null);
  const [pending, setPending] = useState({});
  const [urls, setUrls] = useState({});
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    recruitmentApi.postings(job.id).then(r => setData(r.data.data)).catch(() => setData({ postings: [], applicants_by_source: [] }));
  }, [job.id]);
  useEffect(() => { load(); }, [load]);

  const posted = useMemo(() => Object.fromEntries((data?.postings || []).map(p => [p.platform, p])), [data]);
  const fromSource = useMemo(() => Object.fromEntries((data?.applicants_by_source || []).map(s => [String(s.source).toLowerCase(), s.count])), [data]);
  const thin = !job.description && !job.responsibilities;

  const copyAndOpen = async (b) => {
    const ok = await copyText(postText(job, b.key));
    window.open(b.url, '_blank', 'noopener');
    setPending(p => ({ ...p, [b.key]: true }));
    notify(ok ? `Post copied. Paste it on ${b.name}, then come back and mark it posted.` : 'Could not copy automatically; use “Copy text” instead.', ok ? 'ok' : 'err');
  };

  const mark = async (key) => {
    setBusy(key);
    try {
      const r = await recruitmentApi.markPosted(job.id, { platform: key, post_url: urls[key] || undefined });
      setData(r.data.data);
      setPending(p => ({ ...p, [key]: false }));
      onChanged?.();
    } catch (err) {
      notify(err.response?.data?.message || 'Could not save.', 'err');
    } finally { setBusy(''); }
  };
  const unmark = async (key) => {
    setBusy(key);
    try {
      const r = await recruitmentApi.unmarkPosted(job.id, key);
      setData(r.data.data);
      onChanged?.();
    } finally { setBusy(''); }
  };

  return (
    <Modal wide onClose={onClose} title={`Post “${job.title}” on job boards`}
      subtitle="One click copies a ready post with a tracking link and opens the board. Every applicant lands in your pipeline, tagged with where they came from.">
      {thin && <div className="rq-alert">This job has no description yet. Edit it and use “Write with AI” first, so the post looks complete.</div>}

      <div className="rq-field">
        <span>Public apply page</span>
        <div className="rq-linkbox">
          <code>{applyLink(job)}</code>
          <button className="rq-btn sm" onClick={async () => { await copyText(applyLink(job)); notify('Link copied'); }}><Copy size={13} /> Copy</button>
          <a className="rq-btn sm" href={applyLink(job)} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>
        </div>
      </div>

      <div className="rq-boards">
        {BOARDS.map(b => {
          const p = posted[b.key];
          const applicants = fromSource[b.name.toLowerCase()] || 0;
          return (
            <div key={b.key} className={`rq-board-row${p ? ' done' : ''}`}>
              <div className="rq-board-main">
                <span className="rq-board-logo" style={{ background: b.color }}>{b.letter}</span>
                <div className="rq-board-name">
                  <b>{b.name}{applicants ? <span className="rq-chip accent" style={{ marginLeft: 8, display: 'inline-flex' }}>{applicants} applicant{applicants > 1 ? 's' : ''}</span> : null}</b>
                  <span>{p ? <>Posted {shortDate(p.posted_at)}{p.posted_by_name ? ` by ${p.posted_by_name}` : ''}{p.post_url ? <> · <a href={p.post_url} target="_blank" rel="noreferrer">view post</a></> : null}</> : b.hint}</span>
                </div>
                {p ? (
                  <>
                    <button className="rq-btn sm ghost" onClick={() => copyAndOpen(b)} title="Copy and open again"><Copy size={13} /></button>
                    <button className="rq-btn sm ghost" onClick={() => unmark(b.key)} disabled={busy === b.key} title="Mark as not posted"><Undo2 size={13} /></button>
                  </>
                ) : (
                  <>
                    <button className="rq-btn sm ghost" onClick={async () => { await copyText(postText(job, b.key)); notify(`Post for ${b.name} copied`); }}>Copy text</button>
                    <button className="rq-btn sm primary" onClick={() => copyAndOpen(b)}><Share2 size={13} /> Copy & open {b.name}</button>
                  </>
                )}
              </div>
              {pending[b.key] && !p && (
                <div className="rq-board-confirm">
                  <input placeholder={`Posted? Paste the ${b.name} job link (optional)`} value={urls[b.key] || ''} onChange={e => setUrls(u => ({ ...u, [b.key]: e.target.value }))} />
                  <button className="rq-btn sm primary" onClick={() => mark(b.key)} disabled={busy === b.key}>{busy === b.key ? <Loader2 size={13} className="rq-spin" /> : <Check size={13} />} Mark posted</button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="rq-board-row">
        <div className="rq-board-main">
          <span className="rq-board-logo" style={{ background: '#0a66c2' }}>in</span>
          <div className="rq-board-name"><b>Share on your LinkedIn feed</b><span>Free: posts the apply link to your own profile in one step</span></div>
          <a className="rq-btn sm" href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(applyLink(job, 'linkedin'))}`} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Share</a>
        </div>
      </div>

      {data && data.applicants_by_source.length > 0 && (
        <div className="rq-field">
          <span>Applicants so far by source</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {data.applicants_by_source.map(s => <span key={s.source} className="rq-chip">{s.source}: {s.count}</span>)}
          </div>
        </div>
      )}
    </Modal>
  );
}
