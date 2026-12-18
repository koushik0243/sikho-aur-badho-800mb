import mongoose from 'mongoose';
import User from './user.model.js';
import { samePhonePattern, isSamePhone } from '../_helpers/phoneMatch.js';
import { sharedNumberExclusions } from '../_helpers/selfLearner.js';

/**
 * One email and one WhatsApp number per account (QA B2).
 *
 *   Email    — saved trimmed and in lowercase (user.model.js), and compared ignoring case, so
 *              "QA-Org@Example.com" and "qa-org@example.com" are the same account. Any account
 *              counts, even a deleted one: the users.email index is unique.
 *   WhatsApp — compared however it was typed (phoneMatch.js). Only current, active accounts
 *              count, and a store owner may share theirs with their own linked learner
 *              ("Learn myself", users/self_learner.js).
 */

const { ObjectId } = mongoose.Types;
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const EMAIL_TAKEN_MESSAGE = 'Another account already uses this email address.';
export const WHATSAPP_TAKEN_MESSAGE = 'Another account already uses this WhatsApp number.';

/** "  QA@Example.COM " → "qa@example.com" ('' for a blank value). */
export const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();

const toIds = (ids) => ids.filter(id => ObjectId.isValid(String(id))).map(id => new ObjectId(String(id)));

/**
 * The account (any, deleted included) that already has this email, ignoring case; or null.
 * @param {string} email
 * @param {Array<string|ObjectId>} [exceptIds] accounts that don't count (the one being edited)
 */
export async function emailOwner(email, exceptIds = []) {
  const value = normalizeEmail(email);
  if (!value) return null;
  return User.collection.findOne(
    { _id: { $nin: toIds(exceptIds) }, email: new RegExp(`^\\s*${escapeRegex(value)}\\s*$`, 'i') },
    { projection: { _id: 1, email: 1 } },
  );
}

/**
 * The current active account that already has this WhatsApp number; or null.
 * @param {string} number as typed
 * @param {{ _id: any, selfOf?: any }|null} [edited] the account being edited: it, and the
 *   store owner / linked learner it shares a number with, don't count
 */
export async function whatsappOwner(number, edited = null) {
  const pattern = samePhonePattern(number);
  if (!pattern) return null;
  const except = edited ? sharedNumberExclusions(edited) : [];
  const query = { deletedAt: null, status: 'active', whatsapp_no: pattern, _id: { $nin: toIds(except) } };
  if (edited?._id && ObjectId.isValid(String(edited._id))) query.selfOf = { $ne: new ObjectId(String(edited._id)) };
  return User.collection.findOne(query, { projection: { _id: 1 } });
}

/**
 * What is wrong with the email / WhatsApp number of an account being created or changed:
 * { field, message } or null. On an edit, a number that stays the same is not checked again
 * (older records may already share one).
 * @param {{ email?: string, whatsapp_no?: string }} values the values sent
 * @param {{ _id: any, email?: string, whatsapp_no?: string, selfOf?: any }|null} [current]
 */
export async function identityConflict({ email, whatsapp_no: whatsapp }, current = null) {
  if (email !== undefined && normalizeEmail(email)) {
    const unchanged = current && normalizeEmail(current.email) === normalizeEmail(email);
    if (!unchanged && await emailOwner(email, current ? [current._id] : [])) {
      return { field: 'email', message: EMAIL_TAKEN_MESSAGE };
    }
  }
  if (whatsapp !== undefined && whatsapp !== null && String(whatsapp).trim()) {
    const unchanged = current && isSamePhone(whatsapp, current.whatsapp_no);
    if (!unchanged && await whatsappOwner(whatsapp, current)) {
      return { field: 'whatsapp_no', message: WHATSAPP_TAKEN_MESSAGE };
    }
  }
  return null;
}
