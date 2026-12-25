'use client';

import { useEffect, useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { contestApi, authApi } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/authStore';
import {
  Code2,
  Clock,
  Trophy,
  ChevronRight,
  LogOut,
  CheckCircle2,
  Play,
  AlertCircle,
  Calendar,
  ShieldCheck,
  Copy,
  Check,
  Search,
  User,
  ClipboardList,
} from 'lucide-react';
import { CONTEST_STATUS, ATTEMPT_STATUS } from '@codeathon/shared';
import { DashboardSkeleton } from '@/components/ui/Skeleton';
import { useNavigation } from '@/components/ui/NavigationLoader';

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string; dot: string }> = {
    live: {
      label: 'Live Now',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-xs',
      dot: 'bg-emerald-500 animate-pulse',
    },
    scheduled: {
      label: 'Upcoming',
      cls: 'bg-[#EEF2FF] text-[#3760F8] border-[#C7D2FE]',
      dot: 'bg-[#3760F8]',
    },
    ended: {
      label: 'Ended',
      cls: 'bg-slate-100 text-slate-600 border-slate-200',
      dot: 'bg-slate-400',
    },
    draft: {
      label: 'Draft',
      cls: 'bg-amber-50 text-amber-700 border-amber-200',
      dot: 'bg-amber-500',
    },
  };
  const s = map[status] ?? {
    label: status.toUpperCase(),
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
    dot: 'bg-slate-400',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-poppins text-[11px] font-semibold tracking-wide border ${s.cls}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

function AttemptBadge({ status }: { status?: string }) {
  if (!status || status === ATTEMPT_STATUS.NOT_STARTED) return null;
  if (status === ATTEMPT_STATUS.SUBMITTED) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-poppins text-[11px] font-semibold tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-200 shadow-xs">
        <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Submitted
      </span>
    );
  }
  if (status === ATTEMPT_STATUS.IN_PROGRESS) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-poppins text-[11px] font-semibold tracking-wide text-amber-800 bg-amber-50 border border-amber-200 shadow-xs">
        <AlertCircle className="w-3 h-3 text-amber-600" /> In Progress
      </span>
    );
  }
  return null;
}

