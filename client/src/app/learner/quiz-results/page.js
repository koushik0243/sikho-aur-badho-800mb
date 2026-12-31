'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_PASSING_GRADE } from '../../../Components/Learner/quizSettings';
import aptitudeStyles from '../aptitude-results/AptitudeResults.module.css';
import quizStyles from './QuizResults.module.css';
import { withLearnerKit } from '../../../Components/Learner/LearnerKit/LearnerKit';
import {
  getList, BackArrow, LIST_ICON, ALERT_ICON, FilterSelect, EmptyState,
  useLearnerCourses, useCourseChapters, chapterOptions,
} from '../../../Components/Learner/Results/ResultsKit';

// Same look as Aptitude Results (its styles), plus pass / fail colours and a second filter.
const s = withLearnerKit(aptitudeStyles, quizStyles);

// An answer at or above this share of its marks counts as correct (as on Aptitude Results).
const CORRECT_PCT = 60;

const CheckIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
  </svg>
);

const XIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
  </svg>
);

const QuoteIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13">
    <path d="M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179zm10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179z" />
  </svg>
);

const BreakdownIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
    <path fillRule="evenodd" d="M2 4a2 2 0 012-2h8a2 2 0 012 2v12a2 2 0 002 2H4a2 2 0 01-2-2V4zm3 1h6a1 1 0 010 2H5a1 1 0 010-2zm0 3h6a1 1 0 010 2H5a1 1 0 010-2zm0 3h4a1 1 0 010 2H5a1 1 0 010-2z" clipRule="evenodd" />
    <path d="M12 2h2a2 2 0 012 2v13.5a1.5 1.5 0 01-3 0V4a2 2 0 00-1-1.732z" />
  </svg>
);

const QuizIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="24" height="24">
    <path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z" />
    <path fillRule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm9.707 5.707a1 1 0 00-1.414-1.414L9 12.586l-1.293-1.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
  </svg>
);

