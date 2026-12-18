import mongoose from 'mongoose';
import { isHomeworkDone } from '../topic_activity/topic_activity.model.js';

// ── What "complete" means for a learner's course ────────────────────────────
// ONE definition, used by every screen that shows a learner's course progress or
// completion (course player, My Courses, reports, dashboards, certificates). It is the
// rule the learner's own course page uses to finish chapters and issue the certificate:
//
//   • a lesson with a video  → done once watched to the end (Progress.completed)
//   • a quiz                  → done once passed (any passing attempt)
//   • an assignment           → done once a reviewer approved it (or an old "Mark as Done"
//                               record from before videos were required). A video waiting
//                               for review, or sent back for a re-upload, is NOT done.
//   • Zoom sessions and lessons without a video have no completion signal, so they are
//     not counted (the player treats them as done).
//
// Only live content counts: topics of the course's active chapters, as the player shows.
//
// Course progress % = items done / items counted, as a whole number (Math.round), but
// never 100% until every item is done and never 0% once one is — "100%" always means
// complete. A learner holding the certificate record is complete and at 100% for good,
// even when content is added to the course later (the certificate is permanent).
// Without the record a course is complete when every counted item is done; a course
// with nothing to count is complete only through the record (so a learner who never
// opened it doesn't count as having finished it).

const { ObjectId } = mongoose.Types;
const key = (...ids) => ids.map(id => String(id ?? '')).join('|');

/** A topic's kind, read the same way as the learner player's getTopicType. */
export const topicKind = (t) => {
  const vt = String(t?.video_type || '').toLowerCase().trim();
  if (vt === 'zoom_link') return 'zoom';
  if (vt === 'quiz' || vt === 'assignment') return vt;
  return 'lesson';
};

/**
 * The topics that count toward completion, by kind (ids as strings).
 * @param {Array<{ _id: any, video_type?: string, videoUrl?: string }>} topics live topics
 * @returns {{ lessons: string[], quizzes: string[], assignments: string[] }}
 */
export function countedItems(topics = []) {
  const items = { lessons: [], quizzes: [], assignments: [] };
  for (const t of topics) {
    const kind = topicKind(t);
    if (kind === 'lesson' && t.videoUrl) items.lessons.push(String(t._id));
    else if (kind === 'quiz') items.quizzes.push(String(t._id));
    else if (kind === 'assignment') items.assignments.push(String(t._id));
  }
  return items;
}

/** done of total as a whole %: 0 only when nothing is done, 100 only when everything is. */
export function completionPercent(done, total) {
  if (!total || done <= 0) return 0;
  if (done >= total) return 100;
  return Math.min(99, Math.max(1, Math.round((done / total) * 100)));
}

/** An empty "done" record: nothing watched, passed or approved. */
export const nothingDone = () => ({ watched: new Set(), passed: new Set(), approved: new Set() });

/**
 * One learner's progress on one course — or on one chapter, the same rule on its items.
 * @param {{ lessons: string[], quizzes: string[], assignments: string[] }} items countedItems()
 * @param {{ watched: Set<string>, passed: Set<string>, approved: Set<string> }} done topic ids finished
 * @param {boolean} [certified] the learner holds the course's certificate record
 * @returns {{ itemsDone: number, itemsTotal: number, percent: number, allDone: boolean, completed: boolean }}
 */
export function courseProgress(items, done, certified = false) {
  const itemsDone = items.lessons.filter(id => done.watched.has(id)).length
    + items.quizzes.filter(id => done.passed.has(id)).length
    + items.assignments.filter(id => done.approved.has(id)).length;
  const itemsTotal = items.lessons.length + items.quizzes.length + items.assignments.length;
  const allDone = itemsTotal > 0 && itemsDone === itemsTotal;
  return {
    itemsDone,
    itemsTotal,
    percent: certified ? 100 : completionPercent(itemsDone, itemsTotal),
    allDone,
    completed: Boolean(certified) || allDone,
  };
}

// ── Loading the facts from the database (many learners / courses at once) ───

const toIds = (list) => [...new Set((list || []).map(String))].filter(ObjectId.isValid).map(id => new ObjectId(id));

/**
 * Live content of courses: their active chapters (in order) and those chapters' topics.
 * @param {Array} courseIds
 * @returns {Promise<{ chapters: object[], topics: object[] }>}
 */
export async function loadLiveContent(courseIds) {
  const db = mongoose.connection.db;
  const ids = toIds(courseIds);
  if (!ids.length) return { chapters: [], topics: [] };
  const chapters = await db.collection('chapters')
    .find({ courseId: { $in: ids }, deletedAt: null, status: { $ne: 'inactive' } })
    .project({ courseId: 1, title: 1, order: 1 }).sort({ order: 1 }).toArray();
  const topics = chapters.length
    ? await db.collection('topics')
      .find({ courseId: { $in: ids }, deletedAt: null, chapterId: { $in: chapters.map(c => c._id) } })
      .project({ courseId: 1, chapterId: 1, video_type: 1, videoUrl: 1 }).toArray()
    : [];
  return { chapters, topics };
}

