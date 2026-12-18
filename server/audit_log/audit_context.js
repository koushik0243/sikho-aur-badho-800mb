import { AsyncLocalStorage } from 'node:async_hooks';

// The audit entry being built for the current request (audit_log.middleware.js). Code run
// for that request — the Mongoose hooks in audit_changes.js, or a controller naming what it
// acted on — adds to it; nothing else can see it.

const store = new AsyncLocalStorage();

/** A fresh entry: the records changed so far, the target, and how many writes were looked at. */
export const newAuditContext = () => ({ records: [], target: null, ops: 0, closed: false });

/** Runs `fn` (the rest of the request) with `ctx` as its audit entry. */
export const runWithAudit = (ctx, fn) => store.run(ctx, fn);

/** The current request's audit entry, or null (not an audited request, or already written). */
export function currentAudit() {
  const ctx = store.getStore();
  return ctx && !ctx.closed ? ctx : null;
}

/**
 * Names what this request acted on, when the database writes don't show it (e.g. "Log in
 * as" starts a sign-in for someone: nothing about that person is changed).
 * @param {{ model?: string, id?: any, name?: string }} target
 */
export function setAuditTarget({ model = null, id = null, name = null } = {}) {
  const ctx = currentAudit();
  if (ctx) ctx.target = { model, id: id == null ? null : String(id), name: name == null ? null : String(name).slice(0, 160) };
}
