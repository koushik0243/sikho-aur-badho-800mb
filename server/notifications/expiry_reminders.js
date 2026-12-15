import CourseSeat from '../course_seats/course_seat.model.js';
import CourseAssignment from '../course_assignments/course_assignment.model.js';
// Registered for the populate() calls below, so the job works without the rest of the app loaded.
import '../courses/course.model.js';
import '../users/user.model.js';
import Notification from './notification.model.js';
import { notify, storeOwnerRecipients } from './notification.service.js';
import { layoutEmail, escapeHtml } from './email_templates.js';
import { formatAccessDate } from '../_helpers/accessExpiry.js';
import {
    reminderThreshold, reminderWindowEnd, inDaysText, groupByThreshold, planOwnerAccessNote,
    seatReminderKey, accessReminderKey, ownerAccessRef,
} from './expiry_rules.js';

// Daily expiry reminders (scheduler.js runs runExpiryReminders once a day):
//  (a) unused learners (seat batches) a store owner bought that expire within 7 days / 1 day
//      → store owner bell + email
//  (b) learners whose course access ends within 7 days / 1 day → learner bell + email, and one
//      bell note to their store owner listing them (each learner + course once per threshold)
// Every reminder has a dedupe key (expiry_rules.js), so running this again — the same day, after
// a restart, or on two servers — never sends one twice.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Store owners per organization, looked up once per run. */
function ownerLookup() {
    const cache = new Map();
    return (orgId) => {
        const key = String(orgId || '');
        if (!cache.has(key)) cache.set(key, storeOwnerRecipients(key).catch(() => []));
        return cache.get(key);
    };
}

/** (a) Purchases with unused learners that expire soon. @returns number of reminders added */
export async function remindSeatExpiry(now = new Date(), ownersOf = ownerLookup()) {
    const window = { $gt: now, $lte: reminderWindowEnd(now) };
    const rows = await CourseSeat.aggregate([
        { $match: { batches: { $elemMatch: { remaining: { $gt: 0 }, expiresAt: window } } } },
        { $unwind: '$batches' },
        { $match: { 'batches.remaining': { $gt: 0 }, 'batches.expiresAt': window } },
        { $lookup: { from: 'courses', localField: 'courseId', foreignField: '_id', as: 'course', pipeline: [{ $project: { title: 1, deletedAt: 1 } }] } },
        { $project: { orgId: 1, courseId: 1, batch: '$batches', course: { $first: '$course' } } },
    ]);
    let created = 0;
    for (const row of rows) {
        const threshold = reminderThreshold(row.batch.expiresAt, now);
        if (!threshold || !row.course || row.course.deletedAt) continue;
        const owners = await ownersOf(row.orgId);
        if (!owners.length) continue;
        const title = row.course.title || 'a course';
        const unused = plural(row.batch.remaining, 'unused learner');
        const date = formatAccessDate(row.batch.expiresAt);
        const link = `/storeowner/my-courses/${row.courseId}`;
        const html = layoutEmail({
            heading: 'Learners expiring soon',
            greetingName: owners[0]?.name,
            bodyHtml: `<p style="margin:0 0 16px;"><strong>${escapeHtml(unused)}</strong> you bought for <strong>${escapeHtml(title)}</strong> expire on <strong>${escapeHtml(date)}</strong>.</p>
                <p style="margin:0 0 16px;">Assign the course to your learners before then — unused learners can't be assigned after they expire.</p>`,
            cta: { label: 'Assign learners', path: '/storeowner/assign-courses' },
        });
        const res = await notify({
            userIds: owners.map(o => o._id),
            type: 'seat_expiry',
            title: `${unused} for "${title}" expire ${inDaysText(row.batch.expiresAt, now)}`,
            message: `They expire on ${date}. Assign them to learners before then.`,
            link,
            dedupeKey: seatReminderKey(row.batch._id, threshold),
            email: { to: owners.map(o => o.email), subject: `${unused} for "${title}" expire on ${date}`, html },
        });
        created += res.created;
    }
    return created;
}

