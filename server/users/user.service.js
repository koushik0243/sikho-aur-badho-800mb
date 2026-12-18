import User from './user.model.js';
// Native bcrypt: hashing runs on libuv's thread pool, not the main thread, so logins don't
// freeze the API for everyone else. Compatible with the existing bcryptjs hashes.
import bcrypt from 'bcrypt';
import _ from 'lodash';
import mongoose from 'mongoose';

import axios from 'axios';
import Organization from '../organizations/organization.model.js';
import { sharedNumberExclusions } from '../_helpers/selfLearner.js';
import { samePhonePattern, isSamePhone } from '../_helpers/phoneMatch.js';
import { superAdminPasswordProblem } from '../_helpers/passwordPolicy.js';
import { startLoginOtp } from './login_otp.js';
import { passwordChangeStep } from './password_change.js';
import { SUPERADMIN_PASSWORD_RULE } from '../_helpers/passwordPolicy.js';
import crypto from 'crypto';
const { ObjectId } = mongoose.Types;

export const createUser = async (newUser) => {
    try {
        const user = await new User(newUser).save();
        // No sign-in for the new account here: it signs in itself (users/sign_in.js).
        return { _id: user._id };

    } catch (error) {
        throw error;
    }
};

export const editUser = async (userId) => {
    try {
        const user = await User.findById(userId).select('-password').populate('user_role', 'name').lean();
        return {
            _id: user._id,
            user_type: user.user_type,
            user_role: user.user_role,
            orgId: user.orgId,
            orgRole: user.orgRole,
            createdBy: user.createdBy,
            managerId: user.managerId,
            selfOf: user.selfOf || null, // set on a store owner's own learner profile
            // Personal Information
            name: user.name,
            email: user.email,
            phone: user.phone,
            alt_phone: user.alt_phone,
            whatsapp_no: user.whatsapp_no,
            course_language: user.course_language,
            dob: user.dob,
            gender: user.gender,
            bio: user.bio,
            // Work Information
            designation: user.designation,
            department: user.department,
            emp_id: user.emp_id,
            access_start: user.access_start,
            // Address Information
            address1: user.address1,
            address2: user.address2,
            city: user.city,
            state: user.state,
            country: user.country,
            zipcode: user.zipcode,
            // Social Links
            linkedin: user.linkedin,
            twitter: user.twitter,
            facebook: user.facebook,
            instagram: user.instagram,
            youtube: user.youtube,
            // Emergency Contact
            emergency_contact_name: user.emergency_contact_name,
            emergency_contact_phone: user.emergency_contact_phone,
            // Notification Preferences
            email_welcome_noti: user.email_welcome_noti,
            course_assign_noti: user.course_assign_noti,
            weekly_progress_noti: user.weekly_progress_noti,
            live_session_noti: user.live_session_noti,
            language_change_noti: user.language_change_noti,
            // Other
            other_info: user.other_info,
            isVerified: user.isVerified,
            status: user.status,
            createdAt: user.createdAt,
            updatedAt: user.updatedAt
        };
    } catch (error) {
        throw error;
    }
};

/**
 * @param {{ keepSid?: string|null, setBySelf?: boolean }} [opts]  when the password changes,
 *   every other sign-in of this account ends; keepSid is the session to keep (the user
 *   changing their own password). A password set by someone else (setBySelf false) must be
 *   replaced by the user at their next sign-in (mustChangePassword).
 */
export const updateUser = async (updateId, updateData, { keepSid = null, setBySelf = false } = {}) => {
    try {
        const allFields = [
            'user_type', 'user_role', 'orgId', 'orgRole', 'createdBy', 'managerId',
            'name', 'email', 'phone', 'alt_phone', 'whatsapp_no', 'course_language', 'dob', 'gender', 'bio',
            'designation', 'department', 'emp_id', 'access_start',
            'address1', 'address2', 'city', 'state', 'country', 'zipcode',
            'linkedin', 'twitter', 'facebook', 'instagram', 'youtube',
            'emergency_contact_name', 'emergency_contact_phone',
            'email_welcome_noti', 'course_assign_noti', 'weekly_progress_noti',
            'live_session_noti', 'language_change_noti',
            'other_info', 'otp', 'otpExpires', 'resetPasswordToken', 'resetPasswordExpires', 'isVerified', 'status'
        ];
        const updateFields = {};
        for (const field of allFields) {
            if (updateData[field] !== undefined) updateFields[field] = updateData[field];
        }

        // Hash password if provided — findByIdAndUpdate bypasses the pre-save hook
        if (updateData.password) {
            const salt = await bcrypt.genSalt(10);
            updateFields.password = await bcrypt.hash(updateData.password, salt);
            updateFields.passwordChangedAt = new Date();
            updateFields.passwordChangeSid = keepSid || null;
            updateFields.mustChangePassword = !setBySelf;
        }

        if (Object.keys(updateFields).length === 0) {
            return await User.findById(updateId).select('-password').lean();
        }

        return await User.findByIdAndUpdate(
            new ObjectId(updateId),
            { $set: updateFields },
            { returnDocument: 'before', runValidators: true }
        ).select('-password').lean();
    } catch (error) {
        throw error;
    }
};

