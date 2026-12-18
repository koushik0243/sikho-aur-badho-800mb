'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import apiServiceHandler from '../../../service/apiService';
import {
  loadSubmissionVideo, videoComments, formatBytes, pauseOtherVideos,
  currentAttemptOf, currentAttemptVideos, pastAttempts, reviewerRoleLabel,
} from '../../../lib/assignmentSubmission';
import aptitudeStyles from '../aptitude-results/AptitudeResults.module.css';
import assignmentStyles from './AssignmentResults.module.css';
import { withLearnerKit } from '../../../Components/Learner/LearnerKit/LearnerKit';
import {
  getList, toArr, BackArrow, LIST_ICON, ALERT_ICON, FilterSelect, EmptyState,
  useLearnerCourses, useCourseChapters, chapterOptions,
} from '../../../Components/Learner/Results/ResultsKit';
import { formatDate } from '../../../lib/dateFormat';

// Same look as Aptitude Results (its styles), plus homework statuses and video rows.
const s = withLearnerKit(aptitudeStyles, assignmentStyles);

/** Where a homework stands, from the learner's record for it (none = not uploaded). */
function homeworkStatus(record) {
  if (!record) return 'not_submitted';
  // The server's own verdict (a rejection stays "re-upload needed" until a new video is sent).
  const byState = { approved: 'approved', pending: 'pending', rejected: 'reupload', open: 'not_submitted' }[record.state];
  if (byState) return byState;
  if (record.review?.status === 'approved') return 'approved';
  // Marked done before videos were required: counts as complete.
  if (!record.submission && !record.review && !record.videos?.length) return 'approved';
  if (record.review?.status === 'reupload') return 'reupload';
  return 'pending';
}

const STATUS = {
  approved:      { label: 'Approved',           card: 'qCardOk',   icon: 'qIconOk',    pill: 'qScorePillOk' },
  pending:       { label: 'Waiting for review', card: 'qCardWait', icon: 'qIconWait',  pill: 'pillWait' },
  reupload:      { label: 'Re-upload requested',   card: 'qCardWeak', icon: 'qIconWrong', pill: 'qScorePillWrong' },
  not_submitted: { label: 'Not submitted',      card: 'qCardIdle', icon: 'qIconIdle',  pill: 'pillIdle' },
};

const STATUS_ICON = {
  approved: <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />,
  pending: <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" />,
  reupload: <path fillRule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clipRule="evenodd" />,
  not_submitted: <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM7 9a1 1 0 000 2h6a1 1 0 100-2H7z" clipRule="evenodd" />,
};

const HomeworkIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="24" height="24">
    <path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zM14.553 7.106A1 1 0 0014 8v4a1 1 0 00.553.894l2 1A1 1 0 0018 13V7a1 1 0 00-1.447-.894l-2 1z" />
  </svg>
);

function fmtDate(d) { return formatDate(d, ''); }

