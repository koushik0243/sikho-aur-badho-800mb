import mongoose from "mongoose";
const Schema = mongoose.Schema;

// One purchase of learners for the course (one course order line). Each purchase keeps its
// own expiry: its learners not yet assigned (remaining) can't be used after expiresAt.
// Learners bought before purchases were tracked one by one are one batch with no order
// and no expiry.
const SeatBatchSchema = new Schema({
  orderId:     { type: Schema.Types.ObjectId, ref: 'Order', default: null },
  learners:    { type: Number, required: true, min: 0 },   // bought in this purchase
  remaining:   { type: Number, required: true, min: 0 },   // not yet assigned
  // Unused learners taken back when the order's invoice was canceled with a credit note
  // (course_seat.service.js revokeOrderSeats). learners = assigned + remaining + revoked.
  revoked:     { type: Number, default: 0, min: 0 },
  purchasedAt: { type: Date, required: true },
  expiresAt:   { type: Date, default: null },              // null = never expires
});

// Learner seats an organization holds for a course.
//   purchased — learners bought (course purchase orders); only ever goes up.
//   used      — learners the course was assigned to; only ever goes up. Removing a course
//               from a learner does NOT give the seat back.
//   batches   — the purchases those learners came from (see SeatBatchSchema). Available =
//               the remaining learners of the purchases that haven't expired. Records made
//               before batches existed get them on first use (course_seat.service.js).
// Kept as counters (not recounted from assignments) because learner course assignments
// are hard-deleted.
const CourseSeatSchema = new Schema({
  orgId:     { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  courseId:  { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  purchased: { type: Number, default: 0, min: 0 },
  used:      { type: Number, default: 0, min: 0 },
  batches:   { type: [SeatBatchSchema], default: undefined },
}, { timestamps: true });

CourseSeatSchema.index({ orgId: 1, courseId: 1 }, { unique: true });

export default mongoose.model("course_seats", CourseSeatSchema);