export const listUser = async (filters = {}) => {
    try {
        const query = { deletedAt: null };
        if (filters.orgId && ObjectId.isValid(filters.orgId)) {
            query.orgId = new ObjectId(filters.orgId);
        }
        if (filters.user_type) {
            query.user_type = filters.user_type;
        }
        if (filters.orgRole) {
            query.orgRole = filters.orgRole;
        }
        const result = await User.find(query)
            .select('-password')
            .populate('orgId', 'org_name')
            .populate('managerId', 'name')
            .sort({ createdAt: -1 })
            .lean();
        return result;
    } catch (error) {
        throw error;
    }
};

/* Check whether an email and/or whatsapp_no is already registered to another
   (non-deleted) account — used by add-user forms across all 3 portals to block
   duplicate signups before submitting. excludeUserId lets an edit form check
   without tripping over the record's own current values. A store owner and their own
   linked learner ("Learn myself") may share a WhatsApp number, so editing one of them
   doesn't match the other (sharedNumberExclusions). The number matches however it was
   typed: "9876543210", "98765 43210" and "+91 9876543210" are the same (phoneMatch.js). */
export const checkUserExists = async ({ email, whatsapp_no, excludeUserId }) => {
    try {
        // Email ignoring case (QA B2): saved emails are lowercase, older ones may not be yet.
        email = typeof email === 'string' ? email.trim().toLowerCase() : '';
        const emailPattern = email ? new RegExp(`^\\s*${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') : null;
        const orConditions = [];
        if (email) orConditions.push({ email: emailPattern });
        if (whatsapp_no) orConditions.push({ whatsapp_no: samePhonePattern(whatsapp_no) || whatsapp_no });
        if (orConditions.length === 0) return { emailExists: false, whatsappExists: false };

        const query = { deletedAt: null, $or: orConditions };
        if (excludeUserId && ObjectId.isValid(excludeUserId)) {
            const edited = await User.collection.findOne({ _id: new ObjectId(excludeUserId) }, { projection: { selfOf: 1 } });
            const ids = sharedNumberExclusions(edited || { _id: excludeUserId }).map(id => new ObjectId(id));
            query._id = { $nin: ids };
            query.selfOf = { $ne: new ObjectId(excludeUserId) }; // the edited owner's own learner
        }

        const matches = await User.find(query).select('email whatsapp_no user_type orgId selfOf status').lean();
        const emailExists    = !!email && matches.some(u => emailPattern.test(u.email));
        // The same rule as saving (identity_uniqueness.js): only an active account holds a number.
        const whatsappExists = !!whatsapp_no && matches.some(u => (u.status || 'active') === 'active' && isSamePhone(whatsapp_no, u.whatsapp_no));
        return { emailExists, whatsappExists, storeOwner: await storeOwnerBehind(matches, { email, whatsapp_no }) };
    } catch (error) {
        throw error;
    }
};

/* When a taken email / WhatsApp No is a store owner's (or that owner's own linked learner's),
   the owner and their organization — so an add-learner form can point to "add the owner as a
   learner" (users/self_learner.js) instead of a dead end. Null otherwise. */
async function storeOwnerBehind(matches, { email, whatsapp_no }) {
    const ownerSide = matches.filter(u => u.user_type === 'organization' || u.selfOf);
    const hit = ownerSide.find(u => u.user_type === 'organization') || ownerSide[0];
    if (!hit) return null;
    // Which of the values entered are this owner's (their own account or their linked learner).
    const same = u => String(u.user_type === 'organization' ? u._id : u.selfOf) === String(hit.user_type === 'organization' ? hit._id : hit.selfOf);
    const fields = [];
    if (email && ownerSide.some(u => same(u) && u.email === email)) fields.push('email');
    if (whatsapp_no && ownerSide.some(u => same(u) && isSamePhone(whatsapp_no, u.whatsapp_no))) fields.push('whatsapp_no');
    const ownerId = hit.user_type === 'organization' ? hit._id : hit.selfOf;
    const owner = hit.user_type === 'organization'
        ? hit
        : await User.collection.findOne({ _id: new ObjectId(String(ownerId)), deletedAt: null }, { projection: { orgId: 1 } });
    if (!owner) return null;
    const org = owner.orgId
        ? await Organization.findOne({ _id: owner.orgId, deletedAt: null }).select('org_name').lean()
        : await Organization.findOne({ ownerId: new ObjectId(String(ownerId)), deletedAt: null }).select('org_name').lean();
    const learner = await User.collection.findOne({ selfOf: new ObjectId(String(ownerId)), deletedAt: null }, { projection: { status: 1 } });
    return {
        ownerId: String(ownerId),
        orgId: org ? String(org._id) : null,
        orgName: org?.org_name || null,
        learnerStatus: learner ? (learner.status || 'active') : null,
        fields,
    };
}

/* List users with pagination */
// ?orgId= filter for user lists: "null" = not assigned to any organization
// (orgId null or missing), "any" = assigned to some organization, a valid id =
// that organization, anything else is ignored. Returns undefined when there's
// no org filter to apply.
export const orgIdFilter = (orgId) => {
    if (orgId === 'null' || orgId === null) return null;
    if (orgId === 'any') return { $ne: null };
    if (orgId && ObjectId.isValid(orgId)) return new ObjectId(orgId);
    return undefined;
};

export const listUserPagination = async (page, limit, filters = {}) => {
    try {
        const query = { deletedAt: null };
        if (filters.user_type) query.user_type = filters.user_type;
        const orgFilter = orgIdFilter(filters.orgId);
        if (orgFilter !== undefined) query.orgId = orgFilter;
        if (filters.orgRole) query.orgRole = filters.orgRole;
        if (filters.search) {
            query.$or = [
                { name:  { $regex: filters.search, $options: 'i' } },
                { email: { $regex: filters.search, $options: 'i' } },
            ];
        }
        return await User.find(query)
            .select('-password')
            .populate('orgId', 'org_name')
            .populate('managerId', 'name')
            .populate('user_role', 'name display_name')
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();
    } catch (error) {
        throw error;
    }
};

/* List all users matching the given filters, unpaginated (for export) */
export const listUserForExport = async (filters = {}) => {
    try {
        const query = { deletedAt: null };
        if (filters.user_type) query.user_type = filters.user_type;
        if (filters.search) {
            query.$or = [
                { name:  { $regex: filters.search, $options: 'i' } },
                { email: { $regex: filters.search, $options: 'i' } },
            ];
        }
        return await User.find(query)
            .select('-password')
            .populate('orgId', 'org_name')
            .populate('managerId', 'name')
            .populate('user_role', 'name display_name')
            .sort({ createdAt: -1 })
            .lean();
    } catch (error) {
        throw error;
    }
};

/* Delete user agaqinst the id */
export const deleteUser = async (delId) => {
    try {
        return await User.findByIdAndUpdate(
            delId,
            { $set: { deletedAt: new Date(), status: 'deleted' } },
            { returnDocument: 'before' }
        ).select('-password').lean();
    } catch (error) {
        throw error;
    }
};

// Only a user whose status is exactly "active" may log in — inactive,
// suspended, deleted, missing or unknown statuses (and soft-deleted users) never
// receive a login token, even with correct credentials. Checked in every login
// path: email/password, Google, super-admin password/OTP/Google, OTP verify.
const STATUS_LOGIN_MESSAGES = {
    inactive: 'Your account is inactive. Please contact your administrator.',
    suspended: 'Your account has been suspended. Please contact your administrator.',
    deleted: 'This account no longer exists. Please contact your administrator.',
};

export function assertActiveStatus(user) {
    // A store owner's own learner profile is opened from the owner's account, never signed into.
    if (user?.selfOf) {
        const err = new Error("This learner profile opens from its store owner's account. Sign in as the store owner and choose Switch to Learner view.");
        err.statusCode = 400;
        throw err;
    }
    const status = user?.deletedAt ? 'deleted' : user?.status;
    if (status === 'active') return;
    const err = new Error(STATUS_LOGIN_MESSAGES[status] || 'Your account is not active. Please contact your administrator.');
    err.statusCode = 400;
    throw err;
}

/**
 * Verifies a Google Sign-In ID token with Google and returns the identity it
 * proves. Never trust an email sent in the request body — only the one Google
 * confirms. When GOOGLE_CLIENT_ID is set, the token must also have been issued
 * for this app (a token from some other site's Google sign-in is rejected).
 * @returns {Promise<{ email: string, name: string }>}
 */
async function verifyGoogleCredential(credential) {
    if (!credential || typeof credential !== 'string') {
        const err = new Error('Google credential is required.');
        err.statusCode = 400;
        throw err;
    }
    let data;
    try {
        ({ data } = await axios.get('https://oauth2.googleapis.com/tokeninfo', { params: { id_token: credential } }));
    } catch {
        const err = new Error('Invalid Google sign-in. Please try again.');
        err.statusCode = 401;
        throw err;
    }
    const expectedAud = process.env.GOOGLE_CLIENT_ID?.trim();
    if (expectedAud && data.aud !== expectedAud) {
        const err = new Error('This Google sign-in was not issued for this app.');
        err.statusCode = 401;
        throw err;
    }
    if (!data.email || !data.email_verified || data.email_verified === 'false') {
        const err = new Error('Google account email is not verified.');
        err.statusCode = 401;
        throw err;
    }
    return { email: String(data.email).trim().toLowerCase(), name: data.name || '' };
}

// An employee (learner) belongs to an organization — one that isn't assigned
// to any organization, or whose organization was deleted, can't log in. Neither can a
// store owner whose organization was deleted (organization.service.js deleteOrganization).
async function assertOrgAssigned(user) {
    const invalid = () => Object.assign(new Error('Invalid user.'), { statusCode: 400 });
    if (user?.user_type === 'organization') {
        if (user.orgId && mongoose.isValidObjectId(user.orgId) && !(await Organization.exists({ _id: user.orgId, deletedAt: null }))) {
            throw Object.assign(new Error('Your organization has been deleted. Please contact your administrator.'), { statusCode: 400 });
        }
        return;
    }
    if (user?.user_type !== 'employee') return;
    if (!user.orgId || !mongoose.isValidObjectId(user.orgId)) throw invalid();
    const org = await Organization.exists({ _id: user.orgId, deletedAt: null });
    if (!org) throw invalid();
}

// Wrong email / phone / password: one message for every case, so the login page never
// tells anyone which emails or phone numbers have an account.
export const INVALID_LOGIN_MESSAGE = 'Incorrect email/phone or password.';
const loginError = () => Object.assign(new Error(INVALID_LOGIN_MESSAGE), { statusCode: 400, loginFailed: true });

// Compared against when no account matches, so an unknown email takes as long to refuse
// as a wrong password (the response time doesn't give the answer away either).
const NO_ACCOUNT_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

/** The account if `password` is its password; otherwise throws the one login error. */
async function checkPassword(user, password) {
    const matches = await bcrypt.compare(String(password ?? ''), user?.password || NO_ACCOUNT_HASH);
    if (!user || !matches) throw loginError();
    return user;
}

/**
 * A finished sign-in for `user`: the user fields for the login response, and the claims its
 * cookie session starts with (users/sign_in.js sendSignIn → _helpers/loginSession.js).
 * @returns {{ _id, name, email, user_type, orgId, orgRole, status, loginClaims }}
 */
export function signInData(user) {
    markLoggedIn(user._id);
    return {
        _id: user._id,
        name: user.name,
        email: user.email,
        user_type: user.user_type,
        orgId: user.orgId,
        orgRole: user.orgRole,
        status: user.status,
        loginClaims: { _id: String(user._id), email: user.email, user_type: user.user_type },
    };
}

/**
 * After the account is proven (password or Google): a session, or for a super admin the
 * emailed sign-in code first (login_otp.js). A super admin who signed in with a password
 * that doesn't meet the super admin rules must set a new one after the code. So must anyone
 * whose password was set by someone else (QA C7) — whichever way they signed in, since that
 * password is known to another person until it is replaced.
 * @param {object} user
 * @param {{ password?: string }} [proof]  the password used, when there was one
 */
async function completeSignIn(user, { password } = {}) {
    assertActiveStatus(user);
    await assertOrgAssigned(user);
    if (user.user_type !== 'superadmin') {
        return user.mustChangePassword ? passwordChangeStep(user._id) : signInData(user);
    }
    const mustChangePassword = user.mustChangePassword === true
        || (password !== undefined && Boolean(superAdminPasswordProblem(password, user.email)));
    // The emailed sign-in code is off for super admins: the password alone signs in. Set
    // SUPERADMIN_EMAIL_OTP=true to bring the code step back.
    if (process.env.SUPERADMIN_EMAIL_OTP === 'true') return startLoginOtp(user, { mustChangePassword });
    if (mustChangePassword) {
        return passwordChangeStep(user._id, `Your password must be changed before you continue. ${SUPERADMIN_PASSWORD_RULE}`);
    }
    return signInData(user);
}

// Sign-in identifiers must be plain text: anything else (e.g. {"$ne": null}) would act as a
// query operator and pick some account. A non-text value finds no account.
const signInText = (value) => (typeof value === 'string' ? value.trim() : '');

/* Login user against email and password (one lookup, one password check) */
export const loginUser = async (userData) => {
    const email = signInText(userData.email);
    const user = email ? await User.findOne({ email, deletedAt: null }).lean() : null;
    await checkPassword(user, userData.password);
    return completeSignIn(user, { password: String(userData.password ?? '') });
};

/* Admin login user against email or phone and password (one lookup, one password check) */
export const adminLoginUser = async (userData) => {
    const identifier = signInText(userData.identifier) || signInText(userData.email) || signInText(userData.phone);
    const user = identifier && await User.findOne({
        $or: [{ email: identifier }, { phone: identifier }],
        user_type: { $in: ['superadmin', 'creator', 'organization', 'employee'] },
        deletedAt: null,
    }).lean();
    await checkPassword(user, userData.password);
    return completeSignIn(user, { password: String(userData.password ?? '') });
};

/* Get user details against the id or token */ 
export const gmLoginUser = async (userData) => {
    try {
        // The account is chosen by the email GOOGLE verified — not one posted
        // in the request (that let anyone log in as anyone).
        const { email } = await verifyGoogleCredential(userData?.credential || userData?.id_token);

        const user = await User.findOne({ email, deletedAt: null }).lean();

        // A learner must belong to an organization, so a Google account with no
        // user record can't sign up here (it could never log in anyway).
        if (!user) throw Object.assign(new Error('Invalid user.'), { statusCode: 400 });

        return await completeSignIn(user);
    } catch (error) {
        console.error("Error in gmLoginUser:", error);
        throw error;
    }
};

export const adminGoogleLoginUser = async (credential) => {
    try {
        // Verify the Google ID token (issuer app + verified email)
        const { email } = await verifyGoogleCredential(credential);

        // Only allow existing admin users — never auto-create admins
        const user = await User.findOne({ email: email.trim().toLowerCase(), user_type: 'superadmin', deletedAt: null }).lean();
        if (!user) {
            throw new Error('No admin account found for this Google account. Please contact your administrator.');
        }

        // Google proves the account; the emailed code is still required (completeSignIn).
        return await completeSignIn(user);
    } catch (error) {
        if (error.response) {
            throw new Error('Invalid Google credential. Please sign in again.');
        }
        throw error;
    }
};

export const detailsUser = async (id_token, type) => {
    if (type === "id") {
        const user = await User.findById(id_token).select('name email phone user_type status').lean();
        return {
            _id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            user_type: user.user_type,
            status: user.status
        };
    }

    // No "token" lookup any more: sign-ins are in httpOnly cookies, never in an address.
    return null;
};

const generatePasswordHash = async (password) => {
    const TEN = 10;
    const salt = await bcrypt.genSalt(TEN);
    return await bcrypt.hash(password, salt);
};

/** Saves when the user last signed in (reports). Never blocks or fails the login. */
export const markLoggedIn = (userId) => {
    User.updateOne({ _id: userId }, { $set: { lastLoginAt: new Date() } }, { timestamps: false })
        .catch(error => console.error('markLoggedIn failed:', error.message));
};

