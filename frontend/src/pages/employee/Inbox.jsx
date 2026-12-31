import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft, CheckCheck, Check, ChevronRight, Inbox as InboxIcon, MailOpen, Mail, MoreVertical,
  Search, SquareCheck, Trash2, X, BellOff
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { EmployeeContext } from '../../context/EmployeeContext';
import { employeePortalApi } from '../../services/employeePortalApi';
import { formatDateTime } from '../../utils/dateTime';
import { getNotificationMeta, notificationTarget, sectionName } from '../../components/employee/notificationMeta';
import './Inbox.css';

const useWide = () => {
  const [wide, setWide] = useState(() => window.innerWidth >= 900);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= 900);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return wide;
};

const URL_RE = /(https?:\/\/[^\s]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|in|co|org|net|app)\/[^\s]*)/gi;
/** Links in a message open in the phone's browser (inside the app) or a new tab (on the web). */
function openExternal(href) {
  const url = /^https?:\/\//i.test(href) ? href : `https://${href}`;
  if (Capacitor.isNativePlatform()) window.location.href = url;
  else window.open(url, '_blank', 'noopener');
}
function Linkified({ text }) {
  const parts = String(text || '').split(URL_RE);
  return parts.map((part, i) => (i % 2 === 1
    ? <a key={i} href={part} onClick={e => { e.preventDefault(); openExternal(part.replace(/[.,)]+$/, '')); }}>{part}</a>
    : <React.Fragment key={i}>{part}</React.Fragment>));
}

function dayGroup(d) {
  const date = new Date(d);
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = (start - new Date(date.getFullYear(), date.getMonth(), date.getDate())) / 86400000;
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return 'This week';
  if (diff < 31) return 'This month';
  return 'Older';
}

