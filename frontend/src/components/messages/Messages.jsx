import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, Send, Users, PenSquare, X, MessageSquare } from 'lucide-react';
import { messagesApi } from '../../services/messagesApi';
import './Messages.css';

const LIST_POLL_MS = 10000;
const CHAT_POLL_MS = 4000;

const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function timeLabel(d) {
  if (!d) return '';
  const date = new Date(d);
  const now = new Date();
  if (sameDay(date, now)) return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(date, y)) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
function dayLabel(d) {
  const date = new Date(d);
  const now = new Date();
  if (sameDay(date, now)) return 'Today';
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(date, y)) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
}

function Avatar({ name, src, group, size = 40 }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  if (group) return <span className="msg-avatar group" style={{ width: size, height: size }}><Users size={size * 0.45} /></span>;
  if (src && !broken) return <img className="msg-avatar" src={src} alt="" onError={() => setBroken(true)} style={{ width: size, height: size }} />;
  return <span className="msg-avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(name)}</span>;
}

/** Internal messages for everyone in the company: direct chats plus the company group. */
export default function Messages({ compact = false }) {
  const [params, setParams] = useSearchParams();
  const [inbox, setInbox] = useState({ group: null, direct: [] });
  const [loadingList, setLoadingList] = useState(true);
  const [filter, setFilter] = useState('');
  const [picking, setPicking] = useState(false);
  const [people, setPeople] = useState([]);
  const [peopleSearch, setPeopleSearch] = useState('');

  const [chat, setChat] = useState(null); // { kind: 'direct'|'group', person? }
  const [messages, setMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);
  const lastIdRef = useRef(0);

  const openUser = params.get('u');
  const openGroup = params.get('g');

  // ── inbox list ───────────────────────────────────────────────────────────
  const loadInbox = useCallback(async () => {
    try {
      const res = await messagesApi.inbox();
      setInbox(res.data?.data || { group: null, direct: [] });
    } catch { /* keep what we have */ } finally { setLoadingList(false); }
  }, []);
  useEffect(() => {
    loadInbox();
    const t = setInterval(loadInbox, LIST_POLL_MS);
    return () => clearInterval(t);
  }, [loadInbox]);

  // ── open a chat from the URL (?u=<userId> or ?g=1) ───────────────────────
  useEffect(() => {
    if (openGroup) setChat({ kind: 'group' });
    else if (openUser) setChat({ kind: 'direct', userId: Number(openUser) });
    else setChat(null);
  }, [openUser, openGroup]);

  const select = (next) => {
    setPicking(false);
    setError('');
    setDraft('');
    if (!next) setParams({});
    else if (next.kind === 'group') setParams({ g: '1' });
    else setParams({ u: String(next.userId) });
  };

  // ── load + poll the open chat ────────────────────────────────────────────
  const fetchChat = useCallback(async (initial) => {
    if (!chat) return;
    const after = initial ? 0 : lastIdRef.current;
    if (chat.kind === 'group') {
      const res = await messagesApi.group(after);
      const rows = res.data?.data || [];
      return { rows };
    }
    const res = await messagesApi.conversation(chat.userId, after);
    return { rows: res.data?.data?.messages || [], person: res.data?.data?.person };
  }, [chat]);

  useEffect(() => {
    if (!chat) { setMessages([]); return undefined; }
    let alive = true;
    setLoadingChat(true);
    setMessages([]);
    lastIdRef.current = 0;
    fetchChat(true).then(r => {
      if (!alive || !r) return;
      setMessages(r.rows);
      lastIdRef.current = r.rows.length ? r.rows[r.rows.length - 1].id : 0;
      if (r.person) setChat(c => (c && c.kind === 'direct' ? { ...c, person: r.person } : c));
      loadInbox();
    }).catch(err => {
      if (alive) setError(err.response?.data?.message || 'Could not open this chat.');
    }).finally(() => alive && setLoadingChat(false));

    const t = setInterval(async () => {
      try {
        const r = await fetchChat(false);
        if (!alive || !r || !r.rows.length) return;
        setMessages(prev => {
          const seen = new Set(prev.map(m => m.id));
          const fresh = r.rows.filter(m => !seen.has(m.id));
          return fresh.length ? [...prev, ...fresh] : prev;
        });
        lastIdRef.current = r.rows[r.rows.length - 1].id;
        loadInbox();
      } catch { /* try again next tick */ }
    }, CHAT_POLL_MS);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat?.kind, chat?.userId]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length, chat?.kind, chat?.userId]);

  // ── people picker ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!picking) return undefined;
    const t = setTimeout(() => {
      messagesApi.people(peopleSearch).then(res => setPeople(res.data?.data || [])).catch(() => setPeople([]));
    }, 200);
    return () => clearTimeout(t);
  }, [picking, peopleSearch]);

  // ── send ─────────────────────────────────────────────────────────────────
  const send = async (e) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending || !chat) return;
    setSending(true);
    setError('');
    try {
      const res = chat.kind === 'group' ? await messagesApi.sendGroup(body) : await messagesApi.send(chat.userId, body);
      const msg = res.data?.data;
      if (msg) {
        setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]));
        lastIdRef.current = Math.max(lastIdRef.current, msg.id);
      }
      setDraft('');
      loadInbox();
    } catch (err) {
      setError(err.response?.data?.message || 'Message not sent. Please try again.');
    } finally { setSending(false); }
  };

  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  // ── derived ──────────────────────────────────────────────────────────────
  const q = filter.trim().toLowerCase();
  const directRows = useMemo(() => inbox.direct.filter(t => !q || t.person.name.toLowerCase().includes(q) || String(t.person.label).toLowerCase().includes(q)), [inbox.direct, q]);
  const showGroup = inbox.group && (!q || 'everyone at the company'.includes(q));
  const totalUnread = (inbox.group?.unread || 0) + inbox.direct.reduce((a, t) => a + t.unread, 0);
  const title = chat?.kind === 'group' ? 'Everyone at the company' : (chat?.person?.name || inbox.direct.find(t => t.person.user_id === chat?.userId)?.person.name || '');
  const subtitle = chat?.kind === 'group' ? 'Company group · everyone can read and reply' : (chat?.person?.label || '');

  return (
    <div className={`msg ${chat || picking ? 'has-chat' : ''} ${compact ? 'compact' : ''}`}>
      {/* ── left: conversations ── */}
      <aside className="msg-side">
        <div className="msg-side-head">
          <h1>Messages{totalUnread > 0 && <span className="msg-count">{totalUnread}</span>}</h1>
          <button type="button" className="msg-new" onClick={() => { setPicking(true); setPeopleSearch(''); }} title="New message">
            <PenSquare size={16} /> <span>New</span>
          </button>
        </div>
        <div className="msg-search">
          <Search size={15} />
          <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search chats" aria-label="Search chats" />
        </div>
        <div className="msg-list" role="list">
          {showGroup && (
            <button type="button" role="listitem" className={`msg-row ${chat?.kind === 'group' ? 'on' : ''}`} onClick={() => select({ kind: 'group' })}>
              <Avatar group />
              <span className="msg-row-main">
                <span className="msg-row-top"><strong>Everyone at the company</strong><time>{timeLabel(inbox.group.last_message_at)}</time></span>
                <span className="msg-row-bottom"><span className="msg-preview">{inbox.group.last_message || 'Say hello to the whole team'}</span>{inbox.group.unread > 0 && <span className="msg-badge">{inbox.group.unread}</span>}</span>
              </span>
            </button>
          )}
          {directRows.map(t => (
            <button type="button" role="listitem" key={t.thread_id} className={`msg-row ${chat?.kind === 'direct' && chat.userId === t.person.user_id ? 'on' : ''} ${t.unread ? 'unread' : ''}`}
              onClick={() => select({ kind: 'direct', userId: t.person.user_id })}>
              <Avatar name={t.person.name} src={t.person.avatar} />
              <span className="msg-row-main">
                <span className="msg-row-top"><strong>{t.person.name}</strong><time>{timeLabel(t.last_message_at)}</time></span>
                <span className="msg-row-bottom"><span className="msg-preview">{t.last_from_me ? 'You: ' : ''}{t.last_message}</span>{t.unread > 0 && <span className="msg-badge">{t.unread}</span>}</span>
              </span>
            </button>
          ))}
          {!loadingList && !directRows.length && (
            <div className="msg-empty-list">
              {q ? 'No chats match your search.' : <>No direct chats yet.<br /><button type="button" className="msg-link" onClick={() => setPicking(true)}>Start a conversation</button></>}
            </div>
          )}
        </div>
      </aside>

      {/* ── right: open chat / people picker / empty state ── */}
      <section className="msg-main">
        {picking ? (
          <div className="msg-picker">
            <div className="msg-chat-head">
              <button type="button" className="msg-back" onClick={() => setPicking(false)} aria-label="Back"><ArrowLeft size={18} /></button>
              <div className="msg-chat-title"><strong>New message</strong><span>Choose a colleague</span></div>
              <button type="button" className="msg-back desktop" onClick={() => setPicking(false)} aria-label="Close"><X size={18} /></button>
            </div>
            <div className="msg-search in-picker">
              <Search size={15} />
              <input autoFocus value={peopleSearch} onChange={e => setPeopleSearch(e.target.value)} placeholder="Search by name, ID, team or role" aria-label="Search people" />
            </div>
            <div className="msg-list">
              {people.map(p => (
                <button type="button" key={p.user_id} className="msg-row" onClick={() => select({ kind: 'direct', userId: p.user_id })}>
                  <Avatar name={p.name} src={p.avatar} />
                  <span className="msg-row-main">
                    <span className="msg-row-top"><strong>{p.name}</strong>{p.employee_code && <time>{p.employee_code}</time>}</span>
                    <span className="msg-row-bottom"><span className="msg-preview">{p.label}</span></span>
                  </span>
                </button>
              ))}
              {!people.length && <div className="msg-empty-list">No one found.</div>}
            </div>
          </div>
        ) : chat ? (
          <>
            <div className="msg-chat-head">
              <button type="button" className="msg-back" onClick={() => select(null)} aria-label="Back to chats"><ArrowLeft size={18} /></button>
              <Avatar group={chat.kind === 'group'} name={title} src={chat.person?.avatar} size={36} />
              <div className="msg-chat-title"><strong>{title || '…'}</strong><span>{subtitle}</span></div>
            </div>
            <div className="msg-thread" aria-live="polite">
              {loadingChat && <div className="msg-note">Loading…</div>}
              {!loadingChat && !messages.length && (
                <div className="msg-note">{chat.kind === 'group' ? 'No messages yet. Start the conversation.' : `Say hello to ${title.split(' ')[0] || 'your colleague'}.`}</div>
              )}
              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const newDay = !prev || !sameDay(prev.created_at, m.created_at);
                const showName = chat.kind === 'group' && !m.from_me && (newDay || prev.user_id !== m.user_id);
                return (
                  <React.Fragment key={m.id}>
                    {newDay && <div className="msg-day"><span>{dayLabel(m.created_at)}</span></div>}
                    <div className={`msg-bubble-row ${m.from_me ? 'me' : ''}`}>
                      <div className="msg-bubble">
                        {showName && <div className="msg-sender">{m.sender_name}</div>}
                        <div className="msg-text">{m.body}</div>
                        <div className="msg-meta">{new Date(m.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}{m.from_me && chat.kind === 'direct' ? (m.read_at ? ' · Seen' : '') : ''}</div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={bottomRef} />
            </div>
            {error && <div className="msg-error">{error}</div>}
            <form className="msg-compose" onSubmit={send}>
              <textarea rows={1} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={onKey} maxLength={4000}
                placeholder={chat.kind === 'group' ? 'Message everyone' : `Message ${title.split(' ')[0] || ''}`} aria-label="Type a message" />
              <button type="submit" disabled={!draft.trim() || sending} aria-label="Send"><Send size={18} /></button>
            </form>
          </>
        ) : (
          <div className="msg-placeholder">
            <MessageSquare size={36} />
            <strong>Your messages</strong>
            <span>Chat one-to-one with anyone in the company, or talk to everyone in the company group.</span>
            <button type="button" className="msg-new solid" onClick={() => setPicking(true)}><PenSquare size={16} /> New message</button>
          </div>
        )}
      </section>
    </div>
  );
}
