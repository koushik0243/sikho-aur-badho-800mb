import mongoose from 'mongoose';
import { currentAudit } from './audit_context.js';

// What an audited request changed (QA S5 / A21): which records, their names, and each
// field's old → new value. A Mongoose plugin, registered for every model before any model
// is compiled (app.js imports this first). It only acts inside an audited request
// (audit_log.middleware.js), and only records writes that succeeded. Secrets (passwords,
// tokens, codes) are never stored: their change shows as "(changed)". Anything that goes
// wrong here is ignored — the audit log never breaks a request.

const SKIP_MODELS = new Set(['AuditLog', 'QuizStart']); // QuizStart: the quiz's drawn questions, bookkeeping only
// Bookkeeping that changes along with something else and says nothing on its own.
const IGNORED_FIELDS = new Set([
  '_id', '__v', 'createdAt', 'updatedAt', 'lastLoginAt', 'reportedAt',
  'passwordChangedAt', 'passwordChangeSid', 'resetPasswordExpires', 'otpExpires',
  'pendingEmailExpires', 'pendingEmailSentAt', 'pendingEmailAttempts',
]);
// Values never stored: the password itself, tokens, hashes, secrets, keys and codes.
const SECRET_FIELD = /^password$|token$|hash$|secret$|api_?key$|(^|_)key$|^otp$|^code$/i;
const NAME_FIELDS = ['name', 'title', 'org_name', 'display_name', 'courseTitle', 'coupon_name', 'invoice_no', 'order_no', 'subject', 'question', 'questionText', 'email'];
const LIST_OPS = new Set(['$push', '$addToSet', '$pull', '$pullAll', '$pop']);

const MAX_OPS = 15;           // writes looked at per request (bulk work: the first ones)
const MAX_DOCS = 3;           // records listed per write
const MAX_CHANGES = 20;       // fields listed per record
const VALUE_MAX = 80;
const HIDDEN = '(hidden)';
const CHANGED = '(changed)';

const topField = (path) => String(path).split('.')[0];
const getPath = (obj, path) => String(path).split('.').reduce((v, key) => (v == null ? undefined : v[key]), obj);

/** A value as the audit log shows it: short text, or null for "nothing". */
export function displayValue(value) {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof mongoose.Types.ObjectId) return String(value);
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  if (typeof value === 'object') {
    if (typeof value.toHexString === 'function') return value.toHexString();
    let text;
    try { text = JSON.stringify(value); } catch { text = String(value); }
    return text.length > VALUE_MAX ? `${text.slice(0, VALUE_MAX - 1)}…` : text;
  }
  const text = String(value);
  return text.length > VALUE_MAX ? `${text.slice(0, VALUE_MAX - 1)}…` : text;
}

/** The name a record is known by (its name, title, organization name, …), or null. */
export function nameOf(doc) {
  if (!doc) return null;
  for (const field of NAME_FIELDS) {
    const v = doc[field];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 160);
  }
  return null;
}

/**
 * The fields an update sets, from Mongoose's update object:
 * Map field → { to } | { inc } | { list: true }.
 */
export function plannedChanges(update) {
  const out = new Map();
  const add = (field, change) => {
    if (!IGNORED_FIELDS.has(topField(field))) out.set(field, field.includes('$') ? { list: true } : change);
  };
  for (const [key, value] of Object.entries(update || {})) {
    if (!key.startsWith('$')) add(key, { to: value });
    else if (key === '$set') Object.entries(value || {}).forEach(([f, v]) => add(f, { to: v }));
    else if (key === '$unset') Object.keys(value || {}).forEach(f => add(f, { to: null }));
    else if (key === '$inc') Object.entries(value || {}).forEach(([f, v]) => add(f, { inc: Number(v) || 0 }));
    else if (LIST_OPS.has(key)) Object.keys(value || {}).forEach(f => add(f, { list: true }));
  }
  return out;
}

/** Casts a value the way the schema would store it (so "2024-01-01" compares with a Date). */
function castFor(schema, field, value) {
  const type = schema?.path?.(field);
  if (!type || value == null || typeof type.cast !== 'function') return value;
  try { return type.cast(value); } catch { return value; }
}

/** [{ field, from, to }] for one record: only fields whose shown value really changes. */
export function fieldChanges(before, planned, schema) {
  const changes = [];
  for (const [field, change] of planned) {
    if (changes.length >= MAX_CHANGES) break;
    const old = getPath(before, field);
    if (SECRET_FIELD.test(field)) {
      changes.push({ field, from: old == null ? null : HIDDEN, to: CHANGED });
      continue;
    }
    if (change.list) { changes.push({ field, from: displayValue(old), to: 'list changed' }); continue; }
    const next = change.inc !== undefined ? (Number(old) || 0) + change.inc : castFor(schema, field, change.to);
    const from = displayValue(old);
    const to = displayValue(next);
    if (from !== to) changes.push({ field, from, to });
  }
  return changes;
}

