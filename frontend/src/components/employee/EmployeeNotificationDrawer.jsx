import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, X, ChevronRight, Volume2, VolumeX, Sparkles, Inbox } from 'lucide-react';
import { formatTimeAgo, getNotificationMeta } from './notificationMeta';
import NotificationMessage from './NotificationMessage';

export default function EmployeeNotificationDrawer({
  isOpen,
  onClose,
  notifications = [],
  unreadCount = 0,
  onMarkRead,
  onMarkAllRead,
  soundActive,
  onToggleSound,
  onTestChime
}) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all'); // 'all' | 'unread'
  const [openId, setOpenId] = useState(null); // notification being read

  useEffect(() => { if (!isOpen) setOpenId(null); }, [isOpen]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filteredNotifications = notifications.filter(n => {
    if (filter === 'unread') return !n.is_read;
    return true;
  });

  // Opens the notification as a message (like an inbox) and marks it read.
  const handleNotificationClick = (item) => {
    if (!item.is_read && onMarkRead) onMarkRead(item.id);
    setOpenId(item.id);
  };

  const openItem = openId ? notifications.find(n => n.id === openId) : null;

  const openInbox = () => {
    onClose();
    navigate('/app/employee/inbox');
  };

  return (
    <>
      {/* Backdrop */}
      <div 
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(3px)',
          WebkitBackdropFilter: 'blur(3px)',
          zIndex: 99998,
          animation: 'fadeIn 0.2s ease forwards'
        }}
        aria-hidden="true"
      />

      {/* Drawer Container (Desktop: Flyout Card / Mobile: Bottom-Sheet Drawer) */}
      <div 
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          maxWidth: '430px',
          backgroundColor: '#ffffff',
          boxShadow: '-8px 0 32px rgba(15, 23, 42, 0.18)',
          zIndex: 99999,
          display: 'flex',
          flexDirection: 'column',
          animation: 'slideInRight 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          borderLeft: '1px solid #e2e8f0'
        }}
      >
        {/* Header */}
        <div style={{
          padding: '16px 20px',
          borderBottom: '1px solid #f1f5f9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: '#eff6ff',
              color: '#2563eb',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Bell size={18} strokeWidth={2.5} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ margin: 0, fontSize: '17px', fontWeight: '700', color: '#0f172a' }}>
                  Notifications
                </h2>
                {unreadCount > 0 && (
                  <span style={{
                    backgroundColor: '#ef4444',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: '700',
                    padding: '2px 7px',
                    borderRadius: '12px'
                  }}>
                    {unreadCount} new
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                Messages from HR, leave updates and posts
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {/* Sound Toggle Button */}
            <button
              type="button"
              onClick={onToggleSound}
              title={soundActive ? "Notification Sound: Active (Click to mute)" : "Notification Sound: Muted (Click to enable)"}
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: soundActive ? '#eff6ff' : '#f8fafc',
                color: soundActive ? '#2563eb' : '#94a3b8',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease'
              }}
            >
              {soundActive ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                color: '#64748b',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease'
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {openItem ? (
          <div style={{ flex: 1, minHeight: 0 }}>
            <NotificationMessage item={openItem} compact onBack={() => setOpenId(null)} onNavigate={onClose} />
          </div>
        ) : (
        <>
        {/* Toolbar: Filter Tabs & Mark All Read */}
        <div style={{
          padding: '10px 18px',
          borderBottom: '1px solid #f1f5f9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: '#ffffff'
        }}>
          {/* Tabs */}
          <div style={{ display: 'flex', gap: '6px', background: '#f1f5f9', padding: '3px', borderRadius: '8px' }}>
            <button
              type="button"
              onClick={() => setFilter('all')}
              style={{
                border: 'none',
                background: filter === 'all' ? '#ffffff' : 'transparent',
                color: filter === 'all' ? '#0f172a' : '#64748b',
                fontWeight: filter === 'all' ? '700' : '500',
                fontSize: '12px',
                padding: '5px 12px',
                borderRadius: '6px',
                cursor: 'pointer',
                boxShadow: filter === 'all' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              style={{
                border: 'none',
                background: filter === 'unread' ? '#ffffff' : 'transparent',
                color: filter === 'unread' ? '#2563eb' : '#64748b',
                fontWeight: filter === 'unread' ? '700' : '500',
                fontSize: '12px',
                padding: '5px 12px',
                borderRadius: '6px',
                cursor: 'pointer',
                boxShadow: filter === 'unread' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {/* Mark All Read */}
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              style={{
                border: 'none',
                background: 'none',
                color: '#2563eb',
                fontSize: '12px',
                fontWeight: '600',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 6px'
              }}
            >
              <CheckCheck size={14} />
              Mark all read
            </button>
          )}
        </div>

        {/* Notification Items List */}
        <div style={{
          flex: 1,
          overflowY: 'auto',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px'
        }}>
          {filteredNotifications.length === 0 ? (
            <div style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '60px 20px',
              textAlign: 'center'
            }}>
              <div style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                backgroundColor: '#f1f5f9',
                color: '#94a3b8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '16px'
              }}>
                <Sparkles size={28} />
              </div>
              <h3 style={{ margin: '0 0 6px 0', fontSize: '15px', fontWeight: '700', color: '#1e293b' }}>
                {filter === 'unread' ? 'No unread notifications' : 'All caught up!'}
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: '#64748b', maxWidth: '240px' }}>
                When your admin updates your probation, approves leaves, or shares social posts, you will be notified instantly here.
              </p>
            </div>
          ) : (
            filteredNotifications.map((item) => {
              const meta = getNotificationMeta(item);
              const IconComponent = meta.icon;

              return (
                <div
                  key={item.id}
                  onClick={() => handleNotificationClick(item)}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: item.is_read ? '#ffffff' : '#f8fafc',
                    border: '1px solid',
                    borderColor: item.is_read ? '#e2e8f0' : '#bfdbfe',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    position: 'relative'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#f1f5f9';
                    e.currentTarget.style.borderColor = '#93c5fd';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = item.is_read ? '#ffffff' : '#f8fafc';
                    e.currentTarget.style.borderColor = item.is_read ? '#e2e8f0' : '#bfdbfe';
                  }}
                  title="Open message"
                >
                  {/* Category Icon */}
                  <div style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    backgroundColor: meta.bgColor,
                    color: meta.textColor,
                    border: `1px solid ${meta.borderColor}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <IconComponent size={18} strokeWidth={2.2} />
                  </div>

                  {/* Text Content */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '3px' }}>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: '700',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        color: meta.textColor
                      }}>
                        {meta.tag}
                      </span>
                      <span style={{ fontSize: '11px', color: '#94a3b8', whiteSpace: 'nowrap' }}>
                        {formatTimeAgo(item.created_at)}
                      </span>
                    </div>

                    <div style={{
                      fontSize: '13px',
                      fontWeight: item.is_read ? '600' : '700',
                      color: '#0f172a',
                      marginBottom: '2px',
                      lineHeight: '1.3'
                    }}>
                      {item.title}
                    </div>

                    <div style={{
                      fontSize: '12px',
                      color: item.is_read ? '#64748b' : '#334155',
                      lineHeight: '1.35',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical'
                    }}>
                      {item.message}
                    </div>
                  </div>

                  {/* Unread indicator or chevron */}
                  <div style={{ display: 'flex', alignItems: 'center', alignSelf: 'center', flexShrink: 0, paddingLeft: '4px' }}>
                    {!item.is_read ? (
                      <span style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        backgroundColor: '#2563eb',
                        boxShadow: '0 0 0 3px rgba(37,99,235,0.2)'
                      }} />
                    ) : (
                      <ChevronRight size={16} color="#cbd5e1" />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        </>
        )}

        {/* Footer info */}
        <div style={{
          padding: '12px 18px',
          borderTop: '1px solid #f1f5f9',
          backgroundColor: '#f8fafc',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '11px',
          color: '#64748b'
        }}>
          <span>Sound: {soundActive ? 'on' : 'off'}</span>
          <button type="button" onClick={openInbox}
            style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontWeight: 600, color: '#2563eb',
              fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <Inbox size={14} /> Open inbox
          </button>
        </div>
      </div>
    </>
  );
}
