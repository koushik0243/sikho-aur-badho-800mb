// Supporting PDFs attached to a course's intro video (course builder → Basics → Intro Video).
// Must match server/courses/course_intro_pdfs.js.

export const MAX_INTRO_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_INTRO_PDF_LABEL = '50 MB';
export const MAX_INTRO_PDFS = 10;
/** For <input type="file" accept>. */
export const PDF_ACCEPT = '.pdf,application/pdf';
export const INTRO_PDF_UPLOAD_NOTE = `PDF only, up to ${MAX_INTRO_PDF_LABEL} each, ${MAX_INTRO_PDFS} files max`;

/** Why this file can't be attached as a PDF, or '' when it's fine. */
export function pdfFileProblem(file) {
  if (!file) return 'Please choose a PDF.';
  if (!/\.pdf$/i.test(String(file.name || ''))) return `"${file.name}" is not a PDF file.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > MAX_INTRO_PDF_BYTES) {
    return `"${file.name}" is too large. Maximum allowed size is ${MAX_INTRO_PDF_LABEL} per PDF.`;
  }
  return '';
}

/**
 * Splits picked files into the ones that can be attached and the reasons the others can't,
 * keeping the total at MAX_INTRO_PDFS.
 * @param {File[]} picked
 * @param {number} alreadyAttached  PDFs the course already has (saved + waiting to upload)
 * @returns {{ accepted: File[], problems: string[] }}
 */
export function acceptPdfFiles(picked, alreadyAttached) {
  const accepted = [];
  const problems = [];
  for (const file of picked) {
    const problem = pdfFileProblem(file);
    if (problem) { problems.push(problem); continue; }
    if (alreadyAttached + accepted.length >= MAX_INTRO_PDFS) {
      problems.push(`A course can have at most ${MAX_INTRO_PDFS} PDFs. "${file.name}" was not added.`);
      continue;
    }
    accepted.push(file);
  }
  return { accepted, problems };
}

/** "1.2 MB" / "340 KB" for a byte count. */
export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
