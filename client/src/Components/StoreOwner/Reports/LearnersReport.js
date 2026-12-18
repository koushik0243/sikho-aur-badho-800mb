'use client';

import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { selectUser } from '../../../redux/slices/authSlice';
import apiServiceHandler from '../../../service/apiService';
import LearnersReport from '../../SuperAdmin/Reports/LearnersReport';

const learnerUrl = (id) => `org-report/learners/${id}`; // the server allows own-organization learners only

/** The signed-in store owner's organization id (from the session, or their account when the session lacks it). */
function useOwnOrgId() {
  const user = useSelector(selectUser);
  const uid = String(user?._id || user?.id || '');
  const fromSession = user?.orgId ? String(user.orgId) : '';
  const [fetched, setFetched] = useState({ uid: '', orgId: '' });

  useEffect(() => {
    if (!uid || fromSession) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `user/admin/edit/${uid}`)
      .then(r => (r?.data ?? r)?.orgId || '')
      .catch(() => '')
      .then(orgId => { if (!cancelled) setFetched({ uid, orgId: String(orgId) }); });
    return () => { cancelled = true; };
  }, [uid, fromSession]);

  if (fromSession) return { orgId: fromSession, loading: false };
  // No user yet (server render, or the session is still being restored) counts as loading,
  // so the server and the browser's first paint show the same "Loading learners…".
  return { orgId: fetched.uid === uid ? fetched.orgId : '', loading: !uid || fetched.uid !== uid };
}

/** Store owner · Report → Learners: their own organization's learners. */
export default function StoreOwnerLearnersReport() {
  const { orgId, loading } = useOwnOrgId();
  return <LearnersReport orgId={orgId} orgLoading={loading} reportUrl={learnerUrl} quizResultPath="/storeowner/quiz-result" />;
}
