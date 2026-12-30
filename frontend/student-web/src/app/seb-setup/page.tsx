'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { contestApi } from '@/lib/api';
import { getSebSecurityProof, isRunningInSeb } from '@/lib/seb';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Laptop,
  Lock,
  Monitor,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

type PlatformTab = 'windows' | 'macos';

function formatBytesMb(bytes: number | null | undefined): string | null {
  if (!bytes || !Number.isFinite(bytes)) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function SebSetupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contestId = searchParams.get('contestId') || '';

  const [osTab, setOsTab] = useState<PlatformTab>('windows');
  const [sebDetected, setSebDetected] = useState(false);
  const [checkingSeb, setCheckingSeb] = useState(false);
  const [launching, setLaunching] = useState<'launch' | 'download' | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      const ua = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
      if (/mac|darwin|iphone|ipad/.test(ua)) {
        setOsTab('macos');
      } else {
        setOsTab('windows');
      }
    }
    setSebDetected(isRunningInSeb());
  }, []);

  const { data: installers, isLoading: installersLoading } = useQuery({
    queryKey: ['seb-installers'],
    queryFn: () => contestApi.getSebInstallers(),
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  const handleRecheckSeb = async () => {
    setCheckingSeb(true);
    try {
      const proof = await getSebSecurityProof();
      setSebDetected(proof.detected);
    } finally {
      setCheckingSeb(false);
    }
  };

  const handleDownloadInstaller = (platform: PlatformTab) => {
    const info = installers?.[platform];
    const targetUrl =
      info?.directFile && info.url ? info.url : contestApi.getSebInstallerDownloadUrl(platform);
    const a = document.createElement('a');
    a.href = targetUrl;
    if (info?.filename) {
      a.setAttribute('download', info.filename);
    }
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleLaunchAction = async (mode: 'launch' | 'download') => {
    if (!contestId) return;
    setLaunching(mode);
    setLaunchError(null);
    try {
      const data = await contestApi.createSebLaunch(contestId);
      const targetUrl = mode === 'launch' ? data.deepLinkUrl : data.downloadUrl;
      const a = document.createElement('a');
      a.href = targetUrl;
      if (mode === 'download') {
        a.setAttribute('download', '');
      }
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      setLaunchError(
        'Please sign in to your candidate account first or open this assessment from your dashboard to generate your personalized launch config.'
      );
    } finally {
      setTimeout(() => setLaunching(null), 300);
    }
  };

  const activeInstaller = installers?.[osTab];
  const sizeLabel = formatBytesMb(activeInstaller?.sizeBytes);

  return (
    <div className="min-h-screen bg-slate-50 font-poppins text-slate-900 flex flex-col">
      {/* Branded Top Header */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-6 py-3.5 sticky top-0 z-10 shadow-2xs">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="HACKPRO" className="h-11 w-auto max-w-[190px] object-contain" />
            <div className="h-5 w-px bg-slate-200 hidden sm:block" />
            <span className="text-xs font-bold text-slate-700 hidden sm:inline">
              Safe Exam Browser Portal
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 ${
                sebDetected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-[#EEF2FF] text-[#3760F8] border-indigo-200'
              }`}
            >
              {sebDetected ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>{sebDetected ? 'Running Inside SEB' : 'SEB Setup & Download'}</span>
            </span>

            <Button
              size="sm"
              variant="outline"
              onClick={() => router.push(contestId ? `/contest/${contestId}` : '/dashboard')}
              leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
            >
              {contestId ? 'Back to Assessment' : 'Dashboard'}
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 py-8 sm:py-10 space-y-6">
        {/* Hero Card */}
        <section className="bg-white rounded-[10px] border border-slate-200/90 p-6 sm:p-8 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] text-center space-y-6">
          <div className="w-12 h-12 rounded-lg bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center mx-auto border border-indigo-200/70 shadow-2xs">
            <Lock className="w-6 h-6" />
          </div>

          <div className="space-y-2 max-w-xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Safe Exam Browser
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              This assessment enforces OS-level lockdown. Download and install <strong>Safe Exam Browser</strong> directly below, then launch your assessment locked down. Chrome or Edge cannot be used to take SEB-locked exams.
            </p>
          </div>

          {/* OS Selector Pills */}
          <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200/90 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)]">
            <button
              type="button"
              onClick={() => setOsTab('windows')}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                osTab === 'windows'
                  ? 'bg-[#3760F8] text-white shadow-[0_2px_6px_-1px_rgba(55,96,248,0.45)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-4 h-4" />
              <span>Windows (10 / 11)</span>
            </button>
            <button
              type="button"
              onClick={() => setOsTab('macos')}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                osTab === 'macos'
                  ? 'bg-[#3760F8] text-white shadow-[0_2px_6px_-1px_rgba(55,96,248,0.45)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Laptop className="w-4 h-4" />
              <span>macOS</span>
            </button>
          </div>

          {/* Step 1: Download Installer */}
          <div className="bg-slate-50/90 border border-slate-200/90 rounded-lg p-5 max-w-xl mx-auto space-y-3 shadow-[0_2px_6px_-1px_rgba(15,23,42,0.05)]">
            <p className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Step 1 &bull; If you have not installed Safe Exam Browser
            </p>

            <div className="flex flex-col items-center gap-2">
              <Button
                size="lg"
                onClick={() => handleDownloadInstaller(osTab)}
                leftIcon={<Download className="w-4 h-4" />}
                className="w-full sm:w-auto px-7"
              >
                Download Safe Exam Browser for {osTab === 'windows' ? 'Windows (.exe)' : 'macOS (.dmg)'}
              </Button>

              <p className="text-[11px] text-slate-500">
                {installersLoading ? (
                  'Checking latest verified SEB release...'
                ) : (
                  <>
                    Version <strong>{activeInstaller?.version || 'Latest'}</strong>
                    {activeInstaller?.filename ? ` • ${activeInstaller.filename}` : ''}
                    {sizeLabel ? ` • ${sizeLabel}` : ''}
                  </>
                )}
              </p>

              <button
                type="button"
                onClick={() => handleDownloadInstaller(osTab === 'windows' ? 'macos' : 'windows')}
                className="text-[11px] font-semibold text-[#3760F8] hover:underline cursor-pointer"
              >
                Need {osTab === 'windows' ? 'macOS (.dmg)' : 'Windows (.exe)'} instead? Download here
              </button>
            </div>
          </div>

          {/* Step 2: Launch Exam */}
          <div className="bg-[#EEF2FF]/60 border border-indigo-200/80 rounded-lg p-5 max-w-xl mx-auto space-y-3 shadow-[0_2px_6px_-1px_rgba(55,96,248,0.08)]">
            <p className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Step 2 &bull; Once installed, launch your locked assessment
            </p>

            {launchError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium text-left flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{launchError}</span>
              </div>
            )}

            {contestId ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {sebDetected ? (
                  <Button
                    size="lg"
                    onClick={() => router.push(`/contest/${contestId}`)}
                    leftIcon={<ShieldCheck className="w-4 h-4" />}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    Proceed to Assessment Now
                  </Button>
                ) : (
                  <>
                    <Button
                      size="md"
                      loading={launching === 'launch'}
                      disabled={launching !== null}
                      onClick={() => void handleLaunchAction('launch')}
                      leftIcon={<Lock className="w-4 h-4" />}
                    >
                      Open in Safe Exam Browser
                    </Button>
                    <Button
                      size="md"
                      variant="outline"
                      loading={launching === 'download'}
                      disabled={launching !== null}
                      onClick={() => void handleLaunchAction('download')}
                      leftIcon={<Download className="w-4 h-4 text-[#3760F8]" />}
                    >
                      Download Exam Config (.seb)
                    </Button>
                    <Button
                      size="md"
                      variant="ghost"
                      loading={checkingSeb}
                      onClick={() => void handleRecheckSeb()}
                      leftIcon={<RotateCcw className="w-4 h-4" />}
                    >
                      Re-check SEB
                    </Button>
                  </>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Button size="md" onClick={() => router.push('/dashboard')}>
                  Go to My Assessments &amp; Launch Exam
                </Button>
              </div>
            )}
          </div>
        </section>

        {/* Requirements & Step-by-Step Instructions */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-white rounded-[10px] border border-slate-200/90 p-6 space-y-3 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)]">
            <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide">
              Mandatory System Requirements
            </h2>
            <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Windows 10 (1803+) / Windows 11, or macOS 12+.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>At least 250 MB free disk space and local Administrator rights to install once.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Working Webcam &amp; Microphone enabled for AI identity verification.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Close AnyDesk, TeamViewer, OBS, Discord, or screen-recording tools before launching SEB.</span>
              </li>
            </ul>
          </div>

          <div className="bg-white rounded-[10px] border border-slate-200/90 p-6 space-y-3 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)]">
            <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide">
              {osTab === 'windows' ? 'Windows Installation Guide' : 'macOS Installation Guide'}
            </h2>
            {osTab === 'windows' ? (
              <ol className="space-y-2 text-xs text-slate-600 leading-relaxed list-decimal list-inside">
                <li>
                  Click <strong>Download Safe Exam Browser for Windows (.exe)</strong> above.
                </li>
                <li>
                  Open the downloaded <code>SEB_*_SetupBundle.exe</code> from your Downloads folder.
                </li>
                <li>
                  If Windows SmartScreen prompts, click <strong>More Info &rarr; Run Anyway</strong> and finish the wizard.
                </li>
                <li>
                  Return to HACKPRO and click <strong>Open in Safe Exam Browser</strong> (or download the <code>.seb</code> file and double-click it).
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-slate-600 leading-relaxed list-decimal list-inside">
                <li>
                  Click <strong>Download Safe Exam Browser for macOS (.dmg)</strong> above.
                </li>
                <li>
                  Open the <code>.dmg</code> file and drag <strong>Safe Exam Browser</strong> into your <strong>Applications</strong> folder.
                </li>
                <li>
                  Click <strong>Open in Safe Exam Browser</strong> (or download the <code>.seb</code> file and double-click it).
                </li>
                <li>
                  If macOS asks for confirmation, click <strong>Open</strong> and allow Camera/Microphone permissions.
                </li>
              </ol>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default function SebSetupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <Spinner size="lg" />
        </div>
      }
    >
      <SebSetupContent />
    </Suspense>
  );
}
