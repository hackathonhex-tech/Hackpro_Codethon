'use client';

import { Fragment, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { CONTEST_FEEDBACK_SECTIONS } from '@codeathon/shared';
import { contestsApi } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  MessageSquareText,
  Search,
  Users,
} from 'lucide-react';

function formatAnswerValue(val: any, otherText?: string): string {
  if (Array.isArray(val)) {
    const list = val.map((item) => {
      if (item === 'Other' && otherText && otherText.trim()) {
        return `Other (${otherText.trim()})`;
      }
      return String(item);
    });
    return list.length > 0 ? list.join(', ') : '—';
  }
  const str = String(val ?? '').trim();
  return str || '—';
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function ContestFeedbackPage() {
  const params = useParams();
  const contestId = String(params?.id || '');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['contest-feedback', contestId],
    queryFn: () => contestsApi.getFeedback(contestId),
    enabled: Boolean(contestId),
  });

  const feedbacks = Array.isArray(data?.feedbacks) ? data!.feedbacks : [];
  const summary = data?.summary || {};
  const totalResponses = Number(data?.totalResponses || feedbacks.length || 0);

  const filteredFeedbacks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return feedbacks;
    return feedbacks.filter((row: any) => {
      const name = String(row.participantName || '').toLowerCase();
      const email = String(row.participantEmail || '').toLowerCase();
      const roll = String(row.rollNumber || '').toLowerCase();
      const comments = [row.responses?.q15, row.responses?.q16, row.responses?.q17, row.responses?.q20]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return name.includes(q) || email.includes(q) || roll.includes(q) || comments.includes(q);
    });
  }, [feedbacks, search]);

  const buildExportRows = () => {
    return feedbacks.map((row: any, idx: number) => {
      const out: Record<string, any> = {
        '#': idx + 1,
        'Candidate Name': row.participantName || '—',
        'Superset / Roll ID': row.rollNumber || '—',
        Email: row.participantEmail || '—',
        'Submitted At': formatDate(row.submittedAt),
      };
      for (const section of CONTEST_FEEDBACK_SECTIONS) {
        for (const q of section.questions) {
          const otherKey = `${q.id}Other`;
          out[`Q${q.number}: ${q.text}`] = formatAnswerValue(
            row.responses?.[q.id],
            row.responses?.[otherKey]
          );
        }
      }
      return out;
    });
  };

  const handleExportExcel = () => {
    const rows = buildExportRows();
    if (rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Feedback');
    const safeTitle = String(data?.contestTitle || contestId)
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    XLSX.writeFile(wb, `feedback_${safeTitle}.xlsx`);
  };

  const handleExportCsv = () => {
    const rows = buildExportRows();
    if (rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeTitle = String(data?.contestTitle || contestId)
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    a.href = url;
    a.download = `feedback_${safeTitle}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-8 text-center space-y-4">
          <p className="text-sm font-semibold text-[#1A1B24]">Could not load feedback responses</p>
          <p className="text-xs text-slate-500">
            Verify this contest exists and your account has permission to view it.
          </p>
          <Link href={`/contests/${contestId}`}>
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
              Back to Contest
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 font-poppins pb-12">
      {/* Header */}
      <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-5 sm:p-6 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/contests/${contestId}`}>
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
                Back to Contest
              </Button>
            </Link>
            <Badge color={data.feedbackEnabled ? 'green' : 'gray'} dot>
              {data.feedbackEnabled ? 'Feedback Enabled' : 'Feedback Disabled'}
            </Badge>
          </div>
          <h1 className="text-lg sm:text-xl font-semibold text-[#1A1B24] tracking-tight truncate">
            {data.contestTitle || 'Contest'} — Feedback Responses
          </h1>
          <p className="text-xs text-slate-500">
            Post-submission survey summary, individual answers, and Excel / CSV export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#EEF2FF] border border-[#C7D4FC] text-[#3760F8] text-xs font-semibold tabular-nums">
            <Users className="w-3.5 h-3.5" />
            <span>{totalResponses} Response{totalResponses === 1 ? '' : 's'}</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={feedbacks.length === 0}
            onClick={handleExportCsv}
            leftIcon={<Download className="w-3.5 h-3.5" />}
          >
            Export CSV
          </Button>
          <Button
            size="sm"
            disabled={feedbacks.length === 0}
            onClick={handleExportExcel}
            leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" />}
          >
            Export Excel
          </Button>
        </div>
      </div>

      {/* Empty State */}
      {totalResponses === 0 ? (
        <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-12 text-center space-y-3 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.04)]">
          <div className="w-12 h-12 rounded-full bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center mx-auto">
            <MessageSquareText className="w-6 h-6" />
          </div>
          <h2 className="text-sm font-semibold text-[#1A1B24]">No feedback responses yet</h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {data.feedbackEnabled
              ? 'Once candidates complete and submit this contest and finish the feedback survey, their responses will appear here automatically.'
              : 'Enable the Post-Submission Feedback Form toggle inside Edit Contest to collect responses from candidates.'}
          </p>
        </div>
      ) : (
        <>
          {/* Summary Breakdown Cards */}
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-[#1A1B24] tracking-tight">
              Summary Breakdown
            </h2>
            <div className="space-y-4">
              {CONTEST_FEEDBACK_SECTIONS.map((section) => {
                const choiceQuestions = section.questions.filter((q) => q.type !== 'text');
                if (choiceQuestions.length === 0) return null;
                return (
                  <div
                    key={section.id}
                    className="bg-white rounded-[12px] border border-[#E0E1F5] p-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.04)] space-y-4"
                  >
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 pb-2 border-b border-slate-100">
                      {section.title}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {choiceQuestions.map((q) => {
                        const counts = summary[q.id] || {};
                        const options = q.options || Object.keys(counts);
                        return (
                          <div
                            key={q.id}
                            className="rounded-[10px] bg-[#F7F8FC] border border-[#E0E1F5] p-4 space-y-2.5"
                          >
                            <p className="text-xs font-medium text-[#1A1B24] leading-snug">
                              <span className="font-semibold text-[#3760F8] mr-1">Q{q.number}.</span>
                              {q.text}
                            </p>
                            <div className="space-y-2">
                              {options.map((opt) => {
                                const count = Number(counts[opt] || 0);
                                const pct = totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0;
                                return (
                                  <div key={opt} className="space-y-1">
                                    <div className="flex items-center justify-between text-[11px] gap-2">
                                      <span className="text-slate-700 truncate">{opt}</span>
                                      <span className="font-semibold text-[#1A1B24] tabular-nums whitespace-nowrap">
                                        {count} ({pct}%)
                                      </span>
                                    </div>
                                    <div className="h-2 rounded-full bg-white border border-[#E0E1F5] overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-[#3760F8] transition-all duration-300"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Individual Responses Table */}
          <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-5 sm:p-6 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#1A1B24]">Individual Candidate Responses</h2>
                <p className="text-xs text-slate-500">
                  Click any row to expand all 20 answers, including open-ended comments.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  placeholder="Search name, ID, email, or comment..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8"
                />
              </div>
            </div>

            <div className="overflow-x-auto border border-[#E0E1F5] rounded-[10px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#F7F8FC] text-slate-600 uppercase text-[11px] tracking-wider border-b border-[#E0E1F5]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Candidate</th>
                    <th className="px-4 py-3 font-semibold">Overall (Q1)</th>
                    <th className="px-4 py-3 font-semibold">Recommend (Q18)</th>
                    <th className="px-4 py-3 font-semibold">Q15 / Q16 / Q17 / Q20</th>
                    <th className="px-4 py-3 font-semibold">Submitted</th>
                    <th className="px-4 py-3 font-semibold text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFeedbacks.map((row: any) => {
                    const rowId = String(row.id || row._id || row.attemptId);
                    const isOpen = expandedId === rowId;
                    const openCount = ['q15', 'q16', 'q17', 'q20'].filter((k) =>
                      String(row.responses?.[k] || '').trim()
                    ).length;

                    return (
                      <Fragment key={rowId}>
                        <tr
                          onClick={() => setExpandedId(isOpen ? null : rowId)}
                          className="hover:bg-[#EEF2FF]/40 cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#1A1B24]">
                              {row.participantName || 'Candidate'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {row.rollNumber ? `${row.rollNumber} • ` : ''}
                              {row.participantEmail || '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <Badge color="blue">{row.responses?.q1 || '—'}</Badge>
                          </td>
                          <td className="px-4 py-3 text-slate-700 font-medium">
                            {row.responses?.q18 || '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {openCount > 0 ? `${openCount} comment${openCount === 1 ? '' : 's'}` : '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-500 tabular-nums whitespace-nowrap">
                            {formatDate(row.submittedAt)}
                          </td>
                          <td className="px-4 py-3 text-right text-[#3760F8]">
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4 inline" />
                            ) : (
                              <ChevronDown className="w-4 h-4 inline" />
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr key={`${rowId}-detail`} className="bg-[#F7F8FC]">
                            <td colSpan={6} className="px-5 py-4">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {CONTEST_FEEDBACK_SECTIONS.flatMap((s) => s.questions).map((q) => {
                                  const otherKey = `${q.id}Other`;
                                  return (
                                    <div
                                      key={q.id}
                                      className={`rounded-[8px] bg-white border border-[#E0E1F5] p-3 space-y-1 ${
                                        q.type === 'text' ? 'md:col-span-2' : ''
                                      }`}
                                    >
                                      <p className="text-[11px] font-medium text-slate-500">
                                        Q{q.number}. {q.text}
                                      </p>
                                      <p className="text-xs font-medium text-[#1A1B24] whitespace-pre-wrap">
                                        {formatAnswerValue(row.responses?.[q.id], row.responses?.[otherKey])}
                                      </p>
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {filteredFeedbacks.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                        No responses match &ldquo;{search}&rdquo;.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
