// The course builder saves a quiz's settings on its Topic (Topic.quizSettings)
// as loosely-typed form values ('20', 'Minutes', …). This turns them into the
// rules the learner's quiz actually follows. Quizzes saved before a field
// existed get the defaults below.

// Defaults for any setting a quiz was saved without — same values as the
// course builder's DEFAULT_QUIZ_SETTINGS.
export const DEFAULT_PASSING_GRADE = 20;
export const DEFAULT_TIME_LIMIT_MINUTES = 60;
export const DEFAULT_ATTEMPTS_ALLOWED = 20;
export const DEFAULT_MAX_QUESTIONS = 20;

const toInt = (v, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const UNIT_SECONDS = { seconds: 1, minutes: 60, hours: 3600 };

const isWholeFromOne = (v, max = Infinity) => /^\d+$/.test(String(v).trim()) && Number(v) >= 1 && Number(v) <= max;

/** Why a quiz's settings can't be saved ('' when they can). Only the values sent are checked. */
export function quizSettingsError(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  if (s.passingGrade !== undefined && !isWholeFromOne(s.passingGrade, 100)) {
    return 'Passing Percentage must be a whole number from 1 to 100.';
  }
  if (s.maxQuestions !== undefined && !isWholeFromOne(s.maxQuestions)) {
    return 'Number of Questions to Answer must be a whole number, 1 or more.';
  }
  return '';
}

/**
 * @param {object|null|undefined} raw Topic.quizSettings
 * @returns {{
 *   timeLimitSeconds: number,   // 0 = no time limit
 *   hideQuizTime: boolean,
 *   attemptsAllowed: number,    // 0 = unlimited
 *   passingGrade: number,       // percent, 1–100
 *   maxQuestions: number,       // number of questions asked (quiz_minimum.js); 0 (saved before 1 was required) = every selected question
 *   quizAutoStart: boolean,
 *   questionLayout: 'single' | 'all',
 *   questionOrder: 'random' | 'sequential',
 *   hideQuestionNumber: boolean,
 * }}
 */
export function normalizeQuizSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const unit = UNIT_SECONDS[String(s.timeUnit || 'Minutes').toLowerCase()] || 60;
  return {
    timeLimitSeconds:   s.timeLimit === undefined || s.timeLimit === null || s.timeLimit === ''
      ? DEFAULT_TIME_LIMIT_MINUTES * 60
      : toInt(s.timeLimit, 0) * unit,
    hideQuizTime:       s.hideQuizTime === true,
    attemptsAllowed:    0, // the "Attempts Allowed" setting was removed — attempts are unlimited
    passingGrade:       Math.max(1, Math.min(100, toInt(s.passingGrade, DEFAULT_PASSING_GRADE))),
    maxQuestions:       toInt(s.maxQuestions, DEFAULT_MAX_QUESTIONS),
    quizAutoStart:      s.quizAutoStart === true,
    questionLayout:     s.questionLayout === 'all' ? 'all' : 'single',
    questionOrder:      s.questionOrder === 'random' ? 'random' : 'sequential',
    hideQuestionNumber: s.hideQuestionNumber === true,
  };
}
