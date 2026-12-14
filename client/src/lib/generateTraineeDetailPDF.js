import { dateLabel, todayYMD } from '../Components/SuperAdmin/Reports/reportFormat';
import { TRAINEE_STATUS, percentText } from '../Components/SuperAdmin/Reports/traineeData';
import { CHAPTER_STATUS, QUIZ_RESULT } from '../Components/StoreOwner/Reports/employeeProgressData';
import { ASSIGNMENT_STATUS } from '../Components/SuperAdmin/Reports/LearnerReportView';
import { createReportPdf } from './reportPdf';

const pr = v => percentText(v).replace('—', '-');
const STATUS_RGB = new Map(Object.values(TRAINEE_STATUS).map(v => [v.label, v.rgb]));
const RESULT_RGB = new Map(Object.values(QUIZ_RESULT).map(v => [v.label, v.rgb]));
const ASSIGNMENT_RGB = new Map(Object.values(ASSIGNMENT_STATUS).map(v => [v.label, v.rgb]));
const slug = (v) => String(v || 'learner').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'learner';

/**
 * Builds the one-learner Trainee report (the same data as the page) as an A4 PDF; output 'save' (default) downloads it, 'blob' returns { blob, filename }.
 * @param {object} report response of GET /report/trainees/:learnerId (with ?courseId=: one course, report.course set)
 * @param {{ output?: 'save' | 'blob', label?: string }} opts  label: what the learner is called in the title and file name
 */
