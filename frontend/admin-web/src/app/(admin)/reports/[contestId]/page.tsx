'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { analyticsApi, contestsApi } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Spinner } from '@/components/ui/Spinner';
import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  Printer,
  Users,
  Award,
  Clock,
  ShieldCheck,
  CheckCircle2,
  TrendingUp,
  BarChart2,
  AlertTriangle,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import { exportSubmissionsPdf } from '@/lib/exportPdf';
import { ExportColumnsDropdown } from '@/components/ui/ExportColumnsDropdown';
import * as XLSX from 'xlsx';

const ANALYTICS_EXPORT_COLUMNS = [
  { key: 'Rank', label: 'Rank', group: 'Candidate' },
  { key: 'Candidate Name', label: 'Candidate Name', group: 'Candidate' },
  { key: 'Roll Number', label: 'Roll Number', group: 'Candidate' },
  { key: 'Aggregate Score', label: 'Aggregate Score (pts)', group: 'Performance' },
  { key: 'Time Taken', label: 'Time Taken (mins)', group: 'Performance' },
  { key: 'Status', label: 'Status', group: 'Performance' },
];

export default function ContestAnalyticsReportPage() {
  const { contestId } = useParams<{ contestId: string }>();
  const router = useRouter();

  const { data: allContestsData } = useQuery({
    queryKey: ['reports-all-contests'],
    queryFn: () => contestsApi.list({ limit: 100 }),
  });
  const allContests: { _id?: string; id?: string; title: string }[] =
    (allContestsData as { data?: { _id?: string; id?: string; title: string }[] })?.data ||
    (Array.isArray(allContestsData) ? allContestsData : []);

  const { data: contestData } = useQuery({
    queryKey: ['contest', contestId],
    queryFn: () => contestsApi.get(contestId),
  });
  const contest = contestData as { title?: string; durationMinutes?: number } | null;

  const { data: analyticsData, isLoading, refetch } = useQuery({
    queryKey: ['analytics-dashboard', contestId],
    queryFn: () => analyticsApi.getDashboard(contestId),
    refetchInterval: 10000,
  });

  const analytics = analyticsData as any;
  const stats = analytics?.stats || {
    totalRegistered: 0,
    started: 0,
    currentlyAttempting: 0,
    submitted: 0,
    averageScore: 0,
    highestScore: 0,
    averageTimeMinutes: 0,
  };

  const scoreDistribution = analytics?.scoreDistribution || {
    '0-20': 0,
    '21-40': 0,
    '41-60': 0,
    '61-80': 0,
    '81-100': 0,
  };

  const topPerformers: any[] = analytics?.topPerformers || [];
  const violationSummary = analytics?.violationSummary || { total: 0, byType: {} };

  const handleExportCsv = () => {
    // Generate detailed analytical CSV
    const rows = [
      ['HACKPRO Assessment Performance Report'],
      ['Contest', contest?.title || 'Contest Assessment'],
      ['Contest ID', contestId],
      ['Generated At', new Date().toLocaleString()],
      [],
      ['Summary Metrics', 'Value'],
      ['Total Enrolled Candidates', stats.totalRegistered || stats.started || 0],
      ['Attended & Started', stats.started || 0],
      ['Submissions Recorded', stats.submitted || 0],
      ['Average Score (pts)', stats.averageScore || 0],
      ['Top Benchmark Score (pts)', stats.highestScore || 0],
      ['Average Duration (mins)', stats.averageTimeMinutes || 0],
      ['Total Proctoring Violations', violationSummary.total || 0],
      [],
      ['Candidate Performance Standings'],
      ['Rank', 'Candidate Name', 'Roll Number', 'Score (pts)', 'Duration (mins)'],
    ];

    topPerformers.forEach((p, idx) => {
      rows.push([
        p.rank || idx + 1,
        p.name || p.userId || 'Candidate',
        p.rollNumber || '—',
        p.score ?? 0,
        p.timeTakenMinutes ?? '—',
      ]);
    });

    const csvContent = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `HACKPRO_Assessment_Report_${contestId}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const totalEvaluated = Math.max(1, stats.submitted || stats.started || 1);

  const handleCustomExport = (format: 'csv' | 'xlsx', selectedKeys: string[]) => {
    const defaultKeys = ANALYTICS_EXPORT_COLUMNS.map((c) => c.key);
    const activeKeys =
      selectedKeys && selectedKeys.length > 0
        ? defaultKeys.filter((k) => selectedKeys.includes(k))
        : defaultKeys;

    const fullRows = topPerformers.map((p, idx) => ({
      Rank: p.rank || idx + 1,
      'Candidate Name': p.name || p.userId || 'Candidate',
      'Roll Number': p.rollNumber || '—',
      'Aggregate Score': p.score ?? 0,
      'Time Taken': p.timeTakenMinutes ?? '—',
      Status: 'Submitted & Evaluated',
    }));

    const rows = fullRows.map((full) => {
      const out: Record<string, any> = {};
      for (const k of activeKeys) out[k] = (full as Record<string, any>)[k];
      return out;
    });

    if (format === 'csv') {
      const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [
        activeKeys.map(esc).join(','),
        ...rows.map((r) => activeKeys.map((k) => esc(r[k])).join(',')),
      ].join('\n');
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Assessment_Report_${contestId}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      return;
    }

    const ws = XLSX.utils.json_to_sheet(rows, { header: activeKeys });
    ws['!cols'] = activeKeys.map((k) => ({ wch: k === 'Candidate Name' ? 24 : k === 'Status' ? 22 : 16 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Standings');
    XLSX.writeFile(wb, `Assessment_Report_${contestId}_${Date.now()}.xlsx`);
  };

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto print:p-0 print:m-0">
      {/* Unified Two-Row Header */}
      <div className="space-y-2.5 border-b border-slate-200/80 pb-5 print:border-none">
        <Link
          href={(contest as any)?.mode === 'assessment_drive' ? `/assessment-drives/${contestId}` : '/contests'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#3760F8] transition-colors print:hidden"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{(contest as any)?.mode === 'assessment_drive' ? 'Back to Assessment Drive' : 'Back to Contests'}</span>
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight leading-tight">
              Assessment Analytics &amp; Report
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {contest?.title || 'HACKPRO Assessment'} &bull; Comprehensive candidate evaluation and cohort performance data
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap print:hidden">
            <div className="w-56">
              <Select
                aria-label="Switch event report"
                selectSize="sm"
                value={contestId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (nextId && nextId !== contestId) router.push(`/reports/${nextId}`);
                }}
              >
                {allContests.map((c) => {
                  const id = c._id || c.id || '';
                  return (
                    <option key={id} value={id}>
                      {c.title}
                    </option>
                  );
                })}
              </Select>
            </div>
            <ExportColumnsDropdown
              columns={ANALYTICS_EXPORT_COLUMNS}
              disabled={topPerformers.length === 0}
              onExport={handleCustomExport}
            />
            <Button
              variant="outline"
              size="sm"
              className="whitespace-nowrap"
              onClick={() =>
                exportSubmissionsPdf({
                  contestTitle: contest?.title || 'Contest Report',
                  submissions: topPerformers,
                })
              }
              leftIcon={<FileText className="w-3.5 h-3.5 text-[#3760F8]" />}
            >
              Direct PDF
            </Button>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-24">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className="space-y-8">
          {/* Key Metric KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Enrolled</span>
                <Users className="w-4 h-4 text-[#3760F8]" />
              </div>
              <p className="text-2xl font-black text-slate-900 tracking-tight">
                {stats.totalRegistered || stats.started || 0}
              </p>
              <p className="text-[11px] text-slate-400">Assigned assessment candidates</p>
            </div>

            <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wider">Attendance</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <p className="text-2xl font-black text-slate-900 tracking-tight">{stats.started}</p>
                <span className="text-xs font-bold text-emerald-600">
                  {stats.totalRegistered > 0
                    ? `${Math.round((stats.started / stats.totalRegistered) * 100)}%`
                    : '100%'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">Candidates started the test</p>
            </div>

            <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wider">Submissions</span>
                <Award className="w-4 h-4 text-indigo-500" />
              </div>
              <p className="text-2xl font-black text-slate-900 tracking-tight">{stats.submitted}</p>
              <p className="text-[11px] text-slate-400">Completed test submissions</p>
            </div>

            <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wider">Average Score</span>
                <TrendingUp className="w-4 h-4 text-[#3760F8]" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <p className="text-2xl font-black text-slate-900 tracking-tight">
                  {stats.averageScore}
                </p>
                <span className="text-xs font-bold text-slate-500">pts</span>
              </div>
              <p className="text-[11px] text-slate-400">Cohort weighted average</p>
            </div>

            <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wider">Top Benchmark</span>
                <Award className="w-4 h-4 text-amber-500" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <p className="text-2xl font-black text-slate-900 tracking-tight">
                  {stats.highestScore}
                </p>
                <span className="text-xs font-bold text-slate-500">pts</span>
              </div>
              <p className="text-[11px] text-slate-400">Highest score achieved</p>
            </div>
          </div>

          {/* Analytics Breakdown Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Score Distribution */}
            <div className="lg:col-span-2 bg-white rounded-[10px] border border-[#E0E1F5] p-6 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
                    <BarChart2 className="w-4 h-4 text-[#3760F8]" />
                    <span>Candidate Score Distribution</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Evaluated score brackets across all test submissions
                  </p>
                </div>
                <Badge color="blue">Percentage of Max Score (%)</Badge>
              </div>

              <div className="space-y-3.5 pt-2">
                {[
                  { bracket: '81 - 100%', key: '81-100%', fallback: '81-100', color: 'bg-emerald-500', barBg: 'bg-emerald-100' },
                  { bracket: '61 - 80%', key: '61-80%', fallback: '61-80', color: 'bg-[#3760F8]', barBg: 'bg-blue-100' },
                  { bracket: '41 - 60%', key: '41-60%', fallback: '41-60', color: 'bg-indigo-500', barBg: 'bg-indigo-100' },
                  { bracket: '21 - 40%', key: '21-40%', fallback: '21-40', color: 'bg-amber-500', barBg: 'bg-amber-100' },
                  { bracket: '0 - 20%', key: '0-20%', fallback: '0-20', color: 'bg-rose-500', barBg: 'bg-rose-100' },
                ].map((item) => {
                  const count = scoreDistribution[item.key] ?? scoreDistribution[item.fallback] ?? 0;
                  const pct = Math.round((count / totalEvaluated) * 100);

                  return (
                    <div key={item.key} className="space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-slate-700">{item.bracket}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-poppins tabular-nums text-slate-500">{count} candidates</span>
                          <span className="font-bold text-slate-800">{pct}%</span>
                        </div>
                      </div>
                      <div className={`w-full h-2.5 rounded-full ${item.barBg} overflow-hidden`}>
                        <div
                          className={`h-full ${item.color} rounded-full transition-all duration-500`}
                          style={{ width: `${Math.max(count > 0 ? 8 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Assessment Integrity & Proctoring Summary */}
            <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-6 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Proctoring & Exam Integrity</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automated security compliance verification
                </p>
              </div>

              <div className="p-4 rounded-[8px] bg-[#F7F8FC] border border-slate-100 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-semibold text-slate-600">Total Violation Flags</span>
                  <Badge color={violationSummary.total > 0 ? 'red' : 'green'}>
                    {violationSummary.total} Events
                  </Badge>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-semibold text-slate-600">Overall Integrity Status</span>
                  <span className="text-xs font-bold text-emerald-600">
                    {violationSummary.total === 0 ? '100% Verified Clean' : 'Monitored with Warnings'}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-semibold text-slate-600">Avg Completion Time</span>
                  <span className="text-xs font-poppins tabular-nums font-bold text-slate-800">
                    {stats.averageTimeMinutes} mins
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                  Violations Breakdown
                </span>
                {Object.keys(violationSummary.byType || {}).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No violations reported in this session.</p>
                ) : (
                  <div className="space-y-1.5">
                    {Object.entries(violationSummary.byType).map(([type, count]: [string, any]) => (
                      <div
                        key={type}
                        className="flex justify-between items-center text-xs py-1 border-b border-slate-100 last:border-0"
                      >
                        <span className="text-slate-600 capitalize">
                          {type.replace(/_/g, ' ')}
                        </span>
                        <span className="font-poppins tabular-nums font-bold text-slate-900">{count}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Top Performers Table (Polished Reference Layout) */}
          <div className="bg-white rounded-[12px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                  Assessment Standings &amp; Candidate Performance
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Rankings based on evaluation score and completion time
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-600 bg-[#F7F8FC] border border-[#E0E1F5] px-2.5 py-1 rounded-full tabular-nums shrink-0">
                {topPerformers.length} Ranked
              </span>
            </div>

            {topPerformers.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No candidate submissions recorded yet for this contest.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200/80">
                  <thead className="bg-[#F7F8FC]">
                    <tr className="divide-x divide-slate-200/60">
                      <th className="px-4 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-16">
                        #
                      </th>
                      <th className="px-5 py-3.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Candidate
                      </th>
                      <th className="px-5 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-36">
                        Score
                      </th>
                      <th className="px-5 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-32">
                        Time Taken
                      </th>
                      <th className="px-5 py-3.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider w-48">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {topPerformers.map((p, idx) => (
                      <tr key={p.userId || idx} className="divide-x divide-slate-100 hover:bg-[#F7F8FC]/70 transition-colors">
                        <td className="px-4 py-4 text-center text-xs">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-full font-bold text-xs tabular-nums ${
                              idx === 0
                                ? 'bg-amber-100 text-amber-800'
                                : idx === 1
                                ? 'bg-slate-200 text-slate-700'
                                : idx === 2
                                ? 'bg-orange-100 text-orange-800'
                                : 'text-slate-600'
                            }`}
                          >
                            {p.rank || idx + 1}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-[#EEF2FF] text-[#3760F8] font-bold text-xs flex items-center justify-center shrink-0 ring-2 ring-[#E0E7FF]">
                              {String(p.name || 'C')[0]?.toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate leading-tight">
                                {p.name || p.userId}
                              </p>
                              <p className="text-[11px] font-poppins tabular-nums text-slate-500">
                                ID: {p.rollNumber || '—'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-center text-sm font-bold text-slate-900 tabular-nums">
                          {p.score ?? 0}{' '}
                          <span className="text-[11px] font-medium text-slate-400">pts</span>
                        </td>
                        <td className="px-5 py-4 text-center text-xs text-slate-600 font-poppins tabular-nums">
                          {p.timeTakenMinutes !== undefined ? `${p.timeTakenMinutes}m` : '—'}
                        </td>
                        <td className="px-5 py-4 text-center text-xs">
                          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            <span>Submitted &amp; Evaluated</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
