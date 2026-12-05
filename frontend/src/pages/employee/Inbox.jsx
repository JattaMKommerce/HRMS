import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCheck, Search, Inbox as InboxIcon } from 'lucide-react';
import { EmployeeContext } from '../../context/EmployeeContext';
import { employeePortalApi } from '../../services/employeePortalApi';
import { formatTimeAgo, getNotificationMeta } from '../../components/employee/notificationMeta';
import NotificationMessage from '../../components/employee/NotificationMessage';

const useWide = () => {
  const [wide, setWide] = useState(() => window.innerWidth >= 900);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= 900);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return wide;
};

/** Every notification the employee has received, read like messages in an inbox. */
export default function Inbox() {
  const ctx = useContext(EmployeeContext);
  const wide = useWide();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const openId = Number(params.get('id')) || null;

  // Full history (the bell keeps only the latest 50); refreshed whenever a new notification arrives.
  const latestId = ctx?.notifications?.[0]?.id;
  useEffect(() => {
    let alive = true;
    employeePortalApi.getMyNotifications({ limit: 200 })
      .then(res => { if (alive) setItems(res.data?.data || []); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [latestId]);

  const unread = items.filter(n => !n.is_read).length;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(n => (filter === 'unread' ? !n.is_read : true)
      && (!q || `${n.title} ${n.message}`.toLowerCase().includes(q)));
  }, [items, filter, query]);
  const openItem = openId ? items.find(n => n.id === openId) : null;

  const open = (item) => {
    if (!item.is_read) {
      setItems(prev => prev.map(n => (n.id === item.id ? { ...n, is_read: 1 } : n)));
      ctx?.markRead?.(item.id);
    }
    setParams({ id: String(item.id) });
  };
  const back = () => setParams({});
  const markAll = () => {
    setItems(prev => prev.map(n => ({ ...n, is_read: 1 })));
    ctx?.markAllRead?.();
  };

  // Opening a link to one message marks it read too.
  useEffect(() => {
    if (openItem && !openItem.is_read) open(openItem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openItem?.id]);

  const list = (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
      <div style={{ padding: '14px 16px 10px', borderBottom: '1px solid #f1f5f9', display: 'grid', gap: '10px' }}>
        <div style={{ position: 'relative' }}>
          <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search messages"
            style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px 9px 32px', border: '1px solid #e2e8f0',
              borderRadius: '8px', fontSize: '13px', outline: 'none', background: '#f8fafc' }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: '4px', background: '#f1f5f9', padding: '3px', borderRadius: '8px' }}>
            {[['all', `All (${items.length})`], ['unread', `Unread (${unread})`]].map(([key, label]) => (
              <button key={key} type="button" onClick={() => setFilter(key)}
                style={{ border: 'none', borderRadius: '6px', padding: '5px 12px', fontSize: '12px', cursor: 'pointer',
                  background: filter === key ? '#fff' : 'transparent', color: filter === key ? '#0f172a' : '#64748b',
                  fontWeight: filter === key ? 700 : 500, boxShadow: filter === key ? '0 1px 3px rgba(0,0,0,0.08)' : 'none' }}>
                {label}
              </button>
            ))}
          </div>
          {unread > 0 && (
            <button type="button" onClick={markAll}
              style={{ border: 'none', background: 'none', color: '#2563eb', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <CheckCheck size={14} /> Mark all read
            </button>
          )}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>Loading messages…</div>
        ) : shown.length === 0 ? (
          <div style={{ padding: '56px 24px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
            <InboxIcon size={30} color="#cbd5e1" style={{ marginBottom: '10px' }} />
            <div style={{ fontWeight: 700, color: '#1e293b', marginBottom: '4px' }}>
              {query ? 'No messages match your search' : filter === 'unread' ? 'No unread messages' : 'Your inbox is empty'}
            </div>
            Messages from HR about your leave, attendance, payslips and reviews will appear here.
          </div>
        ) : shown.map(n => {
          const meta = getNotificationMeta(n);
          const Icon = meta.icon;
          const active = n.id === openId;
          return (
            <button key={n.id} type="button" onClick={() => open(n)}
              style={{ width: '100%', textAlign: 'left', display: 'flex', gap: '12px', padding: '13px 16px', cursor: 'pointer',
                border: 'none', borderBottom: '1px solid #f1f5f9', borderLeft: `3px solid ${active ? '#2563eb' : 'transparent'}`,
                background: active ? '#eff6ff' : n.is_read ? '#fff' : '#f8fafc' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: meta.bgColor, color: meta.textColor,
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon size={17} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: n.is_read ? 600 : 800, color: '#0f172a', overflow: 'hidden',
                    textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.title}</span>
                  <span style={{ fontSize: '11px', color: '#94a3b8', whiteSpace: 'nowrap' }}>{formatTimeAgo(n.created_at)}</span>
                </div>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap' }}>{n.message}</div>
              </div>
              {!n.is_read && <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#2563eb', alignSelf: 'center', flexShrink: 0 }} />}
            </button>
          );
        })}
      </div>
    </div>
  );

  const card = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', overflow: 'hidden' };

  if (!wide) {
    return (
      <div style={{ padding: '12px', height: 'calc(100vh - 150px)', boxSizing: 'border-box' }}>
        <div style={{ ...card, height: '100%' }}>
          {openItem ? <NotificationMessage item={openItem} compact onBack={back} /> : list}
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '20px 16px' }}>
      <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', margin: '0 0 14px' }}>Inbox</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '380px 1fr', gap: '16px', height: 'calc(100vh - 170px)', minHeight: '420px' }}>
        <div style={card}>{list}</div>
        <div style={card}>
          {openItem ? <NotificationMessage item={openItem} /> : (
            <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '14px' }}>
              Select a message to read it
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
