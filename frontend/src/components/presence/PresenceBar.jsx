import { formatDateTime } from '../../utils/dateTime';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { History, PencilLine } from 'lucide-react';
import api, { getApiBaseUrl } from '../../services/api';
import { AuthContext } from '../../context/AuthContext';
import { organizationNavigation, platformNavigation } from '../../config/navigation';
import { getActorName, setActorName, presenceSessionId, colourFor, initialsOf, describeAction, ACTOR_CHANGED, PRESENCE_DETAIL } from '../../utils/actorIdentity';
import './presence.css';

const HEARTBEAT_MS = 10000;
const NAV_ITEMS = [...organizationNavigation, ...platformNavigation]
  .flatMap(g => g.items)
  .sort((a, b) => b.path.length - a.path.length);

/** "Employees › Ravi Kumar" for the page that is open. */
function pageLabel(pathname, detail) {
  const item = NAV_ITEMS.find(i => pathname === i.path || pathname.startsWith(`${i.path}/`));
  const base = item?.label || (pathname.replace(/^\/(app|platform)\/?/, '').split('/')[0] || 'Dashboard')
    .replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase());
  return detail ? `${base} › ${detail}` : base;
}

/**
 * Coloured markers for everyone using the HRMS right now (like a shared spreadsheet), the page each
 * person is on, a note when someone else has the same page open, and who made the last change.
 */
export default function PresenceBar() {
  const { user } = useContext(AuthContext);
  const location = useLocation();
  const [name, setName] = useState(getActorName);
  // What the open page says is open (e.g. an employee's name), remembered with that page's path.
  const [detail, setDetail] = useState({ path: '', text: '' });
  const [people, setPeople] = useState([]);
  const [lastAction, setLastAction] = useState(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const [sessionId] = useState(presenceSessionId);
  const path = location.pathname;
  const label = pageLabel(path, detail.path === path ? detail.text : '');

  useEffect(() => {
    const onName = (e) => setName(e.detail || '');
    const onDetail = (e) => setDetail({ path: window.location.pathname, text: e.detail || '' });
    window.addEventListener(ACTOR_CHANGED, onName);
    window.addEventListener(PRESENCE_DETAIL, onDetail);
    return () => {
      window.removeEventListener(ACTOR_CHANGED, onName);
      window.removeEventListener(PRESENCE_DETAIL, onDetail);
    };
  }, []);

  const beat = useCallback(async () => {
    if (!name || document.visibilityState === 'hidden') return;
    try {
      const { data } = await api.post('/presence/heartbeat', { sessionId, path, label });
      if (data?.success) {
        setPeople(data.people || []);
        setLastAction(data.lastAction || null);
      }
    } catch {
      /* offline or signed out: try again on the next beat */
    }
  }, [name, sessionId, path, label]);

  useEffect(() => {
    const first = setTimeout(beat, 0);
    const timer = setInterval(beat, HEARTBEAT_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') beat(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [beat]);

  // Leave the list straight away when the tab closes or the person signs out.
  useEffect(() => {
    const leave = () => {
      const token = localStorage.getItem('accessToken');
      if (!token) return;
      fetch(`${getApiBaseUrl()}/presence/${sessionId}`, {
        method: 'DELETE',
        keepalive: true,
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => {});
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [sessionId]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  // One marker per person (a person with two tabs open shows once, on their latest page).
  const markers = useMemo(() => {
    const byName = new Map();
    for (const p of people) {
      const key = p.name.toLowerCase();
      const prev = byName.get(key);
      if (!prev || p.isMe || (!prev.isMe && new Date(p.lastSeen) > new Date(prev.lastSeen))) {
        byName.set(key, { ...p, isMe: p.isMe || prev?.isMe });
      }
    }
    return [...byName.values()].sort((a, b) => (b.isMe - a.isMe) || a.name.localeCompare(b.name));
  }, [people]);

  const samePage = markers.filter(p => !p.isMe && p.path === path);

  if (!user || !name) return null;

  const shown = markers.slice(0, 4);
  const extra = markers.length - shown.length;

  return (
    <div className="presence" ref={boxRef}>
      <button type="button" className="presence-stack" onClick={() => setOpen(o => !o)}
        title={`${markers.length} using the HRMS now`} aria-expanded={open}>
        {shown.map(p => (
          <span key={p.sessionId} className={`presence-dot${p.isMe ? ' is-me' : ''}`}
            style={{ background: colourFor(p.name) }}>
            {initialsOf(p.name)}
          </span>
        ))}
        {extra > 0 && <span className="presence-dot presence-more">+{extra}</span>}
      </button>

      {open && (
        <div className="presence-panel">
          <div className="presence-panel-head">Using the HRMS now · {markers.length}</div>
          <ul className="presence-list">
            {markers.map(p => (
              <li key={p.sessionId}>
                <span className="presence-dot" style={{ background: colourFor(p.name) }}>{initialsOf(p.name)}</span>
                <div>
                  <strong>{p.name}{p.isMe && <em> (you)</em>}</strong>
                  <small>{p.label || 'HRMS'}</small>
                </div>
              </li>
            ))}
          </ul>
          {lastAction && (
            <div className="presence-last">
              <History size={14} />
              <span>
                Last change: <strong>{lastAction.actor_name || 'System'}</strong> {describeAction(lastAction.action)}
                {lastAction.entity_id ? ` #${lastAction.entity_id}` : ''} · {formatDateTime(lastAction.created_at)}
              </span>
            </div>
          )}
          <button type="button" className="presence-rename" onClick={() => { setOpen(false); setActorName(''); }}>
            <PencilLine size={14} /> Not {name}? Change name
          </button>
        </div>
      )}

      {samePage.length > 0 && (
        <div className="presence-here" role="status">
          {samePage.slice(0, 3).map(p => (
            <span key={p.sessionId} className="presence-dot" style={{ background: colourFor(p.name) }}>{initialsOf(p.name)}</span>
          ))}
          <span>
            <strong>{samePage.map(p => p.name).join(', ')}</strong> {samePage.length === 1 ? 'is' : 'are'} also on this page.
            Check before saving changes.
          </span>
        </div>
      )}
    </div>
  );
}