/**
 * Everything needed to apply the rule to many learner + course pairs in a few queries.
 * @param {{ userIds: Array, courseIds: Array }} scope
 * @returns {Promise<{
 *   chapters: object[], topics: object[],
 *   itemsOf: (courseId: any) => { lessons: string[], quizzes: string[], assignments: string[] },
 *   chapterItemsOf: (chapterId: any) => { lessons: string[], quizzes: string[], assignments: string[] },
 *   doneOf: (userId: any, courseId: any) => { watched: Set<string>, passed: Set<string>, approved: Set<string> },
 *   certificateOf: (userId: any, courseId: any) => object|null,
 *   progressOf: (userId: any, courseId: any) => ReturnType<typeof courseProgress>,
 * }>}
 */
export async function loadCompletionFacts({ userIds, courseIds }) {
  const db = mongoose.connection.db;
  const users = toIds(userIds);
  const courses = toIds(courseIds);
  const { chapters, topics } = await loadLiveContent(courses);

  const byCourse = new Map();
  const byChapter = new Map();
  const courseOfTopic = new Map();
  for (const t of topics) {
    byCourse.set(String(t.courseId), [...(byCourse.get(String(t.courseId)) || []), t]);
    byChapter.set(String(t.chapterId), [...(byChapter.get(String(t.chapterId)) || []), t]);
    courseOfTopic.set(String(t._id), String(t.courseId));
  }
  const itemsByCourse = new Map([...byCourse].map(([cid, list]) => [cid, countedItems(list)]));
  const itemsByChapter = new Map([...byChapter].map(([chid, list]) => [chid, countedItems(list)]));

  const all = [...itemsByCourse.values()];
  const lessonIds = toIds(all.flatMap(i => i.lessons));
  const quizIds = toIds(all.flatMap(i => i.quizzes));
  const homeworkIds = toIds(all.flatMap(i => i.assignments));
  const none = Promise.resolve([]);
  const [watched, passed, homework, certificates] = users.length ? await Promise.all([
    lessonIds.length
      ? db.collection('progresses').find({ userId: { $in: users }, topicId: { $in: lessonIds }, completed: true }).project({ userId: 1, topicId: 1 }).toArray()
      : none,
    quizIds.length
      ? db.collection('quiz_attempts').find({ userId: { $in: users }, topicId: { $in: quizIds }, passed: true }).project({ userId: 1, topicId: 1 }).toArray()
      : none,
    homeworkIds.length
      ? db.collection('topic_activities').find({ userId: { $in: users }, topicId: { $in: homeworkIds }, type: 'assignment_done' })
        .project({ userId: 1, topicId: 1, submission: 1, review: 1 }).toArray()
      : none,
    courses.length
      ? db.collection('course_completions').find({ userId: { $in: users }, courseId: { $in: courses } }).toArray()
      : none,
  ]) : [[], [], [], []];

  const done = new Map(); // userId|courseId → { watched, passed, approved }
  const doneFor = (userId, topicId) => {
    const k = key(userId, courseOfTopic.get(String(topicId)));
    if (!done.has(k)) done.set(k, nothingDone());
    return done.get(k);
  };
  watched.forEach(p => doneFor(p.userId, p.topicId).watched.add(String(p.topicId)));
  passed.forEach(a => doneFor(a.userId, a.topicId).passed.add(String(a.topicId)));
  homework.filter(isHomeworkDone).forEach(r => doneFor(r.userId, r.topicId).approved.add(String(r.topicId)));
  const certificate = new Map(certificates.map(c => [key(c.userId, c.courseId), c]));

  const emptyItems = { lessons: [], quizzes: [], assignments: [] };
  const itemsOf = (courseId) => itemsByCourse.get(String(courseId)) || emptyItems;
  const doneOf = (userId, courseId) => done.get(key(userId, courseId)) || nothingDone();
  const certificateOf = (userId, courseId) => certificate.get(key(userId, courseId)) || null;
  return {
    chapters,
    topics,
    itemsOf,
    chapterItemsOf: (chapterId) => itemsByChapter.get(String(chapterId)) || emptyItems,
    doneOf,
    certificateOf,
    progressOf: (userId, courseId) => courseProgress(itemsOf(courseId), doneOf(userId, courseId), Boolean(certificateOf(userId, courseId))),
  };
}

/**
 * One learner's progress on one course, with each chapter's — what the course player,
 * the learner's certificate page and the store owner's learner page show.
 * @returns {Promise<ReturnType<typeof courseProgress> & { chapters: Array<{ chapterId: string } & ReturnType<typeof courseProgress>> }>}
 */
export async function getLearnerCourseProgress({ userId, courseId }) {
  const facts = await loadCompletionFacts({ userIds: [userId], courseIds: [courseId] });
  const done = facts.doneOf(userId, courseId);
  const record = facts.certificateOf(userId, courseId);
  return {
    ...facts.progressOf(userId, courseId),
    chapters: facts.chapters.map(ch => ({
      chapterId: String(ch._id),
      ...courseProgress(facts.chapterItemsOf(ch._id), done, chapterCertified(record, ch._id)),
    })),
  };
}

/**
 * A chapter the course held when the certificate was issued stays complete; one the admin
 * added afterwards has its own progress (the player shows it as "Added after completion").
 */
export const chapterCertified = (record, chapterId) =>
  Boolean(record) && (record.chapterIds || []).some(id => String(id) === String(chapterId));
