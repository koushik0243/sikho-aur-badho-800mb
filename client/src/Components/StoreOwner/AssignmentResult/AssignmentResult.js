'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSelector } from 'react-redux';
import { selectUser } from '../../../redux/slices/authSlice';
import apiServiceHandler from '../../../service/apiService';
import AssignmentReview from '../../AssignmentSubmissions/AssignmentReview';
import ReviewQueue from '../../AssignmentSubmissions/ReviewQueue';

/**
 * Store owner · their organization's assignment videos: the queue of what waits for review, then each video,
 * comment, and give the final review — the same review the super admin does (each sees the
 * other's decisions). ?learnerId=&courseId=&chapterId= opens it already on that learner.
 */
export default function AssignmentResult() {
  const user = useSelector(selectUser);
  const sp = useSearchParams();
  const [orgId, setOrgId] = useState('');

  // The login record usually carries orgId; otherwise read it from the user's profile.
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    const known = user.orgId?._id || user.orgId;
    const uid = user._id || user.id;
    (known ? Promise.resolve(String(known)) : apiServiceHandler('GET', `user/admin/edit/${uid}`)
      .then(r => { const rec = r?.data ?? r; return rec?.orgId ? String(rec.orgId?._id || rec.orgId) : ''; })
      .catch(() => ''))
      .then(id => { if (!cancelled) setOrgId(id); });
    return () => { cancelled = true; };
  }, [user]);

  if (!orgId) return null;
  const learnerId = sp.get('learnerId') || '';
  const courseId = sp.get('courseId') || '';
  const chapterId = sp.get('chapterId') || '';
  return (
    <AssignmentReview
      key={`${orgId}|${learnerId}|${courseId}|${chapterId}`}
      orgId={orgId}
      initialLearnerId={learnerId}
      initialCourseId={courseId}
      initialChapterId={chapterId}
      queue={<ReviewQueue />}
    />
  );
}
