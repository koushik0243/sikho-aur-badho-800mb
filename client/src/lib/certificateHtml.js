// A course certificate's HTML from its template (QA D4) — one builder for the learner's
// certificate page and the store owner / super admin one, so every viewer sees the same
// certificate:
//   • placeholders filled in: name, course, date, score, certificate ID, chapters, signatory,
//     signature, verify link and the achievement wording;
//   • templates whose "Date of Issue" / "Signature" boxes are only blank lines get the issue
//     date + certificate ID and the signatory + verify link written into those boxes;
//   • the wording follows the score: "with distinction" (85%+), "with merit" (70%+), otherwise a
//     plain completion — never "excellence and distinction" at 65%.

const DATE_FMT = { day: 'numeric', month: 'long', year: 'numeric' };

export function certificateDate(d) {
  if (!d) return '—';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-GB', DATE_FMT);
}

/** The public page where anyone can check a certificate number. */
export function certificateVerifyUrl(certificateNo) {
  if (!certificateNo || typeof window === 'undefined') return '';
  return `${window.location.origin}/verify/${encodeURIComponent(certificateNo)}`;
}

/** The score band: 'distinction' (85+), 'merit' (70+) or 'completion'. */
export function achievementLevel(score) {
  const n = Number(score);
  if (n >= 85) return 'distinction';
  if (n >= 70) return 'merit';
  return 'completion';
}

