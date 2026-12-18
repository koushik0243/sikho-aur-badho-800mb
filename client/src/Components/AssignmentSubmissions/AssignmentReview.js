'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../service/apiService';
import {
  loadSubmissionVideo, formatBytes, formatDayDate, videoComments, pauseOtherVideos,
  currentAttemptOf, currentAttemptVideos, pastAttempts, reviewerRoleLabel,
} from '../../lib/assignmentSubmission';
import { numberChapters, isFinalChapter } from '../../lib/assignmentChapters';
import ChapterOptions from './ChapterOptions';
import q from '../StoreOwner/QuizResult/QuizResult.module.css';
import s from './AssignmentReview.module.css';

// Homework review for one organization (super admin: any organization; store owner: their own —
// the server enforces this): pick a learner, course and chapter, watch every video the learner
// uploaded (free seeking), Approve / Reject and comment on each one (super admin and store owner
// see each other's decisions and either can change them), then give the final review: Approved
// (complete — locked from then on) or Rejected (the learner is emailed and must upload again).
// A rejection closes that attempt: the learner's re-upload is the next attempt, and every
// earlier attempt (videos, comments, decision) stays below as read-only history.

const toArr = res => (Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : Array.isArray(res?.data?.data) ? res.data.data : []);
const fmtDateTime = d => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const learnerName = l => l?.name || l?.fullName || `${l?.firstName || ''} ${l?.lastName || ''}`.trim() || 'Learner';

const STATUS = {
  approved: { label: 'Approved', cls: 'pillGood' },
  reupload: { label: 'Rejected', cls: 'pillWarn' },
  pending: { label: 'Waiting for review', cls: 'pillInfo' },
  none: { label: 'Not submitted', cls: 'pillMuted' },
};
// The server's `state` (open | pending | rejected | approved); older responses only have `review`.
const STATE_TO_STATUS = { approved: 'approved', pending: 'pending', rejected: 'reupload', open: 'none' };
const statusOf = item => STATE_TO_STATUS[item.state] || item.review?.status || (item.submission ? 'pending' : 'none');

const BackArrow = <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" /></svg>;
const TickIcon = <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16" aria-hidden="true"><path fillRule="evenodd" d="M16.704 5.296a1 1 0 010 1.408l-7.5 7.5a1 1 0 01-1.408 0l-3.5-3.5a1 1 0 111.408-1.408L8.5 12.09l6.796-6.794a1 1 0 011.408 0z" clipRule="evenodd"/></svg>;
const CrossIcon = <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16" aria-hidden="true"><path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd"/></svg>;
const ClockIcon = <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16" aria-hidden="true"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd"/></svg>;
const Chevron = <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16"><path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" /></svg>;

