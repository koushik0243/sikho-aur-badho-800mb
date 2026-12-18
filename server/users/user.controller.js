import dotenv from 'dotenv';
dotenv.config();
import express from 'express';
import mongoose from 'mongoose';
const Router = express.Router();
import * as UserHelper from './user.service.js';
import User from './user.model.js';
import protect, { requireSuperAdmin } from '../middleware/authMiddleware.js';
import { requester } from '../middleware/accountAccess.js';
// Who may read / change / list / create which accounts: user.access.js
import { canReadUser, canUpdateUser, scopeUserCreate, scopeUserList, superAdminOrStoreOwner } from './user.access.js';
import { listOrgLearnersPage, listOrgLearnerOptions } from './org_learners.js';
import { requestEmailChange, verifyEmailChange, changePhone, pendingEmailChange } from './account_identity.js';
import {
    getSelfLearner, createSelfLearner, switchToLearner, switchToOwner, getOwnerLearner, createOwnerLearner,
    syncLinkedLearner, isLinkedLearner, viewSessionValid,
} from './self_learner.js';
import RolePermission from '../role_permissions/role_permission.model.js';
//import otpGenerator from 'otp-generator';
import nodemailer from 'nodemailer';
import bcrypt from 'bcrypt'; // native: runs off the main thread (see user.service.js)
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_helpers/loginThrottle.js';
import { passwordProblemFor } from '../_helpers/passwordPolicy.js';
import { samePhonePattern } from '../_helpers/phoneMatch.js';
import { verifyLoginOtp, resendLoginCode, logout, sendSignIn } from './sign_in.js';
import { startSession, makeRoomForSlot, newImpersonationSlot, durationMs, sessionEndsAt } from '../_helpers/loginSession.js';
import crypto from 'crypto';
import { setAuditTarget } from '../audit_log/audit_context.js';
import { identityConflict, normalizeEmail } from './identity_uniqueness.js';
import { listUnassignedLearners } from './unassigned_learners.js';

const transporter = nodemailer.createTransport({
    service: process.env.PROVIDER_NAME,
    auth: {
        user: process.env.USER_EMAIL,
        pass: process.env.USER_PASSWORD
    }
});

// A learner's WhatsApp number: 10 digits, optionally after a '+' country code (the same rule
// as client/src/lib/phone.js). Organization owners' numbers need a country code (ownerWhatsappProblem).
const LEARNER_WHATSAPP_RE = /^(\+\d{1,3})?\d{10}$/; // checked with spaces and '-' removed
const LEARNER_WHATSAPP_MESSAGE = 'Enter a 10-digit WhatsApp number, or + country code and 10 digits (digits only).';
const LEARNER_TYPE = 'employee';
/** True when a WhatsApp number was given (not blank) and is not in the learner format. */
const badLearnerWhatsapp = (value) => {
    if (value === undefined || value === null) return false;
    const v = String(value).trim();
    return v !== '' && !LEARNER_WHATSAPP_RE.test(v.replace(/[\s-]/g, ''));
};

// An organization owner's WhatsApp No as sent by SuperAdmin → Organizations → Add / Edit:
// "+<country code> <number>", e.g. "+91 9876543210" (client/src/lib/intlPhone.js).
// +91 needs a 10-digit mobile number; other codes 6–14 digits, 15 digits at most in all.
const OWNER_WHATSAPP_RE = /^\+(\d{1,3}) (\d{6,14})$/;
const INDIA_MOBILE_RE = /^[6-9]\d{9}$/;
const MAX_E164_DIGITS = 15;
const OWNER_ROLE = 'owner';
const STORE_OWNER_TYPE = 'organization';
/** The problem with an owner's WhatsApp No, or '' when it is fine or was not sent. */
const ownerWhatsappProblem = (value) => {
    if (value === undefined || value === null) return '';
    const v = String(value).trim().replace(/\s+/g, ' ');
    if (!v) return 'WhatsApp No is required.';
    const m = v.match(OWNER_WHATSAPP_RE);
    if (!m) return 'Enter the WhatsApp No with its country code, e.g. +91 9876543210.';
    const [, dial, digits] = m;
    if (dial === '91' && !INDIA_MOBILE_RE.test(digits)) {
        return 'Enter the 10-digit mobile number after +91 (it starts with 6, 7, 8 or 9).';
    }
    if (dial.length + digits.length > MAX_E164_DIGITS) return 'The WhatsApp No is too long for its country code.';
    return '';
};
/** True when the body is a super admin's owner create / update (it sends both fields). */
const isOwnerForm = (body) => body.user_type === STORE_OWNER_TYPE && body.orgRole === OWNER_ROLE;

