// One-off (QA B2): emails are now saved trimmed and in lowercase (users/user.model.js), and
// sign-in looks them up in lowercase. This rewrites older emails the same way, so accounts
// saved with capitals ("QA-Org@Example.com") can still sign in.
//
//   node scripts/normalize-user-emails.mjs           dry run: lists what would change
//   node scripts/normalize-user-emails.mjs --apply   makes the changes
//
// Two accounts whose emails differ only in case can't both keep theirs (the email index is
// unique): they are listed as conflicts and left as they are. Fix those by hand (change or
// delete one of them), then run this again. Run it before, or right after, deploying B2.
import 'dotenv/config';
import mongoose from 'mongoose';

const APPLY = process.argv.includes('--apply');
const normalize = (email) => String(email ?? '').trim().toLowerCase();

async function main() {
    await mongoose.connect(process.env.MONGO_DB_URI);
    const users = mongoose.connection.db.collection('users');
    const all = await users.find({}, { projection: { email: 1, name: 1, user_type: 1, deletedAt: 1 } }).toArray();

    const byEmail = new Map();
    for (const u of all) {
        const key = normalize(u.email);
        byEmail.set(key, [...(byEmail.get(key) || []), u]);
    }

    const conflicts = [...byEmail.values()].filter(list => list.length > 1);
    const toFix = all.filter(u => u.email !== normalize(u.email) && byEmail.get(normalize(u.email)).length === 1);

    toFix.forEach(u => console.log(`   ${String(u.user_type).padEnd(12)} "${u.email}" → "${normalize(u.email)}"`));
    if (conflicts.length) {
        console.log(`\n${conflicts.length} email(s) used by more than one account (left as they are):`);
        conflicts.forEach(list => list.forEach(u => console.log(`   ${u._id}  ${String(u.user_type).padEnd(12)} "${u.email}"${u.deletedAt ? ' (deleted)' : ''}`)));
    }

    if (APPLY) {
        for (const u of toFix) await users.updateOne({ _id: u._id }, { $set: { email: normalize(u.email), updatedAt: new Date() } });
        console.log(`\nChanged ${toFix.length} email(s).`);
    } else {
        console.log(`\nDry run: ${toFix.length} email(s) would change. Run with --apply to do it.`);
    }
    await mongoose.disconnect();
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
