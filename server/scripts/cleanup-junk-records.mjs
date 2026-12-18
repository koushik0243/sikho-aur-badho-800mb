// QA A12 / B25: staging has records with throw-away names ("test", "asdf", "123456", "demo 1"…)
// in organizations, categories, sub-categories, tags and industry types. This lists them, and
// with --apply deletes the ones nothing uses (the same soft delete as the admin screens).
//
//   node scripts/cleanup-junk-records.mjs           dry run: lists what it would delete / keep
//   node scripts/cleanup-junk-records.mjs --apply   soft-deletes the unused junk records
//
// A record is "junk" when its whole name is a placeholder word or only digits/punctuation
// (see JUNK below). Anything still used is KEPT and reported (an organization with learners
// or purchases, a category / sub-category / tag / industry type a live course or organization
// uses). Review the dry run first; add your own words with --also=word1,word2.
import 'dotenv/config';
import mongoose from 'mongoose';

const APPLY = process.argv.includes('--apply');
const extra = (process.argv.find(a => a.startsWith('--also=')) || '').slice(7).split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
const WORDS = ['test', 'testing', 'tests', 'demo', 'dummy', 'sample', 'asdf', 'asd', 'asad', 'qwerty', 'abc', 'xyz', 'temp', 'tmp', 'data', 'new', 'untitled', ...extra];
const WORD_RE = new RegExp(`^(?:${WORDS.join('|')})(?:[\\s_-]*[a-z]?\\d*)*$`, 'i');
const JUNK = (name) => {
  const n = String(name ?? '').trim();
  return !n || /^[\d\s\W_]+$/.test(n) || n.length <= 2 || WORD_RE.test(n);
};

const oid = (v) => new mongoose.Types.ObjectId(String(v));

async function main() {
  await mongoose.connect(process.env.MONGO_DB_URI);
  const db = mongoose.connection.db;
  const now = new Date();
  const live = { deletedAt: null };
  const courses = await db.collection('courses').find({ deletedAt: null, status: { $ne: 'deleted' } }, { projection: { catId: 1, catIds: 1, subCatIds: 1, tagIds: 1 } }).toArray();
  const usedByCourse = new Set(courses.flatMap(c => [c.catId, ...(c.catIds || []), ...(c.subCatIds || []), ...(c.tagIds || [])]).filter(Boolean).map(String));
  const orgs = await db.collection('organizations').find(live, { projection: { industryTypeIds: 1 } }).toArray();
  const usedIndustry = new Set(orgs.flatMap(o => o.industryTypeIds || []).map(String));

  let total = 0;
  async function sweep(label, collection, nameField, usedReason) {
    const rows = await db.collection(collection).find(live, { projection: { [nameField]: 1 } }).toArray();
    for (const r of rows.filter(x => JUNK(x[nameField]))) {
      const why = await usedReason(r);
      console.log(`${why ? 'KEEP  ' : 'DELETE'} ${label.padEnd(13)} "${r[nameField] ?? ''}"${why ? `  — ${why}` : ''}`);
      if (!why) {
        total += 1;
        if (APPLY) await db.collection(collection).updateOne({ _id: r._id }, { $set: { deletedAt: now, status: 'inactive', updatedAt: now } });
      }
    }
  }

  await sweep('organization', 'organizations', 'org_name', async (o) => {
    const [users, orders] = await Promise.all([
      db.collection('users').countDocuments({ orgId: o._id, deletedAt: null, selfOf: null, user_type: 'employee' }),
      db.collection('orders').countDocuments({ organizer_id: o._id, deletedAt: null }),
    ]);
    return users || orders ? `${users} learner(s), ${orders} order(s)` : '';
  });
  await sweep('category', 'course_categories', 'title', async (c) => {
    const kids = await db.collection('course_categories').countDocuments({ parentId: c._id, deletedAt: null })
      + await db.collection('course_subcategories').countDocuments({ categoryId: c._id, deletedAt: null });
    return usedByCourse.has(String(c._id)) ? 'used by a course' : (kids ? 'has sub-categories' : '');
  });
  await sweep('sub-category', 'course_subcategories', 'name', async (c) => (usedByCourse.has(String(c._id)) ? 'used by a course' : ''));
  await sweep('tag', 'tags', 'title', async (t) => (usedByCourse.has(String(t._id)) ? 'used by a course' : ''));
  await sweep('industry type', 'industry_types', 'name', async (t) => {
    const kids = await db.collection('industry_types').countDocuments({ parentId: t._id, deletedAt: null });
    return usedIndustry.has(String(t._id)) ? 'used by an organization' : (kids ? 'has children' : '');
  });

  console.log(APPLY ? `\nDeleted ${total} record(s).` : `\nDry run: ${total} record(s) would be deleted. Run with --apply to do it.`);
  await mongoose.disconnect();
}

main().catch((err) => { console.error(err); process.exit(1); });
