'use client';

import { useEffect, useState } from 'react';
import apiServiceHandler from '../../service/apiService';

/** Fired (on window) after the Store Profile is saved, so the top bar shows a renamed store at once. */
export const STORE_NAME_CHANGED = 'store-name-changed';

const unwrap = (res) => res?.data ?? res;

/**
 * The signed-in store owner's store (organization) name, for the top bar. '' until it is
 * loaded, or when it can't be (the caller then falls back to the user's name).
 * @param {{ _id?: string, id?: string, orgId?: string | { _id: string } } | null} user
 * @returns {string}
 */
export default function useStoreName(user) {
  const uid = String(user?._id || user?.id || '');
  const sessionOrgId = user?.orgId ? String(user.orgId?._id ?? user.orgId) : '';
  const [name, setName] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const refresh = () => setVersion(v => v + 1);
    window.addEventListener(STORE_NAME_CHANGED, refresh);
    return () => window.removeEventListener(STORE_NAME_CHANGED, refresh);
  }, []);

  useEffect(() => {
    if (!uid) return undefined;
    let cancelled = false;
    (async () => {
      let orgId = sessionOrgId;
      if (!orgId) {
        const rec = unwrap(await apiServiceHandler('GET', `user/admin/edit/${uid}`).catch(() => null));
        orgId = rec?.orgId ? String(rec.orgId?._id ?? rec.orgId) : '';
      }
      // Timestamp defeats apiServiceHandler's GET cache, so a rename shows after saving.
      const org = orgId ? unwrap(await apiServiceHandler('GET', `organization/${orgId}?t=${Date.now()}`).catch(() => null)) : null;
      if (!cancelled) setName(String(org?.org_name || '').trim());
    })();
    return () => { cancelled = true; };
  }, [uid, sessionOrgId, version]);

  return uid ? name : '';
}