function fmtDateTime(d) {
  if (!d) return '—';
  const date = new Date(d);
  return `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · ${date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Summary row: quiz name, score circle, pass / fail, counts. */
function ResultCard({ attempt, courseTitle, counts }) {
  const score = Number(attempt.totalScore || 0);
  const tone = attempt.passed === true ? 'passed' : 'failed';
  const topicTitle = attempt.topicId?.title || 'Quiz';
  const chapterTitle = attempt.chapterId?.title || '';
  return (
    <div className={`${s.resultCard} ${s[`resultCard_${tone}`]}`}>
      <div className={s.resultLeft}>
        <span className={`${s.resultLevelIcon} ${s[`status_${tone}`]}`}>{QuizIcon}</span>
        <div>
          <h2 className={s.resultTitle}>{chapterTitle ? `${chapterTitle} — ${topicTitle}` : topicTitle}</h2>
          <p className={s.resultCourse}>{courseTitle || 'Course'}</p>
          <p className={s.attemptDate}>{fmtDateTime(attempt.createdAt)}</p>
        </div>
      </div>

      <div className={s.resultDivider} />

      <div className={s.resultMiddle}>
        <div className={`${s.scoreCircle} ${s[`scoreCircle_${tone}`]}`}>
          <span className={s.scoreNum}>{score}</span>
          <span className={s.scoreOutOf}>/ 100</span>
        </div>
        <span className={`${s.levelBadge} ${s[`status_${tone}`]}`}>{tone === 'passed' ? 'Passed' : 'Failed'}</span>
      </div>

      <div className={s.resultDivider} />

      <div className={s.resultRight}>
        <div className={s.statsCol}>
          <div className={s.stat}>
            <span className={s.statVal}>{counts.correct}/{counts.total}</span>
            <span className={s.statLbl}>Correct</span>
          </div>
          <div className={s.stat}>
            <span className={s.statVal}>{counts.skipped}</span>
            <span className={s.statLbl}>Skipped</span>
          </div>
          <div className={s.stat}>
            <span className={s.statVal}>{attempt.passingGrade ?? DEFAULT_PASSING_GRADE}%</span>
            <span className={s.statLbl}>Passing Percentage</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** One question: the learner's answer next to the reference answer. */
function QuestionCard({ answer, index, expected, withheld }) {
  const skipped = answer.status === 'skipped';
  const pct = answer.maxScore > 0 ? Math.round((answer.aiScore / answer.maxScore) * 100) : 0;
  const isCorrect = !skipped && pct >= CORRECT_PCT;
  return (
    <div className={`${s.qCard} ${isCorrect ? s.qCardOk : s.qCardWeak}`}>
      <div className={s.qCardHead}>
        <span className={`${s.qIconCircle} ${isCorrect ? s.qIconOk : s.qIconWrong}`}>{isCorrect ? CheckIcon : XIcon}</span>
        <span className={s.qText}>Q{index + 1} — {answer.questionText || 'Question'}</span>
        <span className={`${s.qScorePill} ${isCorrect ? s.qScorePillOk : s.qScorePillWrong}`}>{skipped ? 'Skipped' : `${pct}%`}</span>
      </div>
      <div className={s.qAnswers}>
        <div className={s.qAnswerBlock}>
          <span className={s.qAnswerLabel}>Expected Answer</span>
          <p className={s.qAnswerText}>{expected === null ? 'Loading…' : (expected || <em>{withheld ? 'Shown after you pass this quiz' : 'Not available'}</em>)}</p>
        </div>
        <div className={s.qAnswerBlock}>
          <span className={s.qAnswerLabel}>Your Answer</span>
          {skipped
            ? <p className={s.qSkipped}>No answer provided.</p>
            : <p className={s.qAnswerText}>{answer.userAnswer || <em>No answer recorded.</em>}</p>}
        </div>
      </div>
      {/* A skipped question already says "No answer provided." above. */}
      {!skipped && answer.aiFeedback && <p className={s.qFeedback}>{QuoteIcon} {answer.aiFeedback}</p>}
    </div>
  );
}

/** The courses with a quiz taken (the page opens on the first of them). */
const coursesWithQuizzes = (report) => new Set((report.tests || []).map(x => String(x.courseId)));

export default function QuizResultsPage() {
  const router = useRouter();
  const { courses, selectedCourse, setSelectedCourse } = useLearnerCourses(coursesWithQuizzes);
  const { chapters, loading: loadingChapters } = useCourseChapters(selectedCourse);

  // Each load remembers what it was for, so "loading" is simply "not loaded for this pick yet".
  const [selectedChapter, setSelectedChapter] = useState('');
  const [attemptData, setAttemptData] = useState({ key: '', list: [] });
  const [answerData, setAnswerData] = useState({ quizId: '', byId: {} });

  // This learner's attempts, newest first: the whole course, or one chapter.
  const attemptsKey = `${selectedCourse}|${selectedChapter}`;
  useEffect(() => {
    if (!selectedCourse) return undefined;
    let cancelled = false;
    const chapterParam = selectedChapter ? `&chapterId=${selectedChapter}` : '';
    getList(`quiz-attempt/course?courseId=${selectedCourse}${chapterParam}`).then(list => {
      if (!cancelled) setAttemptData({ key: `${selectedCourse}|${selectedChapter}`, list });
    });
    return () => { cancelled = true; };
  }, [selectedCourse, selectedChapter]);

  const loadingCourses = courses === null;
  const loadingResults = Boolean(selectedCourse) && attemptData.key !== attemptsKey;
  const attempts = loadingResults ? [] : attemptData.list;
  const latest = attempts[0] ?? null;
  const quizId = String(latest?.topicId?._id || latest?.topicId || '');

  // The quiz's reference answers, for "Expected Answer".
  useEffect(() => {
    if (!quizId) return undefined;
    let cancelled = false;
    getList(`quiz-questions/list?quizId=${quizId}`).then(list => {
      if (!cancelled) setAnswerData({ quizId, byId: Object.fromEntries(list.map(q => [String(q._id), q.answer])) }); // undefined: not sent until passed
    });
    return () => { cancelled = true; };
  }, [quizId]);
  const expectedById = answerData.quizId === quizId ? answerData.byId : null; // null while loading

  const activeCourse = (courses || []).find(c => String(c._id) === selectedCourse);
  const answers = Array.isArray(latest?.answers) ? latest.answers : [];
  const correct = answers.filter(a => a.status !== 'skipped' && a.maxScore > 0 && (a.aiScore / a.maxScore) * 100 >= CORRECT_PCT).length;
  const skipped = answers.filter(a => a.status === 'skipped').length;
  const counts = { correct, skipped, wrong: Math.max(0, answers.length - correct - skipped), total: answers.length };

  function chooseCourse(id) {
    setSelectedCourse(id);
    setSelectedChapter('');
  }

  return (
    <div className={s.page}>

      <button
        className={s.backBtn}
        onClick={() => router.push(selectedCourse ? `/learner/courses/${selectedCourse}` : '/learner/courses')}
      >
        {BackArrow} Back to {selectedCourse ? 'Course' : 'Courses'}
      </button>

      {/* ── Filter bar ── */}
      <div className={s.filterCard}>
        <div className={s.filterLeft}>
          <p className={s.filterMeta}>My Progress</p>
          <h2 className={s.filterTitle}>Quiz Results</h2>
        </div>
        <div className={s.filterGroups}>
          <FilterSelect
            styles={s}
            label="Course"
            value={selectedCourse}
            onChange={chooseCourse}
            disabled={loadingCourses}
            placeholder={loadingCourses ? 'Loading courses…' : '— Select a course —'}
            options={(courses || []).map(c => ({ value: String(c._id), label: c.title || 'Untitled Course' }))}
          />
          <FilterSelect
            styles={s}
            label="Chapter"
            value={selectedChapter}
            onChange={setSelectedChapter}
            disabled={!selectedCourse || loadingChapters}
            placeholder={!selectedCourse ? '— Select a course first —' : loadingChapters ? 'Loading chapters…' : '— All chapters —'}
            options={chapterOptions(chapters)}
          />
        </div>
      </div>

      {!selectedCourse && (
        <EmptyState styles={s} icon={LIST_ICON} title="Select a course to view your quiz results" sub="Choose a course, and a chapter if you like, from the filters above." />
      )}

      {selectedCourse && loadingResults && (
        <div className={s.loadingWrap}><div className={s.spinner} /></div>
      )}

      {selectedCourse && !loadingResults && !latest && (
        <EmptyState
          styles={s}
          icon={ALERT_ICON}
          title="No quiz taken yet"
          sub={selectedChapter
            ? 'No quiz attempt found for this chapter.'
            : `No quiz attempt found for "${activeCourse?.title || 'this course'}".`}
        />
      )}

      {selectedCourse && !loadingResults && latest && (
        <>
          {attempts.length > 1 && (
            <div className={s.attemptsBanner}>
              <svg viewBox="0 0 20 20" fill="currentColor" width="15" height="15">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
              </svg>
              Showing latest of {attempts.length} attempts for this {selectedChapter ? 'chapter' : 'course'}
            </div>
          )}

          <ResultCard attempt={latest} courseTitle={activeCourse?.title} counts={counts} />

          {answers.length > 0 && (
            <div className={s.breakdownCard}>
              <div className={s.breakdownHead}>
                <span className={s.breakdownIcon}>{BreakdownIcon}</span>
                <div>
                  <h3 className={s.breakdownTitle}>Question Answers</h3>
                  <p className={s.breakdownSub}>{counts.correct} correct · {counts.wrong} incorrect · {counts.skipped} skipped</p>
                </div>
              </div>
              <div className={s.qGrid}>
                {answers.map((a, i) => (
                  <QuestionCard
                    key={String(a.questionId || i)}
                    answer={a}
                    index={i}
                    expected={expectedById === null ? null : (expectedById[String(a.questionId)] || '')}
                    withheld={expectedById !== null && String(a.questionId) in expectedById && expectedById[String(a.questionId)] === undefined}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
