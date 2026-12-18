// One-off: organizations deleted before deleting one also switched off its accounts
// (organizations/organization.service.js deleteOrganization) left their store owner and
// learners active. This switches those accounts off the same way.
//
//   node scripts/disable-deleted-org-accounts.mjs           dry run: lists what would change
//   node scripts/disable-deleted-org-accounts.mjs --apply   makes the changes
//
// Each account it switches off gets disabledByOrgId (the deleted organization), like a
// delete made now. Accounts that are already inactive, suspended or deleted are left alone.
import 'dotenv/config';
import mongoose from 'mongoose';
import { disableOrganizationAccounts } from '../organizations/organization.service.js';

const APPLY = process.argv.includes('--apply');

function accountsFilter(org) {
    const who = [{ orgId: org._id }, ...(org.ownerId ? [{ _id: org.ownerId }, { selfOf: org.ownerId }] : [])];
    return { deletedAt: null, status: 'active', user_type: { $ne: 'superadmin' }, $or: who };
}

async function main() {
    await mongoose.connect(process.env.MONGO_DB_URI);
    const db = mongoose.connection.db;
    const orgs = await db.collection('organizations')
        .find({ deletedAt: { $ne: null } }, { projection: { org_name: 1, ownerId: 1, deletedAt: 1 } })
        .toArray();
    let total = 0;
    for (const org of orgs) {
        const accounts = await db.collection('users')
            .find(accountsFilter(org), { projection: { name: 1, email: 1, user_type: 1 } })
            .toArray();
        if (!accounts.length) continue;
        console.log(`${org.org_name} (deleted ${org.deletedAt.toISOString().slice(0, 10)}): ${accounts.length} active account(s)`);
        accounts.forEach(a => console.log(`   ${a.user_type.padEnd(12)} ${a.name || ''} <${a.email}>`));
        total += APPLY ? await disableOrganizationAccounts(org) : accounts.length;
    }
    console.log(APPLY ? `Switched off ${total} account(s).` : `Dry run: ${total} account(s) would be switched off. Run with --apply to do it.`);
    await mongoose.disconnect();
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
