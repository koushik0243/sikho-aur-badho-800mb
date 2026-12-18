import mongoose from 'mongoose';

// One entry per action anyone takes in the app: every change (create / update / delete /
// upload / checkout …), plus sign-ins. Written by audit_log.middleware.js after the
// response is sent; read on super admin → Audit Log and the dashboard. Never edited.
// Request bodies are not stored (they can hold passwords or personal data) — only who did
// what to which record (by name, with each changed field's old → new value, secrets
// excepted — audit_changes.js), the outcome and when.
const AuditLogSchema = new mongoose.Schema({
    at:         { type: Date, default: Date.now },
    userId:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    userName:   { type: String, default: null },
    userEmail:  { type: String, default: null },
    userType:   { type: String, default: null },     // superadmin | organization | employee | null (not signed in)
    orgId:      { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    action:     { type: String, required: true },     // e.g. "Created course", "Signed in"
    area:       { type: String, default: null },      // e.g. "Course", "Order"
    method:     { type: String, required: true },
    path:       { type: String, required: true },     // without the query string
    recordId:   { type: String, default: null },      // the id of the record acted on (target), else one the path names
    // What was acted on: { model, id, name }, e.g. { model: 'User', name: 'Asha (Acme Ltd)' }.
    target:     { type: mongoose.Schema.Types.Mixed, default: null },
    // The records changed: [{ model, id, name, op: created|updated|deleted, changes: [{ field, from, to }], more? }]
    records:    { type: [mongoose.Schema.Types.Mixed], default: undefined },
    moreWrites: { type: Boolean, default: undefined }, // more writes than were listed
    status:     { type: Number, required: true },     // HTTP status of the response
    ok:         { type: Boolean, required: true },    // status < 400
    ip:         { type: String, default: null },
}, { versionKey: false });

AuditLogSchema.index({ at: -1 });
AuditLogSchema.index({ userId: 1, at: -1 });
AuditLogSchema.index({ area: 1, at: -1 });
AuditLogSchema.index({ userType: 1, at: -1 });

export default mongoose.model('AuditLog', AuditLogSchema, 'audit_logs');
