import React, { useEffect } from 'react';
import { Star, X, CheckCircle2, AlertCircle } from 'lucide-react';

export const STAGES = ['Sourced', 'Screening', 'Interview', 'Offered', 'Hired'];
export const STAGE_INFO = {
  Sourced:   { hint: 'New applications to review', action: 'Shortlist', short: 'Shortlist' },
  Screening: { hint: 'Phone screen and profile check', action: 'Invite to interview', short: 'Interview' },
  Interview: { hint: 'Interviews with the team', action: 'Make an offer', short: 'Offer' },
  Offered:   { hint: 'Offer sent, waiting for yes', action: 'Mark as hired', short: 'Hire' },
  Hired:     { hint: 'Joined or joining soon', action: null },
  Rejected:  { hint: 'Not moving forward', action: null }
};
export const stageVar = (stage) => `var(--rq-s-${String(stage || 'sourced').toLowerCase()})`;
export const nextStage = (stage) => {
  const i = STAGES.indexOf(stage);
  return i >= 0 && i < STAGES.length - 1 ? STAGES[i + 1] : null;
};
export const BOARD_NAMES = { linkedin: 'LinkedIn', naukri: 'Naukri', indeed: 'Indeed', apna: 'Apna', foundit: 'Foundit', other: 'Other' };
export const RATING_LABELS = ['', 'Poor', 'Below expectations', 'Meets expectations', 'Strong', 'Outstanding'];

export const displayName = (c) => c?.name || [c?.first_name, c?.last_name].filter(Boolean).join(' ') || 'Candidate';
export const firstName = (c) => displayName(c).split(/\s+/)[0];

const AVATAR_COLORS = ['#2563eb', '#7c3aed', '#db2777', '#ea580c', '#0d9488', '#4f46e5', '#0891b2', '#65a30d'];
export function Avatar({ name, size = 34 }) {
  const n = String(name || '?');
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  const initials = n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return (
    <span className="rq-avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: AVATAR_COLORS[h % AVATAR_COLORS.length] }}>
      {initials || '?'}
    </span>
  );
}

export function Stars({ value, size = 12, showValue = true }) {
  const v = Number(value) || 0;
  if (!v) return null;
  return (
    <span className="rq-stars" title={`${v} out of 5`}>
      {[1, 2, 3, 4, 5].map(i => <Star key={i} size={size} className={i <= Math.round(v) ? '' : 'off'} fill="currentColor" strokeWidth={0} />)}
      {showValue && <small>{v.toFixed(1).replace(/\.0$/, '')}</small>}
    </span>
  );
}

export function StagePill({ stage }) {
  return <span className="rq-stage-pill" style={{ '--stage': stageVar(stage) }}>{stage}</span>;
}

export function Modal({ title, subtitle, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="rq-layer rq-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`rq-modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="rq-modal-head">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button className="rq-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="rq-modal-body">{children}</div>
        {footer && <div className="rq-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(onClose, toast.type === 'err' || toast.msg.length > 70 ? 6500 : 3500);
    return () => clearTimeout(t);
  }, [toast, onClose]);
  if (!toast) return null;
  return (
    <div className={`rq-layer rq-toast ${toast.type === 'err' ? 'err' : 'ok'}`} role="status">
      {toast.type === 'err' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />} {toast.msg}
    </div>
  );
}

export const daysSince = (d) => {
  if (!d) return null;
  const ms = Date.now() - new Date(d).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
};
export const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
export const dateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
export const money = (n) => {
  const v = Number(n);
  if (!v) return null;
  return v >= 100000 ? `₹${(v / 100000).toFixed(v % 100000 ? 1 : 0)}L` : `₹${v.toLocaleString('en-IN')}`;
};

/** "email|sent|2026-12-05 10:00:00" → { how, ok } for the card badge. */
export function parseIntimation(v) {
  if (!v) return null;
  const [how, status] = String(v).split('|');
  return { how, ok: how === 'email' ? status === 'sent' : how === 'phone' || how === 'in_person' };
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}
