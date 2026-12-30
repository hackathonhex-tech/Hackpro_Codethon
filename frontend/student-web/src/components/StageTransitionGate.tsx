'use client';

import { useEffect, useRef } from 'react';
import {
  CheckCircle2,
  ShieldCheck,
  Clock,
  Ban,
  Check,
  ArrowRight,
  Lock,
  Sparkles,
  Camera,
  Maximize2,
  Save,
  AlertTriangle,
  Code2,
  Bug,
  FileText,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface StageTransitionItem {
  stageOrder: number;
  title?: string;
  durationMinutes?: number;
  stageType?: string;
}

interface StageTransitionGateProps {
  contestTitle: string;
  previousStageTitle: string;
  previousStageOrder: number;
  nextStageTitle: string;
  nextStageOrder: number;
  nextStageDurationMinutes: number;
  nextStageType?: string;
  stages?: StageTransitionItem[];
  waitRemainingSeconds: number;
  proctorEnabled?: boolean;
  fullscreenRequired?: boolean;
  error?: string | null;
  starting?: boolean;
  onStartNextStage: () => void;
}

function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function StageTransitionGate({
  contestTitle,
  previousStageTitle,
  previousStageOrder,
  nextStageTitle,
  nextStageOrder,
  nextStageDurationMinutes,
  nextStageType,
  stages = [],
  waitRemainingSeconds,
  proctorEnabled = true,
  fullscreenRequired = true,
  error,
  starting = false,
  onStartNextStage,
}: StageTransitionGateProps) {
  // Capture the highest countdown value seen in this mount so the progress ring scales accurately
  // whether the cooldown is 30 seconds or longer (e.g., 2m / 30m).
  const initialTotalRef = useRef<number>(Math.max(30, waitRemainingSeconds || 30));
  useEffect(() => {
    if (waitRemainingSeconds > initialTotalRef.current) {
      initialTotalRef.current = waitRemainingSeconds;
    }
  }, [waitRemainingSeconds]);

  const isReady = waitRemainingSeconds <= 0;
  const totalWait = Math.max(1, initialTotalRef.current);
  const progressRatio = isReady ? 1 : Math.min(1, Math.max(0, (totalWait - waitRemainingSeconds) / totalWait));

  const ringRadius = 56;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - progressRatio);

  const stageTypeLabel =
    nextStageType === 'vibe_debug'
      ? 'AI Debugging Round'
      : nextStageType === 'coding'
      ? 'Coding Assessment'
      : 'Assessment Round';

  const StageTypeIcon =
    nextStageType === 'vibe_debug' ? Bug : nextStageType === 'coding' ? Code2 : FileText;

  const dos: { icon: typeof Check; text: string }[] = [
    {
      icon: Clock,
      text: `Be ready before the timer ends — the next round runs for ${nextStageDurationMinutes} minutes once started.`,
    },
    ...(fullscreenRequired
      ? [
          {
            icon: Maximize2,
            text: 'Keep your browser window in fullscreen mode throughout the upcoming round.',
          },
        ]
      : []),
    ...(proctorEnabled
      ? [
          {
            icon: Camera,
            text: 'Ensure your webcam is active, your face is clearly visible, and lighting is steady.',
          },
        ]
      : []),
    {
      icon: Save,
      text: 'Review your answers before clicking submit — responses auto-save as you progress.',
    },
    ...(nextStageType === 'vibe_debug'
      ? [
          {
            icon: Bug,
            text: 'Read the existing code and test cases carefully before debugging and verifying your fix.',
          },
        ]
      : []),
  ];

  const donts: string[] = [
    'Do not switch tabs, minimize the browser, or open external applications or search engines.',
    'Do not refresh or close this window while transitioning to the next round.',
    'Do not use mobile phones, secondary devices, notes, or communicate with others.',
    'Do not attempt to copy, paste, or inspect exam content outside the assessment window.',
  ];

  const orderedStages =
    stages.length > 0
      ? [...stages].sort((a, b) => Number(a.stageOrder) - Number(b.stageOrder))
      : [
          { stageOrder: previousStageOrder, title: previousStageTitle },
          { stageOrder: nextStageOrder, title: nextStageTitle, durationMinutes: nextStageDurationMinutes },
        ];

  return (
    <div className="fixed inset-0 z-[65] bg-[#F4F6FB] flex flex-col font-poppins overflow-y-auto">
      {/* Top Bar */}
      <header className="h-14 sm:h-16 bg-white/95 backdrop-blur border-b border-[#E0E1F5] px-4 sm:px-8 flex items-center justify-between shrink-0 sticky top-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/logo.png"
            alt="HACKPRO"
            className="h-7 sm:h-8 w-auto object-contain shrink-0"
          />
          <span className="h-5 w-px bg-[#E0E1F5] hidden sm:block" />
          <span className="font-semibold text-xs sm:text-sm text-[#1A1B24] truncate hidden sm:block">
            {contestTitle}
          </span>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF2FF] border border-[#D7E0FF] text-[#385DF5] text-[11px] font-semibold shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Round Transition Gate</span>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-start sm:items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className="w-full max-w-5xl space-y-5">
          {/* Qualification Celebration Banner */}
          <section className="relative overflow-hidden bg-white rounded-[16px] border border-[#E0E1F5] shadow-[0_8px_28px_rgba(15,23,42,0.06)] p-5 sm:p-6">
            <div className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 rounded-full bg-emerald-100/60 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-20 -left-16 w-56 h-56 rounded-full bg-blue-100/50 blur-3xl" />

            <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-start gap-3.5 sm:gap-4">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-[12px] bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(16,185,129,0.12)]">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                </div>
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                    <Sparkles className="w-3 h-3" />
                    <span>Stage {previousStageOrder} Cleared &bull; Qualified for Next Round</span>
                  </div>
                  <h1 className="text-lg sm:text-xl font-bold text-[#1A1B24] tracking-tight">
                    Congratulations! You are advancing to {nextStageTitle}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
                    Your responses for <span className="font-semibold text-[#1A1B24]">{previousStageTitle}</span> have been safely saved. Please review the rules and regulations below while your next round unlocks.
                  </p>
                </div>
              </div>

              {/* Compact Stage Progress Stepper */}
              {orderedStages.length > 1 && (
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap lg:justify-end shrink-0 pt-1 lg:pt-0">
                  {orderedStages.map((st, idx) => {
                    const order = Number(st.stageOrder);
                    const isCleared = order < nextStageOrder;
                    const isUpNext = order === nextStageOrder;
                    return (
                      <div key={order} className="flex items-center gap-1.5 sm:gap-2">
                        <div
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border text-[11px] font-semibold transition-colors ${
                            isCleared
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : isUpNext
                              ? 'bg-[#EEF2FF] border-[#385DF5]/40 text-[#385DF5]'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          {isCleared ? (
                            <Check className="w-3 h-3" />
                          ) : isUpNext ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#385DF5] animate-pulse" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          <span>Stage {order}</span>
                        </div>
                        {idx < orderedStages.length - 1 && (
                          <ArrowRight className="w-3 h-3 text-slate-300 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Two-Column Body: Countdown + Rules */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left Column: Countdown Timer & Action Card */}
            <section className="lg:col-span-5 bg-white rounded-[16px] border border-[#E0E1F5] shadow-[0_8px_28px_rgba(15,23,42,0.06)] p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Up Next
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium">
                    <StageTypeIcon className="w-3 h-3 text-[#385DF5]" />
                    <span>{stageTypeLabel}</span>
                  </span>
                </div>

                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#1A1B24] tracking-tight">
                    {nextStageTitle}
                  </h2>
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#F7F8FC] border border-[#E0E1F5] text-xs font-medium text-slate-700">
                    <Clock className="w-3.5 h-3.5 text-[#385DF5]" />
                    <span>Duration:</span>
                    <span className="font-semibold text-[#1A1B24]">{nextStageDurationMinutes} mins</span>
                  </div>
                </div>

                {/* Circular Countdown Ring */}
                <div className="rounded-[14px] bg-[#F7F8FC] border border-[#E0E1F5] p-5 flex flex-col items-center justify-center gap-3">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {isReady ? 'Ready to Begin' : 'Next Round Starts In'}
                  </span>

                  <div className="relative w-32 h-32 flex items-center justify-center">
                    <svg className="w-32 h-32 -rotate-90" viewBox="0 0 128 128" aria-hidden="true">
                      <circle
                        cx="64"
                        cy="64"
                        r={ringRadius}
                        fill="none"
                        stroke="#E0E1F5"
                        strokeWidth="8"
                      />
                      <circle
                        cx="64"
                        cy="64"
                        r={ringRadius}
                        fill="none"
                        stroke={isReady ? '#059669' : '#385DF5'}
                        strokeWidth="8"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringDashOffset}
                        className="transition-all duration-700 ease-linear"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span
                        className={`text-3xl font-bold tabular-nums tracking-tight ${
                          isReady ? 'text-emerald-600' : 'text-[#385DF5]'
                        }`}
                      >
                        {formatTimer(waitRemainingSeconds)}
                      </span>
                      <span className="text-[10px] font-medium text-slate-500 mt-0.5">
                        {isReady ? 'Unlocked' : 'seconds left'}
                      </span>
                    </div>
                  </div>

                  {/* Linear Progress Bar */}
                  <div className="w-full h-1.5 rounded-full bg-[#E0E1F5] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ease-linear ${
                        isReady ? 'bg-emerald-500' : 'bg-[#385DF5]'
                      }`}
                      style={{ width: `${Math.round(progressRatio * 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {error && (
                  <div className="flex items-start gap-2 p-3 rounded-[10px] bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <Button
                  className={`w-full py-3 text-sm font-semibold rounded-[10px] transition-all ${
                    isReady
                      ? 'bg-emerald-600 hover:bg-emerald-700 shadow-[0_6px_18px_rgba(5,150,105,0.28)]'
                      : 'shadow-none'
                  }`}
                  disabled={!isReady || starting}
                  loading={starting}
                  onClick={onStartNextStage}
                >
                  {isReady
                    ? `Start ${nextStageTitle}`
                    : `Please wait ${formatTimer(waitRemainingSeconds)} to start`}
                </Button>

                <p className="text-[11px] text-slate-500 text-center leading-relaxed">
                  Stay on this screen until the timer reaches <span className="font-semibold text-[#1A1B24]">00:00</span>. Your exam timer for the next round starts only after you click Start.
                </p>
              </div>
            </section>

            {/* Right Column: Rules & Regulations Card */}
            <section className="lg:col-span-7 bg-white rounded-[16px] border border-[#E0E1F5] shadow-[0_8px_28px_rgba(15,23,42,0.06)] p-6 flex flex-col justify-between gap-5">
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-[#EEF0FA] pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-[10px] bg-[#EEF2FF] border border-[#D7E0FF] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5 text-[#385DF5]" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#1A1B24] tracking-tight">
                        Rules &amp; Guidelines for Stage {nextStageOrder}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Please review these do&apos;s and don&apos;ts carefully before beginning.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Do's Section */}
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <span className="w-5 h-5 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                      <Check className="w-3 h-3" />
                    </span>
                    <span>What You Should Do</span>
                  </div>
                  <ul className="grid grid-cols-1 gap-2">
                    {dos.map((item, idx) => {
                      const Icon = item.icon;
                      return (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 p-2.5 rounded-[10px] bg-emerald-50/50 border border-emerald-100 text-xs text-slate-700 leading-relaxed"
                        >
                          <Icon className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{item.text}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Don'ts Section */}
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
                    <span className="w-5 h-5 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center">
                      <Ban className="w-3 h-3" />
                    </span>
                    <span>Strictly Prohibited</span>
                  </div>
                  <ul className="grid grid-cols-1 gap-2">
                    {donts.map((text, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 p-2.5 rounded-[10px] bg-rose-50/50 border border-rose-100 text-xs text-slate-700 leading-relaxed"
                      >
                        <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                        <span>{text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="pt-3 border-t border-[#EEF0FA] flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>Violations may be automatically logged during proctored rounds.</span>
                <span className="font-semibold text-[#385DF5] shrink-0">HACKPRO Assessment</span>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
