// Pure helpers (no database) for expired course records (expired_course.model.js).

const toDate = (v) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * The run that ended, from the learner's assignments of one course (normally one; older data
 * may hold duplicates): the latest assigned one's dates and organization.
 * @param {Array<{ attemptedAt?: any, expiresAt?: any, organizationId?: any }>} assignments
 * @returns {{ assignedAt: Date|null, expiresAt: Date|null, organizationId: any }|null}
 */
export function endedRun(assignments = []) {
    if (!assignments.length) return null;
    const latest = [...assignments].sort((a, b) => (toDate(b.attemptedAt)?.getTime() || 0) - (toDate(a.attemptedAt)?.getTime() || 0))[0];
    return {
        assignedAt: toDate(latest.attemptedAt),
        expiresAt: toDate(latest.expiresAt),
        organizationId: latest.organizationId ?? null,
    };
}

/**
 * What to keep of a run from its learner progress report row (my_progress_report.service.js):
 * the fields the learner course card reads. No row (nothing recorded) → a not-started run.
 * @param {object|null|undefined} row
 */
export function runSnapshot(row) {
    if (!row) return { progress: 0, status: 'not_started', completedAt: null, chapters: null, chaptersDone: null, quizzes: 0, quizPassed: 0, avgBestScore: null, phases: {} };
    return {
        progress: Number(row.progress) || 0,
        status: row.status || 'not_started',
        completedAt: toDate(row.completedAt),
        chapters: row.chapters ?? null,
        chaptersDone: row.chaptersDone ?? null,
        quizzes: row.quizzes ?? 0,
        quizPassed: row.quizPassed ?? 0,
        avgBestScore: row.avgBestScore ?? null,
        phases: row.phases || {},
    };
}
