import Order from '../orders/order.model.js';
import User from '../users/user.model.js';
import CourseSeat from '../course_seats/course_seat.model.js';
import CourseCompletion from '../course_completions/course_completion.model.js';
// Registered for the populate() calls below (organization and course names).
import '../organizations/organization.model.js';
import '../courses/course.model.js';
import { recentAuditLog } from '../audit_log/audit_log.service.js';

// The super admin dashboard's reporting section, counted by the database:
//   orders (by status) · revenue (paid orders only) · courses sold · learners who are not
//   linked to an organization or have no course assigned · course completions · course
//   validity / expiry of purchased seats · cancelled orders · the latest audit log entries.

const RECENT = 6;
const EXPIRY_LIST = 8;
const SOON_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const ORDER_STATUSES = ['success', 'pending', 'failed', 'canceled', 'refunded'];
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

async function orderReport() {
    const [byStatus, sold, cancelled] = await Promise.all([
        Order.aggregate([
            { $match: { deletedAt: null } },
            { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$credit_amount' }, gst: { $sum: { $ifNull: ['$gst_amount', 0] } } } },
        ]),
        Order.aggregate([
            { $match: { deletedAt: null, status: 'success', order_type: 'course' } },
            { $unwind: '$items' },
            { $group: { _id: null, lines: { $sum: 1 }, learners: { $sum: '$items.learners' }, courses: { $addToSet: '$items.courseId' }, orders: { $addToSet: '$_id' } } },
        ]),
        Order.find({ deletedAt: null, status: 'canceled' })
            .select('_id organizer_id credit_amount order_type items payment_gateway createdAt updatedAt')
            .populate('organizer_id', 'org_name')
            .sort({ updatedAt: -1, _id: -1 }).limit(RECENT).lean(),
    ]);
    const status = Object.fromEntries(ORDER_STATUSES.map(st => [st, { count: 0, amount: 0 }]));
    let total = 0;
    byStatus.forEach(row => {
        total += row.count;
        const key = ORDER_STATUSES.includes(row._id) ? row._id : 'pending';
        status[key] = { count: status[key].count + row.count, amount: round2(status[key].amount + row.amount) };
    });
    const paid = byStatus.find(r => r._id === 'success');
    const s = sold[0];
    return {
        orders: { total, byStatus: status },
        revenue: { paid: round2(paid?.amount), gst: round2(paid?.gst), net: round2((paid?.amount || 0) - (paid?.gst || 0)) },
        coursesSold: { purchases: s?.lines || 0, learnerSeats: s?.learners || 0, distinctCourses: s?.courses?.length || 0, orders: s?.orders?.length || 0 },
        cancelled: {
            count: status.canceled.count,
            amount: status.canceled.amount,
            recent: cancelled.map(o => ({
                _id: o._id,
                orgName: o.organizer_id?.org_name || null,
                amount: round2(o.credit_amount),
                what: o.order_type === 'course' ? `${(o.items || []).length} course${(o.items || []).length === 1 ? '' : 's'}` : 'Credit package',
                gateway: o.payment_gateway || null,
                at: o.updatedAt || o.createdAt,
            })),
        },
    };
}

async function learnerReport() {
    const learnerMatch = { deletedAt: null, user_type: 'employee' };
    const [total, unlinked, unassigned] = await Promise.all([
        User.countDocuments(learnerMatch),
        User.countDocuments({ ...learnerMatch, orgId: null }),
        User.aggregate([
            { $match: { ...learnerMatch, orgId: { $ne: null } } },
            { $lookup: { from: 'course_assignments', let: { uid: '$_id' }, pipeline: [{ $match: { $expr: { $eq: ['$userId', '$$uid'] } } }, { $limit: 1 }, { $project: { _id: 1 } }], as: 'assigned' } },
            { $match: { assigned: { $size: 0 } } },
            { $facet: {
                count: [{ $count: 'n' }],
                recent: [
                    { $sort: { createdAt: -1 } },
                    { $limit: RECENT },
                    { $lookup: { from: 'organizations', localField: 'orgId', foreignField: '_id', as: 'org' } },
                    { $project: { name: 1, email: 1, createdAt: 1, orgName: { $first: '$org.org_name' } } },
                ],
            } },
        ]),
    ]);
    return {
        total,
        unlinked,
        unassigned: unassigned[0]?.count?.[0]?.n || 0,
        unassignedRecent: unassigned[0]?.recent || [],
    };
}

async function completionReport() {
    const [count, learners, recent] = await Promise.all([
        CourseCompletion.countDocuments({}),
        CourseCompletion.distinct('userId').then(ids => ids.length),
        CourseCompletion.find({})
            .select('userId courseId completedAt')
            .populate('userId', 'name email orgId')
            .populate('courseId', 'title')
            .sort({ completedAt: -1 }).limit(RECENT).lean(),
    ]);
    return {
        completions: count,
        learners,
        recent: recent.map(c => ({
            _id: c._id,
            learnerName: c.userId?.name || null,
            learnerEmail: c.userId?.email || null,
            course: c.courseId?.title || null,
            completedAt: c.completedAt,
        })),
    };
}

async function validityReport(now = new Date()) {
    const soon = new Date(now.getTime() + SOON_DAYS * DAY_MS);
    const [counts, upcoming] = await Promise.all([
        CourseSeat.aggregate([
            { $unwind: '$batches' },
            { $group: {
                _id: null,
                active: { $sum: { $cond: [{ $or: [{ $eq: ['$batches.expiresAt', null] }, { $gt: ['$batches.expiresAt', now] }] }, 1, 0] } },
                noExpiry: { $sum: { $cond: [{ $eq: ['$batches.expiresAt', null] }, 1, 0] } },
                expiringSoon: { $sum: { $cond: [{ $and: [{ $gt: ['$batches.expiresAt', now] }, { $lte: ['$batches.expiresAt', soon] }] }, 1, 0] } },
                expired: { $sum: { $cond: [{ $and: [{ $ne: ['$batches.expiresAt', null] }, { $lte: ['$batches.expiresAt', now] }] }, 1, 0] } },
                unusedExpiredSeats: { $sum: { $cond: [{ $and: [{ $ne: ['$batches.expiresAt', null] }, { $lte: ['$batches.expiresAt', now] }] }, '$batches.remaining', 0] } },
            } },
        ]),
        CourseSeat.aggregate([
            { $unwind: '$batches' },
            { $match: { 'batches.expiresAt': { $ne: null, $gt: now } } },
            { $sort: { 'batches.expiresAt': 1 } },
            { $limit: EXPIRY_LIST },
            { $lookup: { from: 'organizations', localField: 'orgId', foreignField: '_id', as: 'org' } },
            { $lookup: { from: 'courses', localField: 'courseId', foreignField: '_id', as: 'course' } },
            { $project: {
                orgName: { $first: '$org.org_name' },
                course: { $first: '$course.title' },
                learners: '$batches.learners',
                remaining: '$batches.remaining',
                purchasedAt: '$batches.purchasedAt',
                expiresAt: '$batches.expiresAt',
            } },
        ]),
    ]);
    const c = counts[0] || {};
    return {
        soonDays: SOON_DAYS,
        active: c.active || 0,
        noExpiry: c.noExpiry || 0,
        expiringSoon: c.expiringSoon || 0,
        expired: c.expired || 0,
        unusedExpiredSeats: c.unusedExpiredSeats || 0,
        upcoming,
    };
}

/** Everything the dashboard's reporting section shows. */
export async function getAdminReport() {
    const [orders, learners, completions, validity, audit] = await Promise.all([
        orderReport(), learnerReport(), completionReport(), validityReport(), recentAuditLog(RECENT + 2),
    ]);
    return { ...orders, learners, completions, validity, audit };
}
