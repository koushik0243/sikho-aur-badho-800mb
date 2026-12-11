'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import useNotifications from '../../hooks/useNotifications';
import n from './NotificationBell.module.css';

// Top-bar bell shared by the super admin, store owner and learner shells. The shell passes
// its own classes for the wrapper, the bell button and the dropdown box (position, mobile
// pinning), so each keeps its look; the list inside is styled here.

const MAX_BADGE = 99;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DATE_ONLY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** "Just now", "5m ago", "3h ago", "2d ago", then the date. */
function timeAgo(value, now) {
  const at = new Date(value).getTime();
  if (!Number.isFinite(at)) return '';
  const diff = Math.max(0, now - at);
  if (diff < MINUTE) return 'Just now';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  return DATE_ONLY.format(new Date(at));
}

// Only paths inside this app are followed (never another site or a javascript: URL).
const isAppPath = link => typeof link === 'string' && link.startsWith('/') && !link.startsWith('//');

/**
 * @param {{ enabled?: boolean, icon: React.ReactNode, wrapperClassName?: string,
 *   buttonClassName?: string, dropdownClassName?: string }} props
 */
export default function NotificationBell({ enabled = true, icon, wrapperClassName = '', buttonClassName = '', dropdownClassName = '' }) {
  const router = useRouter();
  const { items, unreadCount, loading, error, markRead, markAllRead, clearAll } = useNotifications({ enabled });
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(0); // set when the list opens, for "5m ago"
  const wrapperRef = useRef(null);
  const buttonRef = useRef(null);

  // Click outside or Escape closes the list (Escape returns focus to the bell).
  useEffect(() => {
    if (!open) return undefined;
    function onMouseDown(e) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false);
    }
    function onKeyDown(e) {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function toggle() {
    setNow(Date.now());
    setOpen(o => !o);
  }

  function openItem(item) {
    markRead(item._id);
    if (!isAppPath(item.link)) return;
    setOpen(false);
    router.push(item.link);
  }

  function handleClear() {
    if (window.confirm('Remove all your notifications? This can’t be undone.')) clearAll();
  }

  const badge = unreadCount > MAX_BADGE ? `${MAX_BADGE}+` : String(unreadCount);
  const label = unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications';
  const subtitle = unreadCount ? `${unreadCount} unread` : 'You\'re all caught up';

  return (
    <div className={wrapperClassName} ref={wrapperRef}>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        title="Notifications"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={toggle}
      >
        {icon}
        {unreadCount > 0 && <span className={n.badge} aria-hidden="true">{badge}</span>}
      </button>

      {open && (
        <div className={`${dropdownClassName} ${n.panel}`} role="region" aria-label="Notifications">
          <div className={n.header}>
            <div>
              <div className={n.title}>Notifications</div>
              <div className={n.subtitle}>{subtitle}</div>
            </div>
            {items.length > 0 && (
              <div className={n.actions}>
                {unreadCount > 0 && (
                  <button type="button" className={n.action} onClick={markAllRead}>Mark all read</button>
                )}
                <button type="button" className={`${n.action} ${n.actionMuted}`} onClick={handleClear}>Clear</button>
              </div>
            )}
          </div>

          <ul className={n.list}>
            {items.length === 0 ? (
              <li className={n.empty}>
                {loading ? 'Loading…' : (error || 'You\'re all caught up')}
              </li>
            ) : items.map(item => (
              <li key={item._id}>
                <button
                  type="button"
                  className={`${n.item} ${item.read ? '' : n.itemUnread}`}
                  onClick={() => openItem(item)}
                  aria-label={`${item.read ? '' : 'Unread: '}${item.title}`}
                >
                  <span className={n.itemIcon} aria-hidden="true">{icon}</span>
                  <span className={n.itemBody}>
                    <span className={n.itemTitle}>{item.title}</span>
                    {item.message && <span className={n.itemMessage}>{item.message}</span>}
                    <span className={n.itemTime}>{timeAgo(item.createdAt, now)}</span>
                  </span>
                  {!item.read && <span className={n.dot} aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
