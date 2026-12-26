'use client';

import { useEffect, useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { contestApi, authApi, resolveMediaUrl } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/authStore';
import { ProfilePhotoCaptureModal, SystemProctorCheckModal } from '@/components/proctoring/CandidateCameraModals';
import { CONTEST_STATUS, ATTEMPT_STATUS } from '@codeathon/shared';
import { DashboardSkeleton } from '@/components/ui/Skeleton';
import { useNavigation } from '@/components/ui/NavigationLoader';
import {
  Home,
  ClipboardList,
  Award,
  ShieldCheck,
  LogOut,
  Play,
  TrendingUp,
  CheckCircle2,
  Clock,
  ChevronRight,
  Search,
  Menu,
  X,
  AlertCircle,
  Camera,
  Mic,
  ArrowUpRight,
  KeyRound,
} from 'lucide-react';

type SidebarNavKey = 'dashboard' | 'assessments' | 'proctoring';

function canShowContestScore(contest: any): boolean {
  return Boolean(
    contest &&
      contest.showTotalPointsEarned !== false &&
      contest.resultVisibility !== 'hidden'
  );
}

function RowStatusBadges({
  isOff,
  computed,
  attemptStatus,
  proctorEnabled,
}: {
  isOff: boolean;
  computed: string;
  attemptStatus?: string;
  proctorEnabled?: boolean;
}) {
  const isSubmitted = attemptStatus === ATTEMPT_STATUS.SUBMITTED;
  const isInProgress = !isOff && attemptStatus === ATTEMPT_STATUS.IN_PROGRESS;
  const isLive = !isOff && computed === CONTEST_STATUS.LIVE;
  const isUpcoming = !isOff && computed === CONTEST_STATUS.SCHEDULED;

  let badge = {
    label: 'Ended',
    cls: 'bg-[#F1F2FA] text-[#444655] border border-[#E0E1F5]',
    dot: 'bg-[#747687]',
  };

  if (isSubmitted) {
    badge = {
      label: 'Submitted',
      cls: 'bg-[#ECFDF3] text-[#005924] border border-[#006E2D]/20',
      dot: 'bg-[#006E2D]',
    };
  } else if (isInProgress) {
    badge = {
      label: 'In Progress',
      cls: 'bg-[#FFEDE3] text-[#4D2600] border border-[#904D00]/20',
      dot: 'bg-[#904D00]',
    };
  } else if (isLive) {
    badge = {
      label: 'Live Now',
      cls: 'bg-[#F4FFD6] text-[#283500] border border-[#BFE842]',
      dot: 'bg-[#86B800]',
    };
  } else if (isUpcoming) {
    badge = {
      label: 'Upcoming',
      cls: 'bg-[#F0EFFF] text-[#00228A] border border-[#385DF5]/20',
      dot: 'bg-[#385DF5]',
    };
  }

  return (
    <div className="flex flex-col gap-1.5 shrink-0 w-24">
      <span
        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-full font-poppins text-[11px] font-semibold leading-[15px] tracking-[0.2px] whitespace-nowrap ${badge.cls}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${badge.dot}`} aria-hidden="true" />
        <span>{badge.label}</span>
      </span>
      {proctorEnabled && (
        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full bg-[#F7F8FC] border border-[#E0E1F5] font-poppins text-[11px] font-medium leading-[15px] text-[#444655] whitespace-nowrap">
          Proctoring
        </span>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, accessToken, clearAuth, isAuthenticated, initAuth } = useAuthStore();
  const { startNavigation } = useNavigation();

  const [activeNav, setActiveNav] = useState<SidebarNavKey>('dashboard');
  const [activeTab, setActiveTab] = useState<'all' | 'live' | 'upcoming' | 'completed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [savedAvatar, setSavedAvatar] = useState<'male' | 'female' | 'photo'>('male');
  const [draftAvatar, setDraftAvatar] = useState<'male' | 'female' | 'photo'>('male');
  const [avatarSavedFlash, setAvatarSavedFlash] = useState(false);
  const [localProfilePhotoUrl, setLocalProfilePhotoUrl] = useState<string | null>(null);
  const [showPhotoCaptureModal, setShowPhotoCaptureModal] = useState(false);
  const [showProctorCheckModal, setShowProctorCheckModal] = useState(false);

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

  const runQuickProctorCheck = () => {
    setShowProctorCheckModal(true);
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

  const stats = useMemo(() => {
    const total = contests.length;
    const live = contests.filter((c: any) => {
      const isOff = Boolean(c.isTurnedOff);
      const st = c.computedStatus ?? c.status;
      return !isOff && st === CONTEST_STATUS.LIVE;
    }).length;

    const submittedList = contests.filter(
      (c: any) => c.attempt?.status === ATTEMPT_STATUS.SUBMITTED
    );
    const submittedCount = submittedList.length;

    const visibleScores = submittedList
      .filter((c: any) => canShowContestScore(c) && typeof c.attempt?.finalScore === 'number')
      .map((c: any) => Number(c.attempt.finalScore));

    const totalPoints = visibleScores.reduce((acc: number, s: number) => acc + s, 0);
    const completionPct = total > 0 ? Math.round((submittedCount / total) * 100) : 0;
    const remainingCount = Math.max(0, total - submittedCount);

    return {
      total,
      liveCount: live,
      submittedCount,
      hasVisibleScore: visibleScores.length > 0,
      totalPoints,
      completionPct,
      remainingCount,
    };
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
        const q = searchQuery.toLowerCase();
        const matchesTitle = (contest.title ?? '').toLowerCase().includes(q);
        const matchesDesc = (contest.description ?? '').toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc) return false;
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

  const featuredContest = useMemo(() => {
    if (liveContest) return liveContest;
    const upcoming = contests.find((c: any) => {
      const isOff = Boolean(c.isTurnedOff);
      const st = c.computedStatus ?? c.status;
      return !isOff && st === CONTEST_STATUS.SCHEDULED && c.attempt?.status !== ATTEMPT_STATUS.SUBMITTED;
    });
    return upcoming || contests[0] || null;
  }, [liveContest, contests]);

  const featuredIsLive = Boolean(
    featuredContest &&
      !featuredContest.isTurnedOff &&
      (featuredContest.computedStatus ?? featuredContest.status) === CONTEST_STATUS.LIVE &&
      featuredContest.attempt?.status !== ATTEMPT_STATUS.SUBMITTED
  );
  const featuredIsSubmitted = Boolean(
    featuredContest && featuredContest.attempt?.status === ATTEMPT_STATUS.SUBMITTED
  );

  const initials = useMemo(() => {
    const name = currentUser?.name || 'Candidate';
    return name
      .split(' ')
      .filter(Boolean)
      .map((p: string) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }, [currentUser?.name]);

  const firstName = useMemo(() => {
    return currentUser?.name?.split(' ').filter(Boolean)[0] || 'Candidate';
  }, [currentUser?.name]);

  const rawProfilePhotoPath =
    localProfilePhotoUrl || (currentUser as any)?.profilePhotoUrl || null;
  const resolvedProfilePhotoUrl = rawProfilePhotoPath
    ? resolveMediaUrl(rawProfilePhotoPath)
    : null;
  const hasProfilePhoto = Boolean(resolvedProfilePhotoUrl);

  const avatarStorageKey = useMemo(() => {
    const uid = currentUser?.id || currentUser?._id || currentUser?.email || 'default';
    return `hackpro_candidate_avatar_${uid}`;
  }, [currentUser?.id, currentUser?._id, currentUser?.email]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const serverChoice = (currentUser as any)?.avatarChoice;
    const stored = window.localStorage.getItem(avatarStorageKey);
    if (serverChoice === 'photo' && resolvedProfilePhotoUrl) {
      setSavedAvatar('photo');
      setDraftAvatar('photo');
    } else if (serverChoice === 'female' || serverChoice === 'male') {
      setSavedAvatar(serverChoice);
      setDraftAvatar(serverChoice);
    } else if (stored === 'photo' && resolvedProfilePhotoUrl) {
      setSavedAvatar('photo');
      setDraftAvatar('photo');
    } else if (stored === 'female' || stored === 'male') {
      setSavedAvatar(stored);
      setDraftAvatar(stored);
    } else if (resolvedProfilePhotoUrl) {
      setSavedAvatar('photo');
      setDraftAvatar('photo');
    } else {
      setSavedAvatar('male');
      setDraftAvatar('male');
    }
  }, [avatarStorageKey, (currentUser as any)?.avatarChoice, resolvedProfilePhotoUrl]);

  const handleSaveAvatar = async () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(avatarStorageKey, draftAvatar);
    }
    setSavedAvatar(draftAvatar);
    try {
      await authApi.updateAvatarPreference(draftAvatar);
      qc.setQueryData(['student-profile-me'], (old: any) =>
        old ? { ...old, avatarChoice: draftAvatar } : old
      );
      if (user && accessToken) {
        useAuthStore.getState().setAuth({ ...(user as any), avatarChoice: draftAvatar }, accessToken);
      }
    } catch {}
    setAvatarSavedFlash(true);
    setTimeout(() => setAvatarSavedFlash(false), 2000);
  };

  const handleProfilePhotoSaved = ({
    profilePhotoUrl,
    avatarChoice,
  }: {
    profilePhotoUrl: string;
    avatarChoice: 'photo';
  }) => {
    setLocalProfilePhotoUrl(profilePhotoUrl);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(avatarStorageKey, avatarChoice);
    }
    setSavedAvatar(avatarChoice);
    setDraftAvatar(avatarChoice);
    qc.setQueryData(['student-profile-me'], (old: any) =>
      old ? { ...old, profilePhotoUrl, avatarChoice } : old
    );
    if (user && accessToken) {
      useAuthStore
        .getState()
        .setAuth({ ...(user as any), profilePhotoUrl, avatarChoice }, accessToken);
    }
    setAvatarSavedFlash(true);
    setTimeout(() => setAvatarSavedFlash(false), 2200);
  };

  const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';
  const savedAvatarUrl =
    savedAvatar === 'photo' && resolvedProfilePhotoUrl
      ? resolvedProfilePhotoUrl
      : `${apiBaseUrl}/media/assets/avatar-${savedAvatar === 'female' ? 'female' : 'male'}.png`;
  const draftAvatarUrl =
    draftAvatar === 'photo' && resolvedProfilePhotoUrl
      ? resolvedProfilePhotoUrl
      : `${apiBaseUrl}/media/assets/avatar-${draftAvatar === 'female' ? 'female' : 'male'}.png`;

  const scrollToAssessments = () => {
    if (typeof document !== 'undefined') {
      document.getElementById('available-assessments')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (isLoading && contests.length === 0) {
    return <DashboardSkeleton />;
  }

  const ringCircumference = 289;
  const ringOffset =
    contests.length > 0
      ? Math.round(ringCircumference * (1 - stats.submittedCount / contests.length))
      : ringCircumference;

  const hasAnyProctoredContest = contests.some((c: any) => Boolean(c.proctorConfig?.enabled));

  const sidebarContent = (
    <>
      <div className="flex flex-col gap-6">
        {/* Brand */}
        <div className="flex items-center justify-between gap-2 px-2 pt-1">
          <div className="flex items-center gap-2 min-w-0">
            <img src="/logo.png" alt="HACKPRO" className="h-9 w-auto object-contain shrink-0" />
            <div className="h-5 w-px bg-[#E0E1F5] shrink-0" />
            <span className="font-poppins text-[10.5px] font-medium text-[#747687] leading-tight whitespace-nowrap">
              Assessment Portal
            </span>
          </div>
          {mobileMenuOpen && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 rounded-full text-[#444655] hover:bg-[#F7F8FC]"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation Section matching reference Image 2 */}
        <div className="space-y-2">
          <span className="block px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9A9DB0]">
            Menu
          </span>
          <nav className="flex flex-col gap-1.5" aria-label="Candidate navigation">
            <button
              type="button"
              onClick={() => {
                setActiveNav('dashboard');
                setActiveTab('all');
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full transition-all cursor-pointer ${
                activeNav === 'dashboard'
                  ? 'bg-gradient-to-r from-[#385DF5] to-[#5274FF] text-white shadow-[0_6px_16px_-4px_rgba(56,93,245,0.5)]'
                  : 'text-[#8C90A4] hover:bg-[#F7F8FC] hover:text-[#1A1B24]'
              }`}
            >
              <Home className="w-[18px] h-[18px] shrink-0" />
              <span className="text-[13px] font-semibold">Dashboard</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveNav('assessments');
                setActiveTab('all');
                setMobileMenuOpen(false);
                scrollToAssessments();
              }}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full transition-all cursor-pointer ${
                activeNav === 'assessments'
                  ? 'bg-gradient-to-r from-[#385DF5] to-[#5274FF] text-white shadow-[0_6px_16px_-4px_rgba(56,93,245,0.5)]'
                  : 'text-[#8C90A4] hover:bg-[#F7F8FC] hover:text-[#1A1B24]'
              }`}
            >
              <ClipboardList className="w-[18px] h-[18px] shrink-0" />
              <span className="text-[13px] font-semibold">Assessments</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveNav('proctoring');
                setMobileMenuOpen(false);
                void runQuickProctorCheck();
              }}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full transition-all cursor-pointer ${
                activeNav === 'proctoring'
                  ? 'bg-gradient-to-r from-[#385DF5] to-[#5274FF] text-white shadow-[0_6px_16px_-4px_rgba(56,93,245,0.5)]'
                  : 'text-[#8C90A4] hover:bg-[#F7F8FC] hover:text-[#1A1B24]'
              }`}
            >
              <ShieldCheck className="w-[18px] h-[18px] shrink-0" />
              <span className="text-[13px] font-semibold">Proctoring Check</span>
            </button>
          </nav>
        </div>
      </div>

      {/* Bottom Pastel Readiness Card (matching Image 2 bottom card + theme) + Sign Out */}
      <div className="flex flex-col gap-3 pt-4">
        <div className="rounded-[10px] bg-gradient-to-br from-[#F2FCD8] via-[#E5FAEB] to-[#D8F2FE] p-4 border border-[#D0FF4A]/45 shadow-[0_4px_14px_-4px_rgba(16,185,129,0.12)] space-y-3">
          <div className="space-y-1">
            <h3 className="text-[13px] font-bold text-[#1A1B24] leading-snug">
              Exam Environment Ready
            </h3>
            <p className="text-[11px] font-normal text-[#444655] leading-relaxed">
              Test webcam, mic &amp; browser rules before starting your assessment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runQuickProctorCheck()}
            className="w-full bg-white hover:bg-white/90 text-[#1A1B24] rounded-full px-3.5 py-2 shadow-sm hover:shadow transition-all flex items-center justify-between text-[12px] font-semibold cursor-pointer active:scale-[0.98]"
          >
            <span>Check Readiness</span>
            <span className="w-6 h-6 rounded-full border border-[#E0E1F5] bg-[#F7F8FC] flex items-center justify-center text-[#385DF5]">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          className="flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#F7F8FC] border border-[#E0E1F5] text-[#444655] hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-all cursor-pointer disabled:opacity-60"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span className="text-[12px] font-semibold whitespace-nowrap">
            {isLoggingOut ? 'Signing out...' : 'Sign out'}
          </span>
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#1A1B24] font-poppins flex flex-col lg:flex-row">
      {/* Mobile Header Bar */}
      <div className="lg:hidden bg-white border-b border-[#E0E1F5] px-4 py-3 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 rounded-full border border-[#E0E1F5] text-[#444655] hover:text-[#1A1B24]"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <img src="/logo.png" alt="HACKPRO" className="h-8 w-auto object-contain" />
        </div>
        <div className="relative w-9 h-9">
          {savedAvatar === 'photo' && resolvedProfilePhotoUrl ? (
            <img
              src={savedAvatarUrl}
              alt="Candidate photo"
              className="w-9 h-9 rounded-full object-cover border-2 border-white shadow-2xs"
            />
          ) : (
            <>
              <div className="absolute inset-0 rounded-full bg-gradient-to-br from-[#B9F6B0] via-[#7CE7C7] to-[#65A8FA] border-2 border-white shadow-2xs" />
              <div className="absolute -top-1 inset-x-0 bottom-[2px] rounded-b-full overflow-hidden flex items-end justify-center pointer-events-none">
                <img
                  src={savedAvatarUrl}
                  alt="Candidate avatar"
                  className="w-full h-full object-contain object-bottom"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0E1226]/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-white border-r border-[#E0E1F5] min-h-screen flex flex-col justify-between p-4 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop Left Candidate Sidebar */}
      <aside className="hidden lg:flex w-60 xl:w-64 shrink-0 bg-white border-r border-[#E0E1F5] min-h-screen flex-col justify-between p-4 sticky top-0 self-start">
        {sidebarContent}
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 xl:p-7 flex flex-col gap-5">
        {/* Top Welcome Header Card with Top-Layer Batch Join */}
        <header className="rounded-[10px] bg-gradient-to-r from-white via-[#FAFBFD] to-[#EEF3FF] border border-[#E0E1F5] px-5 sm:px-6 py-4 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[23px] leading-[28px] tracking-[-0.25px] font-bold text-[#1A1B24]">
              Welcome back, {firstName}
            </h1>
            <p className="text-[12px] sm:text-[13px] leading-[19px] font-normal text-[#444655] mt-0.5 truncate">
              {currentUser?.email ? `${currentUser.email} • ` : ''}Candidate Assessment Portal
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <form onSubmit={handleJoinBatch} className="flex flex-col items-end">
              <div className="flex items-center gap-2 bg-white border border-[#E0E1F5] rounded-full p-1 pl-3 shadow-2xs">
                <KeyRound className="w-3.5 h-3.5 text-[#385DF5] shrink-0" />
                <input
                  id="batch-code"
                  type="text"
                  aria-label="Enter batch code"
                  value={batchCodeInput}
                  onChange={(e) => setBatchCodeInput(e.target.value)}
                  placeholder="Enter Batch Code"
                  className="w-32 sm:w-40 bg-transparent text-[12px] text-[#1A1B24] uppercase font-medium placeholder:normal-case placeholder:font-normal placeholder:text-[#747687] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isJoining || !batchCodeInput.trim()}
                  className="px-4 py-1.5 rounded-full bg-[#385DF5] text-white hover:bg-[#234CE6] text-[12px] font-semibold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 shadow-[0_2px_8px_-1px_rgba(56,93,245,0.4)]"
                >
                  {isJoining ? '...' : 'Join'}
                </button>
              </div>
              {batchMsg && (
                <p
                  className={`text-[11px] font-medium mt-1 px-2 ${
                    batchMsg.type === 'success' ? 'text-[#006E2D]' : 'text-[#BA1A1A]'
                  }`}
                >
                  {batchMsg.text}
                </p>
              )}
            </form>

            <div className="relative w-11 h-11 mt-1" title={currentUser?.name || 'Candidate'}>
              {savedAvatar === 'photo' && resolvedProfilePhotoUrl ? (
                <img
                  src={savedAvatarUrl}
                  alt={currentUser?.name || 'Candidate photo'}
                  className="w-11 h-11 rounded-full object-cover border-2 border-white shadow-[0_3px_10px_-2px_rgba(56,93,245,0.28)]"
                />
              ) : (
                <>
                  <div className="absolute inset-0 rounded-full bg-gradient-to-br from-[#B9F6B0] via-[#7CE7C7] to-[#65A8FA] border-2 border-white shadow-2xs" />
                  <div className="absolute -top-2 inset-x-0 bottom-[2px] rounded-b-full overflow-hidden flex items-end justify-center pointer-events-none">
                    <img
                      src={savedAvatarUrl}
                      alt={currentUser?.name || 'Candidate avatar'}
                      className="w-[104%] h-[104%] max-w-none object-contain object-bottom translate-y-0.5 select-none"
                    />
                  </div>
                </>
              )}
              <span
                className="absolute bottom-0 right-0 z-10 w-2.5 h-2.5 rounded-full bg-[#006E2D] border-2 border-white"
                aria-hidden="true"
              />
            </div>
          </div>
        </header>

        {/* Top Layer Bento Row: Featured Hero (5) + Progress & Stats (3) + Candidate Profile (4) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch" aria-label="Assessment overview">
          {/* Featured Active Assessment Hero Card */}
          <div className="lg:col-span-5 rounded-[10px] bg-gradient-to-br from-[#385DF5] via-[#2B52EB] to-[#1E40C8] text-white p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[0_10px_24px_-6px_rgba(35,76,230,0.38)]">
            <div className="flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0E1226]/25 border border-white/20">
                      <span
                        className={`w-2 h-2 rounded-full ${featuredIsLive ? 'bg-[#D0FF4A] animate-pulse' : 'bg-[#D0FF4A]'}`}
                        aria-hidden="true"
                      />
                      <span className="font-poppins text-[10px] font-semibold tracking-[0.5px] text-white uppercase">
                        {featuredIsLive
                          ? 'ASSESSMENT ACTIVE'
                          : featuredIsSubmitted
                          ? 'LATEST SUBMISSION'
                          : featuredContest
                          ? 'ASSIGNED ASSESSMENT'
                          : 'ASSESSMENT PORTAL'}
                      </span>
                    </span>
                    {featuredContest && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/15 text-[11px] font-medium text-white/95">
                        <Clock className="w-3 h-3" />
                        {featuredContest.durationMinutes} mins
                      </span>
                    )}
                  </div>

                  {/* Nested Translucent Shade Card inside Hero */}
                  <div className="rounded-lg bg-white/10 backdrop-blur-xs border border-white/15 p-3.5 space-y-1">
                    <h2 className="text-[22px] sm:text-[24px] leading-[30px] tracking-[-0.25px] font-bold text-white truncate">
                      {featuredContest ? featuredContest.title : `Ready, ${firstName}`}
                    </h2>
                    <p className="text-[13px] leading-[19px] font-normal text-white/90 line-clamp-2">
                      {featuredContest
                        ? featuredContest.description || 'Structured programming and theoretical assessment round.'
                        : 'Enter an invitation batch code on the right or wait for an administrator to assign your round.'}
                    </p>
                  </div>
                </div>

                <div className="relative z-10 flex items-center gap-2.5 flex-wrap">
                  {featuredContest ? (
                    <button
                      type="button"
                      onClick={() => handleEnterContest(featuredContest)}
                      disabled={Boolean(featuredContest.isTurnedOff) || navigatingContestId === featuredContest.id}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#D0FF4A] text-[#161F00] hover:brightness-95 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shadow-[0_6px_16px_-4px_rgba(208,255,74,0.55)]"
                    >
                      <span className="text-[13px] font-semibold">
                        {navigatingContestId === featuredContest.id
                          ? 'Loading...'
                          : featuredIsSubmitted
                          ? canShowContestScore(featuredContest)
                            ? 'View Results'
                            : 'View Summary'
                          : featuredContest.attempt?.status === ATTEMPT_STATUS.IN_PROGRESS
                          ? 'Resume Assessment'
                          : 'Enter Assessment'}
                      </span>
                      <Play className="w-3.5 h-3.5 fill-[#161F00]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void runQuickProctorCheck()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#D0FF4A] text-[#161F00] hover:brightness-95 transition-all cursor-pointer shadow-sm"
                    >
                      <span className="text-[13px] font-semibold">Run System Check</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Assessment Progress Card with 3 Overview Stat Tiles */}
              <div className="lg:col-span-3 bg-white rounded-[10px] border border-[#E0E1F5] p-5 flex flex-col justify-between gap-3 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)]">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-full bg-[#F0EFFF] text-[#385DF5] flex items-center justify-center shrink-0">
                    <TrendingUp className="w-3.5 h-3.5" />
                  </span>
                  <h2 className="text-[15px] font-semibold text-[#1A1B24]">Assessment Progress</h2>
                </div>

                {/* Inner Shaded Ring Box */}
                <div className="flex-1 rounded-lg bg-[#F7F8FC] border border-[#E0E1F5]/80 py-3 px-2 flex flex-col items-center justify-center">
                  <div className="relative w-24 h-24 flex items-center justify-center">
                    <svg className="w-24 h-24 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
                      <circle
                        cx="56"
                        cy="56"
                        r="46"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="9"
                        className="text-[#E2E1EE]"
                      />
                      <circle
                        cx="56"
                        cy="56"
                        r="46"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="9"
                        strokeDasharray="289"
                        strokeDashoffset={ringOffset}
                        strokeLinecap="round"
                        className="text-[#385DF5] transition-all duration-500"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                      <span className="text-[19px] leading-[22px] font-bold text-[#1A1B24]">
                        {stats.submittedCount}/{contests.length}
                      </span>
                      <span className="text-[9.5px] leading-[12px] font-medium text-[#444655] mt-0.5">
                        Completed
                      </span>
                    </div>
                  </div>
                </div>

                {/* 3 Compact Assessment Metric Tiles (Moved to Top Layer) */}
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="rounded-lg bg-gradient-to-b from-[#4266F6] to-[#234CE6] text-white py-2.5 px-1 text-center shadow-[0_4px_10px_-2px_rgba(56,93,245,0.4)]">
                    <span className="block text-[15px] leading-[18px] font-bold">{contests.length}</span>
                    <span className="block text-[8px] font-semibold uppercase tracking-[0.04em] text-white/90 mt-0.5">
                      Assessments
                    </span>
                  </div>
                  <div className="rounded-lg bg-gradient-to-b from-[#4266F6] to-[#234CE6] text-white py-2.5 px-1 text-center shadow-[0_4px_10px_-2px_rgba(56,93,245,0.4)]">
                    <span className="block text-[15px] leading-[18px] font-bold">{stats.liveCount}</span>
                    <span className="block text-[8px] font-semibold uppercase tracking-[0.04em] text-white/90 mt-0.5">
                      Live Now
                    </span>
                  </div>
                  <div className="rounded-lg bg-gradient-to-b from-[#4266F6] to-[#234CE6] text-white py-2.5 px-1 text-center shadow-[0_4px_10px_-2px_rgba(56,93,245,0.4)]">
                    <span className="block text-[15px] leading-[18px] font-bold">{stats.submittedCount}</span>
                    <span className="block text-[8px] font-semibold uppercase tracking-[0.04em] text-white/90 mt-0.5">
                      Completed
                    </span>
                  </div>
                </div>
              </div>

              {/* Candidate Profile Card in Top Layer (Compact, Clean) */}
              <div className="lg:col-span-4 rounded-[10px] bg-gradient-to-b from-[#F3FCE1] via-[#F5FAFC] to-[#ECF4FE] border border-[#E0E1F5] p-5 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col justify-between items-center text-center gap-3">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#747687]">
                    Candidate Profile
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/90 border border-[#006E2D]/15 text-[11px] font-semibold text-[#006E2D] shadow-2xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#006E2D]" />
                    Verified
                  </span>
                </div>

                {/* Profile Avatar (Captured Real Face or Pop-Out 3D Avatar) */}
                <div className="relative w-20 h-20 mt-2">
                  {draftAvatar === 'photo' && resolvedProfilePhotoUrl ? (
                    <img
                      src={draftAvatarUrl}
                      alt={currentUser?.name || 'Candidate profile photo'}
                      className="w-20 h-20 rounded-full object-cover border-[3px] border-white shadow-[0_6px_16px_-4px_rgba(56,93,245,0.28)]"
                    />
                  ) : (
                    <>
                      <div className="absolute inset-0 rounded-full bg-gradient-to-br from-[#B9F6B0] via-[#7CE7C7] to-[#65A8FA] border-[3px] border-white shadow-[0_6px_16px_-4px_rgba(56,93,245,0.28)]" />
                      <div className="absolute -top-4 inset-x-0 bottom-[3px] rounded-b-full overflow-hidden flex items-end justify-center pointer-events-none">
                        <img
                          src={draftAvatarUrl}
                          alt={draftAvatar === 'female' ? 'Female candidate avatar' : 'Male candidate avatar'}
                          className="w-[104%] h-[104%] max-w-none object-contain object-bottom translate-y-0.5 select-none"
                        />
                      </div>
                    </>
                  )}
                  <span className="absolute -bottom-1 right-0 z-10 px-2 py-0.5 rounded-full bg-[#385DF5] text-white text-[9px] font-bold tracking-wide shadow-sm border-2 border-white">
                    ACTIVE
                  </span>
                </div>

                {/* Switch My Photo / Male / Female + Save Control */}
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white/90 border border-[#E0E1F5] shadow-2xs">
                  {hasProfilePhoto && (
                    <button
                      type="button"
                      onClick={() => setDraftAvatar('photo')}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                        draftAvatar === 'photo'
                          ? 'bg-[#385DF5] text-white shadow-xs'
                          : 'text-[#444655] hover:text-[#1A1B24]'
                      }`}
                    >
                      My Photo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDraftAvatar('male')}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                      draftAvatar === 'male'
                        ? 'bg-[#385DF5] text-white shadow-xs'
                        : 'text-[#444655] hover:text-[#1A1B24]'
                    }`}
                  >
                    Male
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftAvatar('female')}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                      draftAvatar === 'female'
                        ? 'bg-[#385DF5] text-white shadow-xs'
                        : 'text-[#444655] hover:text-[#1A1B24]'
                    }`}
                  >
                    Female
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveAvatar()}
                    disabled={draftAvatar === savedAvatar && !avatarSavedFlash}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-all ${
                      avatarSavedFlash
                        ? 'bg-[#006E2D] text-white cursor-default'
                        : draftAvatar !== savedAvatar
                        ? 'bg-[#D0FF4A] text-[#161F00] shadow-xs hover:brightness-95 cursor-pointer'
                        : 'bg-[#F7F8FC] text-[#9A9DB0] cursor-default'
                    }`}
                  >
                    {avatarSavedFlash ? 'Saved ✓' : 'Save'}
                  </button>
                </div>

                <div className="w-full space-y-0.5">
                  <h2 className="text-[17px] font-bold text-[#1A1B24] tracking-tight truncate px-2">
                    {currentUser?.name || 'Candidate'}
                  </h2>
                  <p
                    className="text-[11.5px] font-medium text-[#444655] truncate px-2"
                    title={currentUser?.email}
                  >
                    {currentUser?.email || 'Assessment Candidate'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowPhotoCaptureModal(true)}
                  className="w-full py-2 px-4 rounded-full bg-gradient-to-r from-[#385DF5] to-[#234CE6] hover:brightness-105 text-white text-[12px] font-semibold shadow-[0_6px_14px_-3px_rgba(56,93,245,0.45)] transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                  <span>{hasProfilePhoto ? 'Update Profile Photo' : 'Capture Profile Photo'}</span>
                </button>
              </div>
            </section>

            {/* Full-Width Available Assessments List */}
            <section
              id="available-assessments"
              className="w-full bg-white rounded-[10px] border border-[#E0E1F5] p-5 sm:p-6 flex flex-col gap-4 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)]"
              aria-label="Available assessments"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-[17px] leading-[24px] font-semibold text-[#1A1B24]">
                    Available Assessments
                  </h2>
                  <span className="min-w-[24px] h-6 px-2 rounded-full bg-[#385DF5] text-white inline-flex items-center justify-center text-[12px] font-semibold shadow-2xs">
                    {filteredContests.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 relative">
                  {/* Soft Filter Pill Tabs */}
                  <div
                    className="inline-flex items-center p-1 rounded-full bg-[#F7F8FC] border border-[#E0E1F5] max-w-full overflow-x-auto scrollbar-none [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    role="tablist"
                    aria-label="Filter assessments"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTab('all')}
                      className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        activeTab === 'all'
                          ? 'bg-[#385DF5] text-white shadow-[0_2px_8px_-1px_rgba(56,93,245,0.45)]'
                          : 'text-[#444655] hover:text-[#1A1B24]'
                      }`}
                    >
                      All ({contests.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('live')}
                      className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        activeTab === 'live'
                          ? 'bg-[#385DF5] text-white shadow-[0_2px_8px_-1px_rgba(56,93,245,0.45)]'
                          : 'text-[#444655] hover:text-[#1A1B24]'
                      }`}
                    >
                      Live Now
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('upcoming')}
                      className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        activeTab === 'upcoming'
                          ? 'bg-[#385DF5] text-white shadow-[0_2px_8px_-1px_rgba(56,93,245,0.45)]'
                          : 'text-[#444655] hover:text-[#1A1B24]'
                      }`}
                    >
                      Upcoming
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('completed')}
                      className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        activeTab === 'completed'
                          ? 'bg-[#385DF5] text-white shadow-[0_2px_8px_-1px_rgba(56,93,245,0.45)]'
                          : 'text-[#444655] hover:text-[#1A1B24]'
                      }`}
                    >
                      Completed{stats.submittedCount > 0 ? ` (${stats.submittedCount})` : ''}
                    </button>
                  </div>

                  {/* Soft Search Pill */}
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-[#747687] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="assessment-search"
                      type="text"
                      aria-label="Search assessments"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search assessments..."
                      className="pl-9 pr-3.5 py-1.5 rounded-full bg-[#F7F8FC] border border-[#E0E1F5] text-[12px] text-[#1A1B24] placeholder:text-[#747687] focus:outline-none focus:border-[#385DF5] focus:ring-2 focus:ring-[#385DF5]/15 focus:bg-white w-48 sm:w-52 transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Soft Multi-Shade Assessment Rows */}
              {filteredContests.length === 0 ? (
                <div className="rounded-lg bg-[#F7F8FC] border border-[#E0E1F5] text-center py-10 px-6">
                  <div className="w-10 h-10 rounded-full bg-white border border-[#E0E1F5] flex items-center justify-center mx-auto mb-2.5 text-[#385DF5]">
                    <ClipboardList className="w-5 h-5" />
                  </div>
                  <h3 className="text-[14px] font-semibold text-[#1A1B24]">
                    No assessments match this filter
                  </h3>
                  <p className="text-[12px] text-[#444655] mt-1">
                    Try switching tabs or joining a round with your batch code on the right.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5 max-h-[270px] overflow-y-auto pr-1 [scrollbar-width:thin] [scrollbar-color:#CBD5E1_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#E2E1EE]">
                  {filteredContests.map((contest: any) => {
                    const isOff = Boolean(contest.isTurnedOff);
                    const computed = isOff ? 'ended' : (contest.computedStatus ?? contest.status);
                    const isSubmitted = contest.attempt?.status === ATTEMPT_STATUS.SUBMITTED;
                    const isLive = !isOff && computed === CONTEST_STATUS.LIVE;
                    const isInProgress =
                      !isOff && isLive && contest.attempt?.status === ATTEMPT_STATUS.IN_PROGRESS;

                    return (
                      <article
                        key={contest.id}
                        onClick={() => handleEnterContest(contest)}
                        className="rounded-lg border border-[#E0E1F5] bg-[#FAFBFD] hover:bg-white p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3.5 hover:border-[#385DF5]/45 hover:shadow-[0_4px_14px_-4px_rgba(56,93,245,0.16)] transition-all cursor-pointer group"
                      >
                        <div className="flex items-start gap-3.5 flex-1 min-w-0">
                          <RowStatusBadges
                            isOff={isOff}
                            computed={computed}
                            attemptStatus={isOff ? undefined : contest.attempt?.status}
                            proctorEnabled={Boolean(contest.proctorConfig?.enabled)}
                          />

                          <div className="min-w-0 flex-1">
                            <h3 className="text-[15px] leading-[21px] font-semibold text-[#1A1B24] group-hover:text-[#385DF5] transition-colors truncate">
                              {contest.title}
                            </h3>
                            <p className="text-[13px] leading-[19px] font-normal text-[#444655] mt-0.5 line-clamp-1">
                              {contest.description ||
                                'Structured programming and theoretical assessment challenge.'}
                            </p>
                            <div className="flex flex-wrap items-center gap-2.5 mt-2 text-[#444655] text-[12px]">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#E0E1F5]">
                                <Clock className="w-3 h-3 text-[#747687]" />
                                <span>{contest.durationMinutes} mins</span>
                              </span>

                              {isSubmitted ? (
                                <>
                                  {contest.showTotalPointsEarned !== false &&
                                  contest.resultVisibility !== 'hidden' &&
                                  contest.attempt?.finalScore != null ? (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F0EFFF] text-[#385DF5] font-semibold">
                                      <Award className="w-3 h-3" />
                                      <span>Score: {contest.attempt.finalScore} pts</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ECFDF3] text-[#005924] font-semibold">
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>Evaluation Recorded</span>
                                    </span>
                                  )}
                                  {(contest.attempt?.formattedTimeTaken ||
                                    contest.attempt?.completionTimeSeconds) && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#E0E1F5]">
                                      <Clock className="w-3 h-3 text-[#747687]" />
                                      <span>
                                        Time:{' '}
                                        {contest.attempt.formattedTimeTaken ||
                                          `${Math.floor((contest.attempt.completionTimeSeconds || 0) / 60)}m ${(contest.attempt.completionTimeSeconds || 0) % 60}s`}
                                      </span>
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-[#E0E1F5]">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      isInProgress ? 'bg-[#904D00]' : 'bg-[#CBD5E1]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {isInProgress
                                      ? 'In Progress'
                                      : isOff
                                      ? 'Closed'
                                      : 'Not Started'}
                                  </span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEnterContest(contest);
                          }}
                          disabled={isOff || (!isLive && !isSubmitted) || navigatingContestId === contest.id}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[12px] font-semibold transition-all shrink-0 cursor-pointer disabled:cursor-not-allowed active:scale-[0.98] ${
                            isSubmitted
                              ? 'bg-[#F0EFFF] text-[#385DF5] hover:bg-[#385DF5] hover:text-white'
                              : isLive || isInProgress
                              ? 'bg-[#385DF5] text-white hover:bg-[#234CE6] shadow-[0_4px_12px_-2px_rgba(56,93,245,0.45)]'
                              : 'bg-white border border-[#E0E1F5] text-[#747687]'
                          }`}
                        >
                          <span>
                            {navigatingContestId === contest.id
                              ? 'Loading...'
                              : isSubmitted
                              ? contest.showTotalPointsEarned !== false && contest.resultVisibility !== 'hidden'
                                ? 'View Results'
                                : 'View Summary'
                              : isOff
                              ? 'Contest Closed'
                              : isInProgress
                              ? 'Resume'
                              : isLive
                              ? 'Enter Assessment'
                              : 'Upcoming'}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
      </main>

      {/* Profile Photo Capture Modal */}
      <ProfilePhotoCaptureModal
        isOpen={showPhotoCaptureModal}
        onClose={() => setShowPhotoCaptureModal(false)}
        onSaved={handleProfilePhotoSaved}
      />

      {/* Genuine System & Proctoring Readiness Check Modal */}
      <SystemProctorCheckModal
        isOpen={showProctorCheckModal}
        onClose={() => setShowProctorCheckModal(false)}
      />
    </div>
  );
}
