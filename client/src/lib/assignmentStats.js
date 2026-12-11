// Learner & course-assignment totals (GET course-assignment/stats, server
// course_assignments/assignment_stats.js), as the tiles on the learner management pages
// show them: store owner Users and super admin User Course Assignments.

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * @param {{ learners: number, assignments: number, learnersWithCourses: number,
 *   learnersWithoutCourses: number, coursesAssigned: number, coursesForAllLearners: number }|null} stats
 *   null while loading (values show as "—")
 * @param {{ learnersHint?: string }} [opts]  learnersHint — add a "Total learners" tile first, with
 *   this hint (pages that don't already show the total, e.g. "In all organizations")
 * @returns {{ key: string, label: string, value: number|string, hint: string, tone: string }[]}
 */
export function assignmentTiles(stats, { learnersHint = '' } = {}) {
  const st = stats || null;
  const v = (n) => (st ? n : '—');
  const pct = (n) => (st?.learners ? Math.round((n / st.learners) * 100) : 0);
  const avg = st?.learners ? Math.round((st.assignments / st.learners) * 10) / 10 : 0;

  const tiles = [
    {
      key: 'assignments',
      label: 'Course assignments',
      value: v(st?.assignments),
      hint: !st ? '' : st.assignments
        ? `${plural(st.coursesAssigned, 'course')} · avg ${avg} per learner`
        : 'No course assigned yet',
      tone: 'info',
    },
    {
      key: 'withCourses',
      label: 'Learners with a course',
      value: v(st?.learnersWithCourses),
      hint: !st ? '' : `${pct(st.learnersWithCourses)}% of ${plural(st.learners, 'learner')}`,
      tone: 'good',
    },
    {
      key: 'withoutCourses',
      label: 'Learners without a course',
      value: v(st?.learnersWithoutCourses),
      hint: !st ? '' : st.learnersWithoutCourses ? 'Not assigned any course yet' : 'Every learner has a course',
      tone: st?.learnersWithoutCourses ? 'warn' : '',
    },
    {
      key: 'forAll',
      label: 'Assigned to all learners',
      value: v(st?.coursesForAllLearners),
      hint: !st ? '' : st.learners
        ? `${st.coursesForAllLearners === 1 ? 'course' : 'courses'} every learner has`
        : 'No learners yet',
      tone: '',
    },
  ];
  if (!learnersHint) return tiles;
  return [{
    key: 'learners',
    label: 'Total learners',
    value: v(st?.learners),
    hint: st ? learnersHint : '',
    tone: '',
  }, ...tiles];
}
