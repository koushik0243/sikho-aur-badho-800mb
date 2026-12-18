import mongoose from 'mongoose';
import AuditLog from './audit_log.model.js';
import { ownerIdFromSelfEmail } from '../_helpers/selfLearner.js';
import { clientIp } from '../_helpers/clientIp.js';
import { readChallenge } from '../users/login_otp.js';
import { newAuditContext, runWithAudit } from './audit_context.js';

// Records every action (audit log): each request that changes something — POST / PUT /
// PATCH / DELETE, and the app's GET …/delete/:id routes — and every sign-in, once the
// response has been sent (so it never slows a request down, and a failure to log never
// breaks one). Who: the signed-in account (for sign-ins, the account signing in; nobody
// for a request made without signing in). What: a readable action ("Created course"), the
// route, the record acted on by name, and each changed field's old → new value
// (audit_changes.js). Outcome: the HTTP status. Request bodies are never stored.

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
const SIGN_IN = /^\/user\/(login|admin\/login|admin\/login\/google|gmail-login|google-login|google-signin|google-sign-in|verify-otp)$/;
// The super admin's emailed-code step names its account by the challenge it carries.
const CODE_STEP = /^\/user\/(verify-otp|resend-otp)$/;

// Readable actions for routes whose meaning isn't create / update / delete.
const NAMED = [
    [/^\/user\/admin\/impersonate$/, 'Logged in as'],
    [/^\/user\/logout$/, 'Signed out'],
    [/^\/user\/resend-otp$/, 'Requested a new sign-in code'],
    [/^\/topic-activity\/video-comment$/, 'Commented on an assignment video'],
    [/^\/topic-activity\/video-review$/, 'Reviewed an assignment video'],
    [/^\/topic-activity\/review$/, 'Reviewed an assignment'],
    [/^\/topic-activity\/assignment-submit$/, 'Submitted an assignment'],
    [/^\/topic-activity\/assignment-video-delete$/, 'Deleted an assignment video'],
    [/^\/topic-activity\/zoom-join$/, 'Joined a live class'],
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
    if (CODE_STEP.test(path)) {
        const id = oid(readChallenge(req.body?.challenge)?._id);
        return { user: id ? await users().findOne({ _id: id }, fields) : null };
    }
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

/**
 * What the request acted on: the record a controller named (setAuditTarget), else the
 * changed record the route names by id, else the first record changed.
 */
function targetOf(ctx, recordId) {
    if (ctx.target) return ctx.target;
    const rec = ctx.records.find(r => r.id === recordId) || ctx.records[0];
    return rec ? { model: rec.model, id: rec.id, name: rec.name } : null;
}

function actionOf(req, res, path, signIn, ok) {
    if (res.locals?.auditAction) return res.locals.auditAction;
    if (signIn) return ok ? 'Signed in' : 'Sign-in failed';
    return describeAction(req.method, path);
}

async function record(req, res, path, ctx) {
    ctx.closed = true; // nothing written from here on belongs to this entry
    const signIn = SIGN_IN.test(path);
    const ok = res.statusCode < 400;
    // A route that doesn't exist is noise (scanners), unless someone signed in tried it.
    if (res.statusCode === 404 && !req.user) return;
    const { user, identifier } = await accountFor(req, path);
    const segments = path.split('/').filter(Boolean);
    const recordId = [...segments].reverse().find(s => OBJECT_ID.test(s)) || null;
    const target = targetOf(ctx, recordId);
    await AuditLog.create({
        userId: user?._id || oid(req.user?._id),
        userName: clip(user?.name),
        userEmail: clip(await shownEmail(user?.email || identifier)),
        userType: user?.user_type || req.user?.user_type || null,
        orgId: oid(user?.orgId),
        action: actionOf(req, res, path, signIn, ok),
        area: signIn || CODE_STEP.test(path) ? 'Sign-in' : areaOf(segments[0]),
        method: req.method,
        path: clip(path),
        recordId: target?.id || recordId,
        target,
        records: ctx.records.length ? ctx.records : undefined,
        moreWrites: ctx.moreWrites || undefined,
        status: res.statusCode,
        ok,
        ip: clip(clientIp(req)),
    });
}

/** Express middleware: mount once, before the routers. */
export function auditTrail(req, res, next) {
    const path = String(req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS' || SKIP.some(rx => rx.test(path))) return next();
    if (!isChange(req) && !SIGN_IN.test(path)) return next();
    const ctx = newAuditContext();
    res.on('finish', () => {
        record(req, res, path, ctx).catch(() => { /* the audit log must never break a request */ });
    });
    // The rest of the request runs with this entry, so its database writes are recorded.
    return runWithAudit(ctx, next);
}
