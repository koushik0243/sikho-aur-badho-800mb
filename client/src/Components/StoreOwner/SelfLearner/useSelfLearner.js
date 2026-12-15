'use client';

import { useEffect, useSyncExternalStore } from 'react';
import apiServiceHandler from '../../../service/apiService';

// The store owner's own learner profile ("Learn myself", server/users/self_learner.js),
// shared by the Dashboard, User Management and the top-right menu: loaded once per owner,
// updated everywhere when it is added.
//   learner: undefined while loading, null when not added yet, else { _id, name, status }

const LOADING = Object.freeze({ ownerId: null, learner: undefined, error: '' });
let state = LOADING;
let inFlight = null;
const listeners = new Set();

function publish(next) {
  state = next;
  listeners.forEach(fn => fn());
}
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => state;
const serverSnapshot = () => LOADING;

/** Loads the owner's linked learner (once, unless `force`). */
export function loadSelfLearner(ownerId, { force = false } = {}) {
  if (!ownerId) return Promise.resolve();
  if (!force && state.ownerId === ownerId && state.learner !== undefined) return Promise.resolve();
  if (!force && inFlight?.ownerId === ownerId) return inFlight.promise;
  const promise = apiServiceHandler('GET', `user/self-learner?t=${Date.now()}`)
    .then(res => publish({ ownerId, learner: res?.data?.learner ?? null, error: '' }))
    .catch(err => publish({ ownerId, learner: null, error: err?.message || 'Could not load your learner profile.' }))
    .finally(() => { if (inFlight?.promise === promise) inFlight = null; });
  inFlight = { ownerId, promise };
  return promise;
}

/**
 * Adds (or reactivates) the owner's learner profile.
 * @returns {Promise<{ _id: string, name: string, status: string }>}
 */
export async function addSelfLearner(ownerId, name) {
  const res = await apiServiceHandler('POST', 'user/self-learner', { name });
  const learner = res?.data?.learner ?? null;
  publish({ ownerId, learner, error: '' });
  return learner;
}

/** @returns {{ learner: undefined | null | { _id: string, name: string, status: string }, error: string }} */
export default function useSelfLearner(ownerId) {
  const current = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => { loadSelfLearner(ownerId); }, [ownerId]);
  return current.ownerId === ownerId && ownerId ? current : LOADING;
}

/** True when a learner row is this owner's own learner profile. */
export const isOwnSelfLearner = (row, ownerId) => Boolean(row?.selfOf && ownerId && String(row.selfOf) === String(ownerId));
