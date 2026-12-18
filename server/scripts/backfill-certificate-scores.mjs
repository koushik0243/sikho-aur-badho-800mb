// Stamps the certificate score on course_completions records (QA #8: one certificate score
// for every viewer). The score is the average of the learner's best score on each quiz the
// course held when the certificate was issued, as a whole % (course_completions/certificate_score.js);
// null for a course without quizzes. New certificates get it when they are issued; records
// from before that have none, and every viewer works it out with the same function until
// this script stamps it. Records whose stamp already matches are left alone, so running it
// again changes nothing.
//
//   node scripts/backfill-certificate-scores.mjs          # dry run — shows changes
//   node scripts/backfill-certificate-scores.mjs --apply  # writes them
import 'dotenv/config';
import mongoose from 'mongoose';
import { scoreCertificate } from '../course_completions/certificate_score.js';

const apply = process.argv.includes('--apply');
const uri = process.env.MONGO_DB_URI || process.env.MONGO_URI || process.env.MONGODB_URI;
if (!uri) { console.error('No MongoDB URI in .env'); process.exit(1); }

await mongoose.connect(uri);
const db = mongoose.connection.db;
console.log(`Database: ${mongoose.connection.host}/${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})`);

const records = await db.collection('course_completions').find({}).toArray();
let unchanged = 0;
const changes = [];
for (const record of records) {
  const score = await scoreCertificate(record);
  if (record.score !== undefined && record.score === score) { unchanged += 1; continue; }
  changes.push({ _id: record._id, userId: String(record.userId), courseId: String(record.courseId), from: record.score, to: score });
}

for (const c of changes) {
  console.log(`  ${c._id}  user ${c.userId}  course ${c.courseId}  score ${c.from === undefined ? '(none)' : c.from} → ${c.to === null ? 'null (no quizzes)' : `${c.to}%`}`);
  if (apply) await db.collection('course_completions').updateOne({ _id: c._id }, { $set: { score: c.to } });
}
console.log(`${records.length} certificate(s): ${changes.length} ${apply ? 'updated' : 'to update'}, ${unchanged} already stamped.`);
await mongoose.disconnect();
