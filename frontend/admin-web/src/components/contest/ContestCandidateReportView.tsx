'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { proctoringApi, resolveMediaUrl } from '@/lib/api';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  ArrowLeft,
  ArrowUp,
  Printer,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Award,
  Eye,
  Monitor,
  User,
  Users,
  Volume2,
  Smartphone,
  Copy,
  KeyRound,
  Video,
  Camera,
  FileText,
  X,
  Info,
  Rewind,
  FastForward,
  Trash2,
} from 'lucide-react';

interface ContestCandidateReportViewProps {
  contestId: string;
  attemptId: string;
  onBack: () => void;
}

const BAND_STYLES: Record<
  string,
  { badge: string; bar: string; text: string; hex: string }
> = {
  Outstanding: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    bar: 'bg-emerald-500',
    text: 'text-emerald-700',
    hex: '#10b981',
  },
  Good: {
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
    bar: 'bg-[#3760F8]',
    text: 'text-[#3760F8]',
    hex: '#3760F8',
  },
  Average: {
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    bar: 'bg-indigo-500',
    text: 'text-indigo-700',
    hex: '#6366f1',
  },
  Marginal: {
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    bar: 'bg-amber-500',
    text: 'text-amber-700',
    hex: '#f59e0b',
  },
  Low: {
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    bar: 'bg-rose-500',
    text: 'text-rose-700',
    hex: '#ef4444',
  },
};

const RISK_STYLES: Record<
  string,
  { badge: string; border: string; text: string; hex: string }
> = {
  High: {
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    border: 'border-rose-200',
    text: 'text-rose-700',
    hex: '#ef4444',
  },
  Medium: {
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    border: 'border-amber-200',
    text: 'text-amber-700',
    hex: '#f59e0b',
  },
  Low: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    border: 'border-emerald-200',
    text: 'text-emerald-700',
    hex: '#10b981',
  },
};