/** Fields to read before an update: those it changes, and the ones naming the record. */
function projectionFor(fields) {
  const projection = {};
  for (const f of [...fields, ...NAME_FIELDS]) projection[topField(f)] = 1;
  return projection;
}

function startOp(model) {
  const ctx = currentAudit();
  if (!ctx || SKIP_MODELS.has(model?.modelName)) return null;
  if (ctx.ops >= MAX_OPS) { ctx.moreWrites = true; return null; }
  ctx.ops += 1;
  return ctx;
}

function addRecord(ctx, record) {
  if (!ctx || ctx.closed) return;
  if (record.op === 'updated' && !record.changes?.length) return;
  ctx.records.push(record);
}

// ── Query updates: findOneAndUpdate, updateOne, updateMany ────────────────────────────────
async function beforeUpdate() {
  try {
    const ctx = startOp(this.model);
    if (!ctx) return;
    const planned = plannedChanges(this.getUpdate());
    if (!planned.size) return;
    const fields = [...planned.keys()].filter(f => !f.includes('$'));
    const docs = await this.model.find(this.getFilter()).select(projectionFor(fields)).limit(MAX_DOCS).lean();
    this._auditPending = { ctx, planned, docs };
  } catch { /* never break the write */ }
}

function afterUpdate(result) {
  try {
    const pending = this._auditPending;
    if (!pending || result == null) return;
    if (typeof result === 'object' && 'matchedCount' in result && !result.matchedCount) return;
    const model = this.model.modelName;
    for (const doc of pending.docs) {
      addRecord(pending.ctx, {
        model, id: String(doc._id), name: nameOf(doc), op: 'updated',
        changes: fieldChanges(doc, pending.planned, this.model.schema),
      });
    }
    const modified = Number(result?.modifiedCount);
    const last = pending.ctx.records.at(-1);
    if (last && modified > pending.docs.length) last.more = modified - pending.docs.length;
  } catch { /* ignore */ }
}

// ── Query deletes: findOneAndDelete, deleteOne, deleteMany ────────────────────────────────
async function beforeDelete() {
  try {
    const ctx = startOp(this.model);
    if (!ctx) return;
    const docs = await this.model.find(this.getFilter()).select(projectionFor([])).limit(MAX_DOCS).lean();
    this._auditPending = { ctx, docs };
  } catch { /* ignore */ }
}

function afterDelete(result) {
  try {
    const pending = this._auditPending;
    if (!pending || result == null) return;
    if (typeof result === 'object' && 'deletedCount' in result && !result.deletedCount) return;
    for (const doc of pending.docs) {
      addRecord(pending.ctx, { model: this.model.modelName, id: String(doc._id), name: nameOf(doc), op: 'deleted' });
    }
  } catch { /* ignore */ }
}

// ── Documents: save (create or change), insertMany ────────────────────────────────────────
async function beforeSave() {
  try {
    const ctx = startOp(this.constructor);
    if (!ctx) return;
    if (this.isNew) { this.$locals.auditPending = { ctx, created: true }; return; }
    const paths = this.directModifiedPaths().filter(p => !IGNORED_FIELDS.has(topField(p)));
    if (!paths.length) return;
    const before = await this.constructor.collection.findOne({ _id: this._id }, { projection: projectionFor(paths) });
    const planned = new Map(paths.map(p => [p, { to: this.get(p) }]));
    this.$locals.auditPending = { ctx, before: before || {}, planned };
  } catch { /* ignore */ }
}

function afterSave(doc) {
  try {
    const pending = doc.$locals?.auditPending;
    if (!pending) return;
    delete doc.$locals.auditPending;
    const base = { model: doc.constructor.modelName, id: String(doc._id), name: nameOf(doc) };
    if (pending.created) addRecord(pending.ctx, { ...base, op: 'created' });
    else addRecord(pending.ctx, { ...base, op: 'updated', changes: fieldChanges(pending.before, pending.planned, doc.schema) });
  } catch { /* ignore */ }
}

function afterInsertMany(docs) {
  try {
    const ctx = startOp(this);
    if (!ctx) return;
    const list = Array.isArray(docs) ? docs : [];
    list.slice(0, MAX_DOCS).forEach(d => addRecord(ctx, { model: this.modelName, id: String(d._id), name: nameOf(d), op: 'created' }));
    const last = ctx.records.at(-1);
    if (last && list.length > MAX_DOCS) last.more = list.length - MAX_DOCS;
  } catch { /* ignore */ }
}

/** The plugin: add to every schema with mongoose.plugin(auditChanges). */
export function auditChanges(schema) {
  schema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], beforeUpdate);
  schema.post(['findOneAndUpdate', 'updateOne', 'updateMany'], afterUpdate);
  schema.pre(['findOneAndDelete', 'deleteOne', 'deleteMany'], beforeDelete);
  schema.post(['findOneAndDelete', 'deleteOne', 'deleteMany'], afterDelete);
  schema.pre('save', beforeSave);
  schema.post('save', afterSave);
  schema.post('insertMany', afterInsertMany);
}

// Every model compiled from now on records its changes.
mongoose.plugin(auditChanges);
