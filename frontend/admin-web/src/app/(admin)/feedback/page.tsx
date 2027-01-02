'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { contestsApi } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { ArrowRight, MessageSquareText, Search, Trophy } from 'lucide-react';

export default function AdminFeedbackIndexPage() {
  const [search, setSearch] = useState('');

  const { data: contestsResp, isLoading, isError } = useQuery({
    queryKey: ['contests-feedback-index'],
    queryFn: () => contestsApi.list({ mode: 'contest', limit: 200 }),
  });

  const contests: any[] = useMemo(() => {
    const raw = (contestsResp as any)?.data ?? contestsResp;
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.contests) ? raw.contests : [];
    return list.filter((c: any) => c?.mode !== 'assessment_drive');
  }, [contestsResp]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contests;
    return contests.filter((c: any) => {
      const title = String(c?.title || '').toLowerCase();
      const batch = String(c?.batchCode || '').toLowerCase();
      return title.includes(q) || batch.includes(q);
    });
  }, [contests, search]);

  return (
    <div className="p-6 sm:p-8 max-w-7xl mx-auto space-y-6 font-poppins pb-12">
      <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-5 sm:p-6 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3760F8]">
            <MessageSquareText className="w-4 h-4" />
            <span>Contest Surveys</span>
          </div>
          <h1 className="text-lg sm:text-xl font-semibold text-[#1A1B24] tracking-tight">
            Candidate Feedback Responses
          </h1>
          <p className="text-xs text-slate-500">
            Open any contest to view its 20-question feedback summary, candidate answers, and Excel / CSV export.
          </p>
        </div>

        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            placeholder="Search contests or batch code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="min-h-[40vh] flex items-center justify-center">
          <Spinner size="lg" />
        </div>
      ) : isError ? (
        <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-8 text-center text-xs text-rose-600">
          Failed to load contests. Please refresh and try again.
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-12 text-center space-y-2">
          <Trophy className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-[#1A1B24]">No contests found</p>
          <p className="text-xs text-slate-500">
            {search.trim()
              ? `No contests match "${search}".`
              : 'Create a contest with the Feedback Form toggle enabled to collect responses.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((contest: any) => {
            const cid = String(contest._id || contest.id || '');
            const enabled = Boolean(contest.feedbackEnabled);
            return (
              <div
                key={cid}
                className="bg-white rounded-[12px] border border-[#E0E1F5] p-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-4 hover:border-[#C7D4FC] transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge color={enabled ? 'green' : 'gray'} dot>
                      {enabled ? 'Feedback On' : 'Feedback Off'}
                    </Badge>
                    {contest.batchCode && (
                      <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                        Batch: {contest.batchCode}
                      </span>
                    )}
                  </div>
                  <h2 className="text-sm font-semibold text-[#1A1B24] line-clamp-2">
                    {contest.title || 'Untitled Contest'}
                  </h2>
                  {contest.status && (
                    <p className="text-[11px] text-slate-500 capitalize">
                      Status: {String(contest.status)}
                    </p>
                  )}
                </div>

                <Link href={`/contests/${cid}/feedback`} className="block">
                  <Button
                    size="sm"
                    variant={enabled ? 'primary' : 'outline'}
                    className="w-full justify-between"
                  >
                    <span>View Feedback Responses</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </Button>
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
