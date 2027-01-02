'use client';
import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { questionStagesApi } from '@/lib/api';
import {
  Calendar,
  Power,
  AlertCircle,
  ShieldCheck,
  Volume2,
  Users,
  Video,
  X,
  Save,
  Plus,
  Layers,
  Lock,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';

export interface AssessmentDriveFormState {
  title: string;
  batchCode: string;
  questionBankId: string;
  questionBankCode: string;
  questionStageId?: string;
  questionStageCode?: string;
  activationMode: 'scheduled' | 'manual';
  startTime: string;
  endTime: string;
  durationMinutes: number;
  description: string;
  instructions: string;
  proctorEnabled: boolean;
  detectTabSwitch: boolean;
  blockCopyPaste: boolean;
  enforceFullscreen: boolean;
  blockRightClick: boolean;
  enableWebcam: boolean;
  enableAudioMonitor: boolean;
  detectMultipleLogin: boolean;
  recordVideoClips: boolean;
  maxViolations: number;
  autoSubmitOnLimit: boolean;
  headerWarningOnly: boolean;
  sebEnabled: boolean;
  sebStrictKeyValidation: boolean;
  sebAllowQuitAfterSubmit: boolean;
  sebQuitPassword: string;
}

export function getDefaultDriveForm(): AssessmentDriveFormState {
  const now = new Date();
  const later = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatLocal = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

  return {
    title: '',
    batchCode: '',
    questionBankId: '',
    questionBankCode: '',
    questionStageId: '',
    questionStageCode: '',
    activationMode: 'scheduled',
    startTime: formatLocal(now),
    endTime: formatLocal(later),
    durationMinutes: 180,
    description: '',
    instructions: '',
    proctorEnabled: true,
    detectTabSwitch: true,
    blockCopyPaste: true,
    enforceFullscreen: true,
    blockRightClick: true,
    enableWebcam: true,
    enableAudioMonitor: true,
    detectMultipleLogin: true,
    recordVideoClips: true,
    maxViolations: 5,
    autoSubmitOnLimit: true,
    headerWarningOnly: false,
    sebEnabled: false,
    sebStrictKeyValidation: true,
    sebAllowQuitAfterSubmit: true,
    sebQuitPassword: '',
  };
}

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  form: AssessmentDriveFormState;
  setForm: React.Dispatch<React.SetStateAction<AssessmentDriveFormState>>;
  questionBanks: any[];
  onSubmit: (asDraft?: boolean) => void;
  loading?: boolean;
  errorMsg?: string | null;
  submitLabel?: string;
  allowPastStart?: boolean;
}

