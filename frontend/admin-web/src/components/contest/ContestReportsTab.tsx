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
  Download,
  FileSpreadsheet,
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
          <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <FileBarChart2 className="w-5 h-5 text-[#3760F8]" />
            <span>Candidate Assessment &amp; AI Proctoring Reports</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Preview High / Medium / Low proctoring flags and captured frames, or open a full downloadable PDF report for any candidate.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-slate-100 p-1 rounded-[8px] border border-slate-200 text-xs font-bold">
            {(['all', 'High', 'Medium', 'Low'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setRiskFilter(tier);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  riskFilter === tier
                    ? 'bg-white text-[#3760F8] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tier === 'all' ? `All (${totalCandidates})` : `${tier} Risk`}
              </button>
            ))}
          </div>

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
        <div className="overflow-hidden rounded-[10px] border border-[#E0E1F5] bg-white shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80">
              <thead className="bg-[#F7F8FC]/80">
                <tr>
                  {[
                    'Rank',
                    'Candidate',
                    'Scores & Sections',
                    'Plagiarism / Risk',
                    'Violation Breakdown',
                    'Captured Snapshots',
                    'Action',
                  ].map((h) => (
                    <th key={h} className="px-5 py-3.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pagedReports.map((row, idx) => (
                  <tr key={row.attemptId} className="hover:bg-[#F7F8FC]/70 transition-colors">
                    <td className="px-4 py-3.5 text-xs font-extrabold font-poppins tabular-nums text-slate-700">
                      #{row.rank || (safePage - 1) * pageSize + idx + 1}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        {row.baselineFaceUrl ? (
                          <img
                            src={resolveMediaUrl(row.baselineFaceUrl)}
                            alt={row.name}
                            className="w-10 h-10 rounded-[8px] object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-[8px] bg-[#EEF2FF] text-[#3760F8] font-bold text-xs flex items-center justify-center shrink-0">
                            {String(row.name || 'C')[0]?.toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{row.name}</p>
                          <p className="text-[11px] text-slate-500 font-poppins tabular-nums">
                            ID: {row.rollNumber || '—'}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-3.5">
                      <div className="space-y-1">
                        <span className="text-xs font-extrabold font-poppins tabular-nums text-[#3760F8]">
                          {row.totalScore} / {row.maxScore} ({row.overallPct}%)
                        </span>
                        <div className="text-[10px] font-semibold text-slate-500">
                          {row.overallBand} &bull; MCQ:{row.mcqScore ?? 0} Fill:{row.fillBlankScore ?? 0} Code:{row.codingScore ?? 0}
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-3.5">
                      <div className="space-y-1">
                        <Badge
                          color={
                            row.violationRating === 'High'
                              ? 'red'
                              : row.violationRating === 'Medium'
                                ? 'yellow'
                                : 'green'
                          }
                          dot
                        >
                          {row.plagiarismStatus || row.violationRating} ({row.violationScale}/5)
                        </Badge>
                        <div className="text-[10px] text-slate-500 font-medium">
                          Integrity: {row.integrityPercentage ?? 100}%
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-3.5">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-[10px] font-poppins tabular-nums font-bold">
                          <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                            H:{row.severityCounts?.high ?? 0}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            M:{row.severityCounts?.medium ?? 0}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                            L:{row.severityCounts?.low ?? 0}
                          </span>
                        </div>
                        {row.violationCountsByType && (
                          <div className="text-[10px] text-slate-500 font-poppins tabular-nums">
                            Tab:{row.violationCountsByType.tab_switch ?? 0} Head:{row.violationCountsByType.looking_away ?? 0} Phone:{row.violationCountsByType.object_detected ?? 0} Multi:{row.violationCountsByType.multiple_faces ?? 0}
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="px-5 py-3.5">
                      {row.latestSnapshots && row.latestSnapshots.length > 0 ? (
                        <div className="flex items-center gap-1.5">
                          {row.latestSnapshots.map((snap: any) => (
                            <button
                              key={snap.id}
                              type="button"
                              onClick={() => openReport(row.attemptId)}
                              title={`${snap.label} — click to open full report`}
                              className={`rounded-md overflow-hidden border-2 w-10 h-7 shrink-0 cursor-pointer ${
                                snap.severity === 'clean'
                                  ? 'border-emerald-500'
                                  : snap.severity === 'high'
                                    ? 'border-rose-500'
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
                        <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Clean
                        </span>
                      )}
                    </td>

                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openReport(row.attemptId)}
                          leftIcon={<Eye className="w-3.5 h-3.5 text-[#3760F8]" />}
                        >
                          View Report
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 border border-rose-200/70"
                          onClick={() => setDeleteTarget(row)}
                          leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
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
