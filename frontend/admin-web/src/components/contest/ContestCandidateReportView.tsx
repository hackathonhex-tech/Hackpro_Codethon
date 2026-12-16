'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { proctoringApi, resolveMediaUrl } from '@/lib/api';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import {
  ArrowLeft,
  Printer,
  Eye,
  BarChart3,
  Award,
  Info,
  AlertTriangle,
  Volume2,
  MicOff,
  Camera,
  Smartphone,
  Users,
  MonitorOff,
  Clock,
  ShieldCheck,
  Video,
} from 'lucide-react';

interface ReportTabKey {
  key: 'snapshot' | 'proctoring' | 'competency' | 'about';
  label: string;
  icon: any;
}

const REPORT_TABS: ReportTabKey[] = [
  { key: 'snapshot', label: 'Overall Snapshot', icon: Award },
  { key: 'proctoring', label: 'AI Proctor Eye', icon: Eye },
  { key: 'competency', label: 'Competency Result', icon: BarChart3 },
  { key: 'about', label: 'About Report', icon: Info },
];

function formatDuration(secs: number) {
  if (!secs || secs <= 0) return '—';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
}

function OverallGauge({ percentage, band, scoreText }: { percentage: number; band: string; scoreText: string }) {
  // Map 0..100% onto semicircle angle -90deg (left) to +90deg (right)
  const clamped = Math.max(0, Math.min(100, percentage));
  const angleDeg = -90 + (clamped / 100) * 180;
  const angleRad = ((angleDeg - 90) * Math.PI) / 180;
  const cx = 110;
  const cy = 96;
  const r = 62;
  const nx = cx + r * Math.cos(angleRad);
  const ny = cy + r * Math.sin(angleRad);

  const bandColor =
    band === 'Outstanding' || band === 'Good'
      ? 'text-emerald-700'
      : band === 'Average' || band === 'Marginal'
        ? 'text-amber-600'
        : 'text-rose-600';

  return (
    <div className="flex flex-col items-center bg-slate-50/90 border border-slate-200/80 rounded-2xl px-4 py-3 min-w-[210px]">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Overall Result</span>
      <svg viewBox="0 0 220 118" className="w-44 h-24 mt-1 overflow-visible">
        {/* Red (0-40%) */}
        <path
          d="M 30 96 A 80 80 0 0 1 85.3 20"
          fill="none"
          stroke="#EF4444"
          strokeWidth="16"
          strokeLinecap="butt"
        />
        {/* Amber (40-70%) */}
        <path
          d="M 88 19.1 A 80 80 0 0 1 157 31.3"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="16"
          strokeLinecap="butt"
        />
        {/* Green (70-100%) */}
        <path
          d="M 159.3 33.4 A 80 80 0 0 1 190 96"
          fill="none"
          stroke="#10B981"
          strokeWidth="16"
          strokeLinecap="butt"
        />
        {/* Needle */}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#0F172A" strokeWidth="3" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r="5.5" fill="#0F172A" />
      </svg>
      <div className="text-center -mt-1">
        <span className={`text-sm font-extrabold ${bandColor}`}>{band}</span>
        <span className="text-xs font-mono text-slate-500 ml-1.5">
          ({clamped}% &bull; {scoreText})
        </span>
      </div>
    </div>
  );
}

function TimelineTypeIcon({ type }: { type: string }) {
  if (type === 'audio_noise') return <Volume2 className="w-3.5 h-3.5 text-white" />;
  if (type === 'audio_mute') return <MicOff className="w-3.5 h-3.5 text-white" />;
  if (type === 'object_detected') return <Smartphone className="w-3.5 h-3.5 text-white" />;
  if (type === 'multiple_faces') return <Users className="w-3.5 h-3.5 text-white" />;
  if (type === 'multiple_login') return <MonitorOff className="w-3.5 h-3.5 text-white" />;
  return <Camera className="w-3.5 h-3.5 text-white" />;
}