/** Video `n` of the submission with normal controls: play, pause, seek and drag freely. */
function ReviewVideo({ recordId, n }) {
  const [state, setState] = useState({ id: null, url: '', error: '' });
  const key = `${recordId}#${n}`;
  useEffect(() => {
    if (!recordId) return undefined;
    let cancelled = false;
    let url = '';
    loadSubmissionVideo(recordId, n)
      .then(u => { url = u; if (!cancelled) setState({ id: key, url: u, error: '' }); else URL.revokeObjectURL(u); })
      .catch(err => { if (!cancelled) setState({ id: key, url: '', error: err.message }); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [recordId, n, key]);
  if (state.id !== key) return <div className={s.videoBox}><p className={s.videoNote}>Loading video…</p></div>;
  if (state.error) return <div className={s.videoBox}><p className={s.videoError}>{state.error}</p></div>;
  return <div className={s.videoBox}><video className={s.video} src={state.url} controls playsInline preload="metadata" controlsList="nodownload noplaybackrate noremoteplayback" disablePictureInPicture onPlay={pauseOtherVideos} /></div>;
}

/** "TCS-TSM" → "TT", "Koushik Rudra" → "KR" */
const initials = (name) => (String(name || 'R').split(/[\s\-_.]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('') || 'R').toUpperCase();

const ROLE_LABEL = { superadmin: 'Super Admin', owner: 'Store owner' };

/**
 * Where one video stands (QA D7: the assignment has ONE review action, the Final review). The
 * decision of the video's attempt is shown on it — saved on the video when the review is made;
 * for older records it is taken from the attempt's review (`outcome`).
 * @param {{ video: object, outcome: 'approved'|'rejected'|'pending'|'replaced', review?: object }} props
 */
function VideoDecision({ video, outcome, review }) {
  const fromReview = (outcome === 'approved' || outcome === 'rejected') && review
    ? { status: outcome, reviewerName: review.reviewerName, reviewerRole: review.reviewerRole, reviewedAt: review.reviewedAt }
    : null;
  // The attempt's decision wins (an older per-video note may disagree); none while undecided.
  // While the assignment waits, the reviewer's own mark on this video (Approve / Reject) shows.
  const d = fromReview || video.decision || null;
  const tone = d?.status === 'approved' ? s.vDecisionApproved : d?.status === 'rejected' ? s.vDecisionRejected : '';
  return (
    <div className={`${s.vDecision} ${tone}`}>
      <span className={`${s.vDecisionIcon} ${d?.status === 'approved' ? s.vIconOk : d?.status === 'rejected' ? s.vIconNo : s.vIconWait}`} aria-hidden="true">
        {d?.status === 'approved' ? TickIcon : d?.status === 'rejected' ? CrossIcon : ClockIcon}
      </span>
      <span className={s.vDecisionText} aria-live="polite">
        {d ? (
          <>
            <strong>{d.status === 'approved' ? 'Approved' : 'Rejected'}</strong>
            <span>{outcome === 'pending' ? '' : 'with the assignment, '}by {d.reviewerName || 'Reviewer'} ({ROLE_LABEL[d.reviewerRole] || 'Reviewer'}){d.reviewedAt ? ` · ${fmtDateTime(d.reviewedAt)}` : ''}</span>
          </>
        ) : outcome === 'replaced'
          ? <span>Not reviewed — a newer attempt replaced it.</span>
          : <span>Waiting for review — approve or reject this video, then give your decision below.</span>}
      </span>
    </div>
  );
}

/** One uploaded video: player (free seeking), its attempt's decision, its comments, and a box to add a comment. */
function VideoReviewItem({ recordId, video, latest, locked, canReview, learnerId, topicId, onSaved, outcome = 'pending', review = null }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [marking, setMarking] = useState('');
  // Newest comment first, oldest last
  const comments = videoComments(video).filter(cm => cm.note).reverse();

  async function markVideo(status) {
    if (marking) return;
    setMarking(status);
    try {
      const res = await apiServiceHandler('POST', 'topic-activity/video-decision', { userId: learnerId, topicId, video: video.n, status });
      toast.success(res?.message || 'Saved.');
      onSaved(res?.data);
    } catch (err) {
      toast.warning(err?.response?.data?.message || 'Could not save your mark on this video.');
    } finally {
      setMarking('');
    }
  }

  async function saveComment() {
    if (!note.trim()) return;
    setSaving(true);
    try {
      const res = await apiServiceHandler('POST', 'topic-activity/video-comment', { userId: learnerId, topicId, video: video.n, note });
      toast.success(res?.message || 'Comment saved.');
      setNote('');
      onSaved(res?.data);
    } catch (err) {
      toast.warning(err?.response?.data?.message || 'Could not save the comment.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className={`${s.vItem} ${latest ? s.vItemLatest : ''}`}>
      <ReviewVideo recordId={recordId} n={video.n} />
      <div className={s.vBody}>
        <div className={s.vHead}>
          <div className={s.vTitleRow}>
            <span className={s.vNum}>Video {video.n}</span>
            {latest && <span className={s.vLatest}>Latest</span>}
          </div>
          <span className={s.vDate}>{fmtDateTime(video.uploadedAt)}</span>
        </div>
        <div className={s.vFile} title={video.originalName}>
          <svg className={s.vFileIcon} viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2.5" /><path d="M16 10.5 21 7.5v9l-5-3" /></svg>
          <span className={s.vFileName}>{video.originalName || `Video ${video.n}`}</span>
          <span className={s.vSize}>{formatBytes(video.size)}</span>
        </div>

        <VideoDecision video={video} outcome={outcome} review={review} />
        {!locked && canReview && outcome === 'pending' && (
          <div className={s.vMarkBtns} role="group" aria-label={`Mark Video ${video.n}`}>
            <button type="button" className={`${s.vMarkBtn} ${s.vMarkOk} ${video.decision?.status === 'approved' ? s.vMarkOn : ''}`}
              onClick={() => markVideo('approved')} disabled={Boolean(marking)} aria-pressed={video.decision?.status === 'approved'}>
              {TickIcon} {marking === 'approved' ? 'Saving…' : 'Approve video'}
            </button>
            <button type="button" className={`${s.vMarkBtn} ${s.vMarkNo} ${video.decision?.status === 'rejected' ? s.vMarkOn : ''}`}
              onClick={() => markVideo('rejected')} disabled={Boolean(marking)} aria-pressed={video.decision?.status === 'rejected'}>
              {CrossIcon} {marking === 'rejected' ? 'Saving…' : 'Reject video'}
            </button>
          </div>
        )}

        {(comments.length > 0 || !locked) && (
          <div className={s.vCmts}>
            <h5 className={s.vCmtsTitle}>Comments <span className={s.vCount}>{comments.length}</span></h5>
            {comments.length > 0 ? (
              <ul className={s.cmts} aria-label={`Comments on Video ${video.n}`}>
                {comments.map((cm, i) => (
                  <li key={i} className={s.cmtsItem}>
                    <span className={s.cmtsAvatar} aria-hidden="true">{initials(cm.reviewerName)}</span>
                    <div className={s.cmtsBody}>
                      <span className={s.cmtsHead}>
                        Comment <em>by</em> <strong>{cm.reviewerName || 'Reviewer'}</strong>{cm.reviewedAt && <> <em>on</em> {formatDayDate(cm.reviewedAt)}</>}
                      </span>
                      <p className={s.cmtsText}>{cm.note}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className={s.versionNoComment}>No comment on this video yet.</p>}
            {/* Comment box — only where the page allows reviewing (canReview) */}
            {!locked && canReview && (
              <div className={s.vComposer}>
                <label className={s.srOnly} htmlFor={`cm-${topicId}-${video.n}`}>Comment on Video {video.n}</label>
                <textarea id={`cm-${topicId}-${video.n}`} value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000}
                  placeholder={comments.length ? 'Add another comment on this video…' : 'Comment on this video…'} />
                <div className={s.vComposerBar}>
                  <span className={s.vChars}>{note.length}/1000</span>
                  <button type="button" className={s.commentBtn} onClick={saveComment} disabled={saving || !note.trim()}>
                    {saving ? 'Saving…' : 'Add comment'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

const DECISION_LABEL = { approved: 'Approved', reupload: 'Rejected' };

/** One final decision in the history: status, reviewer (and role), date and note. */
function DecisionLine({ review }) {
  const role = reviewerRoleLabel(review.reviewerRole);
  return (
    <li className={`${s.histDecision} ${review.status === 'approved' ? s.histDecisionOk : ''}`}>
      <span><strong>{DECISION_LABEL[review.status] || review.status}</strong> by {review.reviewerName || 'Reviewer'}{role ? ` (${role})` : ''} · {fmtDateTime(review.reviewedAt)}</span>
      {review.note && <span className={s.histNote}>“{review.note}”</span>}
    </li>
  );
}

/**
 * The learner's earlier attempts, newest first: each with its final decision and its videos
 * (comments and per-video decisions included). Read-only — they were already reviewed.
 */
function AttemptHistory({ recordId, attempts, learnerId, topicId }) {
  return (
    <div className={s.history}>
      <h4 className={s.finalTitle}>Earlier attempts <span className={s.vCount}>{attempts.length}</span></h4>
      {attempts.map(a => <HistoryAttempt key={a.n} attempt={a} recordId={recordId} learnerId={learnerId} topicId={topicId} />)}
    </div>
  );
}

/** One earlier attempt, collapsed: its videos load only once it is opened. */
function HistoryAttempt({ attempt: a, recordId, learnerId, topicId }) {
  const [open, setOpen] = useState(false);
  const last = a.reviews[a.reviews.length - 1];
  return (
    <details className={s.histItem} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className={s.histSummary}>
        <span>Attempt {a.n}</span>
        <span className={`${s.pill} ${s[last?.status === 'approved' ? 'pillGood' : 'pillWarn']}`}>
          {DECISION_LABEL[last?.status] || 'Replaced'}
        </span>
        <span className={s.histMeta}>{a.videos.length} video{a.videos.length === 1 ? '' : 's'}</span>
      </summary>
      {a.reviews.length > 0 && <ul className={s.histDecisions}>{a.reviews.map((r, i) => <DecisionLine key={i} review={r} />)}</ul>}
      {open && a.videos.length > 0 && (
        <ul className={s.vGrid}>
          {[...a.videos].reverse().map(v => (
            <VideoReviewItem key={v.n} recordId={recordId} video={v} latest={false}
              locked canReview={false} learnerId={learnerId} topicId={topicId} onSaved={() => {}}
              outcome={last?.status === 'approved' ? 'approved' : last?.status === 'reupload' ? 'rejected' : 'replaced'} review={last} />
          ))}
        </ul>
      )}
    </details>
  );
}

/** One assignment: every video with its comment, then the final Approved / Rejected review. */
function AssignmentCard({ item, learnerId, learner, canReview, onSaved }) {
  const current = statusOf(item);
  const locked = current === 'approved';
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  // The attempt under review now; earlier (rejected) attempts are shown as history below.
  const attempt = currentAttemptOf(item);
  const videos = Array.isArray(item.videos) ? currentAttemptVideos(item) : [];
  const history = pastAttempts(item);
  const hasVideo = videos.length > 0;
  // Rejecting needs videos waiting in this attempt (an attempt can't be rejected twice).
  const canReject = hasVideo && current === 'pending';
  // Header status: with marks on the videos, "Approved" when every video is approved, or the counts.
  const marks = videos.map(v => v.decision?.status);
  const nOk = marks.filter(m => m === 'approved').length;
  const nNo = marks.filter(m => m === 'rejected').length;
  const st = current !== 'pending' || nOk + nNo === 0 ? STATUS[current]
    : nNo === 0 && nOk === videos.length ? STATUS.approved
      : { label: `Accepted: ${nOk}, Rejected: ${nNo}`, cls: nNo ? 'pillWarn' : 'pillInfo' };
  const groupName = `review-${item.topicId}`;
  const topicId = String(item.topicId);

  async function submitReview() {
    if (!choice || (choice === 'reupload' && !canReject)) return;
    setSaving(true);
    try {
      const res = await apiServiceHandler('POST', 'topic-activity/review', { userId: learnerId, topicId, status: choice, note });
      toast.success(res?.message || 'Saved.');
      setChoice(''); setNote('');
      onSaved(item.topicId, res?.data);
    } catch (err) {
      toast.warning(err?.response?.data?.message || 'Could not save the review.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={s.card} aria-labelledby={`asg-${item.topicId}`}>
      <div className={s.cardHead}>
        <div className={s.cardHeadText}>
          <h3 id={`asg-${item.topicId}`} className={s.cardTitle}>{item.title}</h3>
          <p className={s.cardMeta}>
            {history.length > 0 && <>Attempt {attempt} · </>}
            {hasVideo
              ? <>{videos.length} video{videos.length === 1 ? '' : 's'} uploaded · latest {fmtDateTime(videos[videos.length - 1].uploadedAt)}</>
              : current === 'reupload'
                ? `Waiting for ${learnerName(learner)} to upload again.`
                : `${learnerName(learner)} hasn't uploaded a video for this assignment yet.`}
          </p>
        </div>
        <span className={`${s.pill} ${s[st.cls]}`}>{st.label}</span>
      </div>

      <div className={s.cardInner}>
        {locked && (
          <div className={s.lockedNote} role="status">
            <strong>Approved</strong>
            <span>
              {item.review?.reviewerName || 'A reviewer'}{reviewerRoleLabel(item.review?.reviewerRole) ? ` (${reviewerRoleLabel(item.review.reviewerRole)})` : ''} approved this assignment on {fmtDateTime(item.review?.reviewedAt)} — it can no longer be changed.
            </span>
            {item.review?.note && <span className={s.lockedNoteText}>“{item.review.note}”</span>}
          </div>
        )}

        {/* ── Every video of the current attempt, each with its own comment ── */}
        {hasVideo ? (
          <ul className={s.vGrid}>
            {[...videos].reverse().map(v => (
              <VideoReviewItem key={v.n} recordId={String(item.recordId)} video={v} latest={v.n === videos[videos.length - 1].n}
                locked={locked} canReview={canReview} learnerId={learnerId} topicId={topicId} onSaved={rec => onSaved(item.topicId, rec)}
                outcome={locked ? 'approved' : 'pending'} review={item.review} />
            ))}
          </ul>
        ) : (
          <div className={`${s.videoBox} ${s.videoEmpty}`}>
            <p className={s.videoNote}>{current === 'reupload' ? `No new video yet for attempt ${attempt}` : 'No video uploaded'}</p>
          </div>
        )}

        {/* ── Final review (after all the videos) — not shown once approved, nor where reviewing is off ── */}
        {!locked && canReview && (
          <div className={s.finalReview}>
            <h4 className={s.finalTitle}>Your decision{current === 'pending' && <span className={s.finalBadge}>Action needed</span>} <span className={s.finalHint}>applies to all {videos.length || ''} video{videos.length === 1 ? '' : 's'} of this assignment</span></h4>
            {current === 'reupload' && item.review?.reviewedAt && (
              <p className={s.lastReview}>
                Last decision: Rejected · {item.review.reviewerName || 'Reviewer'} · {fmtDateTime(item.review.reviewedAt)}
                {item.review.note ? ` — “${item.review.note}”` : ''}. The learner has been asked to upload again — you can review their new video once it arrives.
              </p>
            )}
            <fieldset className={s.choicesRow}>
              <legend className={s.srOnly}>Final review</legend>
              <label className={`${s.choice} ${choice === 'approved' ? s.choiceOn : ''}`}>
                <input type="radio" name={groupName} value="approved" checked={choice === 'approved'} onChange={() => setChoice('approved')} />
                <span className={`${s.choiceIcon} ${s.choiceIconOk}`} aria-hidden="true">{TickIcon}</span>
                <span>
                  <strong>Approve</strong>
                  <small>The assignment is complete{hasVideo ? '' : ' (even without a video)'}. It can’t be changed afterwards.</small>
                </span>
              </label>
              <label className={`${s.choice} ${s.choiceReject} ${choice === 'reupload' ? s.choiceOn : ''} ${canReject ? '' : s.choiceOff}`}>
                <input type="radio" name={groupName} value="reupload" checked={choice === 'reupload'} disabled={!canReject} onChange={() => setChoice('reupload')} />
                <span className={`${s.choiceIcon} ${s.choiceIconNo}`} aria-hidden="true">{CrossIcon}</span>
                <span>
                  <strong>Reject</strong>
                  <small>
                    {canReject ? 'The learner is notified and can upload a new attempt. This attempt is kept in the history.'
                      : current === 'reupload' ? 'Already rejected — available again once the learner uploads a new video.'
                        : 'Available once the learner has uploaded a video.'}
                  </small>
                </span>
              </label>
            </fieldset>
            <label className={s.noteField}>
              <span>Note for the learner {choice === 'reupload' ? '(what to fix)' : '(optional)'}</span>
              <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={1000}
                placeholder={choice === 'reupload' ? 'e.g. The audio is missing — please record again with sound.' : 'e.g. Well done!'} />
            </label>
            <div className={s.actions}>
              <button type="button" className={`${s.saveBtn} ${choice === 'reupload' ? s.saveBtnReject : choice === 'approved' ? s.saveBtnApprove : ''}`} onClick={submitReview} disabled={saving || !choice || (choice === 'reupload' && !canReject)}>
                {saving ? 'Saving…' : choice === 'approved' ? 'Approve assignment' : choice === 'reupload' ? 'Reject assignment' : 'Submit review'}
              </button>
              {!choice && <span className={s.lastReview}>Choose Approved or Rejected.</span>}
            </div>
          </div>
        )}

        {/* ── Earlier attempts: their videos, comments and decisions (read-only) ── */}
        {history.length > 0 && (
          <AttemptHistory recordId={String(item.recordId)} attempts={history} learnerId={learnerId} topicId={topicId} />
        )}
      </div>
    </section>
  );
}

/**
 * canReview=false makes the page view-only: videos and comments, no comment box or Final review.
 * initialLearnerId / initialCourseId / initialChapterId open it already filtered (Assignment Result → Results).
 * showFilters=false leaves out the "Assignment Review" box (learner / course / chapter dropdowns).
 */
export default function AssignmentReview({ orgId, orgName = '', backHref = '', canReview = true, initialLearnerId = '', initialCourseId = '', initialChapterId = '', showFilters = true, queue = null }) {
  const router = useRouter();

  const [learners, setLearners] = useState([]);
  const [courses, setCourses] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [learnerId, setLearnerId] = useState(initialLearnerId);
  const [courseId, setCourseId] = useState(initialLearnerId ? initialCourseId : '');
  const [chapterId, setChapterId] = useState(initialLearnerId && initialCourseId ? initialChapterId : '');
  const [loadingBase, setLoadingBase] = useState(true);
  const [items, setItems] = useState(null); // null = not loaded for this selection

  // Learners of the organization
  useEffect(() => {
    if (!orgId) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `user/admin/list?orgId=${orgId}&user_type=employee&orgRole=employee`).catch(() => null)
      .then(lr => {
        if (cancelled) return;
        setLearners(toArr(lr));
        setLoadingBase(false);
      });
    return () => { cancelled = true; };
  }, [orgId]);

// ── Courses: only the selected learner's own courses (none until a learner is picked) ──
  useEffect(() => {
    if (!learnerId) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `course-assignment/list?userId=${learnerId}&t=${Date.now()}`)
      .then(res => {
        if (cancelled) return;
        const seen = new Map();
        toArr(res).forEach(a => {
          const c = a.courseId;
          if (c?._id && !seen.has(String(c._id))) seen.set(String(c._id), { _id: String(c._id), title: c.title || 'Untitled' });
        });
        setCourses([...seen.values()].sort((x, y) => x.title.localeCompare(y.title)));
      })
      .catch(() => { if (!cancelled) setCourses([]); });
    return () => { cancelled = true; };
  }, [learnerId]);

  // Chapters of the chosen course — only those that contain an assignment. Each keeps its
  // number in the whole course (n), so "Ch 4" stays Ch 4 even when chapters 1–3 are hidden.
  useEffect(() => {
    if (!courseId) return undefined;
    let cancelled = false;
    Promise.all([
      apiServiceHandler('GET', `chapter/list?courseId=${courseId}`),
      apiServiceHandler('GET', `topic/list?courseId=${courseId}`),
    ])
      .then(([chRes, topicRes]) => {
        if (cancelled) return;
        const withAssignment = new Set(toArr(topicRes)
          .filter(t => String(t?.video_type || '').toLowerCase() === 'assignment' && !t.deletedAt)
          .map(t => String(t.chapterId)));
        // The Final Course Assignment is not numbered and is listed on its own.
        setChapters(numberChapters(toArr(chRes)).filter(ch => withAssignment.has(String(ch._id))));
      })
      .catch(() => { if (!cancelled) setChapters([]); });
    return () => { cancelled = true; };
  }, [courseId]);

  // Assignments in the chapter with this learner's video + review
  useEffect(() => {
    if (!learnerId || !courseId || !chapterId) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `topic-activity/review-items?userId=${learnerId}&courseId=${courseId}&chapterId=${chapterId}&t=${Date.now()}`)
      .then(res => { if (!cancelled) setItems({ key: `${learnerId}|${chapterId}`, list: toArr(res), enrolled: res?.enrolled !== false }); })
      .catch(err => { if (!cancelled) setItems({ key: `${learnerId}|${chapterId}`, list: [], enrolled: true, error: err?.response?.data?.message || 'Could not load assignments.' }); });
    return () => { cancelled = true; };
  }, [learnerId, courseId, chapterId]);

  const ready = learnerId && courseId && chapterId;
  const current = ready && items?.key === `${learnerId}|${chapterId}` ? items : null;
  const learner = learners.find(l => String(l._id) === learnerId);

  const onSaved = (topicId, rec) => setItems(prev => (prev ? {
    ...prev,
    list: prev.list.map(it => (String(it.topicId) === String(topicId)
      ? {
        ...it, recordId: it.recordId || rec?._id || null, review: rec?.review || it.review, videos: Array.isArray(rec?.videos) ? rec.videos : it.videos,
        // the attempt history and where it stands now
        reviews: Array.isArray(rec?.reviews) ? rec.reviews : it.reviews, attempt: rec?.attempt ?? it.attempt, state: rec?.state || it.state,
        done: rec?.review?.status === 'approved',
      }
      : it)),
  } : prev));

  const pickCourse = v => { setCourseId(v); setChapterId(''); setChapters([]); };
  // Picking (or clearing) the learner resets the course and chapter below it.
  const pickLearner = v => { setLearnerId(v); setCourses([]); pickCourse(''); };

  return (
      <div className={q.page}>
        <button className={q.backBtn} onClick={() => (backHref ? router.push(backHref) : router.back())}>{BackArrow} Back</button>
        {queue}

        {showFilters && (
        <div className={q.filterCard}>
          <p className={q.filterMeta}>Assignment Review</p>
          <h2 className={q.filterTitle}>Assignments{orgName ? ` — ${orgName}` : ''}</h2>
          <div className={`${q.filterRow} ${s.filterRow3}`}>
            <div className={q.filterGroup}>
              <label className={q.filterLabel} htmlFor="asg-learner">Learner</label>
              <div className={q.selectWrap}>
                <select id="asg-learner" className={q.select} value={learnerId} onChange={e => pickLearner(e.target.value)} disabled={loadingBase}>
                  <option value="">{loadingBase ? 'Loading learners…' : learners.length ? '— Select a learner —' : 'No learners in this organization'}</option>
                  {learners.map(l => <option key={String(l._id)} value={String(l._id)}>{learnerName(l)}</option>)}
                </select>
                <span className={q.selectArrow}>{Chevron}</span>
              </div>
            </div>
            <div className={q.filterGroup}>
              <label className={q.filterLabel} htmlFor="asg-course">Course</label>
              <div className={q.selectWrap}>
                <select id="asg-course" className={q.select} value={courseId} onChange={e => pickCourse(e.target.value)} disabled={!learnerId}>
                  <option value="">{!learnerId ? '— Select a learner first —' : courses.length ? '— Select a course —' : 'No courses assigned'}</option>
                  {courses.map(c => <option key={c._id} value={c._id}>{c.title}</option>)}
                </select>
                <span className={q.selectArrow}>{Chevron}</span>
              </div>
            </div>
            <div className={q.filterGroup}>
              <label className={q.filterLabel} htmlFor="asg-chapter">Chapter</label>
              <div className={q.selectWrap}>
                <select id="asg-chapter" className={q.select} value={chapterId} onChange={e => setChapterId(e.target.value)} disabled={!courseId}>
                  <option value="">{!courseId || chapters.length ? '— Select a chapter —' : 'No chapter with an assignment'}</option>
                  <ChapterOptions chapters={chapters} />
                </select>
                <span className={q.selectArrow}>{Chevron}</span>
              </div>
            </div>
          </div>
        </div>
        )}

        {!ready ? (
          <div className={q.emptyWrap}>
            <p className={q.emptyTitle}>Select a learner, course and chapter to review assignments</p>
            <span className={q.emptySub}>Each assignment in the chapter shows the learner&apos;s video with the review options.</span>
          </div>
        ) : !current ? (
          <div className={q.loadingWrap}><div className={q.spinner} /></div>
        ) : current.error ? (
          <div className={q.emptyWrap}><p className={q.emptyTitle}>{current.error}</p></div>
        ) : !current.enrolled ? (
          <div className={q.emptyWrap}>
            <p className={q.emptyTitle}>{learnerName(learner)} isn&apos;t enrolled in this course</p>
            <span className={q.emptySub}>Choose a course assigned to this learner.</span>
          </div>
        ) : current.list.length === 0 ? (
          <div className={q.emptyWrap}>
            <p className={q.emptyTitle}>No assignments in this chapter</p>
            <span className={q.emptySub}>Pick another chapter — only chapters with a homework assignment have something to review.</span>
          </div>
        ) : (
          <div className={s.list}>
            {isFinalChapter(chapters.find(c => String(c._id) === chapterId)) && (
              <p className={s.finalBanner} role="note"><strong>Final Course Assignment</strong><span>Not one of the numbered chapters — it is the last step before the course certificate.</span></p>
            )}
            {current.list.map(item => (
              <AssignmentCard key={`${learnerId}-${item.topicId}`} item={item} learnerId={learnerId} learner={learner} canReview={canReview} onSaved={onSaved} />
            ))}
          </div>
        )}
      </div>
  );
}
