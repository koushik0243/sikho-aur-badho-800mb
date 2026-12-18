// Adds the permissions missing for super admin menu pages, in the existing naming
// (view_ / add_ / edit_ / delete_<module>, "View <Module>" …), and gives them to the Super Admin
// role, which holds every permission. Only what a page can do is added: reports and results
// are view-only, Setting is view / edit. Existing permissions and role links are never changed.
//
//   node scripts/seed-menu-permissions.mjs          dry run: lists what would be added
//   node scripts/seed-menu-permissions.mjs --apply  adds them
//
// Safe to run again: anything already there is skipped.
import 'dotenv/config';
import mongoose from 'mongoose';

const APPLY = process.argv.includes('--apply');
const SUPER_ADMIN_ROLE = 'super_admin';
const CRUD = ['view', 'add', 'edit', 'delete'];

// Super admin menu pages (client/src/Components/SuperAdmin/SuperAdminShell.js) that had no
// permissions: [module, label, actions].
const MODULES = [
  ['assign_user_course', 'Assign User Course', CRUD],
  ['organization_learners', 'Organization Learner Lists', CRUD],
  ['aptitude_result', 'Aptitude Result', ['view']],
  ['quiz_result', 'Quiz Result', ['view']],
  ['assignment_result', 'Assignment Result', ['view', 'edit']],      // edit = review homework
  ['course_certificate', 'Course Certificate', ['view']],
  ['orders', 'Orders', CRUD],
  ['invoices', 'Invoices', CRUD],                                   // edit includes credit notes
  ['departments', 'Departments', CRUD],
  ['designations', 'Designations', CRUD],
  ['payment_methods', 'Payment Methods', CRUD],
  ['report_revenue', 'Revenue Report', ['view']],
  ['report_store_owner', 'Store Owner Report', ['view']],
  ['report_trainees', 'Trainees Report', ['view']],
  ['report_learners', 'Learners Report', ['view']],
  ['report_test_performance', 'Test Performance Report', ['view']],
  ['report_chapter_quality_alert', 'Chapter Quality Alert Report', ['view']],
  ['report_top_organizations', 'Top Organizations Report', ['view']],
  ['report_platform_health', 'Platform Health Report', ['view']],
  ['support_tickets', 'Support Tickets', ['view', 'edit', 'delete']],
  ['settings', 'Settings', ['view', 'edit']],
  ['audit_log', 'Audit Log', ['view']],
];

const ACTION_LABEL = { view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete' };

const wantedPermissions = () => MODULES.flatMap(([mod, label, actions]) =>
  actions.map(a => ({ name: `${a}_${mod}`, display_name: `${ACTION_LABEL[a]} ${label}` })));

async function main() {
  await mongoose.connect(process.env.MONGO_DB_URI);
  const db = mongoose.connection.db;
  const permissions = db.collection('permissions');
  const rolePermissions = db.collection('role_permissions');

  const wanted = wantedPermissions();
  const existing = new Map((await permissions.find({ name: { $in: wanted.map(w => w.name) } }).toArray()).map(p => [p.name, p]));
  const missing = wanted.filter(w => !existing.has(w.name));
  const deleted = wanted.filter(w => existing.get(w.name)?.deletedAt);

  console.log(`Permissions for super admin menu pages: ${wanted.length} wanted, ${wanted.length - missing.length} already there, ${missing.length} to add.`);
  for (const p of missing) console.log(`  + ${p.name.padEnd(38)} ${p.display_name}`);
  if (deleted.length) console.log(`Note: ${deleted.length} of them exist but are deleted (left as they are): ${deleted.map(d => d.name).join(', ')}`);

  const role = await db.collection('roles').findOne({ name: SUPER_ADMIN_ROLE, deletedAt: null });
  if (!role) console.log(`Note: no "${SUPER_ADMIN_ROLE}" role — the permissions are added but not given to a role.`);

  if (APPLY && missing.length) {
    const now = new Date();
    await permissions.insertMany(missing.map(p => ({ ...p, desc: '', deletedAt: null, status: 'active', createdAt: now, updatedAt: now })), { ordered: false });
  }

  let linked = 0;
  if (role) {
    const all = await permissions.find({ name: { $in: wanted.map(w => w.name) }, deletedAt: null }).project({ _id: 1, name: 1 }).toArray();
    const have = new Set((await rolePermissions.find({ role_id: role._id, permission_id: { $in: all.map(p => p._id) } }).toArray()).map(rp => String(rp.permission_id)));
    const toLink = all.filter(p => !have.has(String(p._id)));
    const toLinkCount = APPLY ? toLink.length : toLink.length + missing.length;
    console.log(`Super Admin role: ${toLinkCount} permission(s) to give it.`);
    if (APPLY && toLink.length) {
      await rolePermissions.insertMany(toLink.map(p => ({ role_id: role._id, permission_id: p._id })), { ordered: false });
      linked = toLink.length;
    }
  }
  console.log(APPLY ? `\nApplied: ${missing.length} permission(s) added, ${linked} given to the Super Admin role.` : '\nDry run — nothing written. Run with --apply to add them.');
  await mongoose.disconnect();
}

main().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exit(1); });