export async function generateTraineeDetailPDF(report, { output, label = 'Trainee' } = {}) {
  const { learner: l, totals: t } = report;
  const course = report.course || null;
  const pdf = await createReportPdf({
    title: `${label}: ${l.name}`,
    subtitle: [course && `Course: ${course.title}`, l.email, l.organization].filter(Boolean).join('   |   ') || 'Learner',
    rightLines: [`Generated ${dateLabel(report.generatedAt || new Date())}`, `Last activity ${l.lastActivity ? dateLabel(l.lastActivity) : 'never'}`],
  });

  pdf.tiles([
    ['Courses', String(t.courses)],
    ['Completed', String(t.completed)],
    ['Avg progress', pr(t.avgProgress)],
    ['Chapters done', `${t.chaptersDone} of ${t.chapters}`],
    ['Quizzes', `${t.testsPassed} passed, ${t.testsFailed} not yet`],
  ]);
  pdf.note(`Account ${l.accountStatus}${l.empId ? `   |   Employee ID ${l.empId}` : ''}   |   Joined ${l.joinedAt ? dateLabel(l.joinedAt) : '-'}   |   Last sign-in ${l.lastLoginAt ? dateLabel(l.lastLoginAt) : 'not recorded'}   |   Average best quiz score ${pr(t.avgBestScore)}   |   ${t.certificates} certificate${t.certificates === 1 ? '' : 's'}`);

  pdf.section('Enrolled courses');
  pdf.table(
    [{ label: 'Course', width: 44, wrap: true }, { label: 'Enrolled', width: 22 }, { label: 'Progress', width: 18, align: 'right' },
      { label: 'Status', width: 22, color: v => STATUS_RGB.get(v) }, { label: 'Chapters', width: 18, align: 'right' }, { label: 'Quizzes', width: 20, align: 'right' },
      { label: 'Avg best', width: 17, align: 'right' }, { label: 'Completed' }],
    report.courses.map(c => [c.course, dateLabel(c.enrolledAt), `${c.progress}%`, TRAINEE_STATUS[c.status]?.label || c.status, `${c.chaptersDone}/${c.chapters}`,
      c.quizzes ? `${c.quizPassed}/${c.quizzes}` : '-', pr(c.avgBestScore), c.completedAt ? dateLabel(c.completedAt) : '-']),
    'Not enrolled in any course.',
  );
  pdf.note(`Dropout = not completed and no learning activity for ${report.dropoutDays}+ days. Quizzes = chapter quizzes passed of all chapter quizzes.`);
  if (course) {
    const row = report.courses.find(c => c.courseId === course.courseId);
    const ended = course.expiresAt && new Date(course.expiresAt) < new Date();
    pdf.note([
      `Assigned ${course.assignedAt ? dateLabel(course.assignedAt) : '-'}`,
      `${ended ? 'Access ended' : 'Access until'} ${course.expiresAt ? dateLabel(course.expiresAt) : 'no expiry'}`,
      `Aptitude ${row?.aptitude ? `${row.aptitude.level}${row.aptitude.score !== null ? ` ${row.aptitude.score}%` : ''}` : 'not taken'}`,
      `Certificate ${row?.certificate ? 'earned' : 'not yet'}`,
    ].join('   |   '));
  }

  const oneCourse = report.courses.length <= 1;
  pdf.section('Chapter-wise progress');
  pdf.table(
    [...(oneCourse ? [] : [{ label: 'Course', width: 34, wrap: true }]), { label: 'Chapter', width: oneCourse ? 62 : 40, wrap: true },
      { label: 'Lessons', width: 18, align: 'right' }, { label: 'Quiz', width: 20, color: v => RESULT_RGB.get(v) }, { label: 'Best', width: 14, align: 'right' },
      { label: 'Tries', width: 14, align: 'right' }, { label: 'Progress', width: 18, align: 'right' }, { label: 'Status' }],
    report.chapters.map(c => [...(oneCourse ? [] : [c.course]), c.chapter, c.lessons ? `${c.lessonsDone}/${c.lessons}` : '-', QUIZ_RESULT[c.result]?.label || c.result,
      c.bestScore === null ? '-' : `${c.bestScore}%`, c.quizzes ? String(c.attempts) : '-', `${c.progress}%`, CHAPTER_STATUS[c.status] || c.status]),
    'No chapters in the enrolled courses.',
  );

  pdf.section('Quiz results');
  pdf.table(
    [{ label: 'Quiz', width: 40, wrap: true }, { label: 'Chapter', width: 36, wrap: true }, { label: 'Tries', width: 14, align: 'right' },
      { label: 'Best', width: 15, align: 'right' }, { label: 'Last', width: 15, align: 'right' }, { label: 'Pass mark', width: 19, align: 'right' },
      { label: 'Result', width: 19, color: v => RESULT_RGB.get(v) }, { label: 'Last attempt' }],
    report.tests.map(q => [q.quiz, `${q.chapter} (${q.course})`, String(q.attempts), `${q.bestScore}%`, `${q.lastScore}%`, q.passMark === null ? '-' : `${q.passMark}%`,
      q.passed ? 'Passed' : 'Failed', q.lastAt ? dateLabel(q.lastAt) : '-']),
    'No quiz attempts yet.',
  );

  if (course) {
    pdf.section('Assignments');
    pdf.table(
      [{ label: 'Assignment', width: 46, wrap: true }, { label: 'Chapter', width: 38, wrap: true }, { label: 'Videos', width: 15, align: 'right' },
        { label: 'Approved / rejected', width: 30 }, { label: 'Result', width: 30, color: v => ASSIGNMENT_RGB.get(v) }, { label: 'Last upload' }],
      course.assignments.map(a => [a.title, a.chapter, a.videos ? String(a.videos) : '-', a.videos ? `${a.videosApproved} / ${a.videosRejected}` : '-',
        ASSIGNMENT_STATUS[a.status]?.label || a.status, a.lastUploadAt ? dateLabel(a.lastUploadAt) : '-']),
      'This course has no homework assignments.',
    );
  }

  const courseSlug = course ? `_${slug(course.title)}` : '';
  return pdf.save(`${label.toLowerCase()}_${slug(l.name)}${courseSlug}_${todayYMD()}.pdf`, output);
}