function formatDuration(seconds: number) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m ${rem}s`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeOnly(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function SemiGauge({
  title,
  percentage,
  statusLabel,
  subLabel,
  hex,
}: {
  title: string;
  percentage: number;
  statusLabel: string;
  subLabel: string;
  hex: string;
}) {
  const pct = Math.max(0, Math.min(100, Number(percentage) || 0));
  const angleDeg = -90 + (pct / 100) * 180;

  return (
    <div className="flex flex-col items-center justify-center bg-[#F7F8FC]/95 border border-slate-200/90 rounded-[8px] px-3.5 py-2.5 print:px-2.5 print:py-2 min-w-[155px] print:min-w-[138px]">
      <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-0.5 text-center">
        {title}
      </div>
      <svg viewBox="0 0 180 102" className="w-[138px] h-[78px] print:w-[122px] print:h-[68px]">
        {/* Red (left 0-39%) -> Amber (mid 40-69%) -> Green (right 70-100%) */}
        <path
          d="M 20 88 A 70 70 0 0 1 56 27"
          fill="none"
          stroke="#ef4444"
          strokeWidth="12"
          strokeLinecap="butt"
          opacity="0.88"
        />
        <path
          d="M 59 25 A 70 70 0 0 1 121 25"
          fill="none"
          stroke="#f59e0b"
          strokeWidth="12"
          strokeLinecap="butt"
          opacity="0.88"
        />
        <path
          d="M 124 27 A 70 70 0 0 1 160 88"
          fill="none"
          stroke="#10b981"
          strokeWidth="12"
          strokeLinecap="butt"
          opacity="0.88"
        />
        {/* Needle */}
        <g transform={`translate(90, 88) rotate(${angleDeg})`}>
          <polygon points="-3,0 0,-56 3,0" fill="#0f172a" />
          <circle cx="0" cy="0" r="6" fill="#0f172a" />
          <circle cx="0" cy="0" r="2.5" fill="#ffffff" />
        </g>
        <text x="16" y="100" fontSize="9" fill="#64748b" fontWeight="700" textAnchor="middle">
          0%
        </text>
        <text x="90" y="13" fontSize="9" fill="#64748b" fontWeight="700" textAnchor="middle">
          50%
        </text>
        <text x="164" y="100" fontSize="9" fill="#64748b" fontWeight="700" textAnchor="middle">
          100%
        </text>
      </svg>
      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap justify-center">
        <span
          className="text-[11px] font-semibold px-2.5 py-0.5 rounded-[8px]"
          style={{
            color: hex,
            backgroundColor: `${hex}16`,
          }}
        >
          {statusLabel}
        </span>
        <span className="text-[11px] font-bold text-slate-800">{subLabel}</span>
      </div>
    </div>
  );
}

function AnimatedBar({
  pct,
  color,
  className = 'h-3',
}: {
  pct: number;
  color: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));

  return (
    <div
      ref={ref}
      className={`relative w-full rounded-[4px] bg-slate-100 overflow-hidden ${className}`}
    >
      <div
        className="h-full rounded-[4px] transition-all duration-700 ease-out print:!w-[var(--bar-w)]"
        style={{
          width: visible ? `${clamped}%` : '0%',
          backgroundColor: color,
          ['--bar-w' as any]: `${clamped}%`,
        }}
      />
    </div>
  );
}

function TimelineTypeIcon({ type }: { type: string }) {
  const t = String(type || '').toLowerCase();
  if (t.includes('periodic') || t.includes('clean')) {
    return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />;
  }
  if (t.includes('multiple_face') || t.includes('multi')) {
    return <Users className="w-3.5 h-3.5" />;
  }
  if (t.includes('no_face') || t.includes('camera')) {
    return <Camera className="w-3.5 h-3.5" />;
  }
  if (t.includes('look') || t.includes('face') || t.includes('gaze')) {
    return <Eye className="w-3.5 h-3.5" />;
  }
  if (t.includes('object') || t.includes('phone') || t.includes('mobile')) {
    return <Smartphone className="w-3.5 h-3.5" />;
  }
  if (t.includes('noise') || t.includes('audio')) {
    return <Volume2 className="w-3.5 h-3.5" />;
  }
  if (t.includes('tab') || t.includes('fullscreen') || t.includes('blur')) {
    return <Monitor className="w-3.5 h-3.5" />;
  }
  if (t.includes('copy') || t.includes('paste')) {
    return <Copy className="w-3.5 h-3.5" />;
  }
  if (t.includes('login')) {
    return <KeyRound className="w-3.5 h-3.5" />;
  }
  return <AlertTriangle className="w-3.5 h-3.5" />;
}

const SECTION_LINKS = [
  { id: 'report-overview', label: 'Candidate Overview' },
  { id: 'report-snapshot', label: 'Competency Snapshot' },
  { id: 'report-viva', label: 'Viva Explanation' },
  { id: 'report-proctoring', label: 'AI Proctor Eye' },
  { id: 'report-timeline', label: 'Snapshots & Video' },
  { id: 'report-competency', label: 'Section Result' },
  { id: 'report-about', label: 'About Report' },
];

export function ContestCandidateReportView({
  contestId,
  attemptId,
  onBack,
}: ContestCandidateReportViewProps) {
  const qc = useQueryClient();
  const [selectedEvidence, setSelectedEvidence] = useState<any | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<'all' | 'clean' | 'violations'>('all');
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const deleteReportMutation = useMutation({
    mutationFn: () => proctoringApi.deleteCandidateReport(contestId, attemptId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contest-candidate-reports', contestId] });
      qc.invalidateQueries({ queryKey: ['proctor-candidate-report', contestId, attemptId] });
      qc.invalidateQueries({ queryKey: ['proctor-feed', contestId] });
      qc.invalidateQueries({ queryKey: ['leaderboard-admin', contestId] });
      qc.invalidateQueries({ queryKey: ['submissions'] });
      qc.invalidateQueries({ queryKey: ['attendance', contestId] });
      qc.invalidateQueries({ queryKey: ['analytics-dashboard'] });
      setConfirmDeleteOpen(false);
      onBack();
    },
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['proctor-candidate-report', contestId, attemptId],
    queryFn: () => proctoringApi.getCandidateReport(contestId, attemptId),
  });

  useEffect(() => {
    const onScroll = () => {
      setShowBackToTop(window.scrollY > 360);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const report: any = data || null;
  const candidate = report?.candidate || {};
  const contest = report?.contest || {};
  const overall = report?.overall || {};
  const competencies: any[] = useMemo(
    () => (Array.isArray(report?.competencies) ? report.competencies : []),
    [report]
  );
  const proctoring = report?.proctoring || {};
  const severityCounts = proctoring?.severityCounts || { high: 0, medium: 0, low: 0, clean: 0, total: 0 };
  const parameters: any[] = useMemo(
    () => (Array.isArray(proctoring?.parameters) ? proctoring.parameters : []),
    [proctoring]
  );
  const alerts: string[] = useMemo(
    () => (Array.isArray(proctoring?.alerts) ? proctoring.alerts : []),
    [proctoring]
  );
  const timeline: any[] = useMemo(
    () => (Array.isArray(proctoring?.timeline) ? proctoring.timeline : []),
    [proctoring]
  );

  const cleanItems = useMemo(
    () => timeline.filter((ev) => ev?.severity === 'clean' || ev?.type === 'periodic_check' || ev?.isViolation === false),
    [timeline]
  );
  const violationItems = useMemo(
    () => timeline.filter((ev) => !(ev?.severity === 'clean' || ev?.type === 'periodic_check' || ev?.isViolation === false)),
    [timeline]
  );

  const filteredTimeline = useMemo(() => {
    if (timelineFilter === 'clean') return cleanItems;
    if (timelineFilter === 'violations') return violationItems;
    return timeline;
  }, [cleanItems, timeline, timelineFilter, violationItems]);

  const handlePrintPdf = () => {
    const prevTitle = document.title;
    const safeName = String(candidate?.name || 'Candidate').replace(/[^a-zA-Z0-9_-]+/g, '_');
    document.title = `HACKPRO_Report_${safeName}`;
    const restore = () => {
      document.title = prevTitle;
    };
    window.addEventListener('afterprint', restore, { once: true });
    window.print();
    setTimeout(restore, 1500);
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-14 flex flex-col items-center justify-center gap-3 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
        <Spinner size="lg" />
        <p className="text-sm font-semibold text-slate-600">
          Compiling candidate analytics, snapshots &amp; video telemetry...
        </p>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="bg-white rounded-[10px] border border-rose-200 p-8 text-center space-y-4 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
        <div className="w-12 h-12 rounded-[10px] bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900">Unable to load candidate report</h3>
          <p className="text-sm text-slate-500 mt-1">
            {(error as Error)?.message || 'The attempt report could not be retrieved.'}
          </p>
        </div>
        <Button variant="secondary" onClick={onBack}>
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Candidate Reports
        </Button>
      </div>
    );
  }

  const riskRating = String(proctoring?.violationRating || 'Low');
  const riskStyle = RISK_STYLES[riskRating] || RISK_STYLES.Low;
  const overallBand = String(overall?.band || 'Low');
  const overallBandStyle = BAND_STYLES[overallBand] || BAND_STYLES.Low;
  const violationScale = Math.max(0, Math.min(5, Number(proctoring?.violationScale) || 0));
  const integrityPercentage =
    typeof proctoring?.integrityPercentage === 'number'
      ? proctoring.integrityPercentage
      : Math.max(0, Math.min(100, Math.round(((5 - violationScale) / 5) * 100)));
  const violationScalePct = Math.round((violationScale / 5) * 100);
  const avatarUrl = resolveMediaUrl(candidate?.baselineFaceUrl);

  return (
    <div className="space-y-5 print:space-y-3 pb-16 print:pb-0">
      {/* Top Sticky Action & Section Jump Bar (hidden in PDF/print) */}
      <div className="sticky top-0 z-30 -mt-4 pt-4 pb-1 bg-[#F7F8FC]/95 backdrop-blur-md print:hidden">
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_14px_-2px_rgba(15,23,42,0.05)] overflow-hidden">
          {/* Row 1: Back link left, Actions right */}
          <div className="px-4 py-2.5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#3760F8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Candidate Reports
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="h-9 px-3.5 rounded-[8px] bg-rose-50/80 hover:bg-rose-100/80 text-rose-600 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                Delete Report
              </button>
              <Button
                onClick={handlePrintPdf}
                size="sm"
                className="h-9 px-3.5 bg-[#3760F8] hover:bg-[#2a4fd6] text-white text-xs font-semibold rounded-[8px] shadow-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                Print / Download PDF
              </Button>
            </div>
          </div>

          {/* Row 2: Clean section jump links */}
          <nav className="px-3 py-1.5 border-t border-slate-100 bg-[#F7F8FC]/60 flex items-center gap-1 overflow-x-auto scrollbar-thin">
            {SECTION_LINKS.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => scrollToSection(sec.id)}
                className="px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium text-slate-600 hover:text-[#3760F8] hover:bg-white whitespace-nowrap transition-colors cursor-pointer"
              >
                {sec.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* SECTION 0: Executive Candidate Header with Dual Meters */}
      <section
        id="report-overview"
        className="scroll-mt-24 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] overflow-hidden print:shadow-none print:rounded-[8px] print-avoid-break"
      >
        <div
          className="px-6 py-2.5 print:px-4 print:py-2 flex items-center justify-between text-white"
          style={{
            background: 'linear-gradient(90deg, #0F172A 0%, #1E3A8A 55%, #3760F8 100%)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <span className="font-extrabold tracking-tight text-sm uppercase">HACKPRO</span>
            <span className="text-white/40">|</span>
            <span className="text-xs font-semibold text-blue-100">
              Candidate Assessment &amp; AI Proctoring Analytics
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-semibold text-blue-100">
            {contest?.batchCode && <span>Batch: {contest.batchCode}</span>}
            <span>Generated {formatDateTime(new Date().toISOString())}</span>
          </div>
        </div>

        <div className="p-6 print:p-4 flex flex-col lg:flex-row print:flex-row items-start lg:items-center print:items-center justify-between gap-5 print:gap-3">
          {/* Left: Candidate Photo + Identity Metadata + Flush-Left Verified Poses */}
          <div className="flex flex-col gap-3 min-w-0 flex-1">
            <div className="flex items-start gap-4 print:gap-3 min-w-0">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={candidate?.name || 'Candidate'}
                  className="w-20 h-20 print:w-16 print:h-16 rounded-[8px] object-cover border border-slate-200 shadow-xs shrink-0"
                />
              ) : (
                <div className="w-20 h-20 print:w-16 print:h-16 rounded-[8px] bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                  <User className="w-8 h-8" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 mb-1 text-xs">
                  <span className="font-semibold text-slate-500 uppercase tracking-wide">
                    {contest?.title || 'Assessment Contest'}
                  </span>
                  <span className="text-slate-300">&bull;</span>
                  <span
                    className={`font-semibold ${
                      riskRating === 'Low'
                        ? 'text-emerald-600'
                        : riskRating === 'Medium'
                        ? 'text-amber-600'
                        : 'text-rose-600'
                    }`}
                  >
                    Proctoring: {riskRating === 'Low' ? 'Clean / Low Risk' : `${riskRating} Risk`}
                  </span>
                </div>

                <h1 className="text-xl print:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                  {candidate?.name || 'Unnamed Candidate'}
                </h1>

                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  {candidate?.rollNumber && (
                    <span>
                      <strong className="text-slate-800">ID:</strong> {candidate.rollNumber}
                    </span>
                  )}
                  {candidate?.email && (
                    <span>
                      <strong className="text-slate-800">Email:</strong> {candidate.email}
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    Time Taken: <strong className="text-slate-700">{formatDuration(candidate?.completionTimeSeconds)}</strong>
                  </span>
                  <span>
                    Assessed: <strong className="text-slate-700">{formatDateTime(candidate?.submittedAt || candidate?.startedAt)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Clean Checks: <strong className="text-emerald-700">{cleanItems.length}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-slate-400" />
                    Flags: <strong className="text-slate-700">{severityCounts.total || 0}</strong>
                  </span>
                </div>
              </div>
            </div>

            {(candidate?.verificationPoses?.left || candidate?.verificationPoses?.right) && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                  Verified Poses:
                </span>
                {[
                  { label: 'Front', url: candidate?.verificationPoses?.front || avatarUrl },
                  { label: 'Left', url: candidate?.verificationPoses?.left },
                  { label: 'Right', url: candidate?.verificationPoses?.right },
                ]
                  .filter((p) => Boolean(p.url))
                  .map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setSelectedEvidence({
                          label: `Pre-Exam Face Verification (${p.label})`,
                          severity: 'clean',
                          timestamp: candidate?.startedAt,
                          evidenceUrl: p.url,
                          details: { reason: `Candidate ${p.label.toLowerCase()} face pose verified before starting assessment.` },
                        })
                      }
                      className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#F7F8FC] hover:bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-slate-700 cursor-pointer transition-colors"
                    >
                      <img
                        src={p.url}
                        alt={p.label}
                        className="w-6 h-6 rounded-full object-cover border border-slate-200"
                      />
                      <span>{p.label}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>

          {/* Right: Dual Independent Meters (Assessment Score + Proctoring Integrity) */}
          <div className="shrink-0 flex flex-wrap sm:flex-nowrap print:flex-nowrap items-center gap-3 print:gap-2 self-stretch lg:self-auto justify-center">
            <SemiGauge
              title="Assessment Score"
              percentage={overall?.percentage || 0}
              statusLabel={overallBand}
              subLabel={`${overall?.percentage || 0}% (${overall?.totalScore || 0}/${overall?.maxScore || 0})`}
              hex={overallBandStyle.hex}
            />
            <SemiGauge
              title="Proctor Integrity"
              percentage={integrityPercentage}
              statusLabel={riskRating === 'Low' ? 'Clean' : `${riskRating} Risk`}
              subLabel={`${integrityPercentage}% Trust`}
              hex={riskStyle.hex}
            />
          </div>
        </div>
      </section>

      {/* SECTION 1: Overall Result & Competency Snapshot */}
      <section
        id="report-snapshot"
        className="scroll-mt-24 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] p-6 print:p-4 space-y-5 print:space-y-3.5 print:shadow-none print:rounded-[8px] print-avoid-break"
      >
        <div className="rounded-[8px] bg-[#F7F8FC] border border-slate-200/80 p-4 print:p-3 flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#3760F8]">
              Candidate&apos;s Overall Result
            </div>
            <p className="text-sm print:text-xs font-medium text-slate-700 mt-1">
              {overall?.summaryText ||
                `${candidate?.name || 'Candidate'} scored ${overall?.percentage ?? 0}% (${overall?.totalScore ?? 0}/${overall?.maxScore ?? 0}) (${overallBand} proficiency band).`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className="text-sm font-extrabold"
              style={{ color: overallBandStyle.hex }}
            >
              {overallBand} ({overall?.percentage ?? 0}%)
            </span>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 print:mb-2">
            <div>
              <h2 className="text-base print:text-sm font-extrabold text-slate-900">
                Competency Snapshot
              </h2>
              <p className="text-xs text-slate-500">
                Section-wise &amp; coding program scores mapped to HACKPRO proficiency bands
              </p>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              <span className="text-rose-600">Low</span>
              <span>•</span>
              <span className="text-amber-600">Marginal</span>
              <span>•</span>
              <span className="text-indigo-600">Average</span>
              <span>•</span>
              <span className="text-[#3760F8]">Good</span>
              <span>•</span>
              <span className="text-emerald-600">Outstanding</span>
            </div>
          </div>

          {competencies.length === 0 ? (
            <div className="text-xs text-slate-500 italic py-4 text-center border border-dashed border-slate-200 rounded-[8px]">
              No competency sections recorded for this contest.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-[8px] overflow-hidden">
              {competencies.map((comp) => {
                const pct = Math.max(0, Math.min(100, Number(comp?.percentage) || 0));
                const band = String(comp?.band || 'Low');
                const style = BAND_STYLES[band] || BAND_STYLES.Low;
                const totalCases = Number(comp?.totalCases) || 0;
                const passedCases = Number(comp?.passedCases) || 0;
                const hasTestCases = totalCases > 0;
                const barPct = hasTestCases
                  ? Math.max(0, Math.min(100, Math.round((passedCases / totalCases) * 100)))
                  : pct;
                return (
                  <div
                    key={comp.key || comp.label}
                    className="grid grid-cols-12 print:grid-cols-12 gap-3 print:gap-2 items-center px-4 py-3 print:px-3 print:py-2 bg-white"
                  >
                    <div className="col-span-12 sm:col-span-4 print:col-span-4 min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{comp.label}</div>
                      {comp.description && (
                        <div className="text-[11px] text-slate-500 truncate">{comp.description}</div>
                      )}
                    </div>

                    <div className="col-span-9 sm:col-span-6 print:col-span-6">
                      <AnimatedBar
                        pct={barPct}
                        color={hasTestCases ? '#10b981' : style.hex}
                        className="h-2.5"
                      />
                      {hasTestCases && (
                        <div className="mt-1 text-[10px] font-medium text-slate-500 tabular-nums">
                          {passedCases}/{totalCases} test cases passed
                        </div>
                      )}
                    </div>

                    <div className="col-span-3 sm:col-span-2 print:col-span-2 text-right">
                      <div className="text-xs font-extrabold text-slate-900">
                        {pct}%{' '}
                        <span className="text-[11px] font-semibold text-slate-500">
                          ({comp.score}/{comp.maxScore})
                        </span>
                      </div>
                      <div className="text-[10px] font-bold" style={{ color: style.hex }}>
                        {band}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* SECTION 1B: Spoken Self-Explanation (Viva) Recordings, Transcripts & Keyword Scoring */}
      <section
        id="report-viva"
        className="scroll-mt-24 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] p-6 print:p-4 space-y-4 print:shadow-none print:rounded-[8px] print-avoid-break"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base print:text-sm font-extrabold text-slate-900">
              Code Self-Explanation (Viva) Evaluation
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Recorded single-take video, speech-to-text transcript, matched keywords, and assigned explanation marks.
            </p>
          </div>
          <span className="px-3 py-1 rounded-[8px] bg-[#EEF2FF]/90 text-[#3760F8] text-xs font-semibold tabular-nums">
            {(Array.isArray((report as any)?.vivaEvaluations) ? (report as any).vivaEvaluations.length : 0)} Recording{(Array.isArray((report as any)?.vivaEvaluations) && (report as any).vivaEvaluations.length === 1) ? '' : 's'}
          </span>
        </div>

        {!Array.isArray((report as any)?.vivaEvaluations) || (report as any).vivaEvaluations.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-slate-200 bg-[#F7F8FC]/60 p-6 text-center space-y-1">
            <p className="text-xs font-semibold text-slate-700">
              No Viva self-explanation recording saved for this attempt.
            </p>
            <p className="text-[11px] text-slate-500">
              Recordings appear here automatically after a candidate completes and saves a Vibe Coding Viva explanation.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {(report as any).vivaEvaluations.map((v: any) => (
              <div
                key={v.questionId}
                className="rounded-[10px] border border-[#E0E1F5] bg-[#F7F8FC]/60 p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
              >
                {/* Left: Video Recording */}
                <div className="lg:col-span-5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">{v.questionTitle}</span>
                    <span className="px-2.5 py-1 rounded-[8px] bg-emerald-50/80 text-emerald-700 text-[11px] font-semibold tabular-nums shrink-0">
                      {v.vivaMarksEarned} / {v.maxVivaMarks} marks ({v.vivaWeightPercent}%)
                    </span>
                  </div>
                  {v.videoUrl ? (
                    <video
                      src={resolveMediaUrl(v.videoUrl)}
                      controls
                      preload="metadata"
                      className="w-full aspect-video rounded-[8px] bg-slate-900 border border-slate-200"
                    />
                  ) : (
                    <div className="w-full aspect-video rounded-[8px] bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-500 p-4 text-center">
                      Video clip unavailable (R2 storage not configured or upload skipped).
                    </div>
                  )}
                  <div className="text-[10.5px] text-slate-500 flex items-center justify-between gap-2">
                    <span>Mode: <strong className="text-slate-700">{v.evaluationMode}</strong></span>
                    {v.evaluatedAt && (
                      <span>{new Date(v.evaluatedAt).toLocaleString()}</span>
                    )}
                  </div>
                </div>

                {/* Right: Transcript + Matched/Missing Keywords + Score Breakdown */}
                <div className="lg:col-span-7 space-y-3">
                  {v.prompt && (
                    <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-[8px] px-3 py-2">
                      <strong className="text-slate-800">Prompt:</strong> {v.prompt}
                    </div>
                  )}

                  <div className="space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block">
                      Spoken Transcript
                    </span>
                    <p className="text-xs text-slate-800 bg-white border border-slate-200 rounded-[8px] p-3 leading-relaxed whitespace-pre-wrap min-h-[56px]">
                      {v.transcript ? v.transcript : 'No speech transcript captured.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-emerald-700 block">
                        Matched Keywords ({v.matchedKeywords?.length || 0})
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {v.matchedKeywords?.length > 0 ? (
                          v.matchedKeywords.map((kw: string) => (
                            <span
                              key={kw}
                              className="px-2.5 py-1 rounded-[8px] bg-emerald-50/80 text-emerald-700 text-[11px] font-semibold"
                            >
                              {kw}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-400">None matched</span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-rose-700 block">
                        Missing Keywords ({v.missingKeywords?.length || 0})
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {v.missingKeywords?.length > 0 ? (
                          v.missingKeywords.map((kw: string) => (
                            <span
                              key={kw}
                              className="px-2.5 py-1 rounded-[8px] bg-rose-50/80 text-rose-600 text-[11px] font-semibold"
                            >
                              {kw}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-emerald-600 font-medium">All concepts covered</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 bg-white border border-slate-200 rounded-[8px] px-3 py-2">
                    <span>Keyword Match: <strong className="text-slate-900">{Math.round((v.keywordRatio || 0) * 100)}%</strong></span>
                    {v.aiSemanticScore !== null && v.aiSemanticScore !== undefined && (
                      <span>AI Semantic Check: <strong className="text-slate-900">{Math.round(Number(v.aiSemanticScore) * 100)}%</strong></span>
                    )}
                    <span>Final Viva Score: <strong className="text-[#3760F8]">{v.vivaMarksEarned} / {v.maxVivaMarks}</strong></span>
                  </div>

                  {v.reviewerNote && (
                    <p className="text-[11px] text-slate-600 italic">
                      Note: {v.reviewerNote}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 2: AI Proctor Eye Telemetry */}
      <section
        id="report-proctoring"
        className="scroll-mt-24 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] p-6 print:p-4 space-y-5 print:space-y-3.5 print:shadow-none print:rounded-[8px] print-avoid-break"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base print:text-sm font-extrabold text-slate-900">
              AI Proctor Eye &amp; Integrity Telemetry
            </h2>
            <p className="text-xs text-slate-500">
              Real-time webcam gaze/face verification, environment noise, object checks, and browser focus enforcement
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-[8px] text-[11px] font-semibold bg-emerald-50/80 text-emerald-700 tabular-nums">
              Clean: {cleanItems.length}
            </span>
            <span className="px-3 py-1 rounded-[8px] text-[11px] font-semibold bg-rose-50/80 text-rose-600 tabular-nums">
              High: {severityCounts.high || 0}
            </span>
            <span className="px-3 py-1 rounded-[8px] text-[11px] font-semibold bg-amber-50/80 text-amber-700 tabular-nums">
              Medium: {severityCounts.medium || 0}
            </span>
            <span className="px-3 py-1 rounded-[8px] text-[11px] font-semibold bg-sky-50/80 text-sky-700 tabular-nums">
              Low: {severityCounts.low || 0}
            </span>
          </div>
        </div>

        {/* Violation Scale + Window Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-4 print:gap-3 items-stretch">
          <div className="sm:col-span-7 print:col-span-7 rounded-[8px] border border-slate-200/80 bg-[#F7F8FC]/60 p-4 print:p-3 flex flex-col justify-between gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wide">
                Violation Risk Index
              </span>
              <span
                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold tabular-nums ${
                  riskRating === 'Low'
                    ? 'bg-emerald-50/80 text-emerald-700'
                    : riskRating === 'Medium'
                    ? 'bg-amber-50/80 text-amber-700'
                    : 'bg-rose-50/80 text-rose-600'
                }`}
              >
                {violationScale.toFixed(1)} / 5.0 • {riskRating === 'Low' ? 'Low Risk (Clean)' : `${riskRating} Risk`}
              </span>
            </div>

            <div className="space-y-1.5">
              <AnimatedBar
                pct={violationScalePct}
                color={
                  riskRating === 'Low'
                    ? '#10b981'
                    : riskRating === 'Medium'
                    ? '#f59e0b'
                    : '#ef4444'
                }
                className="h-2.5 bg-slate-200/70"
              />
              <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 tabular-nums">
                <span>0.0 Clean</span>
                <span>2.5 Moderate</span>
                <span>5.0 Severe</span>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              {proctoring?.violationRatingDescription ||
                'Composite proctoring integrity index calibrated across high, medium, and low severity telemetry events.'}
            </p>
          </div>

          <div className="sm:col-span-5 print:col-span-5 grid grid-cols-2 print:grid-cols-2 gap-3 print:gap-2">
            <div className="rounded-[8px] border border-slate-200/90 bg-[#F7F8FC]/70 p-3.5 print:p-2.5 flex flex-col justify-center">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                Violation Flags
              </div>
              <div className="text-2xl print:text-xl font-extrabold text-slate-900 mt-1">
                {proctoring?.violationWindowCount ?? 0}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Distinct irregular intervals
              </div>
            </div>

            <div className="rounded-[8px] border border-slate-200/90 bg-[#F7F8FC]/70 p-3.5 print:p-2.5 flex flex-col justify-center">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                Flagged Duration
              </div>
              <div className="text-2xl print:text-xl font-extrabold text-slate-900 mt-1">
                {proctoring?.flaggedMinutes ?? 0}{' '}
                <span className="text-xs font-bold text-slate-500">min</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Estimated anomaly window
              </div>
            </div>
          </div>
        </div>

        {/* Alerts Summary */}
        {alerts.length > 0 ? (
          <div className="rounded-[8px] border border-amber-200 bg-amber-50/90 p-3.5 print:p-2.5 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-0.5">
              <div className="font-extrabold">Proctoring Flags Observed</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {alerts.map((msg, idx) => (
                  <li key={idx}>{msg}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <div className="rounded-[8px] bg-emerald-50/80 p-3.5 print:p-2.5 flex items-center gap-2.5 text-xs text-emerald-700 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            Clean proctoring record — all AI webcam, audio, object, and browser integrity checks passed without violations.
          </div>
        )}

        {/* 7 Telemetry Parameters Grid */}
        {parameters.length > 0 && (
          <div>
            <div className="text-xs font-extrabold text-slate-800 uppercase tracking-wide mb-2">
              Integrity Parameter Breakdown
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 print:grid-cols-7 gap-2.5 print:gap-1.5">
              {parameters.map((param) => {
                const paramScore = Math.max(0, Math.min(5, Number(param?.score) || 0));
                const barPct = Math.round((paramScore / 5) * 100);
                const barColor =
                  paramScore >= 3.0 || (param.highCount ?? 0) >= 2
                    ? '#ef4444'
                    : paramScore > 0 || (param.count ?? 0) > 0
                      ? '#f59e0b'
                      : '#10b981';
                return (
                  <div
                    key={param.key || param.label}
                    className="rounded-[8px] border border-slate-200/90 bg-[#F7F8FC]/60 p-2.5 print:p-2 flex flex-col justify-between gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-slate-600">
                      <TimelineTypeIcon type={param.key || param.label} />
                      <span className="text-[11px] font-extrabold text-slate-900">
                        {param.count ?? 0}x
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-slate-800 leading-tight line-clamp-2 min-h-[28px]">
                      {param.label}
                    </div>
                    <div>
                      <AnimatedBar pct={barPct} color={barColor} className="h-1.5 bg-slate-200/70" />
                      <div className="flex justify-between text-[9px] font-semibold text-slate-500 mt-1">
                        <span>H:{param.highCount ?? 0}</span>
                        <span>M:{param.mediumCount ?? 0}</span>
                        <span>L:{param.lowCount ?? 0}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2B: Captured Random Clean Frames (Green) + Violated Frames & 30s Before/After Videos */}
      <section
        id="report-timeline"
        className="scroll-mt-24 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] p-6 print:p-4 space-y-4 print:space-y-3 print:shadow-none print:rounded-[8px]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base print:text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#3760F8]" />
              Webcam Snapshots &amp; 30s Pre/Post-Violation Video Gallery ({timeline.length})
            </h2>
            <p className="text-xs text-slate-500">
              Combines up to 30 randomly sampled clean checks (<strong className="text-emerald-700">Green</strong>) and all flagged violations (<strong className="text-rose-700">Red / Amber</strong>) with 30s before &amp; 30s after clips.
            </p>
          </div>

          <div className="flex items-center bg-slate-100 p-1 rounded-[8px] border border-slate-200 text-xs font-bold print:hidden">
            <button
              type="button"
              onClick={() => setTimelineFilter('all')}
              className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                timelineFilter === 'all' ? 'bg-white text-[#3760F8] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({timeline.length})
            </button>
            <button
              type="button"
              onClick={() => setTimelineFilter('clean')}
              className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                timelineFilter === 'clean' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Verified Green ({cleanItems.length})
            </button>
            <button
              type="button"
              onClick={() => setTimelineFilter('violations')}
              className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                timelineFilter === 'violations' ? 'bg-white text-rose-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Violations ({violationItems.length})
            </button>
          </div>
        </div>

        {/* Legend Strip */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-300">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            Verified Compliant Frame (Correct)
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-300">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
            High Severity Violation
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-300">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            Medium / Low Violation
          </span>
        </div>

        {filteredTimeline.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
            No proctoring captures match this filter yet.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 print:grid-cols-5 gap-3 print:gap-2">
            {filteredTimeline.map((ev, idx) => {
              const isClean = ev?.severity === 'clean' || ev?.type === 'periodic_check' || ev?.isViolation === false;
              const sev = String(ev?.severity || 'low').toLowerCase();
              const cardBorder = isClean
                ? 'border-2 border-emerald-500 bg-emerald-50/35 hover:shadow-emerald-100'
                : sev === 'high'
                  ? 'border-2 border-rose-500 bg-rose-50/45 hover:shadow-rose-100'
                  : 'border-2 border-amber-500 bg-amber-50/45 hover:shadow-amber-100';
              const badgeClass = isClean
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                : sev === 'high'
                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                  : 'bg-amber-100 text-amber-900 border-amber-300';
              const badgeText = isClean
                ? 'Verified'
                : sev === 'high'
                  ? 'High Risk'
                  : sev === 'medium'
                    ? 'Medium'
                    : 'Low';

              const imgUrl = resolveMediaUrl(ev?.evidenceUrl);
              const hasBefore = Boolean(ev?.clipBeforeUrl);
              const hasAfter = Boolean(ev?.clipAfterUrl);
              const hasAnyVideo = hasBefore || hasAfter || Boolean(ev?.clipUrl);

              return (
                <button
                  key={ev?.id || idx}
                  type="button"
                  onClick={() => setSelectedEvidence(ev)}
                  className={`group text-left rounded-[8px] ${cardBorder} hover:shadow-md transition-all overflow-hidden flex flex-col print-avoid-break cursor-pointer`}
                >
                  <div className="relative aspect-video w-full bg-slate-100 overflow-hidden flex items-center justify-center">
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={ev?.label || 'Webcam capture'}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1 text-slate-500 p-2">
                        <TimelineTypeIcon type={ev?.type || ev?.label} />
                        <span className="text-[10px] font-semibold">Telemetry Event</span>
                      </div>
                    )}

                    {/* Top status dot */}
                    <span
                      className={`absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold shadow-xs ${
                        isClean ? 'bg-emerald-600 text-white' : sev === 'high' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
                      }`}
                    >
                      {isClean ? 'OK' : 'FLAG'}
                    </span>

                    {hasAnyVideo && (
                      <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900/85 text-white text-[9px] font-bold">
                        <Video className="w-2.5 h-2.5" />
                        {hasBefore && hasAfter ? '±30s Video' : 'Video Clip'}
                      </span>
                    )}
                  </div>

                  <div className="p-2.5 print:p-1.5 space-y-1 flex-1 flex flex-col justify-between bg-white/85">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold border ${badgeClass}`}
                      >
                        {badgeText}
                      </span>
                      <span className="text-[10px] font-medium text-slate-500">
                        {formatTimeOnly(ev?.timestamp)}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-slate-800 leading-snug line-clamp-2">
                      {ev?.label || ev?.type || 'Proctoring Check'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 3: Competency Result Breakdown */}
      <section
        id="report-competency"
        className="scroll-mt-24 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] p-6 print:p-4 space-y-4 print:space-y-3 print:shadow-none print:rounded-[8px]"
      >
        <div>
          <h2 className="text-base print:text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#3760F8]" />
            Competency Result Breakdown
          </h2>
          <p className="text-xs text-slate-500">
            Detailed question attempt counts, test case pass metrics, and evaluation verdicts per section
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4 print:gap-3">
          {competencies.map((comp) => {
            const pct = Math.max(0, Math.min(100, Number(comp?.percentage) || 0));
            const band = String(comp?.band || 'Low');
            const style = BAND_STYLES[band] || BAND_STYLES.Low;
            const isCoding = comp?.totalCases !== undefined || comp?.passedCases !== undefined;

            return (
              <div
                key={comp.key || comp.label}
                className="rounded-[8px] border border-slate-200/90 bg-[#F7F8FC]/50 p-4 print:p-3 space-y-2.5 print-avoid-break"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-slate-900 truncate">
                      {comp.label}
                    </h3>
                    {comp.description && (
                      <p className="text-[11px] text-slate-500 line-clamp-2">{comp.description}</p>
                    )}
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border shrink-0 ${style.badge}`}
                  >
                    {band}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span>
                    Score: <strong className="text-slate-900">{comp.score} / {comp.maxScore}</strong>
                  </span>
                  <span style={{ color: style.hex }}>{pct}%</span>
                </div>

                <AnimatedBar pct={pct} color={style.hex} className="h-2.5 bg-slate-200/70" />

                <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  {isCoding ? (
                    <>
                      <span>
                        Test Cases:{' '}
                        <strong className="text-slate-800">
                          {comp.passedCases ?? 0}/{comp.totalCases ?? 0}
                        </strong>
                      </span>
                      {comp.verdict && (
                        <span>
                          Verdict: <strong className="text-slate-800">{comp.verdict}</strong>
                        </span>
                      )}
                      {comp.language && (
                        <span>
                          Lang: <strong className="text-slate-800 uppercase">{comp.language}</strong>
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      {comp.totalQuestions !== undefined && (
                        <span>
                          Questions: <strong className="text-slate-800">{comp.totalQuestions}</strong>
                        </span>
                      )}
                      {comp.attempted !== undefined && (
                        <span>
                          Attempted: <strong className="text-slate-800">{comp.attempted}</strong>
                        </span>
                      )}
                      {comp.correct !== undefined && (
                        <span>
                          Correct: <strong className="text-slate-800">{comp.correct}</strong>
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 4: About Report & Methodology */}
      <section
        id="report-about"
        className="scroll-mt-24 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] p-6 print:p-4 space-y-3 print:shadow-none print:rounded-[8px] print-avoid-break"
      >
        <h2 className="text-base print:text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Info className="w-4 h-4 text-[#3760F8]" />
          About This Report &amp; Scoring Methodology
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 print:gap-3 text-xs text-slate-600 leading-relaxed">
          <div className="rounded-[8px] bg-[#F7F8FC] border border-slate-200/70 p-3.5 print:p-2.5 space-y-1">
            <div className="font-extrabold text-slate-800">Proficiency Band Classification</div>
            <p>
              Scores combine auto-graded MCQs, output-based Fill in the Blanks, and sandboxed coding test cases:
              <span className="font-semibold text-emerald-700"> Outstanding (85–100%)</span>,{' '}
              <span className="font-semibold text-[#3760F8]">Good (70–84%)</span>,{' '}
              <span className="font-semibold text-indigo-700">Average (55–69%)</span>,{' '}
              <span className="font-semibold text-amber-700">Marginal (40–54%)</span>, and{' '}
              <span className="font-semibold text-rose-700">Low (&lt;40%)</span>.
            </p>
          </div>
          <div className="rounded-[8px] bg-[#F7F8FC] border border-slate-200/70 p-3.5 print:p-2.5 space-y-1">
            <div className="font-extrabold text-slate-800">AI Proctoring &amp; Evidence Archiving</div>
            <p>
              HACKPRO AI Proctor Eye captures up to 30 random compliant baseline checks alongside any flagged face,
              gaze, object, noise, or tab violation. Violations record both a 30-second pre-incident buffer and a
              30-second post-incident stream stored securely in Cloudflare R2 for audit inspection.
            </p>
          </div>
        </div>
      </section>

      {/* Floating Back to Top Button (on-screen only) */}
      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-6 right-6 z-30 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-lg transition-all print:hidden cursor-pointer"
        >
          <ArrowUp className="w-3.5 h-3.5" />
          Back to Top
        </button>
      )}

      {/* Evidence Inspection Modal with 30s Before & 30s After Video Players */}
      {selectedEvidence && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
          onClick={() => setSelectedEvidence(null)}
        >
          <div
            className="bg-white rounded-[10px] border border-slate-200 max-w-4xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const isClean =
                selectedEvidence?.severity === 'clean' ||
                selectedEvidence?.type === 'periodic_check' ||
                selectedEvidence?.isViolation === false;
              const imgUrl = resolveMediaUrl(selectedEvidence?.evidenceUrl);
              const beforeUrl = resolveMediaUrl(selectedEvidence?.clipBeforeUrl);
              const afterUrl = resolveMediaUrl(selectedEvidence?.clipAfterUrl);
              const legacyClipUrl = !beforeUrl && !afterUrl ? resolveMediaUrl(selectedEvidence?.clipUrl) : '';

              return (
                <>
                  <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                          isClean
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {isClean ? 'Verified Compliant' : `Violation (${String(selectedEvidence?.severity || 'medium').toUpperCase()})`}
                      </span>
                      <span className="text-sm font-extrabold text-slate-900">
                        {selectedEvidence?.label || selectedEvidence?.type || 'Proctoring Evidence'}
                      </span>
                      <span className="text-xs text-slate-500">
                        • {formatDateTime(selectedEvidence?.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedEvidence(null)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
                    {imgUrl && (
                      <div className="rounded-[8px] overflow-hidden border border-slate-200 bg-slate-950">
                        <img
                          src={imgUrl}
                          alt={selectedEvidence?.label || 'Captured Frame'}
                          className="w-full max-h-[320px] object-contain mx-auto"
                        />
                      </div>
                    )}

                    {(beforeUrl || afterUrl) && (
                      <div className={`grid gap-4 ${beforeUrl && afterUrl ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
                        {beforeUrl && (
                          <div className="space-y-1.5 rounded-[8px] border border-slate-200 bg-[#F7F8FC] p-3">
                            <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                              <Rewind className="w-3.5 h-3.5 text-[#3760F8]" />
                              30 Seconds Before Violation
                            </div>
                            <video
                              src={beforeUrl}
                              controls
                              className="w-full rounded-lg border border-slate-200 bg-slate-950 max-h-[260px]"
                            />
                          </div>
                        )}

                        {afterUrl && (
                          <div className="space-y-1.5 rounded-[8px] border border-slate-200 bg-[#F7F8FC] p-3">
                            <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                              <FastForward className="w-3.5 h-3.5 text-rose-600" />
                              30 Seconds After Violation
                            </div>
                            <video
                              src={afterUrl}
                              controls
                              className="w-full rounded-lg border border-slate-200 bg-slate-950 max-h-[260px]"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {legacyClipUrl && (
                      <div className="space-y-1.5 rounded-[8px] border border-slate-200 bg-[#F7F8FC] p-3">
                        <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                          <Video className="w-3.5 h-3.5 text-[#3760F8]" />
                          Recorded Audio/Video Clip
                        </div>
                        <video
                          src={legacyClipUrl}
                          controls
                          className="w-full rounded-[8px] border border-slate-200 bg-slate-950 max-h-[280px]"
                        />
                      </div>
                    )}

                    {selectedEvidence?.details && (
                      <div className="rounded-[8px] bg-[#F7F8FC] border border-slate-200 p-3 text-xs text-slate-700">
                        <strong className="text-slate-900">Telemetry Details:</strong>{' '}
                        {typeof selectedEvidence.details === 'string'
                          ? selectedEvidence.details
                          : selectedEvidence.details?.reason || JSON.stringify(selectedEvidence.details)}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteReportMutation.mutate()}
        loading={deleteReportMutation.isPending}
        danger
        title="Delete Candidate Report & Reset Everywhere?"
        confirmLabel="Delete & Reset Everywhere"
        message={`Permanently delete the report for ${candidate?.name || 'this candidate'}? This removes their report, proctoring captures/events, attempt, answers, submissions, leaderboard score, and resets attendance to Absent.`}
      />
    </div>
  );
}