export default function DashboardPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, accessToken, clearAuth, isAuthenticated, initAuth } = useAuthStore();
  const { startNavigation } = useNavigation();
  const [activeTab, setActiveTab] = useState<'all' | 'live' | 'upcoming' | 'completed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [batchCodeInput, setBatchCodeInput] = useState('');
  const [batchMsg, setBatchMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [navigatingContestId, setNavigatingContestId] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleJoinBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchCodeInput.trim()) return;
    setIsJoining(true);
    setBatchMsg(null);
    try {
      const res = await contestApi.joinBatch(batchCodeInput.trim());
      setBatchMsg({ type: 'success', text: res.message || 'Successfully joined assessment!' });
      setBatchCodeInput('');
      qc.invalidateQueries({ queryKey: ['assigned-contests'] });
    } catch (err: any) {
      setBatchMsg({ type: 'error', text: err?.response?.data?.message || 'Invalid batch code.' });
    } finally {
      setIsJoining(false);
    }
  };

  useEffect(() => {
    initAuth();
    const token = typeof window !== 'undefined' ? sessionStorage.getItem('access_token') : null;
    if (!token && !isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated, initAuth, router]);

  const { data: meUser } = useQuery({
    queryKey: ['student-profile-me'],
    queryFn: authApi.me,
    staleTime: 60_000,
  });

  const currentUser = meUser || user;

  const { data: contests = [], isLoading } = useQuery({
    queryKey: ['assigned-contests'],
    queryFn: contestApi.getAssigned,
    refetchInterval: 15_000,
  });

  // Real-time WebSocket sync: update assessments instantly when admin changes status
  useEffect(() => {
    if (!accessToken) return;
    const socket = getSocket();
    socket.auth = { token: accessToken };
    if (!socket.connected) socket.connect();
    const handleStatusChange = () => {
      qc.invalidateQueries({ queryKey: ['assigned-contests'] });
    };
    socket.on('contest:status-changed', handleStatusChange);
    socket.on('contest:settings-changed', handleStatusChange);
    socket.on('timer:sync', handleStatusChange);
    socket.on('attempt:auto-submitted', handleStatusChange);
    return () => {
      socket.off('contest:status-changed', handleStatusChange);
      socket.off('contest:settings-changed', handleStatusChange);
      socket.off('timer:sync', handleStatusChange);
      socket.off('attempt:auto-submitted', handleStatusChange);
    };
  }, [qc, accessToken]);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    startNavigation('Signing out...');
    try {
      await authApi.logout();
    } catch {}
    clearAuth();
    router.replace('/login');
  };

  const handleEnterContest = (contest: any) => {
    const isOff = Boolean(contest.isTurnedOff);
    if (isOff) return;
    setNavigatingContestId(contest.id);
    if (contest.attempt?.status === ATTEMPT_STATUS.SUBMITTED) {
      startNavigation('Loading assessment results...');
      router.push(`/contest/${contest.id}/results`);
    } else {
      startNavigation('Preparing assessment session...');
      router.push(`/contest/${contest.id}`);
    }
  };

  const copyRollNumber = () => {
    const roll = currentUser?.rollNumber ?? currentUser?.email ?? '';
    if (!roll) return;
    navigator.clipboard.writeText(roll);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const stats = useMemo(() => {
    const total = contests.length;
    const live = contests.filter((c: any) => {
      const isOff = Boolean(c.isTurnedOff);
      const st = c.computedStatus ?? c.status;
      return !isOff && st === CONTEST_STATUS.LIVE;
    }).length;

    const submitted = contests.filter(
      (c: any) => c.attempt?.status === ATTEMPT_STATUS.SUBMITTED
    );
    const submittedCount = submitted.length;

    const scores = submitted
      .filter((c: any) => c.showTotalPointsEarned !== false && c.resultVisibility !== 'hidden')
      .map((c: any) => c.attempt?.finalScore)
      .filter((s: any) => typeof s === 'number');

    const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
    const avgScore =
      scores.length > 0
        ? Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length)
        : 0;

    return { total, live, submittedCount, highestScore, avgScore };
  }, [contests]);

  const filteredContests = useMemo(() => {
    return contests.filter((contest: any) => {
      const isOff = Boolean(contest.isTurnedOff);
      const computed = isOff ? 'ended' : (contest.computedStatus ?? contest.status);
      const isSubmitted = contest.attempt?.status === ATTEMPT_STATUS.SUBMITTED;

      if (activeTab === 'live' && (isOff || isSubmitted || computed !== CONTEST_STATUS.LIVE)) return false;
      if (activeTab === 'upcoming' && (isOff || isSubmitted || computed !== CONTEST_STATUS.SCHEDULED)) return false;
      if (activeTab === 'completed' && !isSubmitted) return false;

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const titleMatch = contest.title?.toLowerCase().includes(query);
        const descMatch = contest.description?.toLowerCase().includes(query);
        return titleMatch || descMatch;
      }

      return true;
    });
  }, [contests, activeTab, searchQuery]);

  const liveContest = useMemo(() => {
    return contests.find((c: any) => {
      const isOff = Boolean(c.isTurnedOff);
      const st = c.computedStatus ?? c.status;
      return !isOff && st === CONTEST_STATUS.LIVE && c.attempt?.status !== ATTEMPT_STATUS.SUBMITTED;
    });
  }, [contests]);

  const initials = useMemo(() => {
    const name = currentUser?.name || 'Candidate';
    return name
      .split(' ')
      .map((p: string) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }, [currentUser?.name]);

  if (isLoading && contests.length === 0) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 font-poppins text-slate-900">
      {/* Top Header */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/90 sticky top-0 z-30 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center min-w-0 shrink-0">
            <img src="/logo.png" alt="HACKPRO" className="h-11 sm:h-12 w-auto object-contain rounded" />
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#3760F8] to-[#60A5FA] flex items-center justify-center text-white font-bold text-xs shadow-sm ring-2 ring-[#3760F8]/20 shrink-0">
                {initials}
              </div>
              <div className="text-left hidden sm:block leading-tight">
                <p className="text-xs font-bold text-slate-900 tracking-tight truncate max-w-[180px]">
                  {currentUser?.name}
                </p>
                <p className="text-[11px] text-slate-500 font-medium truncate max-w-[220px]">
                  {currentUser?.email}
                </p>
              </div>
            </div>

            <button
              onClick={handleLogout}
              disabled={isLoggingOut}
              title="Sign out"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-rose-600 hover:bg-rose-50 px-3.5 py-2 rounded-lg transition-all border border-slate-200/90 hover:border-rose-200 shadow-2xs whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
            >
              {isLoggingOut ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
                  <span>Signing out...</span>
                </>
              ) : (
                <>
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>Sign out</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex-1 flex flex-col justify-center pt-7 pb-5 sm:py-6 space-y-4">
        {/* Welcome Banner */}
        <div className="relative">
          <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-[10px] px-6 py-5 sm:px-7 sm:py-6 text-white relative overflow-hidden shadow-[0_6px_18px_-4px_rgba(15,23,42,0.22)] border border-slate-700/80">
            <div className="absolute top-0 right-0 w-96 h-96 bg-[#3760F8]/15 rounded-full blur-3xl pointer-events-none" />
            <svg
              className="hidden lg:block absolute right-0 top-0 h-full w-[420px] text-[#3760F8]/15 pointer-events-none"
              viewBox="0 0 420 180"
              fill="none"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M0 180C95 95 215 110 420 40V180H0Z"
                fill="currentColor"
              />
            </svg>

            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className={`min-w-0 ${liveContest ? 'lg:max-w-md xl:max-w-lg' : 'max-w-2xl lg:max-w-[calc(100%-300px)]'}`}>
                <span className="inline-block font-poppins text-xs font-semibold text-blue-400 uppercase tracking-wider mb-1.5">
                  Candidate Assessment Portal
                </span>
                <h1 className="font-poppins text-2xl sm:text-3xl lg:text-[34px] font-extrabold tracking-tight text-white leading-tight">
                  Welcome, {currentUser?.name?.split(' ')[0] ?? 'Candidate'}
                </h1>
                <p className="font-poppins text-slate-300 text-xs sm:text-sm mt-1.5 leading-relaxed max-w-xl">
                  Find your assigned assessment rounds, launch tests with active proctoring, and review results.
                </p>
              </div>

              {liveContest && (
                <div className="bg-slate-800/85 backdrop-blur-md border border-slate-700 p-4 rounded-lg shadow-[0_4px_12px_-2px_rgba(0,0,0,0.3)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shrink-0 lg:max-w-sm lg:mr-[270px] xl:mr-[310px]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>ASSESSMENT ACTIVE</span>
                    </div>
                    <h4 className="text-sm font-bold text-white mt-1 truncate">{liveContest.title}</h4>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      {liveContest.attempt?.status === ATTEMPT_STATUS.IN_PROGRESS && typeof liveContest.attempt?.remainingSeconds === 'number'
                        ? `${liveContest.durationMinutes} Minutes • ${Math.max(1, Math.ceil(liveContest.attempt.remainingSeconds / 60))}m remaining`
                        : `${liveContest.durationMinutes} Minutes`}
                    </p>
                  </div>
                  <button
                    onClick={() => handleEnterContest(liveContest)}
                    disabled={navigatingContestId === liveContest.id}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#3760F8] hover:bg-[#254EDB] text-white font-semibold text-xs rounded-lg shadow-[0_2px_8px_-1px_rgba(55,96,248,0.5)] transition-all active:scale-95 shrink-0 disabled:opacity-70 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {navigatingContestId === liveContest.id ? (
                      <>
                        <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Entering...</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-white" />
                        <span>
                          {liveContest.attempt?.status === ATTEMPT_STATUS.IN_PROGRESS
                            ? 'Resume Assessment'
                            : 'Enter Assessment'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right-side Hero Illustration (stored on Cloudflare R2) */}
          <div className="hidden lg:block absolute right-6 xl:right-10 -top-4 sm:-top-5 bottom-0 pointer-events-none z-20 overflow-hidden rounded-br-[10px]">
            <img
              src={`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1'}/media/assets/welcome-illustration.png`}
              alt="Candidate welcome illustration"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-full w-auto object-contain object-bottom drop-shadow-[0_8px_18px_rgba(2,6,23,0.45)] select-none"
            />
          </div>
        </div>

        {/* Aligned 2-Column Split: Available Assessments (Left) & Candidate Profile (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Main Column (8 cols): Available Assessments */}
          <div className="lg:col-span-8 flex">
            <div className="w-full bg-white border border-slate-200/90 rounded-[10px] p-5 sm:p-6 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col justify-between space-y-4">
              <div className="space-y-4">
              {/* Top Row: Title + Search & Join */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="font-poppins text-lg sm:text-[20px] font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
                    <span>Available Assessments</span>
                    <span className="font-poppins text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[#EEF2FF] text-[#3760F8] border border-[#C7D2FE]/80 shadow-2xs">
                      {filteredContests.length}
                    </span>
                  </h2>
                  <p className="font-poppins text-xs sm:text-[13px] text-slate-500 mt-1">
                    Your assigned assessments and competitive coding challenges
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
                  <div className="relative w-full sm:w-52">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      aria-label="Search assessments"
                      placeholder="Search assessments..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 bg-slate-50/90 border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] font-poppins text-xs sm:text-[13px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3760F8]/20 focus:border-[#3760F8] focus:bg-white transition-all"
                    />
                  </div>

                  <form onSubmit={handleJoinBatch} className="flex items-center gap-1.5 w-full sm:w-auto">
                    <input
                      type="text"
                      aria-label="Contest batch code"
                      placeholder="Enter Batch Code"
                      value={batchCodeInput}
                      onChange={(e) => setBatchCodeInput(e.target.value)}
                      className="flex-1 sm:w-36 px-3 py-2 bg-slate-50/90 border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] font-poppins text-xs sm:text-[13px] text-slate-900 uppercase font-medium tracking-wide placeholder:normal-case placeholder:tracking-normal placeholder:font-normal placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3760F8]/20 focus:border-[#3760F8] focus:bg-white transition-all"
                    />
                    <button
                      type="submit"
                      disabled={isJoining || !batchCodeInput.trim()}
                      className="px-4 py-2 rounded-lg bg-[#3760F8] hover:bg-[#254EDB] text-white font-poppins text-xs font-semibold shadow-[0_2px_6px_-1px_rgba(55,96,248,0.4)] disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap active:scale-95"
                    >
                      {isJoining ? '...' : 'Join'}
                    </button>
                  </form>
                </div>
              </div>

              {batchMsg && (
                <div
                  className={`p-3 rounded-lg text-xs font-medium flex items-center gap-2 shadow-2xs ${
                    batchMsg.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  <span>{batchMsg.text}</span>
                </div>
              )}

              {/* Segmented Filter Tabs + Divider */}
              <div className="border-b border-slate-200 pb-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/90 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)] max-w-full overflow-x-auto scrollbar-none [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <button
                    onClick={() => setActiveTab('all')}
                    className={`px-3.5 py-1.5 rounded-md font-poppins text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      activeTab === 'all'
                        ? 'bg-[#3760F8] text-white shadow-[0_2px_6px_-1px_rgba(55,96,248,0.45)]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
                  >
                    All ({contests.length})
                  </button>
                  <button
                    onClick={() => setActiveTab('live')}
                    className={`px-3.5 py-1.5 rounded-md font-poppins text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      activeTab === 'live'
                        ? 'bg-[#3760F8] text-white shadow-[0_2px_6px_-1px_rgba(55,96,248,0.45)]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
                  >
                    Live Now
                  </button>
                  <button
                    onClick={() => setActiveTab('upcoming')}
                    className={`px-3.5 py-1.5 rounded-md font-poppins text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      activeTab === 'upcoming'
                        ? 'bg-[#3760F8] text-white shadow-[0_2px_6px_-1px_rgba(55,96,248,0.45)]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
                  >
                    Upcoming
                  </button>
                  <button
                    onClick={() => setActiveTab('completed')}
                    className={`px-3.5 py-1.5 rounded-md font-poppins text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      activeTab === 'completed'
                        ? 'bg-[#3760F8] text-white shadow-[0_2px_6px_-1px_rgba(55,96,248,0.45)]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
                  >
                    Completed{stats.submittedCount > 0 ? ` (${stats.submittedCount})` : ''}
                  </button>
                </div>
              </div>

              {isLoading ? (
                <div className="flex items-center justify-center py-20">
                  <div className="w-8 h-8 border-3 border-[#3760F8] border-t-transparent rounded-full animate-spin" />
                </div>
              ) : filteredContests.length === 0 ? (
                <div className="rounded-lg bg-slate-50/90 border border-slate-200/90 shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] text-center py-14 px-6">
                  <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 shadow-xs flex items-center justify-center mx-auto mb-3 text-[#3760F8]">
                    <ClipboardList className="w-5 h-5" />
                  </div>
                  <h3 className="font-poppins text-sm font-bold text-slate-900">No assessments match this filter</h3>
                  <p className="font-poppins text-xs text-slate-500 mt-1">
                    Try switching tabs or joining a new round with a batch code.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[172px] sm:max-h-[184px] overflow-y-auto pr-1.5 py-0.5 [scrollbar-width:thin] [scrollbar-color:#CBD5E1_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 hover:[&::-webkit-scrollbar-thumb]:bg-slate-400">
                  {filteredContests.map((contest: any) => {
                    const isOff = Boolean(contest.isTurnedOff);
                    const computed = isOff ? 'ended' : (contest.computedStatus ?? contest.status);
                    const isSubmitted = contest.attempt?.status === ATTEMPT_STATUS.SUBMITTED;
                    const isLive = !isOff && computed === CONTEST_STATUS.LIVE;
                    const isInProgress = !isOff && isLive && contest.attempt?.status === ATTEMPT_STATUS.IN_PROGRESS;

                    return (
                      <div
                        key={contest.id}
                        onClick={() => handleEnterContest(contest)}
                        className="p-4 sm:px-5 sm:py-3.5 rounded-lg border border-slate-200/90 bg-slate-50/80 hover:bg-white hover:border-[#3760F8]/35 shadow-[0_2px_6px_-1px_rgba(15,23,42,0.06)] hover:shadow-[0_6px_16px_-4px_rgba(55,96,248,0.16)] transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 cursor-pointer group"
                      >
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {isSubmitted ? (
                              <AttemptBadge status={contest.attempt?.status} />
                            ) : (
                              <>
                                <StatusBadge status={isOff ? 'ended' : computed} />
                                <AttemptBadge status={isOff ? undefined : contest.attempt?.status} />
                              </>
                            )}
                            {contest.proctorConfig?.enabled && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-poppins text-[11px] font-semibold tracking-wide bg-white text-slate-600 border border-slate-200/90 shadow-2xs">
                                <ShieldCheck className="w-3 h-3 text-[#3760F8]" /> Proctored
                              </span>
                            )}
                          </div>
                          <h3 className="font-poppins font-bold text-slate-900 group-hover:text-[#3760F8] transition-colors text-base sm:text-[17px] tracking-tight line-clamp-1">
                            {contest.title}
                          </h3>
                          <p className="font-poppins text-xs sm:text-[13px] text-slate-500 line-clamp-2 leading-relaxed">
                            {contest.description || 'Structured programming and theoretical assessment challenge.'}
                          </p>
                          <div className="flex items-center flex-wrap gap-3 sm:gap-4 font-poppins text-xs font-medium pt-0.5">
                            <span className="inline-flex items-center gap-1.5 text-slate-600">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              {contest.durationMinutes} mins
                            </span>
                            {isSubmitted && (
                              <>
                                {contest.showTotalPointsEarned !== false && contest.resultVisibility !== 'hidden' && contest.attempt?.finalScore != null ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#EEF2FF] text-[#3760F8] border border-[#C7D2FE]/70 font-semibold shadow-2xs">
                                    <Trophy className="w-3.5 h-3.5" />
                                    Score: {contest.attempt.finalScore} pts
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold shadow-2xs">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Evaluation Recorded
                                  </span>
                                )}
                                {(contest.attempt?.formattedTimeTaken || contest.attempt?.completionTimeSeconds) && (
                                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                                    <span>
                                      Time:{' '}
                                      <strong className="font-semibold text-slate-800">
                                        {contest.attempt.formattedTimeTaken ||
                                          `${Math.floor((contest.attempt.completionTimeSeconds || 0) / 60)}m ${(contest.attempt.completionTimeSeconds || 0) % 60}s`}
                                      </strong>
                                    </span>
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        <div className="w-full sm:w-auto self-stretch sm:self-center shrink-0 pt-2 sm:pt-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleEnterContest(contest);
                            }}
                            disabled={isOff || (!isLive && !isSubmitted) || navigatingContestId === contest.id}
                            className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg font-poppins text-xs font-semibold transition-all cursor-pointer disabled:cursor-not-allowed ${
                              isSubmitted
                                ? 'bg-white text-[#3760F8] border border-slate-200 shadow-[0_2px_6px_-1px_rgba(15,23,42,0.08)] hover:bg-[#EEF2FF] hover:border-[#C7D2FE]'
                                : isLive || isInProgress
                                ? 'bg-[#3760F8] text-white shadow-[0_2px_8px_-1px_rgba(55,96,248,0.45)] hover:bg-[#254EDB]'
                                : 'bg-white text-slate-400 border border-slate-200 shadow-2xs cursor-not-allowed'
                            }`}
                          >
                            {navigatingContestId === contest.id ? (
                              <>
                                <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                <span>Loading...</span>
                              </>
                            ) : (
                              <>
                                <span>
                                  {isSubmitted
                                    ? (contest.showTotalPointsEarned !== false && contest.resultVisibility !== 'hidden' ? 'View Results' : 'View Summary')
                                    : isOff
                                    ? 'Contest Closed'
                                    : isLive || isInProgress
                                    ? 'Start Test'
                                    : 'Upcoming'}
                                </span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              </div>
            </div>
          </div>

          {/* Beside That: Candidate Profile Card (4 cols) */}
          <div className="lg:col-span-4 flex">
            <div className="w-full bg-white border border-slate-200/90 rounded-[10px] p-5 sm:p-6 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute top-0 left-0 right-0 h-1 bg-[#3760F8]" />

              <div>
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    <User className="w-4 h-4 text-[#3760F8]" />
                    <span>Candidate Profile</span>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 shadow-2xs">
                    Active
                  </span>
                </div>

                <div className="pt-6 pb-4 flex flex-col items-center text-center">
                  <div className="w-16 h-16 rounded-full bg-slate-900 flex items-center justify-center text-white text-lg font-bold shadow-md ring-4 ring-slate-100 mb-3 shrink-0">
                    {initials}
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight break-words max-w-full px-2">{currentUser?.name}</h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5 break-all max-w-full px-2" title={currentUser?.email}>{currentUser?.email}</p>
                </div>
              </div>

              <div className="mt-6 pt-5 border-t border-slate-100 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Verification:</span>
                  <span className="font-semibold text-emerald-700 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Identity Verified
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Completed Assessments:</span>
                  <span className="font-bold text-slate-900">
                    {stats.submittedCount} / {contests.length}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