const createUser = async (req, res, next) => {
    try {
        const newUserType = req.body.user_type !== undefined ? req.body.user_type : LEARNER_TYPE;
        if (newUserType === LEARNER_TYPE && badLearnerWhatsapp(req.body.whatsapp_no)) {
            return res.status(400).json({ status: 400, message: LEARNER_WHATSAPP_MESSAGE });
        }
        const ownerPhoneError = isOwnerForm(req.body) ? ownerWhatsappProblem(req.body.whatsapp_no) : '';
        if (ownerPhoneError) return res.status(400).json({ status: 400, message: ownerPhoneError });
        req.body.email = normalizeEmail(req.body.email);
        const weakPassword = passwordProblemFor(newUserType, req.body.password, req.body.email);
        if (weakPassword) return res.status(400).json({ status: 400, message: weakPassword });
        // One account per email (any case) and per WhatsApp number (QA B2).
        const conflict = await identityConflict(req.body);
        if (conflict) return res.status(409).json({ status: 409, message: conflict.message, field: conflict.field });

        const otp = Math.floor(1000 + Math.random() * 9999);
        // const otp = otpGenerator.generate(4, { digits: true });
        const payload = {
            // full_name: req.body.full_name,
            // email: req.body.email,
            // password: req.body.password,
            // phone: req.body.phone,
            // otp: otp,
            // otpExpires: new Date(Date.now() + 15 * 60 * 1000),
            // isVerified: false,
            // status: req.body.status,
            name: req.body.name,
            email: req.body.email,
            password: req.body.password,
            phone: req.body.phone,
            alt_phone: req.body.alt_phone,
            dob: req.body.dob,
            gender: req.body.gender,
            bio: req.body.bio,
            user_type: req.body.user_type !== undefined ? req.body.user_type : 'employee',
            user_role: req.body.user_role || null,
            orgId: req.body.orgId,
            orgRole: req.body.orgRole,
            createdBy: req.body.createdBy,
            managerId: req.body.managerId,
            // Work Information
            designation: req.body.designation,
            department: req.body.department,
            emp_id: req.body.emp_id,
            whatsapp_no: req.body.whatsapp_no,
            course_language: req.body.course_language,
            access_start: req.body.access_start,
            address1: req.body.address1,
            address2: req.body.address2,
            city: req.body.city,
            state: req.body.state,
            country: req.body.country,
            zipcode: req.body.zipcode,
            // Social Links
            linkedin: req.body.linkedin,
            twitter: req.body.twitter,
            facebook: req.body.facebook,
            instagram: req.body.instagram,
            youtube: req.body.youtube,
            // Emergency Contact
            emergency_contact_name: req.body.emergency_contact_name,
            emergency_contact_phone: req.body.emergency_contact_phone,
            // Other
            other_info: req.body.other_info,
            // Status
            status: req.body.status,
            // Someone else chose this password: the new user picks their own at first sign-in.
            mustChangePassword: true,
        }
        const data = await UserHelper.createUser(payload);

        // const mailOptions = {
        //                         from: '"SikhoAurBadho" <koushik@thinksurfmedia.info>',  // Name + email address
        //                         to: req.body.email,
        //                         subject: 'Your OTP Code to Signup - SikhoAurBadho',
        //                         html: `<div class="container" style="max-width: 600px; margin: auto;">
        //                                     <div class="card" style="border-radius: 10px; overflow: hidden; box-shadow: 0 4px 10px rgba(0, 0, 0, 0.1); border: 2px solid #000; padding: 0px 20px 10px;  background-color: #f8f9fa;">
        //                                     <div class="card-body">

        //                                         <h2 class="text-center text-primary mb-4">OTP Verification</h2>
        //                                         <p class="text-center">Your One-Time Password (OTP) is:</p>        
        //                                         <h3 class="text-center" style="font-weight: bold; color: #d9534f;"> ${otp} </h3>        
        //                                         <p class="text-center">Please enter this OTP in the application to complete your verification.</p>

        //                                         <hr>
        //                                         <p class="text-center" style="font-size: 14px; color: #6c757d;">
        //                                         If you did not request this OTP, please ignore this email.
        //                                         </p>

        //                                         <hr>
        //                                         <div class="text-center mt-4">
        //                                         <p class="text-muted" style="font-size: 12px;">Powered by SikhoAurBadho</p>
        //                                         </div>
        //                                     </div>
        //                                     </div>
        //                                 </div>`  // Your HTML email content
        //                     };

        // await transporter.sendMail({
        //                                 ...mailOptions,  
        //                             });

        const return_data = {
            status: 200,
            message: "Successfully created.",
            data: data
        };

        res.status(200).json(return_data);
    } catch (error) {
        next(error);
    }
};

