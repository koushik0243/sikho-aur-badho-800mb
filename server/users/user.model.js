import mongoose from "mongoose";
const Schema = mongoose.Schema;
import bcrypt from 'bcrypt'; // native: runs off the main thread (see user.service.js)
import { ownerIdFromSelfEmail } from '../_helpers/selfLearner.js';

const Users = new Schema(
    {
        // user_type: { type: Number, enum: [0, 1, 2, 3], default: 3, required: true, comment: '0 for superadmin, 1 for course creator, 2 for organization and 3 for employee' },
        // user_role: { type: String, required: false, default: null },
        // orgId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: false, default: null },

        user_type: { type: String, enum: ['superadmin', 'creator', 'organization', 'employee'], default: 'employee', index: true },
        user_role: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', default: null },
        orgId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null, index: true },
        orgRole: { type: String, enum: ['owner', 'admin', 'manager', 'employee'], default: 'employee', index: true },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        managerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

        // Personal Information
        name: { type: String, required: true },        
        // Saved trimmed and in lowercase, so the unique index ignores case (QA B2). Queries
        // through the model are lowercased too; scripts/normalize-user-emails.mjs fixes older rows.
        email: { type: String, required: true, unique: true, trim: true, lowercase: true },
        password: { type: String, required: true },        
        phone: { type: String, required: false, default: null },
        alt_phone: { type: String, required: false, default: null },
        whatsapp_no: { type: String, required: false, default: null },
        course_language: { type: String, required: false, default: null },
        dob: { type: Date, required: false, default: null },        
        gender: { type: String, enum: ['male', 'female', 'other'], default: 'male', required: false },        
        bio: { type: String, required: false, default: null },       
        
        // Work Information
        designation: { type: String, required: false, default: null },        
        department: { type: String, required: false, default: null },
        emp_id: { type: String, required: false, default: null },
        access_start: { type: Date, required: false, default: null },
        
        // Address Information
        address1: { type: String, required: false, default: null },        
        address2: { type: String, required: false, default: null },        
        city: { type: String, required: false, default: null },        
        state: { type: String, required: false, default: null },        
        country: { type: String, required: false, default: null },        
        zipcode: { type: String, required: false, default: null },    
        
        // Social Links
        linkedin: { type: String, required: false, default: null },        
        twitter: { type: String, required: false, default: null },        
        facebook: { type: String, required: false, default: null },        
        instagram: { type: String, required: false, default: null },
        youtube: { type: String, required: false, default: null },

        // Emergency Contact
        emergency_contact_name: { type: String, required: false, default: null },        
        emergency_contact_phone: { type: String, required: false, default: null },       

        // Notification Preferences
        email_welcome_noti: { type: Boolean, default: false },
        course_assign_noti: { type: Boolean, default: false },
        weekly_progress_noti: { type: Boolean, default: false },
        live_session_noti: { type: Boolean, default: false },
        language_change_noti: { type: Boolean, default: false },
        
        // Other fields        
        other_info: { type: String, required: false, default: null },        
        otp: { type: String, required: false, default: null },        
        otpExpires: { type: Date, required: false, default: null },        
        resetPasswordToken: { type: String, required: false, default: null },
        resetPasswordExpires: { type: Date, required: false, default: null },
        // When the password last changed: sign-ins from before then stop working
        // (_helpers/session.js). passwordChangeSid is the one session kept — the one the
        // user changed their own password from.
        passwordChangedAt: { type: Date, default: null },
        passwordChangeSid: { type: String, default: null },
        // The password was set by someone else (a store owner's temporary password for a
        // learner, a super admin creating or resetting an account): the user must choose
        // their own at their next sign-in before getting in (QA C7, users/user.service.js).
        mustChangePassword: { type: Boolean, default: false },
        isVerified: { type: Boolean, default: false },        
        lastLoginAt: { type: Date, default: null }, // set on each successful sign-in
        // A learner's own email change waiting for the code sent to the new address
        // (users/account_identity.js). The code is stored only as a keyed hash and never
        // leaves the server (select: false keeps these out of every query by default).
        pendingEmail: { type: String, default: null, select: false },
        pendingEmailCodeHash: { type: String, default: null, select: false },
        pendingEmailExpires: { type: Date, default: null, select: false },
        pendingEmailSentAt: { type: Date, default: null, select: false },
        pendingEmailAttempts: { type: Number, default: 0, select: false },
        // "Learn myself": set on a store owner's own learner profile — the owner's user id
        // (users/self_learner.js). It never signs in by itself (the owner switches into it),
        // and its email is internal (_helpers/selfLearner.js).
        selfOf: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
        deletedAt: { type: Date, default: null },
        status: { type: String, enum: ['active', 'inactive', 'suspended', 'deleted'], default: 'active', required: true },        
    },
    // Mongoose-managed timestamps: on create createdAt and updatedAt get the
    // same moment; every update (save, updateOne, findOneAndUpdate, …) moves
    // updatedAt; createdAt is immutable, so an update can never change it.
    { timestamps: true }
);

// Matches the exact filter shape used by listUser/listUserPagination (org-scoped
// role lookups — e.g. "this org's owner/admins/employees") so those queries hit an
// index instead of scanning the whole collection.
Users.index({ orgId: 1, user_type: 1, orgRole: 1 });

// Password hash middleware
Users.pre('save', async function () {
    if (!this.isModified('password')) return;

    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

// Password verification method
Users.methods.matchPassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

// A linked learner's internal email (_helpers/selfLearner.js) is never shown: plain (lean)
// read results — lists, details, populated learners — show the owner's current email in
// its place. Full documents are left alone, so a save can never write it back.
const ownerIdOfRow = row => (row && !(row instanceof mongoose.Document) ? ownerIdFromSelfEmail(row.email) : null);
async function showOwnerEmails(result) {
    const rows = (Array.isArray(result) ? result : [result]).filter(ownerIdOfRow);
    if (!rows.length) return;
    const ids = [...new Set(rows.map(ownerIdOfRow))].map(id => new mongoose.Types.ObjectId(id));
    const owners = await this.model.collection.find({ _id: { $in: ids } }, { projection: { email: 1 } }).toArray();
    const emailOf = new Map(owners.map(o => [String(o._id), o.email]));
    rows.forEach(row => { row.email = emailOf.get(ownerIdOfRow(row)) || ''; });
}
Users.post(['find', 'findOne'], showOwnerEmails);

Users.set('toJSON', {
    transform: function (doc, ret, options) {
        delete ret.password;
        return ret;
    }
});

export default mongoose.model('User', Users);

