'use client';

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
  waitRemainingSeconds,
  proctorEnabled = true,
  fullscreenRequired = true,
  error,
  starting = false,
  onStartNextStage,
}: StageTransitionGateProps) {
  const isReady = waitRemainingSeconds <= 0;

  const dos: string[] = [
    `The next round runs for ${nextStageDurationMinutes} minutes once you begin — manage your time carefully.`,
    ...(fullscreenRequired
      ? ['Keep your browser window in fullscreen mode throughout the upcoming round.']
      : []),
    ...(proctorEnabled
      ? ['Ensure your webcam is active, your face is clearly visible, and lighting is steady.']
      : []),
    'Review your answers before clicking submit — responses auto-save as you progress.',
    ...(nextStageType === 'vibe_debug'
      ? ['Read the problem statement and test cases carefully before submitting and debugging your fix.']
      : []),
  ];

  const donts: string[] = [
    'Do not switch tabs, minimize the browser, or open external applications or search engines.',
    'Do not refresh or close this window while transitioning to the next round.',
    'Do not use mobile phones, secondary devices, notes, or communicate with others.',
    'Do not attempt to copy, paste, or inspect exam content outside the assessment window.',
  ];

  return (
    <div className="fixed inset-0 z-[65] bg-[#F4F6FB] flex flex-col font-poppins overflow-y-auto">
      {/* Top Bar */}
      <header className="h-14 sm:h-16 bg-white border-b border-[#E0E1F5] px-4 sm:px-8 flex items-center justify-between shrink-0 sticky top-0 z-10">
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
        <span className="px-3 py-1 rounded-[8px] bg-[#EEF2FF] border border-[#D7E0FF] text-[#385DF5] text-[11px] font-semibold shrink-0">
          Stage {nextStageOrder} &middot; {nextStageDurationMinutes} mins
        </span>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className="w-full max-w-5xl space-y-6">
          {/* Clean Stage Cleared Banner (Poppins, icon-free) */}
          <section className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_6px_24px_rgba(15,23,42,0.04)] px-6 py-6 sm:px-8 sm:py-7">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1.5">
                <span className="inline-block px-2.5 py-0.5 rounded-[6px] bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold tracking-wide">
                  Stage {previousStageOrder} Cleared
                </span>
                <h1 className="text-xl sm:text-2xl font-semibold text-[#1A1B24] tracking-tight leading-snug">
                  Thank you &mdash; you are advancing to {nextStageTitle}
                </h1>
                <p className="text-xs sm:text-sm text-[#5A5E72] leading-relaxed">
                  Your responses for <span className="font-semibold text-[#1A1B24]">{previousStageTitle}</span> have been saved safely. Please review the rules below before starting the next stage.
                </p>
              </div>
            </div>
          </section>

          {/* Balanced 2-Column Rules Grid: Do's Left, Don'ts Right */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
            {/* Left: What You Should Do */}
            <section className="bg-white rounded-[10px] border border-[#E0E1F5] border-t-2 border-t-emerald-500 shadow-[0_6px_24px_rgba(15,23,42,0.04)] p-6 flex flex-col gap-4">
              <div className="border-b border-[#EEF0FA] pb-3">
                <h2 className="text-sm sm:text-base font-semibold text-emerald-700">
                  What You Should Do
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Follow these guidelines during Stage {nextStageOrder}.
                </p>
              </div>
              <ul className="space-y-3 text-xs sm:text-sm text-[#333647] leading-relaxed list-disc pl-5">
                {dos.map((text, idx) => (
                  <li key={idx}>{text}</li>
                ))}
              </ul>
            </section>

            {/* Right: What You Should Not Do */}
            <section className="bg-white rounded-[10px] border border-[#E0E1F5] border-t-2 border-t-rose-500 shadow-[0_6px_24px_rgba(15,23,42,0.04)] p-6 flex flex-col gap-4">
              <div className="border-b border-[#EEF0FA] pb-3">
                <h2 className="text-sm sm:text-base font-semibold text-rose-700">
                  What You Should Not Do
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Violations may be automatically flagged for review.
                </p>
              </div>
              <ul className="space-y-3 text-xs sm:text-sm text-[#333647] leading-relaxed list-disc pl-5">
                {donts.map((text, idx) => (
                  <li key={idx}>{text}</li>
                ))}
              </ul>
            </section>
          </div>

          {/* Standard Action Bar */}
          <section className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_6px_24px_rgba(15,23,42,0.04)] px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <p className="text-xs text-[#5A5E72] leading-relaxed">
              Your Stage {nextStageOrder} timer ({nextStageDurationMinutes} mins) starts only after you click the button.
            </p>
            <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
              {error && (
                <p className="text-xs text-rose-600 font-medium">{error}</p>
              )}
              <Button
                className="bg-[#385DF5] hover:bg-[#2B4CE0] rounded-[8px] px-7 py-2.5 text-sm font-semibold text-white whitespace-nowrap"
                disabled={!isReady || starting}
                loading={starting}
                onClick={onStartNextStage}
              >
                {isReady
                  ? `Start ${nextStageTitle}`
                  : `Starting in ${formatTimer(waitRemainingSeconds)}...`}
              </Button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