/** Summary row: how many assignments are approved, waiting, sent back, not uploaded. */
function SummaryCard({ courseTitle, scopeLabel, counts }) {
  const tone = counts.total > 0 && counts.approved === counts.total ? 'complete' : 'progress';
  const badge = tone === 'complete' ? 'All approved' : counts.not_submitted === counts.total ? 'Not started' : 'In progress';
  return (
    <div className={`${s.resultCard} ${s[`resultCard_${tone}`]}`}>
      <div className={s.resultLeft}>
        <span className={`${s.resultLevelIcon} ${s[`status_${tone}`]}`}>{HomeworkIcon}</span>
        <div>
          <h2 className={s.resultTitle}>Assignments</h2>
          <p className={s.resultCourse}>{courseTitle || 'Course'}</p>
          <p className={s.attemptDate}>{scopeLabel}</p>
        </div>
      </div>
      <div className={s.resultDivider} />
      <div className={s.resultMiddle}>
        <div className={`${s.scoreCircle} ${s[`scoreCircle_${tone}`]}`}>
          <span className={s.scoreNum}>{counts.approved}</span>
          <span className={s.scoreOutOf}>/ {counts.total}</span>
        </div>
        <span className={`${s.levelBadge} ${s[`status_${tone}`]}`}>{badge}</span>
      </div>
      <div className={s.resultDivider} />
      <div className={s.resultRight}>
        <div className={s.statsCol}>
          {[['Approved', counts.approved], ['Waiting', counts.pending], ['Re-upload requested', counts.reupload], ['Not submitted', counts.not_submitted]].map(([label, n]) => (
            <div key={label} className={s.stat}>
              <span className={s.statVal}>{n}</span>
              <span className={s.statLbl}>{label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One uploaded video: Play loads it here; the reviewer's comments sit under it. */
function VideoRow({ recordId, video }) {
  const [player, setPlayer] = useState({ url: '', error: '', loading: false });
  const comments = videoComments(video);
  const processing = video.status === 'processing';
  const failed = video.status === 'failed';

  async function play() {
    setPlayer({ url: '', error: '', loading: true });
    try {
      setPlayer({ url: await loadSubmissionVideo(recordId, video.n), error: '', loading: false });
    } catch (err) {
      setPlayer({ url: '', error: err.message || 'Could not load the video.', loading: false });
    }
  }

  return (
    <li className={s.videoRow}>
      <div className={s.videoHead}>
        <span className={s.videoName}>Video {video.n}</span>
        {video.decision && (
          <span className={`${s.videoDecision} ${video.decision.status === 'approved' ? s.videoDecisionOk : s.videoDecisionBad}`}
            title={video.decision.reviewerName ? `by ${video.decision.reviewerName}` : undefined}>
            {video.decision.status === 'approved' ? 'Approved' : 'Re-upload requested'}
          </span>
        )}
        <span className={s.videoMeta}>{[fmtDate(video.uploadedAt), video.size ? formatBytes(video.size) : ''].filter(Boolean).join(' · ')}</span>
        {processing && <span className={s.videoNote}>Preparing for playback…</span>}
        {failed && <span className={s.videoNote}>Could not be converted for playback</span>}
        {!processing && !failed && !player.url && (
          <button type="button" className={s.playBtn} onClick={play} disabled={player.loading}>
            {player.loading ? 'Loading…' : 'Play'}
          </button>
        )}
      </div>
      {player.error && <p className={s.videoError} role="alert">{player.error}</p>}
      {player.url && (
        <video className={s.video} src={player.url} controls autoPlay playsInline preload="metadata" onPlay={pauseOtherVideos} />
      )}
      {comments.length > 0 && (
        <ul className={s.commentList}>
          {comments.map((c, i) => (
            <li key={i} className={s.comment}>
              <span className={s.commentWho}>{c.reviewerName || 'Reviewer'}{c.reviewedAt ? ` · ${fmtDate(c.reviewedAt)}` : ''}</span>
              {c.note && <span className={s.commentText}>{c.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const DECISION_LABEL = { approved: 'Approved', reupload: 'Re-upload requested' };

/** "Koushik (Store owner) · Oct 15, 2026" */
const reviewedBy = (r) => {
  const role = reviewerRoleLabel(r.reviewerRole);
  return [r.reviewerName ? `${r.reviewerName}${role ? ` (${role})` : ''}` : '', fmtDate(r.reviewedAt)].filter(Boolean).join(' · ');
};

/** One assignment: status, every decision so far, and the learner's videos by attempt. */
function AssignmentCard({ topic, index, chapterTitle, record }) {
  const status = homeworkStatus(record);
  const meta = STATUS[status];
  const attempt = currentAttemptOf(record);
  const videos = record ? currentAttemptVideos(record) : [];
  const earlier = record ? pastAttempts(record) : [];
  // Every Approved / Re-upload requested decision, newest first (older data has only the latest one).
  const review = record?.review;
  const decisions = Array.isArray(record?.reviews) && record.reviews.length
    ? [...record.reviews].reverse()
    : (review && review.status !== 'pending' ? [review] : []);
  return (
    <div className={`${s.qCard} ${s[meta.card]}`}>
      <div className={s.qCardHead}>
        <span className={`${s.qIconCircle} ${s[meta.icon]}`}>
          <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">{STATUS_ICON[status]}</svg>
        </span>
        <span className={s.qText}>
          A{index + 1} — {topic.title || 'Assignment'}
          {chapterTitle && <span className={s.chapterName}>{chapterTitle}</span>}
        </span>
        <span className={`${s.qScorePill} ${s[meta.pill]}`}>{meta.label}</span>
      </div>
      <div className={s.qAnswers}>
        {decisions.map((d, i) => (
          <div key={i} className={s.qAnswerBlock}>
            <span className={s.qAnswerLabel}>
              {i === 0 ? 'Reviewer’s decision' : 'Earlier decision'}{d.attempt && attempt > 1 ? ` — attempt ${d.attempt}` : ''}: {DECISION_LABEL[d.status] || d.status}
            </span>
            {d.note && <p className={s.qAnswerText}>{d.note}</p>}
            <p className={s.reviewBy}>{reviewedBy(d)}</p>
          </div>
        ))}
        <div className={s.qAnswerBlock}>
          <span className={s.qAnswerLabel}>
            {earlier.length ? `Attempt ${attempt} — your videos` : 'Your videos'}{videos.length ? ` (${videos.length})` : ''}
          </span>
          {videos.length === 0 ? (
            <p className={s.qSkipped}>
              {status === 'approved' ? 'Marked as done.' : status === 'reupload' ? 'Upload a new video from the course page.' : 'No video uploaded yet.'}
            </p>
          ) : (
            <ul className={s.videoList}>
              {[...videos].reverse().map(v => <VideoRow key={v.n} recordId={record._id} video={v} />)}
            </ul>
          )}
        </div>
        {earlier.map(a => a.videos.length > 0 && (
          <div key={a.n} className={s.qAnswerBlock}>
            <span className={s.qAnswerLabel}>Attempt {a.n} — {DECISION_LABEL[a.reviews[a.reviews.length - 1]?.status] || 'replaced'} ({a.videos.length})</span>
            <ul className={s.videoList}>
              {[...a.videos].reverse().map(v => <VideoRow key={v.n} recordId={record._id} video={v} />)}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AssignmentResultsPage() {
  const router = useRouter();
  const { courses, selectedCourse, setSelectedCourse } = useLearnerCourses();
  const { chapters, loading: loadingChapters } = useCourseChapters(selectedCourse);
  const [selectedChapter, setSelectedChapter] = useState('');
  // The course's assignments and this learner's records for them ("loading" = not loaded for this course yet).
  const [data, setData] = useState({ courseId: '', topics: [], records: [], error: '' });

  useEffect(() => {
    if (!selectedCourse) return undefined;
    let cancelled = false;
    Promise.all([
      getList(`topic/list?courseId=${selectedCourse}`),
      apiServiceHandler('GET', `topic-activity/mine?courseId=${selectedCourse}`).then(res => ({ list: toArr(res) }), err => ({ error: err?.message || 'Could not load your assignments.' })),
    ]).then(([topics, mine]) => {
      if (cancelled) return;
      const homework = topics.filter(t => /^assignment$/i.test(t.video_type || '') && t.status !== 'inactive');
      setData({ courseId: selectedCourse, topics: homework, records: (mine.list || []).filter(r => r.type === 'assignment_done'), error: mine.error || '' });
    });
    return () => { cancelled = true; };
  }, [selectedCourse]);

  const loadingCourses = courses === null;
  const loading = Boolean(selectedCourse) && (data.courseId !== selectedCourse || loadingChapters);
  const chapterById = new Map(chapters.map(ch => [String(ch._id), ch]));
  const chapterOrder = new Map(chapters.map((ch, i) => [String(ch._id), i]));
  const recordByTopic = new Map(data.records.map(r => [String(r.topicId), r]));
  // Assignments of live chapters, in course order; one chapter when chosen.
  const items = loading ? [] : data.topics
    .filter(t => chapterById.has(String(t.chapterId)) && (!selectedChapter || String(t.chapterId) === selectedChapter))
    .sort((a, b) => chapterOrder.get(String(a.chapterId)) - chapterOrder.get(String(b.chapterId)));
  const counts = { total: items.length, approved: 0, pending: 0, reupload: 0, not_submitted: 0 };
  for (const t of items) counts[homeworkStatus(recordByTopic.get(String(t._id)))] += 1;

  const activeCourse = (courses || []).find(c => String(c._id) === selectedCourse);
  const scopeLabel = selectedChapter ? (chapterById.get(selectedChapter)?.title || 'This chapter') : 'All chapters';

  function chooseCourse(id) {
    setSelectedCourse(id);
    setSelectedChapter('');
  }

  return (
    <div className={s.page}>
      <button
        className={s.backBtn}
        onClick={() => router.push(selectedCourse ? `/learner/courses/${selectedCourse}` : '/learner/courses')}
      >
        {BackArrow} Back to {selectedCourse ? 'Course' : 'Courses'}
      </button>

      {/* ── Filter bar ── */}
      <div className={s.filterCard}>
        <div className={s.filterLeft}>
          <p className={s.filterMeta}>My Progress</p>
          <h2 className={s.filterTitle}>Assignment Results</h2>
        </div>
        <div className={s.filterGroups}>
          <FilterSelect
            styles={s}
            label="Course"
            value={selectedCourse}
            onChange={chooseCourse}
            disabled={loadingCourses}
            placeholder={loadingCourses ? 'Loading courses…' : '— Select a course —'}
            options={(courses || []).map(c => ({ value: String(c._id), label: c.title || 'Untitled Course' }))}
          />
          <FilterSelect
            styles={s}
            label="Chapter"
            value={selectedChapter}
            onChange={setSelectedChapter}
            disabled={!selectedCourse || loadingChapters}
            placeholder={!selectedCourse ? '— Select a course first —' : loadingChapters ? 'Loading chapters…' : '— All chapters —'}
            options={chapterOptions(chapters)}
          />
        </div>
      </div>

      {!selectedCourse && (
        <EmptyState styles={s} icon={LIST_ICON} title="Select a course to view your assignment results" sub="Choose a course, and a chapter if you like, from the filters above." />
      )}

      {loading && <div className={s.loadingWrap}><div className={s.spinner} /></div>}

      {selectedCourse && !loading && data.error && (
        <EmptyState styles={s} icon={ALERT_ICON} title="Your assignments could not be shown" sub={data.error} />
      )}

      {selectedCourse && !loading && !data.error && items.length === 0 && (
        <EmptyState
          styles={s}
          icon={ALERT_ICON}
          title="No assignments here"
          sub={selectedChapter ? 'This chapter has no assignments.' : `"${activeCourse?.title || 'This course'}" has no assignments.`}
        />
      )}

      {selectedCourse && !loading && !data.error && items.length > 0 && (
        <>
          <SummaryCard courseTitle={activeCourse?.title} scopeLabel={scopeLabel} counts={counts} />
          <div className={s.breakdownCard}>
            <div className={s.breakdownHead}>
              <span className={s.breakdownIcon}>{HomeworkIcon}</span>
              <div>
                <h3 className={s.breakdownTitle}>Your Assignments</h3>
                <p className={s.breakdownSub}>
                  {counts.approved} approved · {counts.pending} waiting for review · {counts.reupload} re-upload requested · {counts.not_submitted} not submitted
                </p>
              </div>
            </div>
            <div className={s.qGrid}>
              {items.map((t, i) => (
                <AssignmentCard
                  key={String(t._id)}
                  topic={t}
                  index={i}
                  chapterTitle={selectedChapter ? '' : chapterById.get(String(t.chapterId))?.title}
                  record={recordByTopic.get(String(t._id))}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