const ACHIEVEMENT_PHRASE = { distinction: 'with distinction', merit: 'with merit', completion: '' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Fixed wording in the built-in templates, made to follow the score. */
function wordingFor(level) {
  const phrase = ACHIEVEMENT_PHRASE[level];
  const top = level === 'distinction';
  return [
    [/with excellence and distinction/gi, phrase || 'for completing the course'],
    [/has successfully completed the following course with excellence,/gi, `has successfully completed the following course${phrase ? ` ${phrase}` : ''},`],
    [/demonstrating outstanding commitment and mastery of all subject matter in/gi,
      top ? 'demonstrating outstanding commitment and mastery of all subject matter in' : 'covering the subject matter of'],
    [/has successfully demonstrated outstanding commitment and mastery upon completing the course/gi,
      top ? 'has successfully demonstrated outstanding commitment and mastery upon completing the course' : `has successfully completed the course${phrase ? ` ${phrase}` : ''}`],
    [/Certificate of Excellence/g, top ? 'Certificate of Excellence' : 'Certificate of Completion'],
    [/CERTIFICATE OF EXCELLENCE/g, top ? 'CERTIFICATE OF EXCELLENCE' : 'CERTIFICATE OF COMPLETION'],
  ];
}

const DATE_LABEL_RE = /^\s*(date of issue|issue date|date issued|issued on|date)\s*$/i;
const SIGN_LABEL_RE = /signature|signatory/i;
const BLANK_RE = /^[\s_.\-–—]*$/;

/** The element holding a box's value, right before its label: a blank line or an empty bar. */
function slotBefore(label) {
  const prev = label.previousElementSibling;
  if (prev && BLANK_RE.test(prev.textContent || '') && !prev.querySelector('img')) return prev;
  return null;
}

/** Writes `html` into the value slot above `label` (or right before the label). */
function fillBox(doc, label, html) {
  const slot = slotBefore(label);
  const box = doc.createElement('div');
  box.setAttribute('style', 'font-size:12px;line-height:1.35;color:#333;margin:0 0 4px;text-align:center');
  box.innerHTML = html;
  if (slot && slot.textContent.trim()) {
    slot.innerHTML = '';
    slot.appendChild(box);           // a "________" line: replace it with the value
  } else {
    label.parentNode.insertBefore(box, slot || label); // an empty bar: the value goes above it
  }
}

const leaves = (doc) => [...doc.body.querySelectorAll('*')].filter(el => el.children.length === 0);

/**
 * Fills the template's blank Date of Issue / Signature boxes, or adds a footer line when it
 * has neither. Only in the browser (DOMParser); anywhere else the HTML is returned unchanged.
 */
function fillBlankBoxes(html, { dateStr, certificateNo, verifyUrl, signatory, needId, needVerify }) {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const all = leaves(doc);
  const dateLabel = all.find(el => DATE_LABEL_RE.test(el.textContent || ''));
  const signLabel = all.find(el => el !== dateLabel && SIGN_LABEL_RE.test(el.textContent || ''));
  const idLine = needId && certificateNo ? `<div style="font-size:9.5px;color:#777;letter-spacing:.5px;margin-top:2px">ID: ${esc(certificateNo)}</div>` : '';
  const verifyLine = needVerify && verifyUrl ? `<div style="font-size:9px;color:#777;margin-top:2px">Verify: ${esc(verifyUrl.replace(/^https?:\/\//, ''))}</div>` : '';
  let placedId = !idLine;
  let placedVerify = !verifyLine;

  if (dateLabel && slotBefore(dateLabel)) {
    fillBox(doc, dateLabel, `<div style="font-weight:600">${esc(dateStr)}</div>${idLine}`);
    placedId = true;
  }
  if (signLabel && slotBefore(signLabel)) {
    const sig = signatory?.signature
      ? `<img src="${esc(signatory.signature)}" alt="Signature" style="display:block;margin:0 auto 2px;max-height:44px;max-width:150px"/>`
      : '';
    const name = signatory?.name ? `<div style="font-weight:600">${esc(signatory.name)}</div>` : '';
    fillBox(doc, signLabel, `${sig}${name}${verifyLine}`);
    placedVerify = true;
  }
  if (!placedId || !placedVerify) {
    const foot = doc.createElement('div');
    foot.setAttribute('style', 'text-align:center;font:500 10px/1.5 sans-serif;color:#6b7280;margin-top:10px');
    foot.innerHTML = [!placedId ? `Certificate ID: ${esc(certificateNo)}` : '', !placedVerify ? `Verify: ${esc(verifyUrl)}` : ''].filter(Boolean).join(' &nbsp;·&nbsp; ');
    (doc.body.firstElementChild || doc.body).appendChild(foot);
  }
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

/**
 * @param {{ template: { desc?: string }, learnerName: string, courseName: string, score: number|null,
 *   completionDate: any, chapters: number, certificateNo: string, signatory?: { name: string, signature: string|null } }} input
 * @returns {string|null} the certificate's HTML (null without a template)
 */
export function buildCertificateHtml({ template, learnerName, courseName, score, completionDate, chapters, certificateNo, signatory = null }) {
  if (!template?.desc) return null;
  let html = template.desc;
  // Names typed by people go into HTML: escaped.
  learnerName = esc(learnerName);
  courseName = esc(courseName);
  const dateStr = certificateDate(completionDate);
  const scoreStr = Number(score) > 0 ? `${score}%` : '—';
  const certId = certificateNo || '—';
  const verifyUrl = certificateVerifyUrl(certificateNo);
  const level = achievementLevel(score);
  // Whether the template prints these itself (else they go into its blank boxes).
  const needId = !/\{\{\s*cert(ificate)?[_\s]?id\s*\}\}|\[CERT[_ ]ID\]|\{cert_?id\}/i.test(html);
  const needVerify = !/\{\{\s*verify[_\s]?(url|link)\s*\}\}/i.test(html);
  const signatureImg = signatory?.signature
    ? `<img src="${esc(signatory.signature)}" alt="Signature" style="max-height:44px;max-width:150px"/>` : '';

  const pairs = [
    [/\{\{\s*learner[_\s]?name\s*\}\}/gi, learnerName],
    [/\{\{\s*student[_\s]?name\s*\}\}/gi, learnerName],
    [/\{\{\s*recipient[_\s]?name\s*\}\}/gi, learnerName],
    [/\{\{\s*full[_\s]?name\s*\}\}/gi, learnerName],
    [/\{\{\s*name\s*\}\}/gi, learnerName],
    [/\{\{\s*course[_\s]?name\s*\}\}/gi, courseName],
    [/\{\{\s*course[_\s]?title\s*\}\}/gi, courseName],
    [/\{\{\s*program[_\s]?name\s*\}\}/gi, courseName],
    [/\{\{\s*course\s*\}\}/gi, courseName],
    [/\{\{\s*(completion|issue)[_\s]?date\s*\}\}/gi, dateStr],
    [/\{\{\s*date\s*\}\}/gi, dateStr],
    [/\{\{\s*score\s*\}\}/gi, scoreStr],
    [/\{\{\s*marks\s*\}\}/gi, scoreStr],
    [/\{\{\s*certificate[_\s]?id\s*\}\}/gi, certId],
    [/\{\{\s*cert[_\s]?id\s*\}\}/gi, certId],
    [/\{\{\s*chapters\s*\}\}/gi, String(chapters ?? '')],
    [/\{\{\s*verify[_\s]?(url|link)\s*\}\}/gi, verifyUrl],
    [/\{\{\s*signatory\s*\}\}/gi, esc(signatory?.name || '')],
    [/\{\{\s*signature\s*\}\}/gi, signatureImg],
    [/\{\{\s*achievement\s*\}\}/gi, ACHIEVEMENT_PHRASE[level]],
    [/\[LEARNER[_ ]NAME\]/gi, learnerName],
    [/\[STUDENT[_ ]NAME\]/gi, learnerName],
    [/\[NAME\]/gi, learnerName],
    [/\[COURSE[_ ]NAME\]/gi, courseName],
    [/\[COURSE[_ ]TITLE\]/gi, courseName],
    [/\[DATE\]/gi, dateStr],
    [/\[SCORE\]/gi, scoreStr],
    [/\[CERT[_ ]ID\]/gi, certId],
    [/\{learner_?name\}/gi, learnerName],
    [/\{student_?name\}/gi, learnerName],
    [/\{name\}/gi, learnerName],
    [/\{course_?name\}/gi, courseName],
    [/\{course\}/gi, courseName],
    [/\{date\}/gi, dateStr],
    [/\{score\}/gi, scoreStr],
    [/\{marks\}/gi, scoreStr],
    [/\{cert_?id\}/gi, certId],
    ...wordingFor(level),
  ];
  pairs.forEach(([pat, val]) => { html = html.replace(pat, () => val); });
  return fillBlankBoxes(html, { dateStr, certificateNo, verifyUrl, signatory, needId, needVerify });
}

/**
 * Template HTML for a preview iframe: <script> elements and inline on…= handlers removed.
 * The preview iframes are sandboxed without scripts, so a script in a template only
 * produced "Blocked script execution in about:srcdoc" errors in the console (QA B14).
 */
export function previewSafeHtml(html) {
  return String(html ?? '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}
