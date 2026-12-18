// QA A10: a course saved with a sub-category but not its category showed "Category —".
// New saves add the parents (courses/course_category_parents.js); this does it for existing
// courses.
//
//   node scripts/backfill-course-category-parents.mjs           dry run
//   node scripts/backfill-course-category-parents.mjs --apply   saves the added parents
import 'dotenv/config';
import mongoose from 'mongoose';
import { withParentCategories } from '../courses/course_category_parents.js';

const APPLY = process.argv.includes('--apply');

async function main() {
    await mongoose.connect(process.env.MONGO_DB_URI);
    const courses = mongoose.connection.db.collection('courses');
    let changed = 0;
    for (const c of await courses.find({ deletedAt: null }).toArray()) {
        const catIds = (c.catIds?.length ? c.catIds : [c.catId].filter(Boolean)).map(String);
        const fields = await withParentCategories({ catIds, subCatIds: (c.subCatIds || []).map(String) });
        const added = (fields.catIds || []).filter(id => !catIds.includes(id)).length
            + (fields.subCatIds || []).filter(id => !(c.subCatIds || []).map(String).includes(id)).length;
        if (!added) continue;
        changed += 1;
        console.log(`${c.title}: +${added} parent categor${added === 1 ? 'y' : 'ies'}`);
        if (APPLY) {
            const oid = (list) => list.map(id => new mongoose.Types.ObjectId(id));
            await courses.updateOne({ _id: c._id }, { $set: { catIds: oid(fields.catIds), catId: fields.catId ? new mongoose.Types.ObjectId(fields.catId) : null, subCatIds: oid(fields.subCatIds || []) } });
        }
    }
    console.log(APPLY ? `Updated ${changed} course(s).` : `Dry run: ${changed} course(s) would change. Run with --apply.`);
    await mongoose.disconnect();
}
main().catch((err) => { console.error(err); process.exit(1); });
