'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import SuperAdminShell from '../SuperAdminShell';
import { PdfActions } from './ReportPdf';
import LearnerReportBody, { useLearnerReport, buildLearnerPdf } from './LearnerReportView';
import s from './Report.module.css';

const traineeUrl = (id) => `report/trainees/${id}`;

/** Super admin · Trainees → a learner's name: that learner's full report. */
export default function TraineeDetailReport() {
  const { learnerId } = useParams();
  const { loading, report, error } = useLearnerReport(learnerId, traineeUrl);
  const l = report?.learner;

  return (
    <SuperAdminShell activeSection="report-trainees">
      <div className={s.page}>
        <header className={s.header}>
          <div>
            <Link href="/superadmin/reports/trainees" className={s.backLink}>← Trainees</Link>
            <h1 className={s.title}>{l?.name || (loading ? 'Trainee' : 'Learner')}</h1>
            <p className={s.subtitle}>
              {l ? [l.email, l.empId && `Employee ID ${l.empId}`, l.organization || 'No organization'].filter(Boolean).join(' · ') : 'Learner report'}
            </p>
          </div>
          <PdfActions title={l ? `Trainee: ${l.name}` : 'Trainee'} build={(output) => buildLearnerPdf(report, output)} disabled={!report || loading} />
        </header>

        {error && <p className={s.errorText}>{error}</p>}
        {loading ? <p className={s.empty}>Loading learner…</p> : report && <LearnerReportBody report={report} learnerId={learnerId} />}
      </div>
    </SuperAdminShell>
  );
}
