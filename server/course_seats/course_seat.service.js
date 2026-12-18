import mongoose from 'mongoose';
import CourseSeat from './course_seat.model.js';
import Order from '../orders/order.model.js';
import CourseAssignment from '../course_assignments/course_assignment.model.js';
// The organization's courses (what "organization-course/list" and My Courses read).
import OrganizationCourse from '../organization_course/organization_course.model.js';

const { ObjectId } = mongoose.Types;
const toId = (v) => new ObjectId(String(v));

function httpError(statusCode, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

/** Learners bought for a course in the organization's successful course orders. */
async function purchasedFromOrders(orgId, courseId, excludeOrderId = null) {
    const match = { organizer_id: toId(orgId), order_type: 'course', status: 'success', deletedAt: null };
    if (excludeOrderId) match._id = { $ne: toId(excludeOrderId) };
    const [row] = await Order.aggregate([
        { $match: match },
        { $unwind: '$items' },
        { $match: { 'items.courseId': toId(courseId) } },
        { $group: { _id: null, learners: { $sum: '$items.learners' } } },
    ]);
    return row?.learners || 0;
}

// Learners bought before purchases were tracked one by one: one batch, never expiring.
const legacyBatches = (purchased, used, at) => (purchased > 0
    ? [{ orderId: null, learners: purchased, remaining: Math.max(0, purchased - used), purchasedAt: at, expiresAt: null }]
    : []);

/** A seat record from before purchase batches existed gets them (once; guarded). */
async function withBatches(seat) {
    if (!seat || Array.isArray(seat.batches)) return seat;
    await CourseSeat.updateOne(
        { _id: seat._id, batches: { $exists: false } },
        { $set: { batches: legacyBatches(seat.purchased || 0, seat.used || 0, seat.createdAt || new Date()) } },
    );
    return CourseSeat.findById(seat._id).lean();
}

/**
 * The seat record for an organization's course, created on first use from what already
 * happened: learners bought in earlier orders, and learners the course is assigned to now.
 * Call it BEFORE saving a new order or assignment (afterwards they'd be counted twice) —
 * or name that order in `excludeOrderId`.
 */
export async function ensureSeatRecord(orgId, courseId, { excludeOrderId = null } = {}) {
    const key = { orgId: toId(orgId), courseId: toId(courseId) };
    const existing = await CourseSeat.findOne(key).lean();
    if (existing) return withBatches(existing);
    const [purchased, used] = await Promise.all([
        purchasedFromOrders(orgId, courseId, excludeOrderId),
        CourseAssignment.countDocuments({ organizationId: key.orgId, courseId: key.courseId }),
    ]);
    try {
        return (await CourseSeat.create({ ...key, purchased, used, batches: legacyBatches(purchased, used, new Date()) })).toObject();
    } catch (err) {
        if (err?.code === 11000) return withBatches(await CourseSeat.findOne(key).lean()); // created at the same moment
        throw err;
    }
}

/**
 * Adds the learners of one purchase (a carried-out course order line), with their expiry.
 * @param {{ orderId?: any, purchasedAt?: Date, expiresAt?: Date|null }} purchase
 */
export async function addPurchasedSeats(orgId, courseId, learners, { orderId = null, purchasedAt = new Date(), expiresAt = null } = {}) {
    await ensureSeatRecord(orgId, courseId, { excludeOrderId: orderId }); // batches exist before the push
    await CourseSeat.updateOne(
        { orgId: toId(orgId), courseId: toId(courseId) },
        {
            $inc: { purchased: learners },
            $push: { batches: { orderId, learners, remaining: learners, purchasedAt, expiresAt } },
        },
    );
}

const isExpired = (batch, now) => !!batch.expiresAt && new Date(batch.expiresAt) <= now;
// Seats are used from the purchase that expires first; never-expiring ones last.
const expiryRank = (batch) => (batch.expiresAt ? new Date(batch.expiresAt).getTime() : Number.POSITIVE_INFINITY);
const NO_SEATS_MESSAGE = 'No learners are available for this course. Buy more learners for it before assigning it.';
export const SEATS_EXPIRED_MESSAGE = 'The learners bought for this course have expired. Buy the course again to assign it to learners.';

/**
 * Uses one seat for a learner assignment, from a purchase that hasn't expired (the one
 * expiring first). Atomic per purchase: the update only matches while it still has a
 * learner left and hasn't expired, so the last seat is never taken twice.
 *
 * Course expiration limits only the store owner. With `ignoreExpiry` (a super admin
 * assigning), unused learners of expired purchases can be used too, after the live ones
 * (live: the purchase expiring first; then expired: the oldest purchase first).
 * @param {{ ignoreExpiry?: boolean }} [options]
 * @returns {Promise<{ seat: object, batchId: any, expiresAt: Date|null }>} the batch the seat came
 *   from (for undoTakeSeat) and when that purchase expires (null = never): the learner's access
 *   ends then (course_assignment.service.js)
 */
export async function takeSeat(orgId, courseId, { ignoreExpiry = false } = {}) {
    const seat = await ensureSeatRecord(orgId, courseId);
    const now = new Date();
    const batches = seat?.batches || [];
    const byPurchase = (a, b) => new Date(a.purchasedAt) - new Date(b.purchasedAt);
    const live = batches
        .filter(b => b.remaining > 0 && !isExpired(b, now))
        .sort((a, b) => (expiryRank(a) - expiryRank(b)) || byPurchase(a, b));
    const lapsedLeft = batches.filter(b => b.remaining > 0 && isExpired(b, now)).sort(byPurchase);
    const candidates = ignoreExpiry ? [...live, ...lapsedLeft] : live;
    for (const batch of candidates) {
        const notExpired = { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] };
        const taken = await CourseSeat.findOneAndUpdate(
            {
                _id: seat._id,
                batches: { $elemMatch: { _id: batch._id, remaining: { $gt: 0 }, ...(ignoreExpiry ? {} : notExpired) } },
            },
            { $inc: { 'batches.$.remaining': -1, used: 1 } },
            { returnDocument: 'after' },
        ).lean();
        if (taken) return { seat: taken, batchId: batch._id, expiresAt: batch.expiresAt || null };
    }
    const lapsed = !ignoreExpiry && batches.some(b => b.remaining > 0 && isExpired(b, new Date()));
    throw httpError(409, lapsed ? SEATS_EXPIRED_MESSAGE : NO_SEATS_MESSAGE);
}

