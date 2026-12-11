'use client';

import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { selectUser } from '../../../redux/slices/authSlice';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import DashboardReport from './DashboardReport';
import s from './DashboardPage.module.css';

/**
 * Super admin dashboard: a welcome line and the Business Report (orders, revenue, courses
 * sold, learners, completions, course validity / expiry, cancelled orders, audit log).
 * Everything comes from one request — GET /admin-dashboard/summary → report.
 */
export default function DashboardPage() {
  const user = useSelector(selectUser);
  const adminName = user?.name || user?.email?.split('@')[0] || 'Admin';
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'admin-dashboard/summary')
      .then(res => { if (!cancelled) setReport(res?.data?.report || null); })
      .catch(() => { /* the report shows its empty state */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  return (
    <SuperAdminShell activeSection="dashboard">
      <div className={s.dashWrap}>
        <div className={s.welcomeRow}>
          <div>
            <h1 className={s.welcomeTitle}>Welcome back, {adminName}! 👋</h1>
            <p className={s.welcomeSub}>Here&rsquo;s what&rsquo;s happening with your LMS today.</p>
          </div>
        </div>

        <DashboardReport report={report} loading={loading} />
      </div>
    </SuperAdminShell>
  );
}