/** Assignments whose access ends soon, with an active learner and a course that still exists. */
async function assignmentsEndingSoon(now) {
    const rows = await CourseAssignment.find({ expiresAt: { $gt: now, $lte: reminderWindowEnd(now) } })
        .select('userId courseId organizationId expiresAt')
        .populate('userId', '_id name email status deletedAt selfOf')
        .populate('courseId', '_id title deletedAt')
        .lean();
    return rows.filter(r => r.userId && r.userId.status === 'active' && !r.userId.deletedAt && r.courseId && !r.courseId.deletedAt);
}

/** (b) The learner's own reminder (bell + email). */
async function remindLearner(a, threshold, now) {
    const title = a.courseId.title || 'your course';
    const date = formatAccessDate(a.expiresAt);
    const html = layoutEmail({
        heading: 'Your course access ends soon',
        greetingName: a.userId.name,
        bodyHtml: `<p style="margin:0 0 16px;">Your access to <strong>${escapeHtml(title)}</strong> ends on <strong>${escapeHtml(date)}</strong>.</p>
            <p style="margin:0 0 16px;">Finish the course before then. Certificates you have earned stay with you.</p>`,
        cta: { label: 'Continue learning', path: `/learner/courses/${a.courseId._id}` },
    });
    const res = await notify({
        userId: a.userId._id,
        type: 'access_expiry',
        title: `Your access to "${title}" ends ${inDaysText(a.expiresAt, now)}`,
        message: `You can keep learning until ${date}. Certificates you have earned stay with you.`,
        link: `/learner/courses/${a.courseId._id}`,
        dedupeKey: accessReminderKey(a._id, threshold),
        email: a.userId.email ? { to: a.userId.email, subject: `Your access to "${title}" ends on ${date}`, html } : null,
    });
    return res.created;
}

/** (b) One note per store owner listing their learners not listed before (planOwnerAccessNote). */
async function remindOwners(orgId, threshold, list, ownersOf) {
    const owners = await ownersOf(orgId);
    let created = 0;
    for (const owner of owners) {
        // Their own learner profile ("Learn myself") already gets the learner reminder (sent to
        // them), so it isn't listed again in their note about their learners.
        const items = list.filter(a => String(a.userId.selfOf || '') !== String(owner._id)).map(a => ({ _id: a._id, learnerId: a.userId._id, learnerName: a.userId.name || a.userId.email, courseTitle: a.courseId.title || 'a course', expiresAt: a.expiresAt }));
        if (!items.length) continue;
        const refs = items.map(i => ownerAccessRef(i._id, threshold));
        const covered = new Set(await Notification.distinct('refKeys', { recipient: owner._id, refKeys: { $in: refs } }));
        const note = planOwnerAccessNote({ orgId: String(orgId), threshold, items, covered });
        if (!note) continue;
        const res = await notify({ userId: owner._id, type: 'learner_access_expiry', link: '/storeowner/learner-usage', ...note });
        created += res.created;
    }
    return created;
}

/** (b) Learners whose access ends soon. @returns {{ learners: number, owners: number }} reminders added */
export async function remindAccessExpiry(now = new Date(), ownersOf = ownerLookup()) {
    const rows = await assignmentsEndingSoon(now);
    let learners = 0;
    let owners = 0;
    for (const { threshold, items } of groupByThreshold(rows, r => r.expiresAt, now)) {
        for (const a of items) learners += await remindLearner(a, threshold, now);
        const byOrg = new Map();
        for (const a of items) {
            if (!a.organizationId) continue;
            const key = String(a.organizationId);
            if (!byOrg.has(key)) byOrg.set(key, []);
            byOrg.get(key).push(a);
        }
        for (const [orgId, list] of byOrg) owners += await remindOwners(orgId, threshold, list, ownersOf);
    }
    return { learners, owners };
}

/**
 * Runs every reminder once. Safe to call again at any time (dedupe keys); a failing part is
 * logged and the other part still runs.
 * @returns {Promise<{ seats: number, learners: number, owners: number }>} reminders added
 */
export async function runExpiryReminders(now = new Date()) {
    const ownersOf = ownerLookup();
    const result = { seats: 0, learners: 0, owners: 0 };
    try {
        result.seats = await remindSeatExpiry(now, ownersOf);
    } catch (err) {
        console.error('[reminders] seat expiry reminders failed:', err.message);
    }
    try {
        Object.assign(result, await remindAccessExpiry(now, ownersOf));
    } catch (err) {
        console.error('[reminders] access expiry reminders failed:', err.message);
    }
    return result;
}