function getLocalNowInputMin() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function AssessmentDriveFormModal({
  open,
  onClose,
  title,
  form,
  setForm,
  questionBanks,
  onSubmit,
  loading = false,
  errorMsg = null,
  submitLabel = 'Create Assessment',
  allowPastStart = false,
}: Props) {
  if (!open) return null;
  const minNowLocal = getLocalNowInputMin();

  const { data: questionStagesRaw } = useQuery({
    queryKey: ['question-stages'],
    queryFn: () => questionStagesApi.list(),
    enabled: open,
  });
  const questionStages: any[] = Array.isArray(questionStagesRaw) ? questionStagesRaw : [];

  const selectedStage = form.questionStageId
    ? questionStages.find(
        (s: any) =>
          String(s.id || s._id) === String(form.questionStageId) ||
          (form.questionStageCode && String(s.stageCode || '').toUpperCase() === String(form.questionStageCode).toUpperCase())
      )
    : undefined;

  const selectedBank = questionBanks.find(
    (b: any) =>
      String(b.id || b._id) === String(form.questionBankId) ||
      (form.questionBankCode && b.code === form.questionBankCode)
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs" onClick={onClose} />
      <div className="relative bg-white rounded-[12px] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.18)] border border-slate-200/80 w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200 antialiased">
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4 bg-white">
          <div>
            <h2 className="text-[16px] font-semibold text-slate-900 tracking-[-0.01em]">{title}</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">
              Configure schedule, activation mode, Question Bank pool, and proctoring security rules
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-[8px] bg-slate-100/90 text-slate-600 text-[11px] font-semibold">
              <span className={`w-1.5 h-1.5 rounded-full ${form.activationMode === 'manual' ? 'bg-emerald-500' : 'bg-[#3760F8]'}`} />
              {form.activationMode === 'manual' ? 'Manual (Default OFF)' : 'Auto-Scheduled'}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-[8px] text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Two-Column Body */}
        <div className="p-6 overflow-y-auto space-y-4 bg-[#F8FAFC]">
          {errorMsg && (
            <div className="flex items-center gap-2.5 p-3 rounded-[8px] bg-rose-50/80 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* LEFT PANEL: Activation Mode & Schedule */}
            <div className="bg-white rounded-[10px] border border-slate-200/80 p-5 space-y-4 shadow-[0_2px_12px_-2px_rgba(15,23,42,0.04)]">
              <h3 className="text-[13.5px] font-semibold text-slate-900">Activation Mode &amp; Schedule</h3>

              <div>
                <span className="block text-[10.5px] font-semibold text-slate-500 uppercase tracking-[0.06em] mb-2">
                  Activation Mode *
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, activationMode: 'scheduled' }))}
                    className={`p-3 rounded-[8px] border text-left transition-all cursor-pointer ${
                      form.activationMode === 'scheduled'
                        ? 'border-[#3760F8]/70 bg-[#EEF2FF]/60'
                        : 'border-slate-200/80 bg-[#F8FAFC]/60 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#3760F8]">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Scheduled Timer</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                      Auto-turns ON at start time and closes at end time.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, activationMode: 'manual' }))}
                    className={`p-3 rounded-[8px] border text-left transition-all cursor-pointer ${
                      form.activationMode === 'manual'
                        ? 'border-emerald-500/70 bg-emerald-50/60'
                        : 'border-slate-200/80 bg-[#F8FAFC]/60 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <Power className="w-3.5 h-3.5" />
                      <span>Manual Control</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                      Defaults to OFF; turn assessment ON/OFF manually.
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Input
                    label="Assessment Title *"
                    placeholder="e.g. Campus Drive 2026"
                    maxLength={25}
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value.slice(0, 25) }))}
                  />
                  <p className={`mt-1 text-[11px] font-medium ${form.title.trim().length > 25 ? 'text-rose-600' : 'text-slate-500'}`}>
                    {form.title.length}/25 characters (Max 25 characters allowed)
                  </p>
                </div>
                <div>
                  <Input
                    label="Batch Code *"
                    placeholder="e.g. DRIVE2026A"
                    value={form.batchCode}
                    onChange={(e) => setForm((f) => ({ ...f, batchCode: e.target.value.toUpperCase() }))}
                  />
                  <p
                    className={`mt-1 text-[11px] font-semibold flex items-center gap-1 ${
                      form.batchCode.trim().length >= 6
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>
                      Disclaimer: Batch Code must have at least 6 characters ({form.batchCode.trim().length}/6 min).
                    </span>
                  </p>
                </div>
              </div>

              {form.activationMode === 'scheduled' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Start Window *</label>
                    <input
                      type="datetime-local"
                      min={allowPastStart ? undefined : minNowLocal}
                      value={form.startTime}
                      onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                      className="w-full px-3 py-2 rounded-[8px] border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">End Window *</label>
                    <input
                      type="datetime-local"
                      min={form.startTime || minNowLocal}
                      value={form.endTime}
                      onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
                      className="w-full px-3 py-2 rounded-[8px] border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(() => {
                  const derivedBankMins =
                    (selectedBank &&
                      ((Array.isArray(selectedBank.stages) && selectedBank.stages.length > 0
                        ? selectedBank.stages.reduce((sum: number, s: any) => sum + Math.max(1, Number(s.durationMinutes) || 30), 0)
                        : 0) ||
                        Number(selectedBank.totalDurationMinutes) ||
                        Number(selectedBank.durationMinutes) ||
                        0)) ||
                    (selectedStage ? Number(selectedStage.durationMinutes) || 0 : 0);
                  const hasStageDuration = Boolean(derivedBankMins && derivedBankMins > 0);
                  return (
                    <Input
                      label={
                        hasStageDuration
                          ? 'Duration (Auto from Stage)'
                          : 'Duration (Minutes) *'
                      }
                      type="number"
                      min={5}
                      disabled={hasStageDuration}
                      value={String(hasStageDuration ? derivedBankMins : form.durationMinutes)}
                      onChange={(e) => setForm((f) => ({ ...f, durationMinutes: Math.max(5, Number(e.target.value) || 60) }))}
                    />
                  );
                })()}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">Question Bank or Stage *</label>
                    <Link href="/questions" className="text-[10px] font-bold text-[#3760F8] hover:underline">
                      Manage Pools
                    </Link>
                  </div>
                  <Select
                    leftIcon={<Layers className="w-3.5 h-3.5 text-[#3760F8]" />}
                    placeholder="Select Question Bank or Stage Code..."
                    value={
                      form.questionStageId
                        ? `stage:${form.questionStageId}`
                        : form.questionBankId
                        ? `bank:${form.questionBankId}`
                        : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.startsWith('stage:')) {
                        const sid = val.slice(6);
                        const pickedStage = questionStages.find((s: any) => String(s.id || s._id) === sid);
                        const stageMins = Number(pickedStage?.durationMinutes) || 0;
                        setForm((f) => ({
                          ...f,
                          questionBankId: '',
                          questionBankCode: '',
                          questionStageId: sid,
                          questionStageCode: pickedStage?.stageCode || '',
                          ...(stageMins > 0 ? { durationMinutes: stageMins } : {}),
                        }));
                        return;
                      }
                      const bid = val.startsWith('bank:') ? val.slice(5) : val;
                      const picked = questionBanks.find((b: any) => String(b.id || b._id) === bid);
                      const pickedMins = picked
                        ? (Array.isArray(picked.stages) && picked.stages.length > 0
                            ? picked.stages.reduce((sum: number, s: any) => sum + Math.max(1, Number(s.durationMinutes) || 30), 0)
                            : 0) ||
                          Number(picked.totalDurationMinutes) ||
                          Number(picked.durationMinutes) ||
                          0
                        : 0;
                      setForm((f) => ({
                        ...f,
                        questionBankId: bid,
                        questionBankCode: picked?.code || '',
                        questionStageId: '',
                        questionStageCode: '',
                        ...(pickedMins > 0 ? { durationMinutes: pickedMins } : {}),
                      }));
                    }}
                    className={`min-h-[42px] ${
                      form.questionBankId || form.questionBankCode || form.questionStageId || form.questionStageCode
                        ? ''
                        : 'border-amber-300 focus:ring-amber-400/30'
                    }`}
                  >
                    <option value="">Select Question Bank or Stage Code...</option>
                    {questionBanks.map((qb: any) => (
                      <option key={`bank-${qb.id || qb._id}`} value={`bank:${String(qb.id || qb._id)}`}>
                        [BANK] {qb.code} — {qb.name} ({qb.totalQuestions ?? 0} Qs)
                      </option>
                    ))}
                    {questionStages.map((st: any) => {
                      const totalQs =
                        (Array.isArray(st.mcqQuestionIds) ? st.mcqQuestionIds.length : 0) +
                        (Array.isArray(st.fillBlankQuestionIds) ? st.fillBlankQuestionIds.length : 0) +
                        (Array.isArray(st.codingQuestionIds) ? st.codingQuestionIds.length : 0) +
                        (Array.isArray(st.vibeCodingQuestionIds) ? st.vibeCodingQuestionIds.length : 0);
                      return (
                        <option key={`stage-${st.id || st._id}`} value={`stage:${String(st.id || st._id)}`}>
                          [STAGE] {st.stageCode} — {st.name} ({st.durationMinutes || 30}m &bull; {totalQs} Qs)
                        </option>
                      );
                    })}
                  </Select>
                  {!form.questionBankId && !form.questionBankCode && !form.questionStageId && !form.questionStageCode && (
                    <p className="text-[11px] font-medium text-amber-700 mt-1">
                      {questionBanks.length === 0 && questionStages.length === 0
                        ? 'No Question Bank pools or Stages available yet. Create one in Manage Pools first.'
                        : 'Assign a Question Bank (chained) or Stage Code (single round) before saving.'}
                    </p>
                  )}
                </div>
              </div>

              {selectedStage && !selectedBank && (
                <div className="rounded-[8px] border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-[11px] text-slate-700 flex items-center gap-2 flex-wrap">
                  <Layers className="w-3.5 h-3.5 text-[#3760F8] shrink-0" />
                  <span className="font-semibold text-slate-900">Stage: {selectedStage.stageCode}</span>
                  <span className="text-slate-400">&bull;</span>
                  <span>{selectedStage.durationMinutes || 30}m</span>
                  {selectedStage.enableMcq && <span>&bull; MCQ {selectedStage.mcqQuestionIds?.length || 0}</span>}
                  {selectedStage.enableFillBlank && <span>&bull; Fill-in {selectedStage.fillBlankQuestionIds?.length || 0}</span>}
                  {selectedStage.enableCoding && <span>&bull; Coding {selectedStage.codingQuestionIds?.length || 0}</span>}
                  {selectedStage.enableVibeCoding && <span>&bull; Vibe {selectedStage.vibeCodingQuestionIds?.length || 0}</span>}
                </div>
              )}

              {selectedBank && (
                selectedBank.assessmentMode === 'chained' && Array.isArray(selectedBank.stages) ? (
                  <div className="rounded-[8px] border border-indigo-200 bg-indigo-50/50 p-3 text-[11px] text-indigo-950 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        <Layers className="w-3.5 h-3.5 text-[#3760F8] shrink-0" />
                        Chained Multi-Stage Blueprint ({selectedBank.code})
                      </span>
                      <span className="font-poppins tabular-nums font-bold text-[#3760F8]">
                        {selectedBank.stages.length} Stages &bull; {selectedBank.totalDurationMinutes || form.durationMinutes} mins total
                      </span>
                    </div>
                    <div className="space-y-1">
                      {selectedBank.stages.map((st: any) => (
                        <div key={st.stageOrder} className="flex flex-wrap items-center justify-between gap-2 bg-white/80 rounded-[6px] px-2.5 py-1.5 border border-indigo-100">
                          <span className="font-semibold text-slate-800 flex items-center gap-1.5 flex-wrap">
                            <span>{st.stageOrder}. {st.title} ({st.durationMinutes}m)</span>
                            {st.stageType === 'vibe_debug' && (
                              <span className="px-2 py-0.5 rounded-[6px] bg-violet-50/90 text-violet-700 text-[10px] font-semibold">
                                Vibe &amp; Debug
                              </span>
                            )}
                          </span>
                          <span className="text-slate-600 font-poppins tabular-nums">
                            {(() => {
                              const vibeCount = st.enableVibeCoding
                                ? Number(st.vibeCodingQuestionsPerParticipant) || (Array.isArray(st.vibeCodingQuestionIds) ? st.vibeCodingQuestionIds.length : 0)
                                : 0;
                              const totalCoding = st.enableCoding ? Number(st.questionsPerParticipant) || 0 : 0;
                              const normalCoding = Math.max(0, totalCoding - vibeCount);
                              const parts: string[] = [];
                              if (st.enableMcq) parts.push(`MCQ ${st.mcqQuestionsPerParticipant}`);
                              if (st.enableFillBlank) parts.push(`Fill ${st.fillBlankQuestionsPerParticipant}`);
                              if (normalCoding > 0) parts.push(`Coding ${normalCoding}`);
                              if (vibeCount > 0) parts.push(`Vibe ${vibeCount}`);
                              return parts.join(' • ');
                            })()}
                            {' • '}
                            <strong className="text-[#3760F8]">
                              Pass &ge; {st.passingCriteria?.minPassValue ?? 0}{' '}
                              {st.passingCriteria?.metric === 'correct_count'
                                ? 'correct'
                                : st.passingCriteria?.metric === 'percentage'
                                ? '%'
                                : 'pts'}
                            </strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[8px] border border-indigo-200 bg-indigo-50/50 px-3 py-2 text-[11px] text-indigo-900 flex items-center gap-2 flex-wrap">
                    <Layers className="w-3.5 h-3.5 text-[#3760F8] shrink-0" />
                    <span className="font-bold">{selectedBank.code}:</span>
                    {selectedBank.enableMcq && <span>MCQ {selectedBank.mcqQuestionsPerParticipant}/{selectedBank.mcqCount}</span>}
                    {selectedBank.enableFillBlank && <span>• Fill-in {selectedBank.fillBlankQuestionsPerParticipant}/{selectedBank.fillBlankCount}</span>}
                    {selectedBank.enableCoding && <span>• Coding {selectedBank.questionsPerParticipant}/{selectedBank.codingCount}</span>}
                  </div>
                )
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description (Optional)</label>
                <textarea
                  rows={2}
                  placeholder="Brief overview or eligibility criteria"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-[8px] border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30 resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Instructions for Candidates (Optional)</label>
                <textarea
                  rows={3}
                  placeholder="e.g. All questions are mandatory. Ensure fullscreen mode and keep your webcam clear."
                  value={form.instructions}
                  onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-[8px] border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30"
                />
              </div>
            </div>

            {/* RIGHT PANEL: Proctoring & Security */}
            <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-5 space-y-4 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col justify-between">
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-slate-900">Proctoring &amp; Security</h3>

                {/* Safe Exam Browser (SEB) OS Lockdown (Placed upfront for instant visibility) */}
                <div className="rounded-[10px] border border-indigo-200/90 bg-indigo-50/50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock className="w-4 h-4 text-[#3760F8] shrink-0" />
                      <span className="text-xs font-bold text-slate-900">
                        Require Safe Exam Browser (SEB)
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-[8px] text-[10px] font-semibold ${
                          form.sebEnabled
                            ? 'bg-[#EEF2FF]/90 text-[#3760F8]'
                            : 'bg-slate-100/90 text-slate-500'
                        }`}
                      >
                        {form.sebEnabled ? 'SEB ON' : 'SEB OFF'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={form.sebEnabled}
                      onClick={() => setForm((f) => ({ ...f, sebEnabled: !f.sebEnabled }))}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        form.sebEnabled ? 'bg-[#3760F8]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          form.sebEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Enforces OS-level lockdown — blocks Alt+Tab, screenshots, extensions, and blocks Chrome/Edge test access.
                  </p>

                  {form.sebEnabled && (
                    <div className="space-y-2.5 pt-2 border-t border-indigo-200/60">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-[#3760F8]"
                          checked={form.sebStrictKeyValidation}
                          onChange={(e) => setForm((f) => ({ ...f, sebStrictKeyValidation: e.target.checked }))}
                        />
                        <span>Strict Cryptographic Config Key Verification</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-[#3760F8]"
                          checked={form.sebAllowQuitAfterSubmit}
                          onChange={(e) => setForm((f) => ({ ...f, sebAllowQuitAfterSubmit: e.target.checked }))}
                        />
                        <span>Auto-exit SEB safely after exam submission</span>
                      </label>
                      <Input
                        label="Emergency Invigilator Quit Password (Optional)"
                        type="password"
                        placeholder="Leave blank for submit-only quit"
                        value={form.sebQuitPassword}
                        onChange={(e) => setForm((f) => ({ ...f, sebQuitPassword: e.target.value }))}
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-800">Enable Assessment Proctoring</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.proctorEnabled}
                    onClick={() => setForm((f) => ({ ...f, proctorEnabled: !f.proctorEnabled }))}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                      form.proctorEnabled ? 'bg-[#3760F8]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        form.proctorEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {form.proctorEnabled && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-medium text-slate-700">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-[#3760F8]"
                          checked={form.detectTabSwitch}
                          onChange={(e) => setForm((f) => ({ ...f, detectTabSwitch: e.target.checked }))}
                        />
                        <span>Detect Tab Switches</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-[#3760F8]"
                          checked={form.blockCopyPaste}
                          onChange={(e) => setForm((f) => ({ ...f, blockCopyPaste: e.target.checked }))}
                        />
                        <span>Block Copy, Paste &amp; Screenshots</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-[#3760F8]"
                          checked={form.enforceFullscreen}
                          onChange={(e) => setForm((f) => ({ ...f, enforceFullscreen: e.target.checked }))}
                        />
                        <span>Enforce Fullscreen Mode</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-[#3760F8]"
                          checked={form.blockRightClick}
                          onChange={(e) => setForm((f) => ({ ...f, blockRightClick: e.target.checked }))}
                        />
                        <span>Block Right Click &amp; Inspect</span>
                      </label>
                    </div>

                    {/* AI Image & Webcam Proctoring Nested Box */}
                    <div className="rounded-[10px] border border-slate-200 bg-[#F7F8FC]/70 p-4 space-y-3">
                      <p className="text-xs font-bold text-slate-800">AI Image &amp; Webcam Proctoring</p>
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-800">
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded accent-[#3760F8]"
                            checked={form.enableWebcam}
                            onChange={(e) => setForm((f) => ({ ...f, enableWebcam: e.target.checked }))}
                          />
                          <span>Enable AI Image &amp; Webcam Proctoring</span>
                        </label>
                        <span
                          className={`px-2.5 py-0.5 rounded-[8px] text-[10px] font-semibold ${
                            form.enableWebcam
                              ? 'bg-emerald-50/80 text-emerald-700'
                              : 'bg-slate-100/90 text-slate-500'
                          }`}
                        >
                          {form.enableWebcam ? 'Image Proctor ON' : 'Image Proctor OFF'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Verifies single face + lighting/glare before test start and detects head turns, multiple faces, and mobile devices.
                      </p>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, enableAudioMonitor: !f.enableAudioMonitor }))}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold cursor-pointer transition-colors ${
                            form.enableAudioMonitor
                              ? 'bg-[#EEF2FF]/90 text-[#3760F8]'
                              : 'bg-slate-100/90 text-slate-400'
                          }`}
                        >
                          <Volume2 className="w-3 h-3" />
                          <span>Audio Noise Warning</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, detectMultipleLogin: !f.detectMultipleLogin }))}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold cursor-pointer transition-colors ${
                            form.detectMultipleLogin
                              ? 'bg-[#EEF2FF]/90 text-[#3760F8]'
                              : 'bg-slate-100/90 text-slate-400'
                          }`}
                        >
                          <Users className="w-3 h-3" />
                          <span>Detect Multiple Logins</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, recordVideoClips: !f.recordVideoClips }))}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold cursor-pointer transition-colors ${
                            form.recordVideoClips
                              ? 'bg-[#EEF2FF]/90 text-[#3760F8]'
                              : 'bg-slate-100/90 text-slate-400'
                          }`}
                        >
                          <Video className="w-3 h-3" />
                          <span>Record Violation Clips</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <label className="block text-xs font-bold text-slate-800">
                        Max Violation Limit before Auto-Submit
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                        <Input
                          type={form.headerWarningOnly ? 'text' : 'number'}
                          min={1}
                          max={50}
                          disabled={form.headerWarningOnly}
                          value={form.headerWarningOnly ? 'Unlimited' : String(form.maxViolations)}
                          onChange={(e) => setForm((f) => ({ ...f, maxViolations: Math.max(1, Number(e.target.value) || 5) }))}
                        />
                        <label
                          className={`flex items-center gap-2 text-xs font-semibold ${
                            form.headerWarningOnly
                              ? 'text-slate-400 cursor-not-allowed'
                              : 'text-slate-700 cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded accent-[#3760F8]"
                            disabled={form.headerWarningOnly}
                            checked={!form.headerWarningOnly && form.autoSubmitOnLimit}
                            onChange={(e) => setForm((f) => ({ ...f, autoSubmitOnLimit: e.target.checked }))}
                          />
                          <span>Auto-Submit Exam When Limit Reached</span>
                        </label>
                      </div>

                      {/* Header Warning Only Toggle (No popup card, unlimited warnings, never auto-submits) */}
                      <div
                        className={`rounded-[8px] border p-3.5 flex items-center justify-between gap-3 transition-colors ${
                          form.headerWarningOnly
                            ? 'border-amber-200/80 bg-amber-50/50'
                            : 'border-slate-200/80 bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              Header Warning Only (Unlimited &amp; No Auto-Submit)
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-[8px] text-[10px] font-semibold ${
                                form.headerWarningOnly
                                  ? 'bg-amber-50/90 text-amber-700'
                                  : 'bg-slate-100/90 text-slate-500'
                              }`}
                            >
                              {form.headerWarningOnly ? 'ON' : 'OFF'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                            Shows warnings only in the top header bar — no popup cards, unlimited warning count, and never submits early until the exam ends.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={form.headerWarningOnly}
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              headerWarningOnly: !f.headerWarningOnly,
                              autoSubmitOnLimit: !f.headerWarningOnly ? false : f.autoSubmitOnLimit,
                            }))
                          }
                          className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                            form.headerWarningOnly ? 'bg-amber-500' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                              form.headerWarningOnly ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div
                className={`rounded-[8px] px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold ${
                  form.proctorEnabled || form.sebEnabled
                    ? 'bg-emerald-50/80 text-emerald-700'
                    : 'bg-slate-100/90 text-slate-600'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${form.proctorEnabled || form.sebEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {form.sebEnabled
                    ? 'SEB Kiosk + Proctoring Active'
                    : form.proctorEnabled
                      ? 'Strict Lock Active • Ready to Launch'
                      : 'Standard Unproctored Mode'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-white flex items-center justify-between gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onSubmit(true)}
            disabled={
              loading ||
              !form.title.trim() ||
              (!form.questionBankId.trim() &&
                !form.questionBankCode.trim() &&
                !form.questionStageId?.trim() &&
                !form.questionStageCode?.trim())
            }
            leftIcon={<Save className="w-3.5 h-3.5" />}
          >
            Save Draft
          </Button>
          <div className="flex items-center gap-2.5">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={loading}
              disabled={
                !form.title.trim() ||
                (!form.questionBankId.trim() &&
                  !form.questionBankCode.trim() &&
                  !form.questionStageId?.trim() &&
                  !form.questionStageCode?.trim())
              }
              onClick={() => onSubmit(false)}
              leftIcon={<Plus className="w-3.5 h-3.5" />}
            >
              {submitLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