export function ContestCandidateReportView({
  contestId,
  attemptId,
  onBack,
}: {
  contestId: string;
  attemptId: string;
  onBack: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'snapshot' | 'proctoring' | 'competency' | 'about'>('snapshot');
  const [selectedEvidence, setSelectedEvidence] = useState<any | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['candidate-report', contestId, attemptId],
    queryFn: () => proctoringApi.getCandidateReport(contestId, attemptId),
    enabled: Boolean(contestId && attemptId),
  });

  const report = data as any;

  const handlePrintPdf = () => {
    if (typeof window === 'undefined') return;
    const prevTitle = document.title;
    const safeName = String(report?.candidate?.name || 'Candidate').replace(/[^a-zA-Z0-9_-]/g, '_');
    document.title = `HACKPRO_Report_${safeName}`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Spinner size="lg" />
        <p className="text-xs font-semibold text-slate-500">Generating Candidate Analytics &amp; Proctoring Report...</p>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
        <p className="text-sm font-bold text-slate-800">Report Not Found</p>
        <Button size="sm" variant="outline" onClick={onBack} leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
          Back to Candidate List
        </Button>
      </div>
    );
  }

  const { contest, candidate, overall, competencies, proctoring } = report;
  const assessedDate = candidate.startedAt
    ? new Date(candidate.startedAt).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  const violationScalePct = Math.min(100, Math.max(0, (Number(proctoring.violationScale || 0) / 5) * 100));

  return (
    <div className="space-y-6 print:space-y-4">
      {/* Top Toolbar (Hidden on Print) */}
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Button
          size="sm"
          variant="outline"
          onClick={onBack}
          leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
        >
          All Candidate Reports
        </Button>

        <Button
          size="sm"
          onClick={handlePrintPdf}
          leftIcon={<Printer className="w-3.5 h-3.5" />}
        >
          Print / Download PDF
        </Button>
      </div>

      {/* Candidate Banner + Overall Result Gauge */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4 min-w-0">
          {candidate.baselineFaceUrl ? (
            <img
              src={resolveMediaUrl(candidate.baselineFaceUrl)}
              alt={candidate.name}
              className="w-20 h-20 rounded-2xl object-cover border-2 border-[#3760F8]/30 shadow-xs shrink-0 bg-slate-100"
            />
          ) : (
            <div className="w-20 h-20 rounded-2xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#3760F8] flex items-center justify-center text-2xl font-extrabold shrink-0">
              {String(candidate.name || 'C')[0]?.toUpperCase()}
            </div>
          )}

          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#EEF2FF] text-[#3760F8]">
                {contest.title}
              </span>
              <Badge
                color={
                  proctoring.violationRating === 'High'
                    ? 'red'
                    : proctoring.violationRating === 'Medium'
                      ? 'yellow'
                      : 'green'
                }
                dot
              >
                Proctoring: {proctoring.violationRating} Risk
              </Badge>
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight truncate">{candidate.name}</h2>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                Candidate ID: <strong className="font-mono text-slate-800">{candidate.rollNumber || '—'}</strong>
              </span>
              {candidate.email && <span>{candidate.email}</span>}
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400" />
                Assessed: <strong className="text-slate-700">{assessedDate}</strong>
              </span>
              <span>
                Time Taken: <strong className="font-mono text-slate-800">{formatDuration(candidate.completionTimeSeconds)}</strong>
              </span>
            </div>
          </div>
        </div>

        <OverallGauge
          percentage={overall.percentage}
          band={overall.band}
          scoreText={`${overall.totalScore}/${overall.maxScore}`}
        />
      </div>

      {/* Interactive Report Navigation Tabs (Hidden when printing; all sections render on print) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 print:hidden">
        {REPORT_TABS.map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`flex items-center justify-center gap-2 px-4 py-3 rounded-2xl text-xs font-bold border transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#3760F8] text-white border-[#3760F8] shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-[#3760F8]'}`} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ===================== TAB 1: OVERALL SNAPSHOT ===================== */}
      <section className={`space-y-6 ${activeTab === 'snapshot' ? 'block' : 'hidden print:block'}`}>
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 space-y-2">
          <h3 className="text-sm font-bold text-[#3760F8] uppercase tracking-wider">Candidate&apos;s Overall Result</h3>
          <p className="text-sm text-slate-700 leading-relaxed">{overall.summaryText}</p>
        </div>

        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">Competency Snapshot</h3>
              <p className="text-xs text-slate-500">Section-wise &amp; coding program scores mapped to HACKPRO performance bands</p>
            </div>
            <div className="hidden md:flex items-center gap-6 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              <span>Low</span>
              <span>Marginal</span>
              <span>Average</span>
              <span>Good</span>
              <span>Outstanding</span>
            </div>
          </div>

          {competencies.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No scored sections recorded yet.</p>
          ) : (
            <div className="space-y-4">
              {competencies.map((comp: any) => {
                const barColor =
                  comp.percentage >= 70
                    ? 'bg-emerald-500'
                    : comp.percentage >= 40
                      ? 'bg-amber-500'
                      : 'bg-rose-500';
                return (
                  <div key={comp.key} className="grid grid-cols-1 md:grid-cols-12 items-center gap-3">
                    <div className="md:col-span-3">
                      <p className="text-xs font-bold text-slate-800">{comp.label}</p>
                      <p className="text-[11px] text-slate-500 truncate">{comp.description}</p>
                    </div>
                    <div className="md:col-span-1 text-left md:text-right">
                      <span className="text-sm font-extrabold font-mono text-slate-900">{comp.percentage}%</span>
                    </div>
                    <div className="md:col-span-8">
                      <div className="w-full h-5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/70 relative">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                          style={{ width: `${Math.max(2, comp.percentage)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ===================== TAB 2: AI PROCTOR EYE ===================== */}
      <section className={`space-y-6 ${activeTab === 'proctoring' ? 'block' : 'hidden print:block print:break-before-page'}`}>
        {/* Violation Scale + Summary Boxes */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">AI Proctor Eye &amp; Violation Scale</h3>
              <p className="text-xs text-slate-500">Aggregated index across webcam AI, audio noise, browser locks, and session telemetry</p>
            </div>
            <Badge
              color={
                proctoring.violationRating === 'High'
                  ? 'red'
                  : proctoring.violationRating === 'Medium'
                    ? 'yellow'
                    : 'green'
              }
            >
              {proctoring.violationRatingRange}
            </Badge>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-8 space-y-2">
              <div className="relative pt-6 pb-2">
                {/* Pointer Marker */}
                <div
                  className="absolute top-0 -translate-x-1/2 flex flex-col items-center"
                  style={{ left: `${violationScalePct}%` }}
                >
                  <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-mono font-bold shadow-xs">
                    {proctoring.violationScale}
                  </span>
                  <div className="w-0 h-0 border-l-4 border-r-4 border-t-4 border-l-transparent border-r-transparent border-t-slate-900" />
                </div>
                <div className="h-4 rounded-full w-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-600 shadow-inner" />
                <div className="flex justify-between text-[11px] font-bold text-slate-500 mt-1.5">
                  <span>0 (Fair)</span>
                  <span>1</span>
                  <span>2</span>
                  <span>3 (Medium)</span>
                  <span>4</span>
                  <span className="text-rose-600">5 (Unacceptable)</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-4 grid grid-cols-2 gap-3">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-center">
                <span className="text-[11px] font-bold text-slate-500 uppercase">Violation Windows</span>
                <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                  {proctoring.violationWindowCount}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-center">
                <span className="text-[11px] font-bold text-slate-500 uppercase">Flagged Time</span>
                <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                  {proctoring.flaggedMinutes} <span className="text-xs font-sans font-semibold text-slate-500">min</span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
            <p className="text-xs font-extrabold text-slate-900">{proctoring.violationRatingRange}</p>
            <p className="text-xs text-slate-600 leading-relaxed">{proctoring.violationRatingDescription}</p>
          </div>
        </div>

        {/* 7 Violation Parameter Vertical Meters */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 space-y-5">
          <h3 className="text-base font-extrabold text-slate-900 tracking-tight">Violation Parameters</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
            {proctoring.parameters.map((param: any) => {
              const fillPct = Math.min(100, Math.round((param.score / 5) * 100));
              const barBg =
                param.score > 3
                  ? 'bg-rose-500'
                  : param.score > 1
                    ? 'bg-amber-500'
                    : param.score > 0
                      ? 'bg-[#3760F8]'
                      : 'bg-slate-200';
              return (
                <div
                  key={param.key}
                  className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3 flex flex-col items-center text-center gap-2"
                >
                  <div className="w-7 h-24 rounded-full bg-slate-200/80 overflow-hidden flex flex-col justify-end p-0.5">
                    <div
                      className={`w-full rounded-full transition-all duration-500 ${barBg}`}
                      style={{ height: `${Math.max(4, fillPct)}%` }}
                    />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold font-mono text-slate-900">{param.score.toFixed(2)}</div>
                    <div className="text-[11px] font-bold text-slate-700 leading-tight">{param.label}</div>
                    <div className="text-[10px] text-slate-400">{param.count} event(s)</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Candidate Images & Timeline Evidence Gallery */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">Candidate Images &amp; Timeline</h3>
              <p className="text-xs text-slate-500">Click any captured frame to inspect full screenshot or play audio/video clip</p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                High: {proctoring.severityCounts.high}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                Medium: {proctoring.severityCounts.medium}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                Low: {proctoring.severityCounts.low}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            {/* Initial Face Baseline Photo */}
            {candidate.baselineFaceUrl && (
              <button
                type="button"
                onClick={() =>
                  setSelectedEvidence({
                    label: 'Initial Calibration Face Photo',
                    timestamp: candidate.startedAt,
                    severity: 'low',
                    evidenceUrl: candidate.baselineFaceUrl,
                    details: { reason: 'Captured during candidate pre-exam identity verification.' },
                  })
                }
                className="group w-36 text-left space-y-1.5 cursor-pointer"
              >
                <div className="text-[10px] font-mono text-slate-500 text-center">
                  {candidate.startedAt ? new Date(candidate.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Start'}
                </div>
                <div className="rounded-xl border-2 border-slate-300 bg-slate-100 overflow-hidden aspect-video relative shadow-2xs group-hover:border-[#3760F8] transition-colors">
                  <img
                    src={resolveMediaUrl(candidate.baselineFaceUrl)}
                    alt="Initial baseline"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-1 left-1 bg-slate-900/80 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
                    Baseline
                  </span>
                </div>
              </button>
            )}

            {/* Chronological Violation Captures */}
            {proctoring.timeline.map((ev: any) => {
              const isHigh = ev.severity === 'high';
              const frameBorder = isHigh ? 'border-rose-500 bg-rose-50' : ev.severity === 'medium' ? 'border-amber-400 bg-amber-50' : 'border-slate-300 bg-slate-100';
              const badgeBg = isHigh ? 'bg-rose-600' : ev.severity === 'medium' ? 'bg-amber-500' : 'bg-slate-600';
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEvidence(ev)}
                  className="group w-36 text-left space-y-1.5 cursor-pointer"
                >
                  <div className="text-[10px] font-mono text-slate-500 text-center">
                    {ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'}
                  </div>
                  <div className={`rounded-xl border-2 ${frameBorder} overflow-hidden aspect-video relative shadow-2xs flex items-center justify-center group-hover:scale-[1.03] transition-transform`}>
                    {ev.evidenceUrl ? (
                      <img
                        src={resolveMediaUrl(ev.evidenceUrl)}
                        alt={ev.label}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-[10px] font-semibold text-slate-600 px-2 text-center leading-tight">
                        {ev.label}
                      </div>
                    )}
                    <div className={`absolute top-1 right-1 w-6 h-6 rounded-md ${badgeBg} flex items-center justify-center shadow-xs`}>
                      <TimelineTypeIcon type={ev.type} />
                    </div>
                    {ev.clipUrl && (
                      <span className="absolute bottom-1 left-1 bg-slate-900/80 text-white text-[9px] font-bold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                        <Video className="w-2.5 h-2.5" /> Clip
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] font-semibold text-slate-700 truncate text-center">{ev.label}</p>
                </button>
              );
            })}

            {!candidate.baselineFaceUrl && proctoring.timeline.length === 0 && (
              <div className="w-full py-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                <ShieldCheck className="w-8 h-8 text-emerald-500" />
                <span>No violation snapshots were triggered during this assessment.</span>
              </div>
            )}
          </div>

          {/* Alerts Warning Callout Box */}
          {proctoring.alerts.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <ul className="space-y-1 text-xs font-semibold text-amber-950 list-disc pl-4">
                {proctoring.alerts.map((msg: string, i: number) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* ===================== TAB 3: COMPETENCY RESULT ===================== */}
      <section className={`space-y-4 ${activeTab === 'competency' ? 'block' : 'hidden print:block print:break-before-page'}`}>
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 space-y-6">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">Competency Result Breakdown</h3>
            <p className="text-xs text-slate-500">Detailed section scores, accuracy, and coding problem test-case evaluation</p>
          </div>

          <div className="space-y-6">
            {competencies.map((comp: any) => (
              <div key={comp.key} className="p-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-extrabold text-[#3760F8]">{comp.label}</h4>
                    <p className="text-xs text-slate-600 mt-0.5">{comp.description}</p>
                  </div>
                  <Badge color={comp.percentage >= 70 ? 'green' : comp.percentage >= 40 ? 'yellow' : 'red'}>
                    {comp.band}
                  </Badge>
                </div>

                <div className="flex items-center gap-4">
                  <span className="text-2xl font-extrabold font-mono text-slate-900 min-w-[64px]">{comp.percentage}%</span>
                  <div className="flex-1 space-y-1">
                    <div className="flex justify-between text-[10px] font-bold text-slate-400 uppercase">
                      <span>Low</span>
                      <span>Marginal</span>
                      <span>Average</span>
                      <span>Good</span>
                      <span>Outstanding</span>
                    </div>
                    <div className="h-3.5 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          comp.percentage >= 70
                            ? 'bg-emerald-500'
                            : comp.percentage >= 40
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.max(2, comp.percentage)}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 pt-2 border-t border-slate-200/70 text-xs">
                  <div>
                    <span className="text-slate-500 block">Score</span>
                    <strong className="font-mono text-slate-900 text-sm">
                      {comp.score} / {comp.maxScore}
                    </strong>
                  </div>
                  {comp.totalQuestions !== undefined ? (
                    <>
                      <div>
                        <span className="text-slate-500 block">Attempted</span>
                        <strong className="font-mono text-slate-900 text-sm">
                          {comp.attempted} / {comp.totalQuestions}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Correct</span>
                        <strong className="font-mono text-slate-900 text-sm">
                          {comp.correct} / {comp.totalQuestions}
                        </strong>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <span className="text-slate-500 block">Test Cases Passed</span>
                        <strong className="font-mono text-slate-900 text-sm">
                          {comp.passedCases ?? 0} / {comp.totalCases ?? 0}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Verdict</span>
                        <strong className="font-mono text-slate-900 text-sm">{comp.verdict || '—'}</strong>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ===================== TAB 4: ABOUT REPORT ===================== */}
      <section className={`space-y-4 ${activeTab === 'about' ? 'block' : 'hidden print:block'}`}>
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 space-y-4 text-xs text-slate-600 leading-relaxed">
          <h3 className="text-base font-extrabold text-slate-900 tracking-tight">About HACKPRO Assessment &amp; Proctoring Report</h3>
          <p>
            <strong>Competency Bands:</strong> Candidate percentages per section and overall assessment are categorized into five standard proficiency bands: <strong>Low (0–39%)</strong>, <strong>Marginal (40–54%)</strong>, <strong>Average (55–69%)</strong>, <strong>Good (70–84%)</strong>, and <strong>Outstanding (85–100%)</strong>.
          </p>
          <p>
            <strong>AI Proctor Eye Telemetry:</strong> HACKPRO runs privacy-first in-browser AI checks (head movement, gaze, multiple faces, prohibited mobile/device detection, audio noise warnings, tab-switching, and multiple-login detection). Flagged snapshots and clips are stored securely in private Cloudflare R2 storage and aggregated on a <strong>0–5 Violation Scale</strong> (<em>Low 0–1</em>, <em>Medium 1–3</em>, <em>High 3–5</em>).
          </p>
        </div>
      </section>

      {/* Evidence Detail Lightbox Modal */}
      <Modal
        open={Boolean(selectedEvidence)}
        onClose={() => setSelectedEvidence(null)}
        title={selectedEvidence?.label || 'Proctoring Evidence'}
        size="lg"
      >
        {selectedEvidence && (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                Timestamp:{' '}
                <strong className="font-mono text-slate-800">
                  {selectedEvidence.timestamp ? new Date(selectedEvidence.timestamp).toLocaleString() : '—'}
                </strong>
              </span>
              <Badge
                color={
                  selectedEvidence.severity === 'high'
                    ? 'red'
                    : selectedEvidence.severity === 'medium'
                      ? 'yellow'
                      : 'gray'
                }
              >
                {selectedEvidence.severity || 'info'}
              </Badge>
            </div>

            {selectedEvidence.evidenceUrl && (
              <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-950 flex items-center justify-center">
                <img
                  src={resolveMediaUrl(selectedEvidence.evidenceUrl)}
                  alt={selectedEvidence.label}
                  className="max-h-80 object-contain"
                />
              </div>
            )}

            {selectedEvidence.clipUrl && (
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-700">Recorded Video &amp; Audio Clip</p>
                <video
                  src={resolveMediaUrl(selectedEvidence.clipUrl)}
                  controls
                  className="w-full rounded-2xl border border-slate-200 bg-black max-h-64"
                />
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
              <strong>Details:</strong> {selectedEvidence.details?.reason || JSON.stringify(selectedEvidence.details || {})}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
