import fsp from 'fs/promises';
import path from 'path';
import Course from './course.model.js';
import { resolveUploadPath } from '../_helpers/videoConvert.js';

/**
 * Supporting PDFs attached to a course's intro video (course builder → Basics → Intro Video).
 * Learners assigned to the course can open them (learnerCourseAccess.js); the files live in
 * the protected /uploads/courses/documents/ folder (middleware/mediaAuth.js).
 * Limits must match client/src/lib/pdfUpload.js.
 */
export const MAX_INTRO_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_INTRO_PDF_LABEL = '50 MB';
export const MAX_INTRO_PDFS = 10;
export const INTRO_PDF_URL_PREFIX = '/uploads/courses/documents/';

const PDF_SIGNATURE = '%PDF-';

/** Whether an uploaded file is named like a PDF (its contents are checked in assertRealPdfs). */
export const isPdfName = (name) => path.extname(String(name || '')).toLowerCase() === '.pdf';

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

async function startsWithPdfSignature(filePath) {
  const handle = await fsp.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(1024);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    // The PDF header may follow a few junk bytes; readers accept it within the first 1 KB.
    return buf.subarray(0, bytesRead).toString('latin1').includes(PDF_SIGNATURE);
  } finally {
    await handle.close();
  }
}

/**
 * Checks each uploaded intro PDF: size and real PDF content (a renamed file is refused).
 * @param {Express.Multer.File[]} files
 */
export async function assertValidIntroPdfs(files = []) {
  for (const f of files) {
    if (f.size > MAX_INTRO_PDF_BYTES) {
      throw badRequest(`"${f.originalname}" exceeds the ${MAX_INTRO_PDF_LABEL} size limit for a PDF.`);
    }
    if (f.size === 0 || !(await startsWithPdfSignature(f.path))) {
      throw badRequest(`"${f.originalname}" is not a valid PDF file.`);
    }
  }
}

/** The stored record for an uploaded PDF. */
export const introPdfRecord = (file) => ({
  url: `${INTRO_PDF_URL_PREFIX}${file.filename}`,
  name: String(file.originalname || file.filename).slice(0, 255),
  size: file.size,
});

/**
 * Parses the builder's "keep these PDFs" list (a JSON array of stored URLs).
 * @returns {string[]|null} null when the request didn't send one (= keep them all)
 */
export function parseKeepList(raw) {
  if (raw === undefined || raw === null) return null;
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { throw badRequest('Invalid list of PDFs to keep.'); }
  }
  if (!Array.isArray(list)) throw badRequest('Invalid list of PDFs to keep.');
  return list.filter(u => typeof u === 'string');
}

/**
 * The course's PDF list after this save: the existing ones still kept, then the new uploads.
 * @param {{url:string}[]} existing  the course's current intro_pdfs
 * @param {string[]|null} keepUrls   from parseKeepList (null keeps every existing PDF)
 * @param {object[]} added           introPdfRecord()s of this request's uploads
 * @returns {{ next: object[], removed: string[] }}
 */
export function mergeIntroPdfs(existing = [], keepUrls, added = []) {
  const keep = keepUrls ? new Set(keepUrls) : null;
  const kept = existing.filter(p => !keep || keep.has(p.url));
  const removed = existing.filter(p => keep && !keep.has(p.url)).map(p => p.url);
  const next = [...kept, ...added];
  if (next.length > MAX_INTRO_PDFS) {
    throw badRequest(`A course can have at most ${MAX_INTRO_PDFS} supporting PDFs.`);
  }
  return { next, removed };
}

/**
 * Removes intro PDF files from disk once no live course lists them. Errors are logged:
 * the course is already saved, and a file left behind is only wasted space.
 * @param {string[]} urls
 */
export async function deleteIntroPdfFiles(urls = []) {
  for (const url of new Set(urls)) {
    if (typeof url !== 'string' || !url.startsWith(INTRO_PDF_URL_PREFIX)) continue;
    const file = resolveUploadPath(url);
    if (!file) continue;
    try {
      if (await Course.exists({ deletedAt: null, 'intro_pdfs.url': url })) continue;
      await fsp.rm(file, { force: true });
    } catch (err) {
      console.error(`[deleteIntroPdfFiles] could not remove ${url}:`, err.message);
    }
  }
}