/** Gives a seat back to its purchase — only when the assignment it was taken for could not be saved. */
export async function undoTakeSeat(orgId, courseId, batchId) {
    if (!batchId) return;
    await CourseSeat.updateOne(
        { orgId: toId(orgId), courseId: toId(courseId), used: { $gt: 0 }, 'batches._id': batchId },
        { $inc: { used: -1, 'batches.$.remaining': 1 } },
    );
}

const REVOKE_TRIES = 5;

/**
 * Takes back the learners of one order that were never assigned (its invoice was canceled
 * with a credit note): their purchase keeps the learners already assigned, the rest can't be
 * used any more. Atomic per purchase — only matches while `remaining` is what was read, so a
 * seat taken at the same moment is never lost or counted twice.
 * @returns {Promise<number>} how many learners were taken back
 */
export async function revokeOrderSeats(orgId, courseId, orderId) {
    let revoked = 0;
    for (let attempt = 0; attempt < REVOKE_TRIES; attempt += 1) {
        const seat = await CourseSeat.findOne({ orgId: toId(orgId), courseId: toId(courseId) }).lean();
        const open = (seat?.batches || []).filter(b => String(b.orderId) === String(orderId) && b.remaining > 0);
        if (!open.length) return revoked;
        for (const batch of open) {
            const res = await CourseSeat.updateOne(
                { _id: seat._id, batches: { $elemMatch: { _id: batch._id, remaining: batch.remaining } } },
                {
                    $set: { 'batches.$.remaining': 0 },
                    $inc: { 'batches.$.revoked': batch.remaining, purchased: -batch.remaining },
                },
            );
            if (res.modifiedCount) revoked += batch.remaining;
        }
    }
    return revoked;
}

/**
 * What a seat record means right now: purchased / used (all time), available (learners left
 * in purchases that haven't expired), expired (learners left unused in expired purchases),
 * nextExpiry (when the next of the available learners expire; null = none expire) and each
 * purchase.
 */
