'use client';
import { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { contestApi, leaderboardApi } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { isRunningInSeb } from '@/lib/seb';
import { Spinner } from '@/components/ui/Spinner';
import { ResultsSkeleton } from '@/components/ui/Skeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ContestFeedbackForm } from '@/components/ContestFeedbackForm';
import { Trophy, Clock, ArrowLeft, CheckCircle2, Award, Sparkles, Calendar, User, Lock } from 'lucide-react';

interface LeaderboardEntry {
  rank: number;
  displayName: string;
  totalScore: number;
  formattedTimeTaken?: string;
  timeTakenMinutes?: number;
  completionTimeSeconds?: number;
  isCurrentUser?: boolean;
}

interface AttemptResult {
  status: string;
  totalScore?: number;
  mcqScore?: number;
  codingScore?: number;
  submittedAt?: string;
  startedAt?: string;
  completionTimeSeconds?: number;
  formattedTimeTaken?: string;
}

export default function ResultsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [inSeb, setInSeb] = useState(false);
  const [sebExitSeconds, setSebExitSeconds] = useState<number | null>(null);
  const [feedbackSubmittedLocal, setFeedbackSubmittedLocal] = useState(false);

  useEffect(() => {
    setMounted(true);
    setInSeb(isRunningInSeb());
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  const { data: attemptData, isLoading, isError } = useQuery({
    queryKey: ['attempt-result', id],
    queryFn: () => contestApi.getAttemptState(id),
    retry: 1,
  });

  const { data: lbData } = useQuery({
    queryKey: ['leaderboard', id],
    queryFn: () => leaderboardApi.get(id).catch(() => null),
    retry: false,
  });

  const rawAttempt: any = (attemptData as any)?.attempt || attemptData;
  const contestInfo: any = (attemptData as any)?.contest || attemptData || {};
  const isContestWithFeedback =
    contestInfo?.mode !== 'assessment_drive' &&
    Boolean(contestInfo?.feedbackEnabled) &&
    (rawAttempt?.status === 'submitted' || rawAttempt?.status === 'graded');

  const { data: feedbackStatus, isLoading: feedbackStatusLoading } = useQuery({
    queryKey: ['contest-feedback-status', id],
    queryFn: () => contestApi.getFeedbackStatus(id),
    enabled: Boolean(id && isContestWithFeedback),
    retry: 1,
  });

  const feedbackAlreadySubmitted =
    feedbackSubmittedLocal || Boolean(feedbackStatus?.submitted);
  const shouldShowFeedbackForm =
    isContestWithFeedback && !feedbackStatusLoading && !feedbackAlreadySubmitted;

  const allowSebAutoQuit =
    inSeb &&
    Boolean(contestInfo?.sebConfig?.enabled) &&
    contestInfo?.sebConfig?.allowQuitAfterSubmit !== false &&
    (rawAttempt?.status === 'submitted' || rawAttempt?.status === 'graded') &&
    !shouldShowFeedbackForm &&
    !(isContestWithFeedback && feedbackStatusLoading);

  useEffect(() => {
    if (!allowSebAutoQuit) {
      setSebExitSeconds(null);
      return;
    }
    setSebExitSeconds(6);
    const interval = setInterval(() => {
      setSebExitSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          window.location.href = '/seb-exit';
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [allowSebAutoQuit]);

  // If attempt was revoked/unlocked, redirect student directly to attempt page
  useEffect(() => {
    if (rawAttempt?.status === 'in_progress') {
      router.replace(`/contest/${id}/attempt`);
    }
  }, [rawAttempt?.status, id, router]);

  // Real-time listener: if admin revokes/unlocks while student is viewing results, redirect to attempt page
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !id) return;
    const onRevoked = () => {
      router.replace(`/contest/${id}/attempt`);
    };
    socket.on('attempt:revoked', onRevoked);
    return () => {
      socket.off('attempt:revoked', onRevoked);
    };
  }, [id, router]);

  const rawEntries: any[] = Array.isArray((lbData as any)?.entries)
    ? (lbData as any).entries
    : Array.isArray(lbData)
    ? lbData
    : [];

  const leaderboard: (LeaderboardEntry & { displayRank?: number })[] = useMemo(() => {
    const list: (LeaderboardEntry & { displayRank?: number })[] = rawEntries.map((e: any, idx: number) => {
      const entrySecs = Number(e?.completionTimeSeconds) || 0;
      const fallbackFormatted = entrySecs > 0
        ? (entrySecs >= 3600
            ? `${Math.floor(entrySecs / 3600)}h ${Math.floor((entrySecs % 3600) / 60).toString().padStart(2, '0')}m ${(entrySecs % 60).toString().padStart(2, '0')}s`
            : entrySecs >= 60
            ? `${Math.floor(entrySecs / 60)}m ${(entrySecs % 60).toString().padStart(2, '0')}s`
            : `${entrySecs}s`)
        : (e?.timeTakenMinutes != null ? `${e.timeTakenMinutes}m` : '—');

      return {
        rank: e?.rank || idx + 1,
        displayName: e?.displayName || e?.name || 'Participant',
        totalScore: Number(e?.totalScore ?? e?.score ?? 0),
        formattedTimeTaken: e?.formattedTimeTaken || fallbackFormatted,
        completionTimeSeconds: entrySecs,
        isCurrentUser: Boolean(
          e?.isCurrentUser ||
          (rawAttempt?.userId && (e?.userId === rawAttempt.userId || e?.participantId === rawAttempt.userId))
        ),
      };
    });

    list.sort((a, b) => {
      const aScore = Number(a.totalScore) || 0;
      const bScore = Number(b.totalScore) || 0;
      const aTime = (a.completionTimeSeconds && a.completionTimeSeconds > 0) ? a.completionTimeSeconds : 999999999;
      const bTime = (b.completionTimeSeconds && b.completionTimeSeconds > 0) ? b.completionTimeSeconds : 999999999;

      if (bScore !== aScore) return bScore - aScore;
      return aTime - bTime;
    });

    return list.map((item, idx) => ({ ...item, displayRank: idx + 1 }));
  }, [rawEntries, rawAttempt?.userId]);

  if (isLoading || (isContestWithFeedback && feedbackStatusLoading)) {
    return <ResultsSkeleton />;
  }

  if (rawAttempt?.status === 'in_progress') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 text-center gap-3">
        <Spinner size="lg" />
        <p className="text-sm text-slate-600 font-medium">Test in progress. Redirecting to assessment room...</p>
      </div>
    );
  }

  if (isError || !rawAttempt || !attemptData) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 text-center">
        <div className="bg-white rounded-[10px] border border-slate-200/90 p-8 max-w-md shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-4">
          <div className="w-12 h-12 rounded-full bg-blue-50 text-[#3760F8] flex items-center justify-center mx-auto">
            <Trophy className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Assessment Results</h2>
            <p className="text-xs text-slate-500 mt-1">
              No completed submission was found for this assessment.
            </p>
          </div>
          <Button variant="primary" onClick={() => router.push('/dashboard')} className="w-full">
            Back to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  const totalScore = rawAttempt.finalScore ?? rawAttempt.totalScore ?? rawAttempt.score ?? 0;
  const mcqScore = rawAttempt.mcqScore ?? 0;
  const fillBlankScore = rawAttempt.fillBlankScore ?? 0;
  const codingScore = rawAttempt.codingScore ?? 0;
  const submittedAt = rawAttempt.submittedAt || rawAttempt.updatedAt;
  const startedAt = rawAttempt.startedAt;
  const durationMins = Number(contestInfo?.durationMinutes) > 0 ? Number(contestInfo.durationMinutes) : 30;
  const maxDurationSecs = durationMins * 60;

  const rawSecs = Number(rawAttempt.completionTimeSeconds) > 0
    ? Number(rawAttempt.completionTimeSeconds)
    : (submittedAt && startedAt
        ? Math.max(1, Math.floor((new Date(submittedAt).getTime() - new Date(startedAt).getTime()) / 1000))
        : 0);

  // Clamp time taken so it never exceeds the contest's maximum duration (e.g. 30 mins)
  const secs = rawSecs > 0 ? Math.min(rawSecs, maxDurationSecs) : 0;

  const formattedAttemptTime = rawAttempt.formattedTimeTaken && rawAttempt.formattedTimeTaken !== '—' && rawSecs <= maxDurationSecs
    ? rawAttempt.formattedTimeTaken
    : (secs > 0
        ? (secs >= 3600
            ? `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60).toString().padStart(2, '0')}m ${(secs % 60).toString().padStart(2, '0')}s`
            : secs >= 60
            ? `${Math.floor(secs / 60)}m ${(secs % 60).toString().padStart(2, '0')}s`
            : `${secs}s`)
        : '—');

  const formatDateTime = (isoString?: string) => {
    if (!isoString) return '—';
    if (!mounted) return '—';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return isoString;
    }
  };

  const userLeaderboardEntry = leaderboard.find((e) => e.isCurrentUser);
  const isInTop10 = leaderboard.slice(0, 10).some((e) => e.isCurrentUser);

  const showTotalPointsEarned =
    (attemptData as any)?.showTotalPointsEarned !== false &&
    (attemptData as any)?.contest?.showTotalPointsEarned !== false &&
    (attemptData as any)?.contest?.resultVisibility !== 'hidden';

  return (
    <div className="min-h-screen bg-[#F7F8FC] font-poppins pb-16 text-[#1A1B24]">
      <header className="bg-white/95 backdrop-blur-md border-b border-[#E0E1F5] px-4 sm:px-8 py-3.5 flex items-center justify-between sticky top-0 z-10 shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            onClick={() => router.push('/dashboard')}
            className="flex items-center gap-1.5 text-xs font-medium text-[#385DF5] hover:text-[#254EDB] px-3 py-1.5 rounded-[8px] bg-[#EEF2FF] hover:bg-[#DCE8FF] border border-[#C7D4FC]/60 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </button>
          <span className="hidden sm:inline-block h-5 w-px bg-[#E0E1F5] shrink-0" />
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-[#1A1B24] tracking-tight truncate">
              {contestInfo?.mode === 'assessment_drive' || !showTotalPointsEarned
                ? 'Assessment Submission'
                : 'Assessment Evaluation'}
            </h1>
            {contestInfo?.title && (
              <p className="text-xs text-slate-500 font-normal truncate max-w-xs sm:max-w-md">
                {contestInfo.title}
              </p>
            )}
          </div>
        </div>
        <Badge color={rawAttempt.status === 'graded' || rawAttempt.status === 'submitted' ? 'green' : 'primary'} dot>
          {contestInfo?.mode === 'assessment_drive' || !showTotalPointsEarned
            ? 'Submitted'
            : rawAttempt.status === 'graded'
              ? 'Graded & Verified'
              : 'Submitted'}
        </Badge>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 sm:py-10 space-y-5">
        {shouldShowFeedbackForm ? (
          <ContestFeedbackForm
            contestId={id}
            contestTitle={contestInfo?.title}
            onSubmitted={() => {
              setFeedbackSubmittedLocal(true);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
          />
        ) : (
          <>
        {feedbackAlreadySubmitted && isContestWithFeedback && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-[12px] px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Thank you! Your feedback has been saved successfully.</span>
          </div>
        )}
        {inSeb && contestInfo?.sebConfig?.enabled && (
          <div className="bg-[#EEF2FF] border border-[#C7D4FC] rounded-[12px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_2px_10px_rgba(56,93,245,0.08)]">
            <div className="flex items-start gap-2.5 text-xs text-[#1A1B24]">
              <Lock className="w-4 h-4 text-[#385DF5] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[#1A1B24]">Safe Exam Browser Session Complete</p>
                <p className="text-slate-600 mt-0.5">
                  {sebExitSeconds !== null
                    ? `Closing Safe Exam Browser automatically in ${sebExitSeconds}s...`
                    : 'Your submission is saved. Click below to exit Safe Exam Browser.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {sebExitSeconds !== null && (
                <Button size="sm" variant="outline" onClick={() => setSebExitSeconds(null)}>
                  Stay on Page
                </Button>
              )}
              <Button size="sm" onClick={() => { window.location.href = '/seb-exit'; }}>
                Exit SEB Now
              </Button>
            </div>
          </div>
        )}

        {/* Formal Submission / Thank You Card (Assessment Drives hide all scores & breakdowns) */}
        <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-7 sm:p-10 text-center shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          {contestInfo?.mode !== 'assessment_drive' && showTotalPointsEarned ? (
            <>
              <div className="inline-flex items-center gap-1.5 bg-[#EEF2FF] border border-[#C7D4FC] text-[#385DF5] px-3.5 py-1 rounded-full text-xs font-medium mb-4">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Evaluation Report</span>
              </div>

              <div className="text-5xl sm:text-6xl font-semibold text-[#385DF5] font-poppins tabular-nums tracking-tight mb-1.5">
                {totalScore}
              </div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-7">
                Total Marks Earned
              </p>

              {Array.isArray(rawAttempt?.stageResults) && rawAttempt.stageResults.length > 0 && (
                <div className="mb-6 space-y-2.5 text-left">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Chained Stage Progression Breakdown
                    </h3>
                    {rawAttempt?.disqualifiedAtStage && (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#EEF2FF] border border-[#C7D4FC] text-[#385DF5]">
                        Completed at Stage {rawAttempt.disqualifiedAtStage}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {rawAttempt.stageResults.map((sr: any) => (
                      <div
                        key={sr.stageOrder}
                        className={`rounded-[10px] border px-4 py-3 space-y-1 ${
                          sr.qualified
                            ? 'bg-emerald-50/70 border-emerald-200'
                            : 'bg-[#F7F8FC] border-[#E0E1F5]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#1A1B24] truncate">
                            S{sr.stageOrder}: {sr.title}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                              sr.qualified
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {sr.qualified ? 'Passed' : 'Under Review'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          {sr.qualified
                            ? 'Qualified for the next round.'
                            : 'Thank you for attending. We will inform you soon.'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Section Score Breakdown Cards */}
              {(() => {
                const hasMcq = Boolean(contestInfo?.enableMcq && (mcqScore > 0 || (contestInfo?.expectedMcqCount && contestInfo.expectedMcqCount > 0)));
                const hasFill = Boolean(contestInfo?.enableFillBlank && (fillBlankScore > 0 || (contestInfo?.expectedFillBlankCount && contestInfo.expectedFillBlankCount > 0)));
                const hasCoding = Boolean(contestInfo?.enableCoding !== false && (codingScore > 0 || (contestInfo?.expectedCodingCount && contestInfo.expectedCodingCount > 0) || (!hasMcq && !hasFill)));
                const cards = [
                  ...(hasMcq ? [{ label: 'MCQ Marks', value: mcqScore }] : []),
                  ...(hasFill ? [{ label: 'Fill in the Blanks', value: fillBlankScore }] : []),
                  ...(hasCoding ? [{ label: 'Coding Marks', value: codingScore }] : []),
                ];
                const gridCols =
                  cards.length >= 3
                    ? 'grid-cols-1 sm:grid-cols-3'
                    : cards.length === 2
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1 max-w-xs mx-auto';
                return (
                  <div className={`grid ${gridCols} gap-3.5 text-left`}>
                    {cards.map((item) => (
                      <div
                        key={item.label}
                        className="bg-[#F7F8FC] border border-[#E0E1F5] rounded-[10px] px-4 py-3.5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]"
                      >
                        <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">
                          {item.label}
                        </span>
                        <div className="text-xl font-semibold text-[#1A1B24] font-poppins tabular-nums mt-1">
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </>
          ) : rawAttempt?.disqualifiedAtStage ? (
            <div className="py-5 space-y-3.5 max-w-lg mx-auto">
              <div className="w-14 h-14 rounded-full bg-[#EEF2FF] border border-[#C7D4FC] text-[#385DF5] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h2 className="text-lg sm:text-xl font-semibold text-[#1A1B24] tracking-tight">
                Thank You for Attending
              </h2>
              <p className="text-xs sm:text-sm text-[#444655] leading-relaxed">
                Your responses have been submitted successfully. We appreciate your effort &mdash; the remaining instructions and further updates will be shared by your coordinator soon.
              </p>
            </div>
          ) : (
            <div className="py-5 space-y-3.5 max-w-lg mx-auto">
              <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h2 className="text-lg sm:text-xl font-semibold text-[#1A1B24] tracking-tight">
                Thank You for Completing the Assessment
              </h2>
              <p className="text-xs sm:text-sm text-[#444655] leading-relaxed">
                Your responses have been submitted successfully. The remaining information will be sent by your administrator.
              </p>
            </div>
          )}
        </div>

        {/* Attempt & Submission Details Card (only for non-drive contests with visible results) */}
        {contestInfo?.mode !== 'assessment_drive' && showTotalPointsEarned && (
          <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-6 sm:p-7 shadow-[0_4px_18px_rgba(15,23,42,0.05)]">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#E0E1F5]">
              <h2 className="text-xs sm:text-sm font-semibold text-[#1A1B24] uppercase tracking-wider">
                Attempt &amp; Submission Summary
              </h2>
              <span className="text-xs font-poppins tabular-nums text-slate-400 font-medium">
                Ref ID: {String(rawAttempt.id || rawAttempt._id || id).slice(-8)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="p-4 rounded-[10px] bg-[#F7F8FC] border border-[#E0E1F5] shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  <Clock className="w-3.5 h-3.5 text-[#385DF5]" />
                  Time Taken
                </span>
                <p className="text-sm font-semibold text-[#1A1B24] font-poppins tabular-nums mt-1.5">
                  {formattedAttemptTime}
                </p>
              </div>

              <div className="p-4 rounded-[10px] bg-[#F7F8FC] border border-[#E0E1F5] shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Evaluation Status
                </span>
                <p className="text-sm font-semibold text-emerald-700 font-poppins mt-1.5">
                  {rawAttempt.status === 'graded' ? 'Graded & Verified' : 'Submitted Successfully'}
                </p>
              </div>

              <div className="p-4 rounded-[10px] bg-[#F7F8FC] border border-[#E0E1F5] shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  <Calendar className="w-3.5 h-3.5 text-[#385DF5]" />
                  Submitted On
                </span>
                <p className="text-xs sm:text-[13px] font-medium text-[#1A1B24] font-poppins tabular-nums mt-1.5 leading-snug">
                  {formatDateTime(submittedAt)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Leaderboard */}
        {contestInfo?.mode !== 'assessment_drive' && showTotalPointsEarned && leaderboard.length > 0 && (
          <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-6 sm:p-7 shadow-[0_4px_18px_rgba(15,23,42,0.05)]">
            <div className="flex items-center justify-between gap-3 mb-5 pb-3 border-b border-[#E0E1F5]">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#1A1B24] tracking-tight">Contest Leaderboard</h2>
                <p className="text-xs text-slate-500">
                  Ranked by highest score &bull; Tiebreaker: shortest completion time
                </p>
              </div>
              <span className="hidden sm:inline-flex items-center px-3 py-1 rounded-[6px] bg-[#F7F8FC] border border-[#E0E1F5] text-slate-600 text-xs font-medium">
                Official Standings
              </span>
            </div>

            <div className="space-y-2">
              {leaderboard.slice(0, 10).map((entry, i) => {
                const rankNum = entry.displayRank || entry.rank;
                return (
                  <div
                    key={i}
                    className={`flex items-center justify-between gap-2.5 sm:gap-4 px-3.5 py-3 rounded-[8px] transition-colors ${
                      entry.isCurrentUser
                        ? 'bg-[#EEF2FF] border border-[#C7D4FC]'
                        : 'bg-[#F7F8FC] border border-[#E0E1F5] hover:bg-[#EEF2FF]/40'
                    }`}
                  >
                    {/* Left: Rank & Name */}
                    <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                      <span
                        className={`w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center rounded-[6px] text-xs font-semibold font-poppins tabular-nums shrink-0 ${
                          rankNum === 1
                            ? 'bg-[#D3FE4F] text-[#0B0F19] shadow-2xs'
                            : rankNum <= 3
                            ? 'bg-[#385DF5] text-white shadow-2xs'
                            : 'bg-white border border-[#E0E1F5] text-[#1A1B24]'
                        }`}
                      >
                        #{rankNum}
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="text-xs sm:text-sm font-medium text-[#1A1B24] tracking-tight block truncate">
                          {entry.displayName}
                          {entry.isCurrentUser && (
                            <span className="text-[11px] text-[#385DF5] font-semibold ml-1.5">(You)</span>
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Right: Time & Score */}
                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                      <span
                        className="text-xs font-poppins tabular-nums text-slate-600 flex items-center gap-1 bg-white border border-[#E0E1F5] px-2.5 py-1 rounded-[6px] whitespace-nowrap"
                        title="Time taken to complete contest"
                      >
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        {entry.formattedTimeTaken || '—'}
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-[#385DF5] font-poppins tabular-nums whitespace-nowrap min-w-[65px] sm:min-w-[80px] text-right">
                        {entry.totalScore} Marks
                      </span>
                    </div>
                  </div>
                );
              })}

              {userLeaderboardEntry && !isInTop10 && (
                <div className="mt-4 pt-3 border-t border-[#E0E1F5]">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider block mb-2">
                    Your Current Standings
                  </span>
                  <div className="flex items-center justify-between gap-2.5 sm:gap-4 px-3.5 py-3 rounded-[8px] bg-[#EEF2FF] border border-[#C7D4FC]">
                    <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                      <span className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center rounded-[6px] text-xs font-semibold font-poppins tabular-nums bg-[#385DF5] text-white shadow-2xs shrink-0">
                        #{userLeaderboardEntry.displayRank || userLeaderboardEntry.rank}
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="text-xs sm:text-sm font-medium text-[#1A1B24] tracking-tight block truncate">
                          {userLeaderboardEntry.displayName}{' '}
                          <span className="text-[11px] text-[#385DF5] font-semibold ml-1.5">(You)</span>
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                      <span className="text-xs font-poppins tabular-nums text-slate-600 flex items-center gap-1 bg-white border border-[#E0E1F5] px-2.5 py-1 rounded-[6px] whitespace-nowrap">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        {userLeaderboardEntry.formattedTimeTaken || '—'}
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-[#385DF5] font-poppins tabular-nums whitespace-nowrap min-w-[65px] sm:min-w-[80px] text-right">
                        {userLeaderboardEntry.totalScore} Marks
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex justify-center pt-2">
          <Button
            variant="outline"
            onClick={() => router.push('/dashboard')}
            className="shadow-[0_2px_8px_rgba(15,23,42,0.05)]"
          >
            Back to Dashboard
          </Button>
        </div>
          </>
        )}
      </main>
    </div>
  );
}
