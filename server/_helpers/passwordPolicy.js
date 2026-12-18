// Password rules. A super admin account controls every organization, payment and invoice,
// so its password must be strong; other accounts keep their existing rules.

export const SUPERADMIN_PASSWORD_MIN = 12;
export const SUPERADMIN_PASSWORD_RULE =
  `A super admin password needs at least ${SUPERADMIN_PASSWORD_MIN} characters, with an upper-case letter, a lower-case letter, a number and a symbol.`;

// Passwords that pass the character rules but are still among the first ones guessed.
const COMMON_PATTERNS = [/^password/i, /^admin/i, /^welcome/i, /^qwerty/i, /^letmein/i, /123456/, /^superadmin/i];

/**
 * Why this password is not strong enough for a super admin, or null when it is.
 * @param {string} password
 * @param {string} [email]  the account's email: its name part may not be in the password
 * @returns {string|null}
 */
export function superAdminPasswordProblem(password, email) {
  const p = String(password ?? '');
  const meetsRule = p.length >= SUPERADMIN_PASSWORD_MIN
    && /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
  if (!meetsRule) return SUPERADMIN_PASSWORD_RULE;
  if (COMMON_PATTERNS.some(re => re.test(p))) return 'This password is too easy to guess. Please choose a less common one.';
  const name = String(email || '').split('@')[0].toLowerCase();
  if (name.length >= 4 && p.toLowerCase().includes(name)) return 'A super admin password must not contain the email address.';
  return null;
}

// Every other account (store owner, learner, …): at least 8 characters (QA B16).
export const PASSWORD_MIN = 8;
export const PASSWORD_RULE = `Password must be at least ${PASSWORD_MIN} characters.`;

/**
 * Why `password` can't be set on an account of this type, or null.
 * @param {string} userType  'superadmin' | 'organization' | 'employee' | …
 * @param {string} password
 * @param {string} [email]
 */
export function passwordProblemFor(userType, password, email) {
  if (userType === 'superadmin') return superAdminPasswordProblem(password, email);
  return typeof password === 'string' && password.length >= PASSWORD_MIN ? null : PASSWORD_RULE;
}
