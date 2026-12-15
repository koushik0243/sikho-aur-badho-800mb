import mongoose from 'mongoose';
import AuditLog from './audit_log.model.js';
import { ownerIdFromSelfEmail } from '../_helpers/selfLearner.js';

// Records every action (audit log): each request that changes something — POST / PUT /
// PATCH / DELETE, and the app's GET …/delete/:id routes — and every sign-in, once the
// response has been sent (so it never slows a request down, and a failure to log never
// breaks one). Who: the signed-in account (for sign-ins, the account signing in). What:
// a readable action ("Created course"), the route and the record id. Outcome: the HTTP
// status. Request bodies are never stored.

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const MAX_TEXT = 160;

// Background calls that aren't user actions (heartbeats, progress ticks, speech chunks).
const SKIP = [
    /^\/quiz-attempt\/(lock|unlock|video-lock|video-unlock)$/,
    /^\/progress\/update$/,
    /^\/speech\/transcribe$/,
    /^\/activity-log(\/|$)/,
    /^\/audit-log(\/|$)/,
    /^\/razorpay\/webhook$/,
    /^\/user\/media-token$/,
    /^\/notification(\/|$)/,   // marking bell notifications read / clearing them
];

// Sign-in routes: no one is signed in yet, so the account comes from the identifier sent.
const SIGN_IN = /^\/user\/(login|admin\/login|admin\/login\/verifyotp|admin\/login\/google|gmail-login|google-login|google-signin|google-sign-in|verify-user-otp)$/;

// Readable actions for routes whose meaning isn't create / update / delete.
const NAMED = [
    [/^\/user\/admin\/impersonate$/, 'Logged in as a store owner'],
    [/^\/user\/self-learner\/switch$/, 'Switched to learner view'],
    [/^\/user\/self-learner\/switch-back$/, 'Switched to store view'],
    [/^\/user\/self-learner$/, 'Added themselves as a learner'],
    [/^\/user\/admin\/owner-learner\//, 'Added an organization owner as a learner'],
    [/^\/user\/admin\/login\/request-otp$/, 'Requested a sign-in code'],
    [/^\/user\/resend-user-otp$/, 'Requested a new sign-in code'],
    [/^\/user\/forgot-password$/, 'Requested a password reset'],
    [/^\/user\/reset-password$/, 'Reset password'],
    [/^\/user\/change-password\//, 'Changed password'],
    [/^\/user\/register$/, 'Registered an account'],
    [/^\/signup(\/|$)/, 'Signed up an organization'],
    [/^\/order\/razorpay\/checkout$/, 'Started a payment'],
    [/^\/order\/razorpay\/verify$/, 'Completed a payment'],
    [/^\/order\/razorpay\/cancel$/, 'Cancelled a payment'],
    [/^\/order\/purchase-courses$/, 'Bought courses for an organization'],
    [/^\/order\/payment\//, 'Updated order payment'],
    [/^\/setting\/gst$/, 'Updated GST rates'],
    [/^\/setting\/invoice-company$/, 'Updated invoice details'],
    [/^\/quiz-attempt\/submit$/, 'Submitted a quiz'],
    [/^\/aptitude-attempt\//, 'Submitted the aptitude test'],
    [/^\/course-completion\//, 'Completed a course'],
];

const AREA_NAMES = {
    tags: 'Tag', user: 'User', setting: 'Setting', signup: 'Sign-up', speech: 'Speech',
    'quiz-questions': 'Quiz question', 'aptitude-questions': 'Aptitude question',
    'quiz-attempt': 'Quiz', 'aptitude-attempt': 'Aptitude test', 'topic-activity': 'Assignment',
};

/** "organization-course" → "Organization course" */
function areaOf(segment) {
    if (!segment) return null;
    if (AREA_NAMES[segment]) return AREA_NAMES[segment];
    const words = segment.replace(/[-_]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A readable action for a request, e.g. "Created course", "Deleted invoice". */
export function describeAction(method, path) {
    const named = NAMED.find(([rx]) => rx.test(path));
    if (named) return named[1];
    if (path === '/setting/invoice-signature') return method === 'DELETE' ? 'Removed invoice signature' : 'Uploaded invoice signature';
    const segments = path.split('/').filter(Boolean);
    const area = (areaOf(segments[0]) || 'record').toLowerCase();
    const words = segments.slice(1).filter(s => !OBJECT_ID.test(s)).map(s => s.toLowerCase());
    const has = (...names) => words.some(w => names.includes(w));
    if (has('delete', 'remove') || method === 'DELETE') return `Deleted ${area}`;
    if (has('update', 'edit') || method === 'PUT' || method === 'PATCH') return `Updated ${area}`;
    if (has('create', 'add', 'assign')) return `Created ${area}`;
    if (has('upload')) return `Uploaded ${area}`;
    if (has('review', 'approve')) return `Reviewed ${area}`;
    return `Created ${area}`;
}

const isChange = (req) => !['GET', 'HEAD', 'OPTIONS'].includes(req.method) || /\/delete(\/|$)/.test(req.path);
const clip = (v) => (v == null ? null : String(v).slice(0, MAX_TEXT));
const users = () => mongoose.connection.db.collection('users');
const oid = (v) => (v && mongoose.isValidObjectId(String(v)) ? new mongoose.Types.ObjectId(String(v)) : null);

async function accountFor(req, path) {
    const fields = { projection: { name: 1, email: 1, user_type: 1, orgId: 1 } };
    if (SIGN_IN.test(path)) {
        const identifier = String(req.body?.identifier || req.body?.email || req.body?.phone || '').trim().slice(0, 120);
        if (!identifier) return { identifier: null };
        const user = await users().findOne(
            { deletedAt: null, $or: [{ email: identifier.toLowerCase() }, { email: identifier }, { phone: identifier }] }, fields,
        );
        return { user, identifier };
    }
    const id = oid(req.user?._id);
    return { user: id ? await users().findOne({ _id: id }, fields) : null };
}

/** A store owner's own learner has an internal address: show the owner's email instead. */
async function shownEmail(email) {
    const ownerId = ownerIdFromSelfEmail(email);
    if (!ownerId) return email;
    const owner = await users().findOne({ _id: oid(ownerId) }, { projection: { email: 1 } });
    return owner?.email || null;
}

async function record(req, res, path) {
    const signIn = SIGN_IN.test(path);
    const ok = res.statusCode < 400;
    const { user, identifier } = await accountFor(req, path);
    if (!user && !signIn && !req.user) return; // nobody to attribute it to
    const segments = path.split('/').filter(Boolean);
    await AuditLog.create({
        userId: user?._id || oid(req.user?._id),
        userName: clip(user?.name),
        userEmail: clip(await shownEmail(user?.email || identifier)),
        userType: user?.user_type || req.user?.user_type || null,
        orgId: oid(user?.orgId),
        action: signIn ? (ok ? 'Signed in' : 'Sign-in failed') : describeAction(req.method, path),
        area: signIn ? 'Sign-in' : areaOf(segments[0]),
        method: req.method,
        path: clip(path),
        recordId: [...segments].reverse().find(s => OBJECT_ID.test(s)) || null,
        status: res.statusCode,
        ok,
        ip: clip(req.ip),
    });
}

/** Express middleware: mount once, before the routers. */
export function auditTrail(req, res, next) {
    const path = String(req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS' || SKIP.some(rx => rx.test(path))) return next();
    if (!isChange(req) && !SIGN_IN.test(path)) return next();
    res.on('finish', () => {
        record(req, res, path).catch(() => { /* the audit log must never break a request */ });
    });
    return next();
}
