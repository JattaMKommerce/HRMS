import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Video, Send, Link2, Copy, Loader2, AlertTriangle } from 'lucide-react';
import api from '../../../services/api';
import { STATUS_LABEL, ROUTING_LABEL } from '../../aiInterviews/lib/format';

const errText = (e) => e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Something went wrong.';
const score = (n) => (n == null ? null : Number(n).toFixed(1));

/**
 * AI interview section of the candidate drawer: this candidate's AI interviews with their status and
 * score, and (for HR) sending one with a published question set. Hidden for roles without access.
 */
export default function AiInterviewPanel({ candidate }) {
  const [me, setMe] = useState(null);
  const [rows, setRows] = useState(null);
  const [sets, setSets] = useState([]);
  const [setId, setSetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);

  const canInvite = !!me?.permissions?.includes('invite');

  const load = useCallback(async () => {
    const r = await api.get('/ai-interviews/admin/candidates', { params: { candidate_id: candidate.id } });
    setRows(r.data.rows || []);
  }, [candidate.id]);

  useEffect(() => {
    let live = true;
    setRows(null);
    setLink('');
    setError('');
    api
      .get('/ai-interviews/admin/me')
      .then(async (r) => {
        if (!live) return;
        setMe(r.data);
        await load();
        if (r.data.permissions?.includes('invite')) {
          const s = await api.get('/ai-interviews/admin/question-sets', { params: { status: 'published' } });
          if (!live) return;
          const list = s.data.sets || [];
          setSets(list);
          const forJob = list.find((x) => x.job_opening_id && x.job_opening_id === candidate.job_opening_id);
          setSetId(String((forJob || list[0] || {}).id || ''));
        }
      })
      .catch((e) => live && (e?.response?.status === 403 ? setMe(false) : setError(errText(e))));
    return () => {
      live = false;
    };
  }, [candidate.id, candidate.job_opening_id, load]);

  if (me === false) return null; // this role does not use AI interviews

  const send = async (byEmail) => {
    setBusy(true);
    setError('');
    setLink('');
    try {
      const r = await api.post('/ai-interviews/admin/candidates/from-hrms', { candidate_id: candidate.id, question_set_id: Number(setId), send_email: byEmail }, { timeout: 60000 });
      if (r.data.link) setLink(r.data.link);
      await load();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* the link stays visible to copy by hand */
    }
  };

  return (
    <section>
      <h4 className="rq-section-title" style={{ marginBottom: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
        <Video size={14} /> AI interview
      </h4>

      {rows === null && !error ? (
        <div style={{ color: 'var(--rq-ink-3)', fontSize: 13 }}><Loader2 size={14} className="rq-spin" /> Loading…</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(rows || []).map((r) => (
            <div key={r.id} className="rq-proof">
              <div className="rq-proof-row" style={{ flexWrap: 'wrap' }}>
                <b>{r.set_title}</b>
                <span>· {STATUS_LABEL[r.status] || r.status}</span>
                {r.validated_score != null && <span>· score {score(r.validated_score)}</span>}
                {r.validated_score == null && r.ai_score != null && <span>· AI-proposed {score(r.ai_score)}</span>}
                {r.routing && <span>· {ROUTING_LABEL[r.routing] || r.routing}</span>}
                {r.email_status === 'failed' && <span style={{ color: 'var(--rq-bad)' }}>· email failed</span>}
              </div>
              <div style={{ marginTop: 6 }}>
                <Link className="rq-link" to={`/app/ai-interviews/interviews/${r.id}`}>Open report</Link>
              </div>
            </div>
          ))}
          {rows && rows.length === 0 && <div style={{ color: 'var(--rq-ink-3)', fontSize: 13 }}>No AI interview yet.</div>}

          {canInvite && (
            sets.length === 0 ? (
              <div style={{ color: 'var(--rq-ink-3)', fontSize: 13 }}>
                Publish a question set in <Link className="rq-link" to="/app/ai-interviews/question-sets">AI Interviews</Link> to send one.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                <label className="rq-field">
                  Question set
                  <select value={setId} onChange={(e) => setSetId(e.target.value)}>
                    {sets.map((s) => (
                      <option key={s.id} value={s.id}>{s.title} v{s.version}{s.job_title ? ` · ${s.job_title}` : ''}</option>
                    ))}
                  </select>
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="rq-btn sm primary" disabled={busy || !setId || !candidate.email} title={candidate.email ? '' : 'No email address for this candidate'} onClick={() => send(true)}>
                    <Send size={13} /> Send by email
                  </button>
                  <button className="rq-btn sm" disabled={busy || !setId} onClick={() => send(false)}>
                    <Link2 size={13} /> Get a link to share
                  </button>
                  {busy && <Loader2 size={14} className="rq-spin" />}
                </div>
              </div>
            )
          )}

          {link && (
            <div className="rq-proof">
              <div style={{ fontSize: 12.5, wordBreak: 'break-all' }}>{link}</div>
              <button className="rq-link" style={{ marginTop: 6 }} onClick={copy}><Copy size={12} /> {copied ? 'Copied' : 'Copy link'}</button>
            </div>
          )}
          {error && (
            <div style={{ color: 'var(--rq-bad)', fontSize: 13, display: 'flex', gap: 6 }}>
              <AlertTriangle size={14} /> {error}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
