import { dateLabel, todayYMD } from '../Components/SuperAdmin/Reports/reportFormat';
import { TRAINEE_STATUS, percentText } from '../Components/SuperAdmin/Reports/traineeData';
import { CHAPTER_STATUS, QUIZ_RESULT } from '../Components/StoreOwner/Reports/employeeProgressData';
import { createReportPdf } from './reportPdf';

const pr = v => percentText(v).replace('—', '-');
const STATUS_RGB = new Map(Object.values(TRAINEE_STATUS).map(v => [v.label, v.rgb]));
const RESULT_RGB = new Map(Object.values(QUIZ_RESULT).map(v => [v.label, v.rgb]));
const slug = (v) => String(v || 'learner').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'learner';

/**
 * Builds the one-learner Trainee report (the same data as the page) as an A4 PDF; output 'save' (default) downloads it, 'blob' returns { blob, filename }.
 * @param {object} report response of GET /report/trainees/:learnerId
 * @param {{ output?: 'save' | 'blob' }} opts
 */
export async function generateTraineeDetailPDF(report, { output } = {}) {
  const { learner: l, totals: t } = report;
  const pdf = await createReportPdf({
    title: `Trainee: ${l.name}`,
    subtitle: [l.email, l.organization].filter(Boolean).join('   |   ') || 'Learner',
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

  return pdf.save(`trainee_${slug(l.name)}_${todayYMD()}.pdf`, output);
}
