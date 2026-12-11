'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import apiServiceHandler from '../service/apiService';
import { API_URL } from '../lib/constant';
import { getStoredToken, isTokenExpired, forceLogout } from '../utils/authSession';

// The signed-in account's notification feed (bell in the super admin, store owner and
// learner shells). Server: server/notifications (GET mine, POST mark-read/:id,
// POST mark-all-read, DELETE clear).

const POLL_MS = 60 * 1000;
const PAGE_SIZE = 20;

/**
 * GET straight through axios, not apiServiceHandler: its 60 s GET cache would hide new
 * notifications, and a background poll must not hold up the full-page loader.
 * Returns null (nothing to show yet) when there is no usable login; page requests end
 * such a session themselves. A 401 signs out like every other request does.
 */
async function fetchFeed() {
  const token = getStoredToken();
  if (!token || isTokenExpired(token)) return null;
  try {
    const res = await axios.get(`${API_URL}/notification/mine`, {
      params: { page: 1, limit: PAGE_SIZE },
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.data?.data || null;
  } catch (err) {
    if (err?.response?.status === 401) forceLogout('invalid');
    throw err;
  }
}

const toCount = n => Math.max(0, Number(n) || 0);

/**
 * @param {{ enabled?: boolean }} [options]  false until the shell knows the account is signed in
 * @returns {{ items: object[], unreadCount: number, loading: boolean, error: string,
 *   markRead: (id: string) => Promise<void>, markAllRead: () => Promise<void>,
 *   clearAll: () => Promise<void>, refresh: () => Promise<void> }}
 */
export default function useNotifications({ enabled = true } = {}) {
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Only the newest request may write the feed, so a slow poll can't undo a newer change.
  const requestSeq = useRef(0);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const feed = await fetchFeed();
      if (!alive.current || seq !== requestSeq.current || !feed) return;
      setItems(Array.isArray(feed.items) ? feed.items : []);
      setUnreadCount(toCount(feed.unreadCount));
      setError('');
    } catch {
      // The bell never breaks the page: keep what is shown and try again on the next poll.
      if (alive.current && seq === requestSeq.current) setError('Notifications could not be loaded.');
    } finally {
      if (alive.current && seq === requestSeq.current) setLoading(false);
    }
  }, []);

  // Load now, then every minute while the tab is visible; catch up when it becomes visible.
  useEffect(() => {
    alive.current = true;
    if (!enabled) return undefined;
    const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
    const tick = () => { if (visible()) refresh(); };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      alive.current = false;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [enabled, refresh]);

  const markRead = useCallback(async (id) => {
    const target = items.find(n => n._id === id);
    if (!target || target.read) return;
    requestSeq.current++; // a poll already on its way would show it unread again
    setItems(list => list.map(n => (n._id === id ? { ...n, read: true, readAt: new Date().toISOString() } : n)));
    setUnreadCount(c => Math.max(0, c - 1));
    try {
      const res = await apiServiceHandler('POST', `notification/mark-read/${encodeURIComponent(id)}`, {});
      if (alive.current && res?.unreadCount !== undefined) setUnreadCount(toCount(res.unreadCount));
    } catch {
      refresh(); // show what the server has
    }
  }, [items, refresh]);

  const markAllRead = useCallback(async () => {
    requestSeq.current++;
    const readAt = new Date().toISOString();
    setItems(list => list.map(n => (n.read ? n : { ...n, read: true, readAt })));
    setUnreadCount(0);
    try {
      await apiServiceHandler('POST', 'notification/mark-all-read', {});
    } catch {
      refresh();
    }
  }, [refresh]);

  const clearAll = useCallback(async () => {
    requestSeq.current++;
    setItems([]);
    setUnreadCount(0);
    try {
      await apiServiceHandler('DELETE', 'notification/clear');
    } catch {
      refresh(); // nothing was removed: bring them back
    }
  }, [refresh]);

  return { items, unreadCount, loading, error, markRead, markAllRead, clearAll, refresh };
}
