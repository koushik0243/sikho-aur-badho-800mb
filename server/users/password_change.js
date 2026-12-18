import crypto from 'crypto';
import User from './user.model.js';

// A sign-in that must set a new password before it gets a session (QA C7): a password
// someone else chose (mustChangePassword), or a super admin password that no longer meets
// the rules. The login page's Set New Password step takes the same kind of reset token the
// "Forgot password" email carries (POST /user/reset-password).

const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

export const TEMPORARY_PASSWORD_MESSAGE =
  'Your password was set by someone else. Please choose your own password to continue.';

/** A new reset token for this account (stored only as its hash; valid 15 minutes). */
export async function issueResetToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await User.updateOne({ _id: userId }, {
    $set: {
      resetPasswordToken: crypto.createHash('sha256').update(token).digest('hex'),
      resetPasswordExpires: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      updatedAt: new Date(),
    },
  });
  return token;
}

/**
 * The sign-in answer when a new password comes first: no session, a reset token for the
 * Set New Password step and the message to show there.
 * @returns {Promise<{ passwordChangeRequired: true, resetToken: string, message: string }>}
 */
export async function passwordChangeStep(userId, message = TEMPORARY_PASSWORD_MESSAGE) {
  return { passwordChangeRequired: true, resetToken: await issueResetToken(userId), message };
}
