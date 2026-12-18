import mongoose from 'mongoose';
import AuditLog from './audit_log.model.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const ACCOUNT_TYPES = ['superadmin', 'organization', 'employee'];
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A YYYY-MM-DD day in India as [start, end) Dates, or null. */
function istDay(text, endOfDay = false) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(text || ''))) return null;
    const d = new Date(`${text}T00:00:00+05:30`);
    if (Number.isNaN(d.getTime())) return null;
    return endOfDay ? new Date(d.getTime() + 24 * 60 * 60 * 1000) : d;
}

/**
 * One page of the audit log, newest first.
 * Filters: q (person, email, action, route or the name of the record acted on), userType, area, outcome ('ok' | 'failed'),
 * from / to (YYYY-MM-DD, India time, inclusive), userId.
 */
export async function listAuditLog({ page = 1, limit = DEFAULT_LIMIT, q = '', userType = '', area = '', outcome = '', from = '', to = '', userId = '' } = {}) {
    const pageNo = Math.max(1, parseInt(page, 10) || 1);
    const perPage = Math.min(MAX_LIMIT, Math.max(1, parseInt(limit, 10) || DEFAULT_LIMIT));
    const filter = {};
    if (ACCOUNT_TYPES.includes(userType)) filter.userType = userType;
    if (area) filter.area = String(area).slice(0, 60);
    if (outcome === 'ok') filter.ok = true;
    if (outcome === 'failed') filter.ok = false;
    if (userId && mongoose.isValidObjectId(String(userId))) filter.userId = new mongoose.Types.ObjectId(String(userId));
    const start = istDay(from);
    const end = istDay(to, true);
    if (start || end) filter.at = { ...(start ? { $gte: start } : {}), ...(end ? { $lt: end } : {}) };
    const search = String(q || '').trim().slice(0, 100);
    if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        filter.$or = [{ userName: rx }, { userEmail: rx }, { action: rx }, { path: rx }, { recordId: rx }, { 'target.name': rx }];
    }
    const [rows, total] = await Promise.all([
        AuditLog.find(filter).sort({ at: -1, _id: -1 }).skip((pageNo - 1) * perPage).limit(perPage).lean(),
        AuditLog.countDocuments(filter),
    ]);
    return { rows, total, page: pageNo, limit: perPage };
}

/** The areas that appear in the log, for the filter dropdown. */
export const listAuditAreas = () => AuditLog.distinct('area', { area: { $ne: null } });

/** The latest entries (dashboard). */
export const recentAuditLog = (limit = 8) => AuditLog.find({}).sort({ at: -1, _id: -1 }).limit(limit).lean();
