'use client';

import { useState, useMemo, useEffect } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { proctoringApi, resolveMediaUrl } from '@/lib/api';
import { exportCandidateReports, CANDIDATE_REPORT_EXPORT_COLUMNS } from '@/lib/exportExcel';
import { ExportColumnsDropdown } from '@/components/ui/ExportColumnsDropdown';
import { Spinner } from '@/components/ui/Spinner';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TablePagination } from '@/components/ui/TablePagination';
import {
  FileBarChart2,
  RefreshCw,
  Eye,
  ShieldCheck,
  Clock,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
} from 'lucide-react';

export function ContestReportsTab({
  contestId,
  driveMeta,
}: {
  contestId: string;
  driveMeta?: any;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const urlCandidate = searchParams.get('candidate') || '';
  const reportBasePath = pathname?.startsWith('/assessment-drives')
    ? `/assessment-drives/${contestId}/reports`
    : `/contests/${contestId}/reports`;

  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'High' | 'Medium' | 'Low'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const deleteMutation = useMutation({
    mutationFn: (attemptId: string) => proctoringApi.deleteCandidateReport(contestId, attemptId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contest-candidate-reports', contestId] });
      qc.invalidateQueries({ queryKey: ['proctor-candidate-report', contestId] });
      qc.invalidateQueries({ queryKey: ['proctor-feed', contestId] });
      qc.invalidateQueries({ queryKey: ['leaderboard-admin', contestId] });
      qc.invalidateQueries({ queryKey: ['submissions'] });
      qc.invalidateQueries({ queryKey: ['attendance', contestId] });
      qc.invalidateQueries({ queryKey: ['analytics-dashboard'] });
      setDeleteTarget(null);
    },
  });

  useEffect(() => {
    if (urlCandidate) {
      router.replace(`${reportBasePath}/${urlCandidate}`);
    }
  }, [reportBasePath, router, urlCandidate]);

  const openReport = (candidateAttemptId: string) => {
    router.push(`${reportBasePath}/${candidateAttemptId}`);
  };

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['contest-candidate-reports', contestId, page, pageSize, riskFilter, search],
    queryFn: () =>
      proctoringApi.getContestReports(contestId, {
        page,
        limit: pageSize,
        risk: riskFilter !== 'all' ? riskFilter : undefined,
        search: search.trim() || undefined,
      }),
  });

  const pagedReports: any[] = useMemo(() => {
    return Array.isArray((data as any)?.reports) ? (data as any).reports : [];
  }, [data]);
  const pagination = (data as any)?.pagination;
  const totalCandidates = (data as any)?.totalCandidates ?? pagination?.total ?? pagedReports.length;
  const totalFiltered = pagination?.total ?? pagedReports.length;
  const totalPages = pagination?.totalPages ?? Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const filtered = pagedReports;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">
            Candidate Assessment &amp; AI Proctoring Reports
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Preview High / Medium / Low proctoring flags and captured frames, or open a full downloadable PDF report for any candidate.
          </p>
        </div>

        <div className="flex flex-col items-stretch gap-2.5 shrink-0 w-full md:w-[372px]">
          <div className="grid grid-cols-4 bg-slate-100/90 p-1 rounded-[8px] border border-slate-200/80 text-xs font-semibold w-full">
            {(['all', 'High', 'Medium', 'Low'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setRiskFilter(tier);
                  setPage(1);
                }}
                className={`px-2 py-1 rounded-[6px] transition-all cursor-pointer whitespace-nowrap text-center ${
                  riskFilter === tier
                    ? 'bg-white text-[#3760F8] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tier === 'all' ? `All (${totalCandidates})` : tier === 'Medium' ? 'Medium' : tier === 'High' ? 'High' : 'Low'}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 w-full">
            <ExportColumnsDropdown
              columns={CANDIDATE_REPORT_EXPORT_COLUMNS}
              disabled={totalFiltered === 0}
              onExport={async (format, selectedKeys) => {
                const fullRes: any = await proctoringApi.getContestReports(contestId, {
                  risk: riskFilter !== 'all' ? riskFilter : undefined,
                  search: search.trim() || undefined,
                  includeMedia: false,
                });
                const allMatching = Array.isArray(fullRes?.reports) ? fullRes.reports : filtered;
                exportCandidateReports({
                  contestTitle: (data as any)?.contestTitle || driveMeta?.title || 'Assessment Report',
                  batchCode: driveMeta?.batchCode || '—',
                  reports: allMatching,
                  format,
                  selectedColumns: selectedKeys,
                });
              }}
            />
            <Button
              variant="outline"
              size="sm"
              className="flex-1 justify-center whitespace-nowrap"
              disabled={isFetching}
              onClick={() => {
                qc.invalidateQueries({ queryKey: ['contest-candidate-reports', contestId] });
                void refetch({ cancelRefetch: true });
              }}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isFetching ? 'animate-spin text-[#3760F8]' : ''}`} />}
            >
              {isFetching ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="max-w-sm">
        <Input
          placeholder="Search candidate name, ID, or email..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-12 text-center shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-2">
          <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto" />
          <p className="text-sm font-bold text-slate-800">No Candidate Reports Matching Filter</p>
          <p className="text-xs text-slate-500">
            Reports appear here as soon as candidates start or submit their assessment.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-[#E0E1F5] bg-white shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80">
              <thead className="bg-[#F7F8FC]">
                <tr className="divide-x divide-slate-200/60">
                  <th className="px-4 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-14">
                    #
                  </th>
                  <th className="px-5 py-3.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    {totalFiltered} Candidates
                  </th>
                  <th className="px-4 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-32">
                    Status
                  </th>
                  <th className="px-5 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-36">
                    Score
                  </th>
                  <th className="px-5 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-44">
                    Proctoring
                  </th>
                  <th className="px-5 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-44">
                    Snapshots
                  </th>
                  <th className="px-5 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-28">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pagedReports.map((row, idx) => {
                  const isSubmitted = row.status === 'submitted' || row.status === 'graded';
                  const isHigh = row.violationRating === 'High';
                  const isMedium = row.violationRating === 'Medium';
                  const rankNum = row.rank || (safePage - 1) * pageSize + idx + 1;

                  return (
                    <tr
                      key={row.attemptId}
                      className="divide-x divide-slate-100 hover:bg-[#F7F8FC]/70 transition-colors"
                    >
                      {/* # Rank */}
                      <td className="px-4 py-4 text-center text-xs font-bold font-poppins tabular-nums text-slate-700">
                        {rankNum}
                      </td>

                      {/* Candidate (Circular Avatar + Name + ID/Email) */}
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3.5 min-w-[200px]">
                          {row.baselineFaceUrl ? (
                            <img
                              src={resolveMediaUrl(row.baselineFaceUrl)}
                              alt={row.name}
                              className={`w-11 h-11 rounded-full object-cover shrink-0 ring-2 ${
                                isHigh
                                  ? 'ring-rose-200'
                                  : isMedium
                                  ? 'ring-amber-200'
                                  : 'ring-emerald-200'
                              }`}
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-[#EEF2FF] text-[#3760F8] font-bold text-sm flex items-center justify-center shrink-0 ring-2 ring-[#E0E7FF]">
                              {String(row.name || 'C')[0]?.toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-semibold text-slate-900 truncate leading-tight">
                              {row.name}
                            </p>
                            <p className="text-[11px] text-slate-500 font-poppins tabular-nums truncate">
                              ID: {row.rollNumber || '—'}
                            </p>
                            {row.email && row.email !== '—' && (
                              <p className="text-[11px] text-slate-400 truncate max-w-[220px]">
                                {row.email}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-4 py-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                            isSubmitted ? 'text-slate-700' : 'text-amber-700'
                          }`}
                        >
                          {isSubmitted ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          )}
                          <span>{isSubmitted ? 'Submitted' : 'In Progress'}</span>
                        </span>
                      </td>

                      {/* Score */}
                      <td className="px-5 py-4 text-center">
                        <div className="flex flex-col items-center space-y-1">
                          <p className="text-sm font-bold font-poppins tabular-nums text-slate-900">
                            {row.totalScore}{' '}
                            <span className="text-[11px] font-medium text-slate-400">
                              / {row.maxScore}
                            </span>
                          </p>
                          <p className="text-[11px] font-semibold text-[#3760F8] tabular-nums">
                            {row.overallPct}%
                          </p>
                          {row.isChained && Array.isArray(row.stageProgress) && row.stageProgress.length > 0 && (
                            <div
                              className="flex items-center gap-1 w-full max-w-[116px] pt-0.5"
                              aria-label="Round progression status"
                            >
                              {row.stageProgress.map((st: any) => {
                                const isPassed = st.status === 'passed';
                                const isFailed = st.status === 'failed';
                                return (
                                  <span
                                    key={st.stageOrder}
                                    title={`${st.label}: ${isPassed ? 'Cleared' : isFailed ? 'Not Cleared' : 'Pending'}`}
                                    className={`h-2.5 flex-1 rounded-[3px] border transition-colors ${
                                      isPassed
                                        ? 'bg-emerald-500 border-emerald-600/80'
                                        : isFailed
                                        ? 'bg-rose-500 border-rose-600/80'
                                        : 'bg-slate-200 border-slate-300'
                                    }`}
                                  />
                                );
                              })}
                            </div>
                          )}
                          <p className="text-[10px] text-slate-400 font-poppins tabular-nums whitespace-nowrap">
                            M:{row.mcqScore ?? 0} &middot; F:{row.fillBlankScore ?? 0} &middot; C:{row.codingScore ?? 0}
                          </p>
                        </div>
                      </td>

                      {/* Proctoring (Clean Centered Status Icon + Compact Counts) */}
                      <td className="px-5 py-4 text-center">
                        <div className="flex flex-col items-center gap-1.5">
                          <div
                            title={`Integrity: ${row.integrityPercentage ?? 100}% • ${row.plagiarismStatus || row.violationRating} (${row.violationScale}/5)`}
                            className={`w-7 h-7 rounded-full flex items-center justify-center ${
                              isHigh
                                ? 'bg-rose-50 text-rose-600'
                                : isMedium
                                ? 'bg-amber-50 text-amber-600'
                                : 'bg-emerald-50 text-emerald-600'
                            }`}
                          >
                            {isHigh ? (
                              <ShieldAlert className="w-4 h-4" />
                            ) : isMedium ? (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4" />
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[10px] font-poppins tabular-nums font-semibold">
                            <span className="text-slate-600">{row.integrityPercentage ?? 100}%</span>
                            <span className="text-slate-300">&middot;</span>
                            <span className={isHigh ? 'text-rose-600' : isMedium ? 'text-amber-600' : 'text-emerald-600'}>
                              {row.plagiarismStatus || row.violationRating}
                            </span>
                          </div>
                          {((row.severityCounts?.high ?? 0) > 0 || (row.severityCounts?.medium ?? 0) > 0) && (
                            <div className="flex items-center gap-1 text-[10px] font-poppins tabular-nums">
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                                H:{row.severityCounts?.high ?? 0}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold">
                                M:{row.severityCounts?.medium ?? 0}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Snapshots */}
                      <td className="px-4 py-4">
                        {row.latestSnapshots && row.latestSnapshots.length > 0 ? (
                          <div className="flex items-center justify-center gap-1.5">
                            {row.latestSnapshots.slice(0, 3).map((snap: any) => (
                              <button
                                key={snap.id}
                                type="button"
                                onClick={() => openReport(row.attemptId)}
                                title={`${snap.label} — click to open full report`}
                                className={`rounded-[6px] overflow-hidden border-2 w-10 h-7 shrink-0 cursor-pointer transition-transform hover:scale-105 ${
                                  snap.severity === 'clean'
                                    ? 'border-emerald-400'
                                    : snap.severity === 'high'
                                    ? 'border-rose-400'
                                    : 'border-amber-400'
                                }`}
                              >
                                <img
                                  src={resolveMediaUrl(snap.url)}
                                  alt={snap.label}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 block text-center">—</span>
                        )}
                      </td>

                      {/* Action (Ultra-soft Icon Buttons) */}
                      <td className="px-4 py-4">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => openReport(row.attemptId)}
                            title="View Full Candidate Report"
                            aria-label="View Full Candidate Report"
                            className="w-8 h-8 rounded-[9px] bg-[#EEF2FF]/70 hover:bg-[#E0E7FF] text-[#3760F8]/85 hover:text-[#3760F8] flex items-center justify-center transition-all cursor-pointer"
                          >
                            <Eye className="w-4 h-4 stroke-[1.8]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(row)}
                            title="Delete Candidate Report & Reset Attempt"
                            aria-label="Delete Candidate Report"
                            className="w-8 h-8 rounded-[9px] bg-rose-50/70 hover:bg-rose-100/80 text-rose-500/85 hover:text-rose-600 flex items-center justify-center transition-all cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 stroke-[1.8]" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={safePage}
            pageSize={pageSize}
            totalItems={totalFiltered}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget?.attemptId) {
            deleteMutation.mutate(deleteTarget.attemptId);
          }
        }}
        loading={deleteMutation.isPending}
        danger
        title="Delete Candidate Report & Reset Attempt?"
        confirmLabel="Delete & Reset Everywhere"
        message={`Are you sure you want to delete the report for ${deleteTarget?.name || 'this candidate'}? This will permanently erase their report, proctoring snapshots/events, test attempt, answers, submissions, leaderboard score, and reset attendance to Absent.`}
      />
    </div>
  );
}
