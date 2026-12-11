import mongoose from 'mongoose';
import Notification from './notification.model.js';
import User from '../users/user.model.js';
import Organization from '../organizations/organization.model.js';
import { sendEmail } from '../_helpers/sendEmail.js';

const { ObjectId } = mongoose.Types;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;

function httpError(statusCode, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

const toObjectIds = (values) => {
    const seen = new Set();
    const out = [];
    for (const v of values) {
        const id = String(v?._id ?? v ?? '');
        if (!ObjectId.isValid(id) || seen.has(id)) continue;
        seen.add(id);
        out.push(new ObjectId(id));
    }
    return out;
};

// In production mongoose doesn't build indexes on start (db.js autoIndex), and the dedupe
// key relies on the unique one: build them once per process (idempotent).
let indexesReady = null;
export function ensureNotificationIndexes() {
    if (!indexesReady) {
        indexesReady = Notification.createIndexes().catch((err) => {
            indexesReady = null; // try again next time
            console.error('[notify] could not create notification indexes:', err.message);
        });
    }
    return indexesReady;
}

const isDuplicateOnly = (err) => {
    if (err?.code === 11000) return true;
    const writeErrors = err?.writeErrors || err?.result?.writeErrors || [];
    return writeErrors.length > 0 && writeErrors.every(e => (e?.code ?? e?.err?.code) === 11000);
};

/** Sends an email; a failure is logged and never thrown. */
export async function sendNotificationEmail({ to, subject, html } = {}) {
    const recipients = (Array.isArray(to) ? to : [to]).map(t => String(t || '').trim()).filter(Boolean);
    if (!recipients.length || !subject) return false;
    try {
        await sendEmail([...new Set(recipients)].join(', '), subject, html || '');
        return true;
    } catch (err) {
        console.error(`[notify] email "${subject}" could not be sent:`, err.message);
        return false;
    }
}

/**
 * Adds a bell notification for each user (and optionally sends one email). Never throws:
 * a failure is logged and the caller carries on.
 *
 * With `dedupeKey`, a user who already has a notification with that key gets nothing, and the
 * email is sent only when at least one notification was actually added — so a job that runs
 * again (or on two servers) never repeats a reminder or its email.
 * @param {{ userIds?: any[], userId?: any, type: string, title: string, message?: string, link?: string|null,
 *           dedupeKey?: string|null, refKeys?: string[], email?: { to: string|string[], subject: string, html: string } | null }} input
 * @returns {Promise<{ created: number, emailed: boolean }>}
 */
export async function notify({ userIds = [], userId = null, type, title, message = '', link = null, dedupeKey = null, refKeys, email = null } = {}) {
    try {
        const ids = toObjectIds([...(Array.isArray(userIds) ? userIds : []), ...(userId ? [userId] : [])]);
        if (!type || !title) return { created: 0, emailed: false };
        await ensureNotificationIndexes();

        let targets = ids;
        if (dedupeKey && ids.length) {
            const already = new Set((await Notification.distinct('recipient', { recipient: { $in: ids }, dedupeKey })).map(String));
            targets = ids.filter(id => !already.has(String(id)));
        }

        let created = 0;
        if (targets.length) {
            const docs = targets.map(recipient => ({
                recipient, type, title: String(title).slice(0, 200), message: String(message || '').slice(0, 2000),
                link: link || null, ...(dedupeKey ? { dedupeKey } : {}), ...(refKeys?.length ? { refKeys } : {}),
            }));
            try {
                created = (await Notification.insertMany(docs, { ordered: false })).length;
            } catch (err) {
                if (!isDuplicateOnly(err)) throw err;
                // Another run added some of them at the same moment: count only ours.
                created = err.insertedDocs?.length ?? err.result?.insertedCount ?? 0;
            }
        }

        // Email-only (no app recipients) is allowed without a dedupe key; otherwise the email
        // goes out only together with a newly added notification.
        const emailDue = Boolean(email) && (created > 0 || (ids.length === 0 && !dedupeKey));
        const emailed = emailDue ? await sendNotificationEmail(email) : false;
        return { created, emailed };
    } catch (err) {
        console.error(`[notify] "${type}" notification failed:`, err.message);
        return { created: 0, emailed: false };
    }
}

/** Active super admin accounts: [{ _id, name, email }]. */
export async function superAdminRecipients() {
    return User.find({ user_type: 'superadmin', status: 'active', deletedAt: null }).select('_id name email').lean();
}

/**
 * The store owner account(s) of an organization: organizations.ownerId, else its users with the
 * owner role (as impersonation finds them). Only active accounts. [{ _id, name, email }]
 */
export async function storeOwnerRecipients(orgId) {
    if (!orgId || !ObjectId.isValid(String(orgId))) return [];
    const org = await Organization.findById(String(orgId)).select('ownerId').lean();
    const base = { user_type: 'organization', status: 'active', deletedAt: null };
    if (org?.ownerId) {
        const owner = await User.findOne({ ...base, _id: org.ownerId }).select('_id name email').lean();
        if (owner) return [owner];
    }
    return User.find({ ...base, orgId: new ObjectId(String(orgId)), orgRole: 'owner' }).select('_id name email').lean();
}

// ── The signed-in user's bell ────────────────────────────────────────────────

const visible = (recipient) => ({ recipient, clearedAt: null });
const toItem = (n) => ({
    _id: String(n._id), type: n.type, title: n.title, message: n.message || '', link: n.link || null,
    read: Boolean(n.read), readAt: n.readAt || null, createdAt: n.createdAt,
});

const recipientId = (userId) => {
    if (!userId || !ObjectId.isValid(String(userId))) throw httpError(401, 'Please sign in again.');
    return new ObjectId(String(userId));
};

export const unreadCount = (userId) => Notification.countDocuments({ ...visible(recipientId(userId)), read: false });

/** { items, unreadCount, total, page, limit, hasMore } — newest first. */
export async function listMine(userId, { page = 1, limit = DEFAULT_PAGE_SIZE } = {}) {
    const recipient = recipientId(userId);
    const size = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(limit, 10) || DEFAULT_PAGE_SIZE));
    const pageNo = Math.max(1, parseInt(page, 10) || 1);
    const [rows, total, unread] = await Promise.all([
        Notification.find(visible(recipient)).sort({ createdAt: -1, _id: -1 })
            .skip((pageNo - 1) * size).limit(size).lean(),
        Notification.countDocuments(visible(recipient)),
        Notification.countDocuments({ ...visible(recipient), read: false }),
    ]);
    return { items: rows.map(toItem), unreadCount: unread, total, page: pageNo, limit: size, hasMore: pageNo * size < total };
}

