import React, { useCallback, useEffect, useState } from 'react';
import { Star, Target, CheckCircle, MessageSquare } from 'lucide-react';
import { performanceApi } from '../../services/performanceApi';

const fmtDate = (d) => {
  if (!d) return '';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

function Stars({ value, size = 15 }) {
  const v = Number(value) || 0;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }} aria-label={`${v} out of 5`}>
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={size} color="#f59e0b" fill={v >= i ? '#f59e0b' : v >= i - 0.5 ? '#fde68a' : 'none'} />
      ))}
      <strong style={{ marginLeft: '6px', fontSize: '13px', color: '#0f172a' }}>{v ? v.toFixed(1) : '—'}</strong>
    </span>
  );
}

function Section({ title, children }) {
  if (!children) return null;
  return (
    <div style={{ marginTop: '14px' }}>
      <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>{title}</div>
      <div style={{ fontSize: '14px', color: '#334155', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{children}</div>
    </div>
  );
}

function ReviewCard({ review, onAcknowledged }) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reviewer = `${review.reviewer_first || ''} ${review.reviewer_last || ''}`.trim() || 'HR';

  const acknowledge = async () => {
    setBusy(true); setError('');
    try {
      await performanceApi.acknowledgeMine(review.id, reply);
      onAcknowledged();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not send. Please try again.');
    } finally { setBusy(false); }
  };

  return (
    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '18px 20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>{review.cycle_name || review.review_type || 'Performance review'}</div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            {review.cycle_name ? `${review.review_type} · ` : ''}By {reviewer}{review.submitted_at ? ` · ${fmtDate(review.submitted_at)}` : ''}
          </div>
        </div>
        <Stars value={review.overall_rating} size={17} />
      </div>

      {review.competencies?.length > 0 && (
        <div style={{ marginTop: '14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px' }}>
          {review.competencies.map(c => (
            <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
              padding: '8px 10px', background: '#f8fafc', borderRadius: '8px', fontSize: '13px', color: '#334155' }}>
              <span>{c.name}</span><Stars value={c.rating} size={12} />
            </div>
          ))}
        </div>
      )}

      <Section title="Strengths">{review.strengths}</Section>
      <Section title="Areas to improve">{review.improvements}</Section>
      <Section title="Comments">{review.comments}</Section>

      <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
        {review.employee_acknowledged_at ? (
          <div style={{ fontSize: '13px', color: '#059669', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
            <CheckCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              You acknowledged this review on {fmtDate(review.employee_acknowledged_at)}.
              {review.employee_comment && <div style={{ color: '#334155', marginTop: '4px' }}>Your reply: "{review.employee_comment}"</div>}
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '8px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <MessageSquare size={14} /> Your reply (optional)
            </label>
            <textarea rows={2} value={reply} onChange={e => setReply(e.target.value)} maxLength={2000}
              placeholder="Share your thoughts on this review"
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', resize: 'vertical' }} />
            {error && <div style={{ color: '#dc2626', fontSize: '12px' }}>{error}</div>}
            <div>
              <button type="button" onClick={acknowledge} disabled={busy}
                style={{ padding: '9px 16px', border: 'none', borderRadius: '8px', background: '#2563eb', color: '#fff',
                  fontSize: '13px', fontWeight: 600, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.7 : 1 }}>
                {busy ? 'Sending…' : 'I have read this review'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The employee's own performance reviews (once HR sends them) and goals. */
export default function MyPerformance() {
  const [data, setData] = useState({ reviews: [], goals: [], pips: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await performanceApi.getMine();
      setData({ reviews: [], goals: [], pips: [], ...(res.data?.data || {}) });
      setError('');
    } catch {
      setError('Could not load your performance details. Please try again.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <div style={{ padding: '48px', textAlign: 'center', color: '#94a3b8' }}>Loading…</div>;

  return (
    <div style={{ maxWidth: '860px', margin: '0 auto', padding: '20px 16px 40px', display: 'grid', gap: '22px' }}>
      {error && <div style={{ padding: '12px 14px', background: '#fef2f2', color: '#b91c1c', borderRadius: '10px', fontSize: '13px' }}>{error}</div>}

      {data.pips.filter(p => p.status === 'Active').map(p => (
        <section key={p.id} style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '14px', padding: '18px 20px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#92400e', margin: '0 0 4px' }}>Performance improvement plan</h2>
          <div style={{ fontSize: '12px', color: '#a16207' }}>Started {fmtDate(p.start_date)} · Review on {fmtDate(p.review_date)}</div>
          <Section title="Why">{p.reason}</Section>
          <Section title="What we would like to see">{p.expectations}</Section>
          <div style={{ fontSize: '13px', color: '#475569', marginTop: '12px' }}>
            Your manager and HR are here to help. Please reach out if you need support to meet these goals.
          </div>
        </section>
      ))}

      <section>
        <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: '0 0 12px' }}>My reviews</h2>
        {data.reviews.length === 0 ? (
          <div style={{ background: '#fff', border: '1px dashed #cbd5e1', borderRadius: '14px', padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
            You have no performance reviews yet. When your manager or HR sends you one, it will appear here and you will get a notification.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '14px' }}>
            {data.reviews.map(r => <ReviewCard key={r.id} review={r} onAcknowledged={load} />)}
          </div>
        )}
      </section>

      <section>
        <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: '0 0 12px' }}>My goals</h2>
        {data.goals.length === 0 ? (
          <div style={{ background: '#fff', border: '1px dashed #cbd5e1', borderRadius: '14px', padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
            No goals have been set for you yet.
          </div>
        ) : (
          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', overflow: 'hidden' }}>
            {data.goals.map((g, i) => (
              <div key={g.id} style={{ padding: '14px 18px', borderTop: i ? '1px solid #f1f5f9' : 'none', display: 'flex', gap: '12px', alignItems: 'center' }}>
                <Target size={18} color={g.status === 'Completed' ? '#059669' : '#2563eb'} style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>{g.title}</div>
                  <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                    {[g.target_value ? `Target: ${g.target_value} ${g.unit || ''}`.trim() : null, g.due_date ? `Due ${fmtDate(g.due_date)}` : null, g.cycle_name]
                      .filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div style={{ width: '120px', flexShrink: 0 }}>
                  <div style={{ height: '6px', background: '#e5e7eb', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${Math.min(100, Number(g.progress) || 0)}%`, background: Number(g.progress) >= 100 ? '#059669' : '#2563eb' }} />
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b', textAlign: 'right', marginTop: '3px' }}>{Number(g.progress) || 0}%</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
