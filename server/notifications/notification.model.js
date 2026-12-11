import mongoose from 'mongoose';
const Schema = mongoose.Schema;

// One in-app (bell) notification for one user. Created only through notification.service.js
// notify(), which never throws to its callers.
//
//   type       what it is about, e.g. 'order_paid', 'seat_expiry', 'access_expiry'
//   link       client path the bell opens (e.g. /storeowner/orders/<id>); null = nothing to open
//   dedupeKey  e.g. 'seat:<batchId>:7d' — a user never gets two notifications with the same key
//              (unique per recipient), so a re-run reminder job never repeats one
//   refKeys    the things a grouped notification covers (e.g. 'owner-access:<assignmentId>:7d'),
//              so a later run only lists what wasn't covered yet
//   clearedAt  the user cleared it from the bell. Kept (not deleted) so its dedupeKey still
//              stops the same reminder from coming back.
const NotificationSchema = new Schema({
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type:      { type: String, required: true, maxlength: 60 },
    title:     { type: String, required: true, maxlength: 200 },
    message:   { type: String, default: '', maxlength: 2000 },
    link:      { type: String, default: null, maxlength: 500 },
    read:      { type: Boolean, default: false },
    readAt:    { type: Date, default: null },
    dedupeKey: { type: String, default: undefined, maxlength: 300 },
    refKeys:   { type: [String], default: undefined },
    clearedAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

// The bell: a user's newest first (and the unread count).
NotificationSchema.index({ recipient: 1, createdAt: -1 });
// Dedupe: only notifications that have a key.
NotificationSchema.index(
    { recipient: 1, dedupeKey: 1 },
    { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } },
);
NotificationSchema.index({ recipient: 1, refKeys: 1 }, { partialFilterExpression: { refKeys: { $exists: true } } });

export default mongoose.model('notifications', NotificationSchema);
