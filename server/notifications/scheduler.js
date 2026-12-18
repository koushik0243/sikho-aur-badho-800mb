import cron from 'node-cron';
import CourseAssignment from '../course_assignments/course_assignment.model.js';
import { ensureNotificationIndexes } from './notification.service.js';
import { runExpiryReminders } from './expiry_reminders.js';

// Daily expiry reminders (expiry_reminders.js) at 09:00 in the business time zone.
//   EXPIRY_REMINDER_CRON   cron expression (default '0 9 * * *')
//   APP_TIME_ZONE          time zone for it (default Asia/Kolkata)
//   DISABLE_REMINDER_CRON  'true' turns the job off (e.g. a second server pointed at the same DB)
//
// It also runs once shortly after the server starts (QA G9/E1): a server that was down or
// restarted over 09:00 would otherwise skip that day's reminders. Dedupe keys make the extra
// run safe — a reminder already sent is never sent again.
//
// Only ONE process schedules it: under cluster.js only worker 0 (WORKER_INDEX '0'); a single
// process (npm run start:single / dev) has no WORKER_INDEX and runs it. Even if two servers do
// run it, every reminder has a dedupe key, so nothing is sent twice.

const DEFAULT_SCHEDULE = '0 9 * * *';
const STARTUP_RUN_DELAY_MS = 60 * 1000; // after the database connection and indexes settle

export const isSchedulerWorker = (env = process.env) => !env.WORKER_INDEX || env.WORKER_INDEX === '0';

async function runOnce() {
    const started = Date.now();
    try {
        const r = await runExpiryReminders(new Date());
        console.log(`[reminders] expiry reminders added: ${r.seats} seat, ${r.learners} learner, ${r.owners} store owner (${Date.now() - started} ms)`);
    } catch (err) {
        console.error('[reminders] run failed:', err.message);
    }
}

/** Starts the daily job on the scheduler worker only. @returns the cron task, or null when not started */
export function startNotificationScheduler() {
    if (!isSchedulerWorker() || process.env.DISABLE_REMINDER_CRON === 'true') return null;
    const schedule = String(process.env.EXPIRY_REMINDER_CRON || DEFAULT_SCHEDULE).trim();
    if (!cron.validate(schedule)) {
        console.error(`[reminders] EXPIRY_REMINDER_CRON "${schedule}" is not a valid cron expression; reminders are off.`);
        return null;
    }
    // Indexes the dedupe and the reminder query rely on (production skips autoIndex, db.js).
    void ensureNotificationIndexes();
    CourseAssignment.createIndexes().catch(err => console.error('[reminders] course_assignments indexes:', err.message));
    // Catch-up run: reminders missed while the server was down go out now.
    setTimeout(runOnce, STARTUP_RUN_DELAY_MS).unref();
    return cron.schedule(schedule, runOnce, {
        name: 'expiry-reminders',
        timezone: process.env.APP_TIME_ZONE || 'Asia/Kolkata',
        noOverlap: true,
    });
}