const detailsUser = async (req, res, next) => {
    try {
        const data = await UserHelper.detailsUser(req.params.id, req.params.type);
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

const editUser = async (req, res, next) => {
    try {
        const data = await UserHelper.editUser(req.params.id);
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

// A store owner's own learner profile (self_learner.js): its sign-in details and number
// come from the owner's account, and it stays a learner of the owner's organization.
const LINKED_LEARNER_LOCKED_FIELDS = ['email', 'phone', 'password', 'whatsapp_no', 'user_type', 'orgId', 'orgRole'];

const updateUser = async (req, res, next) => {
    try {
        // Strip internal auth/verification fields — these must not be freely settable via API
        const { otp, otpExpires, isVerified, selfOf, resetPasswordToken, resetPasswordExpires, ...safeBody } = req.body;
        const isSelf = String(req.user?._id) === String(req.params.id);
        // Nobody suspends or reactivates their own account here (only a super admin may).
        if (isSelf && req.account?.user_type !== 'superadmin') delete safeBody.status;
        if (await isLinkedLearner(req.params.id)) {
            for (const field of LINKED_LEARNER_LOCKED_FIELDS) delete safeBody[field];
        }
        const ownerPhoneError = isOwnerForm(safeBody) ? ownerWhatsappProblem(safeBody.whatsapp_no) : '';
        if (ownerPhoneError) return res.status(400).json({ status: 400, message: ownerPhoneError });
        if (safeBody.email !== undefined) {
            safeBody.email = normalizeEmail(safeBody.email);
            if (!safeBody.email) delete safeBody.email; // an account always keeps an email
        }
        if (safeBody.email !== undefined || safeBody.whatsapp_no !== undefined) {
            const current = mongoose.isValidObjectId(req.params.id)
                ? await User.collection.findOne({ _id: new mongoose.Types.ObjectId(req.params.id) }, { projection: { email: 1, whatsapp_no: 1, selfOf: 1 } })
                : null;
            const conflict = current && await identityConflict(safeBody, current);
            if (conflict) return res.status(409).json({ status: 409, message: conflict.message, field: conflict.field });
        }
        if (safeBody.password) {
            const current = await User.findById(req.params.id).select('user_type email').lean();
            const weak = passwordProblemFor(safeBody.user_type ?? current?.user_type, safeBody.password, safeBody.email ?? current?.email);
            if (weak) return res.status(400).json({ status: 400, message: weak });
        }
        if (badLearnerWhatsapp(safeBody.whatsapp_no)) {
            const userType = safeBody.user_type !== undefined
                ? safeBody.user_type
                : (await User.findById(req.params.id).select('user_type').lean())?.user_type;
            if (userType === LEARNER_TYPE) {
                return res.status(400).json({ status: 400, message: LEARNER_WHATSAPP_MESSAGE });
            }
        }
        const data = await UserHelper.updateUser(req.params.id, safeBody, { keepSid: isSelf ? req.user?.sid : null, setBySelf: isSelf });
        // A store owner's linked learner follows their number and stops when they do.
        await syncLinkedLearner(req.params.id, { whatsapp_no: safeBody.whatsapp_no, status: safeBody.status });
        res.status(200).json({ status: 200, message: "Successfully updated.", data });
    } catch (error) {
        next(error);
    }
};

const checkUserExists = async (req, res, next) => {
    try {
        const { email, whatsapp_no, excludeUserId } = req.query;
        const { storeOwner, ...data } = await UserHelper.checkUserExists({ email, whatsapp_no, excludeUserId });
        // Which store owner a taken value belongs to: the super admin sees the owner and their
        // organization; a store owner is only told when it is their own.
        const me = await requester(req);
        if (storeOwner && me?.user_type === 'superadmin') data.storeOwner = storeOwner;
        else if (storeOwner && me && storeOwner.ownerId === me._id) data.storeOwner = { isYou: true, learnerStatus: storeOwner.learnerStatus, fields: storeOwner.fields };
        res.status(200).json({ status: 200, message: "Successfully checked.", data });
    } catch (error) {
        next(error);
    }
};

const listUser = async (req, res, next) => {
    try {
        const { orgId, user_type, orgRole } = req.query;
        const data = await UserHelper.listUser({ orgId, user_type, orgRole });
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

const listUserPagination = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const filters = {};
        if (req.query.user_type) filters.user_type = req.query.user_type;
        if (req.query.search) filters.search = req.query.search;
        if (req.query.orgId) filters.orgId = req.query.orgId;
        if (req.query.orgRole) filters.orgRole = req.query.orgRole;

        const countQuery = { deletedAt: null };
        if (filters.user_type) countQuery.user_type = filters.user_type;
        if (filters.search) {
            countQuery.$or = [
                { name:  { $regex: filters.search, $options: 'i' } },
                { email: { $regex: filters.search, $options: 'i' } },
            ];
        }
        // Same org filter as the list itself (an invalid id used to reach the
        // count query raw and fail the whole request with a 500).
        const orgFilter = UserHelper.orgIdFilter(filters.orgId);
        if (orgFilter !== undefined) countQuery.orgId = orgFilter;
        if (filters.orgRole) countQuery.orgRole = filters.orgRole;

        const [users, totalUsers] = await Promise.all([
            UserHelper.listUserPagination(page, limit, filters),
            User.countDocuments(countQuery),
        ]);
        const totalPages = Math.ceil(totalUsers / limit);

        res.status(200).json({
            status: 200,
            message: "Successfully fetched.",
            data: users,
            total: totalUsers,
            totalPages,
            currentPage: page
        });
    } catch (error) {
        next(error);
    }
};

const exportUsers = async (req, res, next) => {
    try {
        const filters = {};
        if (req.query.user_type) filters.user_type = req.query.user_type;
        if (req.query.search) filters.search = req.query.search;

        const users = await UserHelper.listUserForExport(filters);

        // Batch-fetch permissions for every distinct role in a single query instead of
        // one getPermissionsByRole() lookup per user (N+1) — was O(n) queries for n users.
        const roleIds = [...new Set(
            users.map(u => u.user_role?._id).filter(Boolean).map(id => id.toString())
        )];

        const rolePermissions = roleIds.length
            ? await RolePermission.find({ role_id: { $in: roleIds } })
                .populate({ path: 'permission_id', select: '_id name display_name' })
                .lean()
            : [];

        const permissionsByRole = new Map();
        for (const rp of rolePermissions) {
            const key = rp.role_id.toString();
            const label = rp.permission_id?.display_name || rp.permission_id?.name;
            if (!label) continue;
            if (!permissionsByRole.has(key)) permissionsByRole.set(key, []);
            permissionsByRole.get(key).push(label);
        }

        const data = users.map((user) => ({
            ...user,
            permissions: user.user_role?._id
                ? (permissionsByRole.get(user.user_role._id.toString()) || [])
                : [],
        }));

        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

const deleteUser = async (req, res, next) => {
    try {
        const data = await UserHelper.deleteUser(req.params.id);
        await syncLinkedLearner(req.params.id, { deleted: true }); // their linked learner stops (progress kept)
        res.status(200).json({ status: 200, message: "Successfully deleted.", data });
    } catch (error) {
        next(error);
    }
};

// How long a "Log in" (as a store owner or learner) session lasts; the tab's 30-minute idle logout still applies.
const IMPERSONATION_MS = durationMs('2h');

/** Who to log in as: { orgId } → that organization's store owner, { userId } → that learner. */
async function impersonationTarget({ orgId, userId }) {
    const db = mongoose.connection.db;
    const fail = (status, message) => ({ error: [status, message] });

    if (userId !== undefined) {
        if (!mongoose.isValidObjectId(userId)) return fail(400, 'A valid learner is required.');
        const learner = await User.findOne({ _id: userId, user_type: 'employee', deletedAt: null }).lean();
        if (!learner) return fail(404, 'Learner not found.');
        const org = learner.orgId
            ? await db.collection('organizations').findOne({ _id: learner.orgId, deletedAt: null }, { projection: { org_name: 1 } })
            : null;
        if (!org) return fail(400, `${learner.name || learner.email} is not assigned to an organization.`);
        if (learner.status && learner.status !== 'active') return fail(400, `${learner.name || learner.email}'s account is not active.`);
        return { user: learner, role: 'learner', org };
    }

    if (!mongoose.isValidObjectId(orgId)) return fail(400, 'A valid organization is required.');
    const org = await db.collection('organizations').findOne(
        { _id: new mongoose.Types.ObjectId(orgId), deletedAt: null },
        { projection: { org_name: 1, ownerId: 1 } },
    );
    if (!org) return fail(404, 'Organization not found.');
    // The owner account: organizations.ownerId, else the org's user with the owner role.
    const ownerQuery = { user_type: 'organization', deletedAt: null };
    const owner = (org.ownerId && await User.findOne({ ...ownerQuery, _id: org.ownerId }).lean())
        || await User.findOne({ ...ownerQuery, orgId: org._id, orgRole: 'owner' }).lean();
    if (!owner) return fail(404, `${org.org_name || 'This organization'} has no store owner account to log in as.`);
    if (owner.status && owner.status !== 'active') return fail(400, `The store owner account of ${org.org_name || 'this organization'} is not active.`);
    return { user: owner, role: 'storeowner', org };
}

// POST /user/admin/impersonate { orgId } | { userId } — super admin only.
// Signs the super admin in as an organization's store owner ({ orgId }) or as a learner
// ({ userId }) in a separate browser tab. The sign-in carries impersonatedBy, so it isn't
// counted as that user's own login or activity, and every use is written to the server log.
// It has its own cookies (a per-tab slot, _helpers/loginSession.js): the super admin's own
// sign-in in their other tabs is untouched, and that tab's Exit ends only this one. At most
// MAX_IMPERSONATION_SLOTS are open: the oldest ends when another is opened.
const impersonateUser = async (req, res, next) => {
    try {
        const { user, role, org, error } = await impersonationTarget(req.body || {});
        if (error) return res.status(error[0]).json({ status: error[0], message: error[1] });
        await makeRoomForSlot(req, res);

        const slot = newImpersonationSlot();
        const session = await startSession(req, res,
            { _id: String(user._id), email: user.email, user_type: user.user_type, impersonatedBy: String(req.user._id) },
            { slot, ttlMs: IMPERSONATION_MS });
        // The audit log names who was opened, and in which organization (QA S5).
        setAuditTarget({ model: 'User', id: user._id, name: `${user.name || user.email} (${role === 'learner' ? 'learner' : 'store owner'}, ${org.org_name || 'no organization'})` });
        console.info(`[impersonate] super admin ${req.user._id} (${req.user.email}) logged in as ${role} ${user._id} (${user.email}) of org ${org._id}`);
        const name = role === 'learner' ? (user.name || user.email) : (org.org_name || 'the store owner');
        res.status(200).json({
            status: 200,
            message: `Logged in as ${name}.`,
            data: {
                _id: user._id, name: user.name, email: user.email, user_type: user.user_type,
                orgId: user.orgId, orgRole: user.orgRole, status: user.status, session,
                impersonation: { role, name: user.name || user.email || '', orgName: org.org_name || '', by: req.user.email || '' },
            },
        });
    } catch (err) {
        next(err);
    }
};

// A super admin's sign-in continues with the emailed code (users/login_otp.js).
const signInMessage = (data) => (data?.requiresOtp
    ? `Enter the 6-digit sign-in code we emailed to ${data.sentTo}.`
    : 'Successfully logged in.');

// Password logins: one user lookup and one password check (in UserHelper), behind the
// failed-attempt throttle (_helpers/loginThrottle.js). Unknown accounts count as failures
// exactly like wrong passwords, so the lockout doesn't reveal which accounts exist.
async function throttledLogin(req, res, next, identifier, login) {
    try {
        assertLoginAllowed(identifier, req.ip);
        const data = await login();
        recordLoginSuccess(identifier);
        await sendSignIn(req, res, signInMessage(data), data);
    } catch (err) {
        if (err?.loginFailed) recordLoginFailure(identifier, req.ip);
        next(err);
    }
}

const loginUser = (req, res, next) => {
    if (!req.body?.email) return res.status(400).json({ status: 400, message: "Email and password are required." });
    return throttledLogin(req, res, next, req.body.email, () => UserHelper.loginUser(req.body));
};

const gmLoginUser = async (req, res, next) => {
    try {
        const data = await UserHelper.gmLoginUser(req.body);
        await sendSignIn(req, res, signInMessage(data), data);
    } catch (err) {
        next(err);
    }
};

const adminLoginUser = (req, res, next) => {
    const identifier = req.body?.identifier || req.body?.email || req.body?.phone;
    if (!identifier) {
        return res.status(400).json({ status: 400, message: "Email or phone number is required." });
    }
    return throttledLogin(req, res, next, identifier, () => UserHelper.adminLoginUser({ identifier, password: req.body.password }));
};

const adminGoogleLogin = async (req, res, next) => {
    try {
        const credential = req.body.credential || req.body.token || req.body.idToken;
        if (!credential) {
            return res.status(400).json({ status: 400, message: 'Google credential is required.' });
        }
        const data = await UserHelper.adminGoogleLoginUser(credential);
        await sendSignIn(req, res, signInMessage(data), data);
    } catch (err) {
        next(err);
    }
};

// "Forgot password" answers the same way, at the same speed, for every email or phone —
// whether or not it has an account — so the form can't be used to find out who has one.
// The link is looked up and emailed after the reply, and an account gets at most one
// link a minute (a repeated request is not turned into a flood of emails).
const FORGOT_PASSWORD_REPLY = 'If an account exists for that email or phone number, we have emailed it a password reset link. The link is valid for 15 minutes.';
const RESET_MAIL_GAP_MS = 60 * 1000;
const lastResetMailAt = new Map(); // account id → time of the last link (this server process)

/** The current account an email or phone number signs in with, or null. */
async function accountForReset(identifier) {
    const id = String(identifier || '').trim();
    if (!id) return null;
    if (id.includes('@')) {
        return User.findOne({ email: { $in: [id, id.toLowerCase()] }, deletedAt: null, selfOf: null });
    }
    const pattern = samePhonePattern(id);
    return pattern ? User.findOne({ phone: pattern, deletedAt: null, selfOf: null }) : null;
}

const forgotPassword = async (req, res, next) => {
    const identifier = String(req.body?.email || req.body?.identifier || '').trim();
    if (!identifier) return res.status(400).json({ status: 400, message: 'Enter your email or phone number.' });
    // Format first (QA F6): an email address, or a phone number of 7-15 digits.
    const validFormat = identifier.includes('@')
        ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)
        : /^\+?\d{7,15}$/.test(identifier.replace(/[\s\-()]/g, ''));
    if (!validFormat) return res.status(400).json({ status: 400, message: 'Enter a valid email address or phone number.' });
    res.status(200).json({ status: 200, message: FORGOT_PASSWORD_REPLY, data: { mail: 'sent' } });
    sendResetLink(identifier).catch(err => console.error(`[forgot-password] reset link not sent: ${err.message}`));
};

async function sendResetLink(identifier) {
    const userDetails = await accountForReset(identifier);
    if (!userDetails) return;
    const last = lastResetMailAt.get(String(userDetails._id));
    if (last && Date.now() - last < RESET_MAIL_GAP_MS) return;
    lastResetMailAt.set(String(userDetails._id), Date.now());

    // Generate a secure random token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
    const expires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    // Save hashed token + expiry to user
    await User.findByIdAndUpdate(userDetails._id, {
        $set: {
            resetPasswordToken: resetTokenHash,
            resetPasswordExpires: expires,
            updatedAt: new Date(),
        }
    });

    // Build reset link
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:3000';
    const resetLink = `${clientUrl}/login?token=${resetToken}&type=reset`;

    await transporter.sendMail({
        to: userDetails.email,
        subject: "Password Reset Link - SikhoAurBadho",
        html: `<div style="max-width:600px;margin:auto;font-family:sans-serif;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
                    <div style="background:#0b7b7b;padding:24px 32px;">
                        <h2 style="color:#fff;margin:0;font-size:20px;">Password Reset Request</h2>
                    </div>
                    <div style="padding:32px;">
                        <p style="color:#374151;font-size:15px;margin-bottom:8px;">Hi <strong>${userDetails.name}</strong>,</p>
                        <p style="color:#374151;font-size:14px;line-height:1.6;">
                            We received a request to reset the password for your account. Click the button below to set a new password.
                            This link is valid for <strong>15 minutes</strong>.
                        </p>
                        <div style="text-align:center;margin:32px 0;">
                            <a href="${resetLink}" style="background:#0b7b7b;color:#fff;padding:13px 32px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600;">
                                Reset Password
                            </a>
                        </div>
                        <p style="color:#6b7280;font-size:13px;">
                            If you did not request a password reset, please ignore this email. Your password will not change.
                        </p>
                        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
                        <p style="color:#9ca3af;font-size:12px;text-align:center;">Powered by SikhoAurBadho</p>
                    </div>
                </div>`,
    });
}

const resetPassword = async (req, res, next) => {
    try {
        const { token, newPassword, confirmPassword } = req.body;

        if (!token || !newPassword || !confirmPassword) {
            return res.status(400).json({ status: 400, message: "Token, new password, and confirm password are required." });
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).json({ status: 400, message: "Passwords do not match." });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({ status: 400, message: "Password must be at least 8 characters." });
        }

        // Hash the incoming token to compare with the stored hash
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

        const user = await User.findOne({
            resetPasswordToken: tokenHash,
            resetPasswordExpires: { $gt: new Date() },
            deletedAt: null,
        });

        if (!user) {
            return res.status(400).json({ status: 400, message: "Reset link is invalid or has expired." });
        }
        const weak = passwordProblemFor(user.user_type, newPassword, user.email);
        if (weak) return res.status(400).json({ status: 400, message: weak });
        // Replacing a password someone else set (QA C7): it must really be a new one.
        if (user.mustChangePassword && await bcrypt.compare(newPassword, user.password)) {
            return res.status(400).json({ status: 400, message: "Choose a new password, not the one you were given." });
        }

        // Hash new password and clear reset token
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await User.findByIdAndUpdate(user._id, {
            $set: {
                password: hashedPassword,
                resetPasswordToken: null,
                resetPasswordExpires: null,
                // Every existing sign-in ends: a stolen token stops working after a reset.
                passwordChangedAt: new Date(),
                passwordChangeSid: null,
                mustChangePassword: false, // the user chose this one themselves
                updatedAt: new Date(),
            }
        });

        res.status(200).json({ status: 200, message: "Password updated successfully." });
    } catch (err) {
        next(err);
    }
};

const updateUserPassword = async (req, res, next) => {
    try {
        const userDetails = await User.findOne({ _id: req.params.id, deletedAt: null });
        if (!userDetails) return res.status(404).json({ status: 404, message: "User does not exist." });
        const isSelf = String(req.user?._id) === String(req.params.id);
        if (!isSelf) {
            const me = await User.findById(req.user?._id).select('user_type orgId orgRole deletedAt').lean();
            const sameOrgAdmin = me && !me.deletedAt && me.orgId && userDetails.orgId
                && String(me.orgId) === String(userDetails.orgId) && ['owner', 'admin'].includes(me.orgRole);
            if (!me || me.deletedAt || (me.user_type !== 'superadmin' && !sameOrgAdmin)) {
                return res.status(403).json({ status: 403, message: "Not allowed to change this user's password." });
            }
        }
        const weak = passwordProblemFor(userDetails.user_type, req.body.password, userDetails.email);
        if (weak) return res.status(400).json({ status: 400, message: weak });
        const payload = {
            password: req.body.password,
        }
        await UserHelper.updateUser(req.params.id, payload, { keepSid: isSelf ? req.user?.sid : null, setBySelf: isSelf });
        res.status(200).json({ status: 200, message: "Successfully updated.", data: userDetails });
    } catch (error) {
        next(error);
    }
};

// GET /user/admin/org-learners?orgId= — super admin → User Assignments: every learner that
// belongs to an organization (or to one organization), with only the columns that page shows.
// The page used to page through the full user records 1000 at a time.
const listOrgLearners = async (req, res, next) => {
    try {
        const orgFilter = UserHelper.orgIdFilter(req.query.orgId || 'any');
        if (orgFilter === undefined) return res.status(400).json({ status: 400, message: "Invalid organization." });
        const data = await User.find({ deletedAt: null, user_type: 'employee', orgRole: 'employee', orgId: orgFilter ?? { $ne: null } })
            .select('_id name email status orgId createdAt updatedAt selfOf')
            .populate('orgId', '_id org_name')
            .lean();
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

// GET /user/admin/unassigned-learners?page=&limit=&search= — learners with no course
// assigned (QA A9: the same meaning as the dashboard's "Unassigned Learners").
const unassignedLearners = async (req, res, next) => {
    try {
        const result = await listUnassignedLearners(req.query);
        res.status(200).json({ status: 200, message: "Successfully fetched.", ...result });
    } catch (error) {
        next(error);
    }
};

// GET /user/session — is this login still good? The portals call it every few minutes and
// when the tab regains focus. `protect` already rejects a missing, tampered or ended sign-in
// (401); this also ends the session when the account was deleted or is no longer active.
const sessionCheck = async (req, res, next) => {
    try {
        const id = req.user?._id;
        const account = mongoose.isValidObjectId(id)
            ? await User.findById(id).select('user_type status deletedAt').lean()
            : null;
        // A learner view opened by a store owner also ends when the owner can no longer use theirs.
        if (!account || account.deletedAt || (account.status && account.status !== 'active') || !(await viewSessionValid(req.user))) {
            return res.status(401).json({ status: 401, message: 'Your session is no longer valid. Please sign in again.' });
        }
        res.status(200).json({
            status: 200,
            message: 'Session is valid.',
            data: { userId: String(account._id), user_type: account.user_type, expiresAt: sessionEndsAt(req.user) },
        });
    } catch (error) {
        next(error);
    }
};

const getGoogleClientId = (req, res, next) => {
    try {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) {
            return res.status(500).json({ status: 500, message: 'Google Client ID is not configured.' });
        }
        res.status(200).json({ status: 200, clientId: clientId });
    } catch (err) {
        next(err);
    }
};

// Route bindings
Router.post('/admin/create', protect, scopeUserCreate, createUser);
Router.get('/admin/check-exists', protect, superAdminOrStoreOwner, checkUserExists);
Router.get('/admin/edit/:id', protect, canReadUser, editUser);
Router.get('/admin/details/:id/:type', protect, canReadUser, detailsUser);
Router.put('/admin/update/:id', protect, canUpdateUser, updateUser);
Router.get('/admin/list', protect, scopeUserList, listUser);
Router.get('/admin/delete/:id', protect, requireSuperAdmin, deleteUser);
Router.get('/admin/list-pagination', protect, scopeUserList, listUserPagination);
Router.get('/admin/org-learners', protect, requireSuperAdmin, listOrgLearners);
Router.get('/admin/unassigned-learners', protect, requireSuperAdmin, unassignedLearners);
Router.get('/admin/org-learners/page', protect, listOrgLearnersPage);
Router.get('/admin/org-learners/options', protect, listOrgLearnerOptions);
Router.get('/admin/export', protect, requireSuperAdmin, exportUsers);
// A learner's own sign-in details (account_identity.js): password re-check, code to a new email.
Router.get('/me/email/pending', protect, pendingEmailChange);
Router.post('/me/email/request', protect, requestEmailChange);
Router.post('/me/email/verify', protect, verifyEmailChange);
Router.put('/me/phone', protect, changePhone);
Router.post('/login', loginUser);
Router.get('/session', protect, sessionCheck);
// Sign-in step 2 for super admins, and Logout (sign_in.js).
Router.post('/verify-otp', verifyLoginOtp);
Router.post('/resend-otp', resendLoginCode);
Router.post('/logout', logout); // works without a valid sign-in: removes the cookies (sign_in.js)
Router.post('/admin/impersonate', protect, requireSuperAdmin, impersonateUser);
// "Learn myself": a store owner's own learner profile and switching views (self_learner.js).
Router.get('/self-learner', protect, getSelfLearner);
Router.post('/self-learner', protect, createSelfLearner);
Router.post('/self-learner/switch', protect, switchToLearner);
Router.post('/self-learner/switch-back', protect, switchToOwner);
// Super admin: add an organization's owner as a learner (Organizations → Add / View).
Router.get('/admin/owner-learner/:ownerId', protect, requireSuperAdmin, getOwnerLearner);
Router.post('/admin/owner-learner/:ownerId', protect, requireSuperAdmin, createOwnerLearner);
Router.post('/gmail-login', gmLoginUser);
Router.post('/google-login', gmLoginUser);
Router.post('/google-signin', gmLoginUser);
Router.post('/google-sign-in', gmLoginUser);

// Removed: POST /register (it let anyone create any account, a super admin included) and the
// old OTP routes (/verify-user-otp, /resend-user-otp, /admin/login/request-otp, /verifyotp):
// nothing used them, and super admin sign-in codes now go through /verify-otp above.
Router.post('/forgot-password', forgotPassword);
Router.post('/reset-password', resetPassword);
Router.put('/change-password/:id', protect, updateUserPassword);

Router.post('/admin/login/google', adminGoogleLogin);
Router.post('/admin/login', adminLoginUser);
Router.get('/google-client-id', getGoogleClientId);

// Export the router
export default Router;