/** Every notification the employee has received, read like an inbox: filter, search, select, mark read/unread, delete. */
export default function Inbox() {
  const ctx = useContext(EmployeeContext);
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const wide = useWide();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState('all');
  const [query, setQuery] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [toast, setToast] = useState('');
  const openId = Number(params.get('id')) || null;
  const toastTimer = useRef(null);

  const flash = (msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2500);
  };

  const load = useCallback(() => employeePortalApi.getMyNotifications({ limit: 200 })
    .then(res => setItems(res.data?.data || []))
    .catch(() => {})
    .finally(() => setLoading(false)), []);

  // Full history (the badge keeps only the latest 50); refreshed whenever a new notification arrives.
  const latestId = ctx?.notifications?.[0]?.id;
  useEffect(() => { load(); }, [load, latestId]);
  const syncBadge = () => ctx?.refreshNotifications?.();

  const withMeta = useMemo(() => items.map(n => ({ ...n, meta: getNotificationMeta(n) })), [items]);
  const unread = withMeta.filter(n => !n.is_read).length;
  const tags = useMemo(() => {
    const m = new Map();
    withMeta.forEach(n => m.set(n.meta.tag, (m.get(n.meta.tag) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [withMeta]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return withMeta.filter(n => (show === 'all' ? true : show === 'unread' ? !n.is_read : n.meta.tag === show)
      && (!q || `${n.title} ${n.message} ${n.meta.tag}`.toLowerCase().includes(q)));
  }, [withMeta, show, query]);
  const groups = useMemo(() => {
    const out = [];
    shown.forEach(n => {
      const g = dayGroup(n.created_at);
      if (!out.length || out[out.length - 1].name !== g) out.push({ name: g, items: [] });
      out[out.length - 1].items.push(n);
    });
    return out;
  }, [shown]);
  const openItem = openId ? withMeta.find(n => n.id === openId) : null;

  // ── actions ──
  const setRead = (ids, read) => setItems(prev => prev.map(n => (ids.includes(n.id) ? { ...n, is_read: read ? 1 : 0 } : n)));
  const bulk = async (ids, action) => {
    if (!ids.length) return;
    if (action === 'delete') setItems(prev => prev.filter(n => !ids.includes(n.id)));
    else setRead(ids, action === 'read');
    try { await employeePortalApi.bulkNotifications(ids, action); } catch { load(); }
    syncBadge();
  };
  const open = (n) => {
    if (selecting) { togglePick(n.id); return; }
    if (!n.is_read) { setRead([n.id], true); ctx?.markRead?.(n.id); }
    setParams({ id: String(n.id) });
  };
  const back = () => setParams({});
  const markAll = async () => {
    setItems(prev => prev.map(n => ({ ...n, is_read: 1 })));
    setMenu(false);
    await ctx?.markAllRead?.();
    flash('All marked as read');
  };
  const togglePick = (id) => setPicked(prev => { const s = new Set(prev); if (s.has(id)) s.delete(id); else s.add(id); return s; });
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); setConfirm(null); };
  const pickedIds = [...picked];
  const allShownPicked = shown.length > 0 && shown.every(n => picked.has(n.id));

  const doConfirm = async () => {
    const c = confirm;
    setConfirm(null);
    if (c.kind === 'picked') {
      await bulk(c.ids, 'delete');
      stopSelecting();
      flash(`${c.ids.length} deleted`);
    } else if (c.kind === 'one') {
      await bulk([c.id], 'delete');
      back();
      flash('Deleted');
    } else if (c.kind === 'read') {
      setItems(prev => prev.filter(n => !n.is_read));
      try { await employeePortalApi.clearReadNotifications(); } catch { load(); }
      syncBadge();
      flash('Read notifications deleted');
    }
  };

  // A link straight to one notification marks it read.
  useEffect(() => {
    if (openItem && !openItem.is_read) { setRead([openItem.id], true); ctx?.markRead?.(openItem.id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openItem?.id]);

  const confirmBox = confirm && (
    <div className="ibx-confirm" role="alertdialog">
      <p>{confirm.kind === 'read' ? `Delete all ${withMeta.length - unread} read notifications?` : confirm.kind === 'picked' ? `Delete ${confirm.ids.length} notification${confirm.ids.length > 1 ? 's' : ''}?` : 'Delete this notification?'} This cannot be undone.</p>
      <div>
        <button className="ibx-act" onClick={() => setConfirm(null)}>Cancel</button>
        <button className="ibx-act bad solid" onClick={doConfirm}><Trash2 size={15} /> Delete</button>
      </div>
    </div>
  );

  const list = (
    <div className="ibx-pane">
      <div className="ibx-head">
        <div className="ibx-title">
          <div>
            <h2>Inbox</h2>
            <small>{unread ? `${unread} unread of ${withMeta.length}` : withMeta.length ? 'All caught up' : ' '}</small>
          </div>
          <div className="ibx-tools">
            {unread > 0 && !selecting && <button className="ibx-tool" onClick={markAll}><CheckCheck size={15} /> Read all</button>}
            {withMeta.length > 0 && (
              <button className={`ibx-tool${selecting ? ' on' : ''}`} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
                {selecting ? <><X size={15} /> Done</> : <><SquareCheck size={15} /> Select</>}
              </button>
            )}
            <div className="ibx-menu-wrap">
              <button className="ibx-tool icon" onClick={() => setMenu(m => !m)} aria-label="More actions"><MoreVertical size={16} /></button>
              {menu && (
                <div className="ibx-menu" onMouseLeave={() => setMenu(false)}>
                  <button onClick={markAll} disabled={!unread}><CheckCheck size={15} /> Mark all as read</button>
                  <button onClick={() => { setMenu(false); setSelecting(true); }} disabled={!withMeta.length}><SquareCheck size={15} /> Select messages</button>
                  <button className="bad" onClick={() => { setMenu(false); setConfirm({ kind: 'read' }); }} disabled={withMeta.length - unread === 0}><Trash2 size={15} /> Delete all read</button>
                </div>
              )}
            </div>
          </div>
        </div>
        <label className="ibx-search"><Search size={15} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search notifications" />{query && <X size={15} style={{ cursor: 'pointer' }} onClick={() => setQuery('')} />}</label>
        <div className="ibx-chips" role="tablist">
          <button className={`ibx-chip${show === 'all' ? ' on' : ''}`} onClick={() => setShow('all')}>All <em>{withMeta.length}</em></button>
          <button className={`ibx-chip${show === 'unread' ? ' on' : ''}`} onClick={() => setShow('unread')}>Unread <em>{unread}</em></button>
          {tags.map(([tag, count]) => (
            <button key={tag} className={`ibx-chip${show === tag ? ' on' : ''}`} onClick={() => setShow(tag)}>{tag} <em>{count}</em></button>
          ))}
        </div>
      </div>

      <div className="ibx-list">
        {loading ? <div className="ibx-empty">Loading…</div>
          : shown.length === 0 ? (
            <div className="ibx-empty">
              <span className="ibx-empty-ico">{withMeta.length ? <BellOff size={26} /> : <InboxIcon size={26} />}</span>
              <b>{query ? 'Nothing matches your search' : show === 'unread' ? 'No unread notifications' : withMeta.length ? 'Nothing here' : 'Your inbox is empty'}</b>
              <span>Updates from HR about leave, attendance, payslips, reviews and messages appear here.</span>
            </div>
          ) : groups.map(g => (
            <React.Fragment key={g.name}>
              <div className="ibx-group">{g.name}</div>
              {g.items.map(n => {
                const Icon = n.meta.icon;
                const isPicked = picked.has(n.id);
                return (
                  <button key={n.id} type="button" onClick={() => open(n)}
                    className={`ibx-row${n.is_read ? '' : ' unread'}${n.id === openId ? ' active' : ''}${isPicked ? ' picked' : ''}`}>
                    {selecting && <span className={`ibx-check${isPicked ? ' on' : ''}`}>{isPicked && <Check size={14} strokeWidth={3} />}</span>}
                    <span className="ibx-ico" style={{ background: n.meta.bgColor, color: n.meta.textColor }}><Icon size={18} /></span>
                    <span className="ibx-row-main">
                      <span className="ibx-row-top"><span className="ibx-tag" style={{ color: n.meta.textColor }}>{n.meta.tag}</span><span className="ibx-time">{formatDateTime(n.created_at)}</span></span>
                      <span className="ibx-row-title" style={{ display: 'block' }}>{n.title}</span>
                      <span className="ibx-row-text">{n.message}</span>
                    </span>
                    {!n.is_read && !selecting && <span className="ibx-dot" aria-label="Unread" />}
                  </button>
                );
              })}
            </React.Fragment>
          ))}
      </div>

      {selecting && (
        <div className="ibx-bar">
          <div className="ibx-bar-count">
            {picked.size} selected
            <button onClick={() => setPicked(allShownPicked ? new Set() : new Set(shown.map(n => n.id)))}>{allShownPicked ? 'Clear' : 'Select all'}</button>
          </div>
          <button className="ibx-act" disabled={!picked.size} onClick={async () => { await bulk(pickedIds, 'read'); flash('Marked as read'); stopSelecting(); }} title="Mark read"><MailOpen size={15} /></button>
          <button className="ibx-act" disabled={!picked.size} onClick={async () => { await bulk(pickedIds, 'unread'); flash('Marked as unread'); stopSelecting(); }} title="Mark unread"><Mail size={15} /></button>
          <button className="ibx-act bad" disabled={!picked.size} onClick={() => setConfirm({ kind: 'picked', ids: pickedIds })}><Trash2 size={15} /> Delete</button>
        </div>
      )}
      {!openItem || wide ? confirmBox : null}
      {toast && <div className="ibx-toast">{toast}</div>}
    </div>
  );

  const reader = openItem ? (() => {
    const Icon = openItem.meta.icon;
    const target = notificationTarget(openItem);
    const fromHr = openItem.meta.tag !== 'Social Feed' && openItem.meta.tag !== 'Message';
    const first = user?.first_name || (user?.name ? user.name.split(' ')[0] : '');
    return (
      <div className="ibx-pane">
        <div className="ibx-read-bar">
          {!wide ? <button className="ibx-back" onClick={back}><ArrowLeft size={17} /> Inbox</button> : <span />}
          <div className="ibx-tools">
            <button className="ibx-tool" onClick={async () => { await bulk([openItem.id], 'unread'); back(); flash('Marked as unread'); }}><Mail size={15} /> Unread</button>
            <button className="ibx-tool" style={{ color: 'var(--ibx-bad)' }} onClick={() => setConfirm({ kind: 'one', id: openItem.id })}><Trash2 size={15} /> Delete</button>
          </div>
        </div>
        <div className="ibx-read">
          <div className="ibx-read-meta">
            <span className="ibx-ico" style={{ background: openItem.meta.bgColor, color: openItem.meta.textColor }}><Icon size={19} /></span>
            <div><span className="ibx-tag" style={{ color: openItem.meta.textColor }}>{openItem.meta.tag}</span><small>{fromHr ? 'From HR · ' : ''}{formatDateTime(openItem.created_at)}</small></div>
          </div>
          <h1>{openItem.title}</h1>
          <div className="ibx-read-body">
            {fromHr && <p>Dear {first || 'colleague'},</p>}
            <p><Linkified text={openItem.message} /></p>
            {fromHr && <p>Regards,<br />HR Team</p>}
          </div>
          {target && <button className="ibx-open" onClick={() => navigate(target)}>Open {sectionName(target)} <ChevronRight size={16} /></button>}
        </div>
        {confirmBox}
        {toast && <div className="ibx-toast">{toast}</div>}
      </div>
    );
  })() : (
    <div className="ibx-pane"><div className="ibx-placeholder"><InboxIcon size={30} /> Select a notification to read it</div></div>
  );

  return (
    <div className={`ibx${wide ? ' wide' : ''}`} onClick={() => menu && setMenu(false)}>
      <div className="ibx-layout">
        {wide ? <>{list}{reader}</> : openItem ? reader : list}
      </div>
    </div>
  );
}