export function summarizeSeat(seat, now = new Date()) {
    const batches = (seat?.batches || []).map(b => ({
        orderId: b.orderId ? String(b.orderId) : null,
        learners: b.learners || 0,
        remaining: b.remaining || 0,
        revoked: b.revoked || 0,
        purchasedAt: b.purchasedAt || null,
        expiresAt: b.expiresAt || null,
        expired: isExpired(b, now),
    }));
    const live = batches.filter(b => !b.expired && b.remaining > 0);
    const expiries = live.filter(b => b.expiresAt).map(b => new Date(b.expiresAt).getTime());
    return {
        purchased: seat?.purchased || 0,
        used: seat?.used || 0,
        available: live.reduce((n, b) => n + b.remaining, 0),
        expired: batches.filter(b => b.expired).reduce((n, b) => n + b.remaining, 0),
        nextExpiry: expiries.length ? new Date(Math.min(...expiries)) : null,
        batches,
    };
}

/** Price per learner paid in the organization's course orders, per course (newest order first). */
async function pricesPaid(orgId) {
    const rows = await Order.aggregate([
        { $match: { organizer_id: toId(orgId), order_type: 'course', status: 'success', deletedAt: null } },
        { $sort: { purchase_date: -1, createdAt: -1 } },
        { $unwind: '$items' },
        { $group: {
            _id: '$items.courseId',
            last: { $first: '$items.unit_price' },
            min: { $min: '$items.unit_price' },
            max: { $max: '$items.unit_price' },
        } },
    ]);
    return new Map(rows.map(r => [String(r._id), { last: r.last, min: r.min, max: r.max }]));
}

/**
 * One purchase's learners, so a list row for one order adds up: bought = assigned + available
 * + revoked. `assigned` counts learners the course was given to from this purchase (a removed
 * learner's seat is not returned, so it stays counted).
 */
export const purchaseCounts = (batch) => ({
    orderId: batch.orderId,
    bought: batch.learners,
    available: batch.remaining,
    revoked: batch.revoked,
    assigned: Math.max(0, batch.learners - batch.remaining - batch.revoked),
    expired: batch.expired,
});

/**
 * Seats for every organization's courses (super admin Organization Course list):
 * [{ orgId, courseId, purchased, used, available, expired, nextExpiry, purchases }] —
 * purchases: each purchase's counts (purchaseCounts; orderId null for learners bought before
 * purchases were tracked one by one).
 */
export async function listAllSeats() {
    const orgCourses = await OrganizationCourse.find({ deletedAt: null }).select('orgId courseId').lean();
    const pairs = new Map();
    for (const oc of orgCourses) {
        if (oc.orgId && oc.courseId) pairs.set(`${oc.orgId}|${oc.courseId}`, oc);
    }
    const seats = await Promise.all([...pairs.values()].map(oc => ensureSeatRecord(oc.orgId, oc.courseId)));
    const now = new Date();
    return seats.filter(Boolean).map(seat => {
        const { batches, ...summary } = summarizeSeat(seat, now);
        return { orgId: String(seat.orgId), courseId: String(seat.courseId), ...summary, purchases: batches.map(purchaseCounts) };
    });
}

/**
 * Seats for every course the organization has:
 * [{ courseId, title, level, purchased, used, available, expired, nextExpiry, batches, price }]
 * (see summarizeSeat).
 * `price` is what the organization paid per learner (from its orders — never the course's
 * current price), or null if it never bought the course.
 */
export async function listOrgSeats(orgId) {
    if (!orgId || !ObjectId.isValid(orgId)) throw httpError(400, 'A valid organization is required.');
    const orgCourses = await OrganizationCourse.find({ orgId: toId(orgId), deletedAt: null })
        .select('courseId').populate('courseId', '_id title level').lean();
    const courseById = new Map();
    for (const oc of orgCourses) {
        const cid = String(oc.courseId?._id ?? oc.courseId ?? '');
        if (cid && !courseById.has(cid)) courseById.set(cid, oc.courseId);
    }
    const seats = await Promise.all([...courseById.keys()].map(cid => ensureSeatRecord(orgId, cid)));
    const prices = await pricesPaid(orgId);
    const now = new Date();
    return seats.map(seat => {
        const cid = String(seat.courseId);
        const course = courseById.get(cid);
        return {
            courseId: cid,
            title: course?.title || '—',
            level: course?.level || null,
            ...summarizeSeat(seat, now),
            price: prices.get(cid) || null,
        };
    });
}
