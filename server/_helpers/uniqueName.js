import mongoose from 'mongoose';
import slugify from 'slugify';

// Names that must not repeat (categories, sub-categories, tags — QA B3) are compared
// ignoring case and spacing: "Cotton  Industry " is "cotton industry". Their slugs stay
// unique too (each collection has a unique slug index, deleted records included).

const { ObjectId } = mongoose.Types;
const NAME_MAX = 100;
const SLUG_FALLBACK = 'item';

/** "  Cotton   Industry " → "Cotton Industry". */
export const cleanName = (value) => String(value ?? '').trim().replace(/\s+/g, ' ');

/** A problem with a name ('' when it is fine). */
export function nameProblem(value, label = 'Name') {
  const name = cleanName(value);
  if (!name) return `${label} is required.`;
  if (name.length > NAME_MAX) return `${label} can be at most ${NAME_MAX} characters.`;
  if (!/[\p{L}\p{N}]/u.test(name)) return `${label} must contain a letter or a number.`;
  return '';
}

/** Matches the same name ignoring case and spacing (the name is taken literally). */
export function sameNamePattern(value) {
  const literal = cleanName(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  return new RegExp(`^\\s*${literal}\\s*$`, 'i');
}

/** Mongo condition: every record except `excludeId` (none when it isn't a valid id). */
export const exceptId = (excludeId) => (excludeId && ObjectId.isValid(String(excludeId))
  ? { _id: { $ne: new ObjectId(String(excludeId)) } } : {});

/**
 * A slug for `name` that no other record of `Model` uses: "cotton-industry", else
 * "cotton-industry-1", "-2", …
 */
export async function uniqueSlug(Model, name, excludeId = null) {
  const base = slugify(cleanName(name), { lower: true, strict: true, trim: true }) || SLUG_FALLBACK;
  for (let n = 0; ; n += 1) {
    const slug = n ? `${base}-${n}` : base;
    if (!(await Model.exists({ slug, ...exceptId(excludeId) }))) return slug;
  }
}

/** An error the API returns as { status, message, field } (app.js error handler). */
export const fieldError = (statusCode, message, field) => Object.assign(new Error(message), { statusCode, field });