/** Marks one of the user's own notifications read (404 for anyone else's). */
export async function markRead(userId, id) {
    const recipient = recipientId(userId);
    if (!id || !ObjectId.isValid(String(id))) throw httpError(400, 'A valid notification is required.');
    const _id = new ObjectId(String(id));
    const doc = await Notification.findOneAndUpdate(
        { _id, ...visible(recipient), read: false },
        { $set: { read: true, readAt: new Date() } },
        { returnDocument: 'after' },
    ).lean() || await Notification.findOne({ _id, ...visible(recipient) }).lean();
    if (!doc) throw httpError(404, 'Notification not found.');
    return { _id: String(doc._id), read: true, readAt: doc.readAt };
}

export async function markAllRead(userId) {
    const recipient = recipientId(userId);
    const res = await Notification.updateMany({ ...visible(recipient), read: false }, { $set: { read: true, readAt: new Date() } });
    return { updated: res.modifiedCount || 0 };
}

/** Clears the user's bell (kept as cleared so reminders are still never repeated). */
export async function clearMine(userId) {
    const recipient = recipientId(userId);
    const now = new Date();
    const res = await Notification.updateMany(visible(recipient), { $set: { clearedAt: now, read: true, readAt: now } });
    return { deleted: res.modifiedCount || 0 };
}
