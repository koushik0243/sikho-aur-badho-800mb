// One-off: fills in the length of lesson videos uploaded before durations were saved, then
// stores every course's total lesson-video length (Course.lessonDurationSec).
//
// 1. Lessons whose video is a local upload and whose stored duration is 0:0:0 are measured
//    from the file itself (ffmpeg) and get duration_hr / duration_min / duration_sec.
//    External videos (YouTube, Vimeo, …) and missing files are listed and left alone.
// 2. Every course that isn't deleted gets lessonDurationSec recalculated.
//
//   node scripts/backfill-lesson-durations.mjs          # dry run — shows what would change
//   node scripts/backfill-lesson-durations.mjs --apply  # writes it
import 'dotenv/config';
import mongoose from 'mongoose';
import Topic from '../topics/topic.model.js';
import Course from '../courses/course.model.js';
import { inspectVideo, durationFields, resolveUploadPath } from '../_helpers/videoConvert.js';
import { lessonDurationByCourse, refreshCourseDuration } from '../courses/course_duration.js';

const apply = process.argv.includes('--apply');
const uri = process.env.MONGO_DB_URI || process.env.MONGO_URI || process.env.MONGODB_URI;
if (!uri) { console.error('No MongoDB URI in .env'); process.exit(1); }

const NO_LENGTH = { $in: [null, '', '0', '00'] };
const fmt = (s) => `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${Math.round(s % 60)}s`;

async function measureLessons() {
  const lessons = await Topic.find({
    deletedAt: null, video_type: { $nin: ['quiz', 'zoom_link', 'assignment'] },
    videoUrl: { $nin: [null, ''] },
    duration_hr: NO_LENGTH, duration_min: NO_LENGTH, duration_sec: NO_LENGTH,
  }).select('title videoUrl courseId').lean();
  console.log(`Lesson videos without a stored length: ${lessons.length}`);
  let filled = 0;
  for (const t of lessons) {
    const file = resolveUploadPath(t.videoUrl);
    if (!file) { console.log(`  skip  "${t.title}" — not a local upload or the file is missing (${t.videoUrl})`); continue; }
    try {
      const { durationSec } = await inspectVideo(file);
      if (!(durationSec > 0)) { console.log(`  skip  "${t.title}" — ffmpeg could not tell its length`); continue; }
      const fields = durationFields(durationSec);
      console.log(`  ${apply ? 'set ' : 'would set'}  "${t.title}" → ${fmt(durationSec)}`);
      if (apply) await Topic.updateOne({ _id: t._id }, { $set: fields });
      filled += 1;
    } catch (err) {
      console.log(`  skip  "${t.title}" — ${err.message}`);
    }
  }
  return filled;
}

async function storeCourseTotals() {
  const courses = await Course.find({ deletedAt: null }).select('title lessonDurationSec').lean();
  const ids = courses.map(c => c._id);
  // In a dry run the lessons above aren't written yet, so these totals leave them out.
  const totals = apply ? await refreshCourseDuration(ids) : await lessonDurationByCourse(ids);
  console.log(`\nCourse totals (${courses.length} courses)${apply ? '' : ' — dry run, lessons above not counted yet'}:`);
  for (const c of courses) {
    const now = totals.get(String(c._id)) || 0;
    console.log(`  ${fmt(now).padStart(12)}  ${c.title}${(c.lessonDurationSec ?? null) === now ? '' : `  (was ${c.lessonDurationSec ?? 'not stored'})`}`);
  }
}

await mongoose.connect(uri);
try {
  const filled = await measureLessons();
  await storeCourseTotals();
  console.log(`\n${apply ? 'Done' : 'Dry run'}: ${filled} lesson length(s) ${apply ? 'filled in' : 'to fill in'}.${apply ? '' : ' Run with --apply to write.'}`);
} finally {
  await mongoose.disconnect();
}
