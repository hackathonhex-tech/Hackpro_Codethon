'use client';

import { useParams, useRouter } from 'next/navigation';
import { ContestCandidateReportView } from '@/components/contest/ContestCandidateReportView';

export default function AssessmentDriveCandidateReportDetailPage() {
  const params = useParams<{ id: string; attemptId: string }>();
  const router = useRouter();
  const contestId = params?.id || '';
  const attemptId = params?.attemptId || '';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 print:p-0 print:max-w-none">
      <ContestCandidateReportView
        contestId={contestId}
        attemptId={attemptId}
        onBack={() => router.push(`/assessment-drives/${contestId}?tab=reports`)}
      />
    </div>
  );
}
