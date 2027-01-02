'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contestsApi, rubricsApi, questionStagesApi, companiesApi } from '@/lib/api';
import { useAdminAuthStore } from '@/store/adminAuthStore';
import { getErrorMessage } from '@/lib/apiClient';
import { Table } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Pagination } from '@/components/ui/Pagination';
import Link from 'next/link';
import {
  Plus,
  Search,
  Edit2,
  Copy,
  Clock,
  Trash2,
  Users,
  Trophy,
  FileSpreadsheet,
  ShieldAlert,
  ArrowRight,
  AlertCircle,
  Power,
  PowerOff,
  Building2,
  MoreVertical,
  Calendar,
  Code2,
  CheckCircle2,
  HelpCircle,
  Lock,
} from 'lucide-react';

interface Contest {
  _id: string;
  id?: string;
  title: string;
  batchCode?: string;
  status: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  totalMarks?: number;
  rubricId?: string;
  description?: string;
  instructions?: string;
  enableMcq?: boolean;
  expectedMcqCount?: number;
  mcqQuestionsPerParticipant?: number;
  enableFillBlank?: boolean;
  expectedFillBlankCount?: number;
  fillBlankQuestionsPerParticipant?: number;
  enableCoding?: boolean;
  expectedCodingCount?: number;
  questionsPerParticipant?: number;
  questionAllocationMethod?: 'round_robin' | 'all';
  proctorConfig?: {
    enabled?: boolean;
    detectTabSwitch?: boolean;
    blockCopyPaste?: boolean;
    enforceFullscreen?: boolean;
    blockRightClick?: boolean;
    enableWebcam?: boolean;
    enableAudioMonitor?: boolean;
    detectMultipleLogin?: boolean;
    recordVideoClips?: boolean;
    maxViolations?: number;
    violationAction?: 'warn' | 'flag' | 'auto_submit';
    autoSubmitOnLimit?: boolean;
    headerWarningOnly?: boolean;
  };
  leaderboardConfig?: {
    enabled?: boolean;
    displayMode?: string;
    topN?: number;
  };
  sebConfig?: {
    enabled?: boolean;
    strictKeyValidation?: boolean;
    allowQuitAfterSubmit?: boolean;
    quitPassword?: string;
  };
  showTotalPointsEarned?: boolean;
  feedbackEnabled?: boolean;
  codeRunCooldownSeconds?: number;
  maxCodeSubmissions?: number;
  activationMode?: 'scheduled' | 'manual';
  isTurnedOff?: boolean;
}

interface Rubric {
  _id: string;
  name: string;
}

const statusColor: Record<string, 'gray' | 'green' | 'blue' | 'red'> = {
  draft: 'gray',
  scheduled: 'blue',
  live: 'green',
  completed: 'blue',
  ended: 'gray',
  archived: 'gray',
  cancelled: 'red',
};

const getDefaultForm = () => {
  const now = new Date();
  const later = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatLocal = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

  return {
    title: '',
    batchCode: '',
    startTime: formatLocal(now),
    endTime: formatLocal(later),
    durationMinutes: 180,
    totalMarks: 100,
    rubricId: '',
    questionStageId: '',
    questionStageCode: '',
    description: '',
    instructions: '',
    enableMcq: false,
    expectedMcqCount: 5,
    mcqQuestionsPerParticipant: 5,
    enableFillBlank: false,
    expectedFillBlankCount: 3,
    fillBlankQuestionsPerParticipant: 3,
    enableCoding: true,
    expectedCodingCount: 2,
    questionsPerParticipant: 2,
    questionAllocationMethod: 'round_robin',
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
    leaderboardEnabled: true,
    leaderboardAnonymous: false,
    leaderboardTopN: 50,
    showTotalPointsEarned: true,
    feedbackEnabled: false,
    codeRunCooldownSeconds: 30,
    maxCodeSubmissions: 3,
    activationMode: 'scheduled',
  };
};

const safeToIso = (val: string | undefined, fallback: Date): string => {
  if (!val || typeof val !== 'string' || !val.trim()) return fallback.toISOString();
  const d = new Date(val);
  if (!isNaN(d.getTime())) return d.toISOString();

  const parts = val.trim().split(/[-/T\s:]+/);
  if (parts.length >= 3) {
    if (Number(parts[2]) >= 2000) {
      const day = Number(parts[0]);
      const month = Number(parts[1]) - 1;
      const year = Number(parts[2]);
      const hour = Number(parts[3]) || 0;
      const min = Number(parts[4]) || 0;
      const parsed = new Date(year, month, day, hour, min);
      if (!isNaN(parsed.getTime())) return parsed.toISOString();
    }
    if (Number(parts[0]) >= 2000) {
      const year = Number(parts[0]);
      const month = Number(parts[1]) - 1;
      const day = Number(parts[2]);
      const hour = Number(parts[3]) || 0;
      const min = Number(parts[4]) || 0;
      const parsed = new Date(year, month, day, hour, min);
      if (!isNaN(parsed.getTime())) return parsed.toISOString();
    }
  }
  return fallback.toISOString();
};

function ContestFormInputs({
  form,
  setForm,
  rubrics,
  idPrefix = 'form',
}: {
  form: ReturnType<typeof getDefaultForm>;
  setForm: React.Dispatch<React.SetStateAction<ReturnType<typeof getDefaultForm>>>;
  rubrics: Rubric[];
  idPrefix?: string;
}) {
  const { data: availableStages = [] } = useQuery<any[]>({
    queryKey: ['question-stages'],
    queryFn: () => questionStagesApi.list(),
  });
  return (
    <div className="space-y-4">
      <Input
        label="Contest Title *"
        placeholder="e.g. National Coding Olympiad 2026 - Round 1"
        value={form.title}
        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        required
      />

      <div>
        <Input
          label="Batch Code *"
          placeholder="e.g. BATCH2026 or AIML-A"
          value={form.batchCode}
          onChange={(e) => setForm((f) => ({ ...f, batchCode: e.target.value.toUpperCase() }))}
        />
        <p className="mt-1 text-[11px] text-slate-500 font-medium">
          Students will enter this batch code along with their email to attend the test.
        </p>
      </div>

      {/* Activation Mode Selector */}
      <div className="space-y-2 p-3.5 bg-[#F7F8FC] rounded-[10px] border border-slate-200">
        <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
          Activation Mode *
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setForm((f) => ({ ...f, activationMode: 'scheduled' }))}
            className={`p-3 rounded-[8px] border text-left transition-all cursor-pointer ${
              (form.activationMode || 'scheduled') === 'scheduled'
                ? 'border-[#3760F8] bg-blue-50/60 text-[#3760F8] ring-2 ring-[#3760F8]/20 font-bold'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#3760F8]" />
              <span className="text-xs font-bold">Scheduled Timer</span>
            </div>
            <p className="text-[10px] text-slate-500 font-normal mt-1 leading-relaxed">
              Auto-opens at start time and closes at end time.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setForm((f) => ({ ...f, activationMode: 'manual' }))}
            className={`p-3 rounded-[8px] border text-left transition-all cursor-pointer ${
              form.activationMode === 'manual'
                ? 'border-emerald-600 bg-emerald-50/60 text-emerald-800 ring-2 ring-emerald-600/20 font-bold'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center gap-2">
              <Power className="w-4 h-4 text-emerald-600" />
              <span className="text-xs font-bold">Manual Control</span>
            </div>
            <p className="text-[10px] text-slate-500 font-normal mt-1 leading-relaxed">
              You turn the assessment ON/OFF live using the switch.
            </p>
          </button>
        </div>
      </div>

      {form.activationMode === 'manual' ? (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-[8px] text-xs text-emerald-800 space-y-1">
          <p className="font-bold flex items-center gap-1.5">
            <Power className="w-3.5 h-3.5 text-emerald-600" />
            Manual Control Active
          </p>
          <p className="text-[11px] text-emerald-700 leading-relaxed">
            Scheduled timer is disabled. Students will take the test for the set duration whenever you turn the assessment ON.
          </p>
        </div>
      ) : (
        (() => {
          const now = new Date();
          const pad = (n: number) => String(n).padStart(2, '0');
          const minNow = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Start Window *"
                type="datetime-local"
                min={idPrefix === 'create' ? minNow : undefined}
                value={form.startTime}
                onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
              />
              <Input
                label="End Window *"
                type="datetime-local"
                min={form.startTime || minNow}
                value={form.endTime}
                onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
              />
            </div>
          );
        })()
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label="Duration (Minutes) *"
          type="number"
          min="5"
          value={String(form.durationMinutes)}
          onChange={(e) => setForm((f) => ({ ...f, durationMinutes: Number(e.target.value) }))}
        />
        <Select
          label="Evaluation Rubric"
          value={form.rubricId}
          onChange={(e) => setForm((f) => ({ ...f, rubricId: e.target.value }))}
        >
          <option value="">Default Standard Evaluation</option>
          {rubrics.map((r) => (
            <option key={r._id} value={r._id}>
              {r.name}
            </option>
          ))}
        </Select>
      </div>

      <Input
        label="Description (Optional)"
        placeholder="Brief overview or eligibility criteria"
        value={form.description}
        onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
      />

      <Input
        label="Instructions for Candidates (Optional)"
        placeholder="e.g. All questions are mandatory. Ensure fullscreen mode."
        value={form.instructions}
        onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
      />

      {/* Question Pool & Structured 3-Section Allocation Settings */}
      <div className="border border-slate-200 rounded-[10px] p-4 space-y-3.5 bg-[#F7F8FC]/70">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Code2 className="w-4 h-4 text-[#3760F8]" />
              <span>Structured Section Pools &amp; Round Robin Allocation</span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Configure pools in exact exam order: MCQ &rarr; Fill in the Blanks &rarr; Coding. Each section distributes evenly via Round Robin.
            </p>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-[#3760F8] border border-blue-200">
            Exam Ready
          </span>
        </div>

        {/* Optional: Assign Reusable Question Stage OR Manual Pool Setup */}
        <div className="bg-white border border-blue-200/80 rounded-[8px] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">
              Question Source (Choose Either)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({ ...f, questionStageId: '', questionStageCode: '' }))
                }
                className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                  !form.questionStageId
                    ? 'bg-[#3760F8] text-white border-[#3760F8]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Manual Setup
              </button>
              <button
                type="button"
                onClick={() => {
                  const first = (availableStages as any[])[0];
                  if (first && !form.questionStageId) {
                    setForm((f) => ({
                      ...f,
                      questionStageId: String(first.id || first._id),
                      questionStageCode: first.stageCode || '',
                    }));
                  }
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                  form.questionStageId
                    ? 'bg-[#3760F8] text-white border-[#3760F8]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Assign Question Stage
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Assign Reusable Question Stage (by Stage Code)
            </label>
            <select
              value={form.questionStageId || ''}
              onChange={(e) => {
                const val = e.target.value;
                const picked = (availableStages as any[]).find(
                  (s) => String(s.id || s._id) === val
                );
                setForm((f) => ({
                  ...f,
                  questionStageId: val,
                  questionStageCode: picked?.stageCode || '',
                  ...(picked
                    ? {
                        enableMcq: Boolean(picked.enableMcq),
                        mcqQuestionsPerParticipant: Number(picked.mcqQuestionsPerParticipant) || 0,
                        enableFillBlank: Boolean(picked.enableFillBlank),
                        fillBlankQuestionsPerParticipant: Number(picked.fillBlankQuestionsPerParticipant) || 0,
                        enableCoding: Boolean(picked.enableCoding || picked.enableVibeCoding),
                        questionsPerParticipant:
                          (picked.enableCoding ? Number(picked.questionsPerParticipant) || 0 : 0) +
                          (picked.enableVibeCoding ? Number(picked.vibeCodingQuestionsPerParticipant) || 0 : 0),
                      }
                    : {}),
                }));
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-[#3760F8] focus:outline-none"
            >
              <option value="">— Manual Contest Pool Setup (No Stage Assigned) —</option>
              {(availableStages as any[]).map((st: any) => (
                <option key={st.id || st._id} value={st.id || st._id}>
                  {st.stageCode} — {st.name} ({st.totalQuestions || 0} Qs, {st.durationMinutes}m)
                </option>
              ))}
            </select>
            {form.questionStageCode && (
              <p className="text-[11px] text-emerald-700 font-medium mt-1.5">
                Stage <strong>{form.questionStageCode}</strong> will automatically sync its questions and sections into this contest.
              </p>
            )}
          </div>
        </div>

        {/* Section 1: MCQ Pool */}
        <div className="bg-white border border-slate-200/90 rounded-[8px] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                id={`${idPrefix}_enableMcq`}
                className="w-4 h-4 text-[#3760F8] accent-[#3760F8] rounded cursor-pointer"
                checked={form.enableMcq}
                onChange={(e) => setForm((f) => ({ ...f, enableMcq: e.target.checked }))}
              />
              <span className="text-xs font-bold text-slate-800">
                1. Multiple Choice Questions (MCQ Pool)
              </span>
            </label>
            <Badge color={form.enableMcq ? 'blue' : 'gray'}>
              {form.enableMcq ? 'Enabled' : 'Disabled'}
            </Badge>
          </div>
          {form.enableMcq && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6 pt-1">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  MCQ Questions in Pool
                </label>
                <Input
                  type="number"
                  min="1"
                  max="200"
                  value={String(form.expectedMcqCount ?? 5)}
                  onChange={(e) => setForm((f) => ({ ...f, expectedMcqCount: Math.max(1, Number(e.target.value)) }))}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  MCQs per Candidate
                </label>
                <Input
                  type="number"
                  min="1"
                  max={form.expectedMcqCount || 200}
                  value={String(form.mcqQuestionsPerParticipant ?? form.expectedMcqCount ?? 5)}
                  onChange={(e) => setForm((f) => ({ ...f, mcqQuestionsPerParticipant: Math.max(1, Number(e.target.value)) }))}
                />
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Fill in the Blanks Pool */}
        <div className="bg-white border border-slate-200/90 rounded-[8px] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                id={`${idPrefix}_enableFillBlank`}
                className="w-4 h-4 text-[#3760F8] accent-[#3760F8] rounded cursor-pointer"
                checked={form.enableFillBlank}
                onChange={(e) => setForm((f) => ({ ...f, enableFillBlank: e.target.checked }))}
              />
              <span className="text-xs font-bold text-slate-800">
                2. Fill in the Blanks (Image Output Pool)
              </span>
            </label>
            <Badge color={form.enableFillBlank ? 'blue' : 'gray'}>
              {form.enableFillBlank ? 'Enabled' : 'Disabled'}
            </Badge>
          </div>
          {form.enableFillBlank && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6 pt-1">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Fill-in Questions in Pool
                </label>
                <Input
                  type="number"
                  min="1"
                  max="200"
                  value={String(form.expectedFillBlankCount ?? 3)}
                  onChange={(e) => setForm((f) => ({ ...f, expectedFillBlankCount: Math.max(1, Number(e.target.value)) }))}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Fill-ins per Candidate
                </label>
                <Input
                  type="number"
                  min="1"
                  max={form.expectedFillBlankCount || 200}
                  value={String(form.fillBlankQuestionsPerParticipant ?? form.expectedFillBlankCount ?? 3)}
                  onChange={(e) => setForm((f) => ({ ...f, fillBlankQuestionsPerParticipant: Math.max(1, Number(e.target.value)) }))}
                />
              </div>
            </div>
          )}
        </div>

        {/* Section 3: Coding Pool */}
        <div className="bg-white border border-slate-200/90 rounded-[8px] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                id={`${idPrefix}_enableCoding`}
                className="w-4 h-4 text-[#3760F8] accent-[#3760F8] rounded cursor-pointer"
                checked={form.enableCoding}
                onChange={(e) => setForm((f) => ({ ...f, enableCoding: e.target.checked }))}
              />
              <span className="text-xs font-bold text-slate-800">
                3. Coding Assessment (Compiler Pool)
              </span>
            </label>
            <Badge color={form.enableCoding ? 'blue' : 'gray'}>
              {form.enableCoding ? 'Enabled' : 'Disabled'}
            </Badge>
          </div>
          {form.enableCoding && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6 pt-1">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Coding Questions in Pool *
                </label>
                <Input
                  type="number"
                  min="1"
                  max="50"
                  value={String(form.expectedCodingCount ?? 2)}
                  onChange={(e) => setForm((f) => ({ ...f, expectedCodingCount: Math.max(1, Number(e.target.value)) }))}
                  placeholder="e.g. 10"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Coding Questions per Candidate *
                </label>
                <Input
                  type="number"
                  min="1"
                  max={form.expectedCodingCount || 50}
                  value={String(form.questionsPerParticipant ?? 2)}
                  onChange={(e) => setForm((f) => ({ ...f, questionsPerParticipant: Math.max(1, Number(e.target.value)) }))}
                  placeholder="2"
                />
              </div>
            </div>
          )}
        </div>

        {/* Allocation Info Pill */}
        <div className="p-2.5 bg-blue-50/70 border border-blue-200/60 rounded-[8px] flex items-center gap-2 text-xs text-blue-900">
          <CheckCircle2 className="w-4 h-4 text-[#3760F8] shrink-0" />
          <span className="text-[11px]">
            <strong>Round Robin Allocation:</strong> Each candidate gets{' '}
            {[
              form.enableMcq ? `${form.mcqQuestionsPerParticipant ?? 5}/${form.expectedMcqCount ?? 5} MCQ` : null,
              form.enableFillBlank ? `${form.fillBlankQuestionsPerParticipant ?? 3}/${form.expectedFillBlankCount ?? 3} Fill-in` : null,
              form.enableCoding ? `${form.questionsPerParticipant ?? 2}/${form.expectedCodingCount ?? 2} Coding` : null,
            ].filter(Boolean).join(' • ') || 'no active sections configured'}.
          </span>
        </div>
      </div>

      {/* Safe Exam Browser (SEB) OS Lockdown — Placed upfront for instant visibility */}
      <div className="border border-indigo-200/90 rounded-[10px] p-4 space-y-2.5 bg-indigo-50/50">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#3760F8]" />
            <span className="text-xs font-bold text-slate-900">Require Safe Exam Browser (SEB)</span>
            <Badge color={form.sebEnabled ? 'blue' : 'gray'}>
              {form.sebEnabled ? 'SEB ON' : 'SEB OFF'}
            </Badge>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(form.sebEnabled)}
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
          Enforces OS-level kiosk lockdown (blocks Alt+Tab, screenshots, extensions, and blocks Chrome/Edge test access).
        </p>
        {form.sebEnabled && (
          <div className="space-y-2 pt-1.5 border-t border-indigo-200/60">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                className="accent-[#3760F8]"
                checked={form.sebStrictKeyValidation !== false}
                onChange={(e) => setForm((f) => ({ ...f, sebStrictKeyValidation: e.target.checked }))}
              />
              <span>Strict Cryptographic Config Key Verification</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                className="accent-[#3760F8]"
                checked={form.sebAllowQuitAfterSubmit !== false}
                onChange={(e) => setForm((f) => ({ ...f, sebAllowQuitAfterSubmit: e.target.checked }))}
              />
              <span>Auto-exit SEB safely after exam submission</span>
            </label>
            <Input
              label="Emergency Invigilator Quit Password (Optional)"
              type="password"
              placeholder="Leave blank for submit-only quit"
              value={form.sebQuitPassword || ''}
              onChange={(e) => setForm((f) => ({ ...f, sebQuitPassword: e.target.value }))}
            />
          </div>
        )}
      </div>

      {/* Security Proctoring Section */}
      <div className="border border-slate-200 rounded-[10px] p-4 space-y-3 bg-[#F7F8FC]/50">
        <div className="flex items-center gap-2.5">
          <input
            type="checkbox"
            id={`${idPrefix}_proctorEnabled`}
            className="w-4 h-4 text-[#3760F8] accent-[#3760F8] rounded cursor-pointer"
            checked={form.proctorEnabled}
            onChange={(e) => setForm((f) => ({ ...f, proctorEnabled: e.target.checked }))}
          />
          <label htmlFor={`${idPrefix}_proctorEnabled`} className="text-xs font-bold text-slate-800 cursor-pointer">
            Enable Assessment Proctoring
          </label>
        </div>

        {form.proctorEnabled && (
          <div className="ml-6 space-y-3 text-xs text-slate-700 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[#3760F8]"
                  checked={form.detectTabSwitch}
                  onChange={(e) => setForm((f) => ({ ...f, detectTabSwitch: e.target.checked }))}
                />
                <span>Detect Tab Switches</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[#3760F8]"
                  checked={form.blockCopyPaste}
                  onChange={(e) => setForm((f) => ({ ...f, blockCopyPaste: e.target.checked }))}
                />
                <span>Block Copy, Paste, Ctrl Keys &amp; Screenshots</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[#3760F8]"
                  checked={form.enforceFullscreen}
                  onChange={(e) => setForm((f) => ({ ...f, enforceFullscreen: e.target.checked }))}
                />
                <span>Enforce Fullscreen Mode</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[#3760F8]"
                  checked={form.blockRightClick}
                  onChange={(e) => setForm((f) => ({ ...f, blockRightClick: e.target.checked }))}
                />
                <span>Block Right Click &amp; Inspect</span>
              </label>
            </div>

            {/* AI Image, Webcam & Audio Proctoring Controls */}
            <div className="p-3 rounded-[8px] bg-white border border-slate-200/90 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    id={`${idPrefix}_enableWebcam`}
                    className="w-4 h-4 accent-[#3760F8] rounded cursor-pointer"
                    checked={form.enableWebcam}
                    onChange={(e) => setForm((f) => ({ ...f, enableWebcam: e.target.checked }))}
                  />
                  <span>Enable AI Image &amp; Webcam Proctoring</span>
                </label>
                <Badge color={form.enableWebcam ? 'green' : 'gray'}>
                  {form.enableWebcam ? 'Image Proctor ON' : 'Image Proctor OFF'}
                </Badge>
              </div>
              <p className="text-[11px] text-slate-500 pl-6">
                {form.enableWebcam
                  ? 'Captures pre-exam face photo and detects head/eye movement, multiple faces, and mobile phones with R2 screenshots.'
                  : 'Webcam face capture & AI vision monitoring are turned OFF. Candidates proceed directly from Rules to the exam.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-6 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-[#3760F8]"
                    checked={form.enableAudioMonitor}
                    onChange={(e) => setForm((f) => ({ ...f, enableAudioMonitor: e.target.checked }))}
                  />
                  <span>Audio Noise Warning</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-[#3760F8]"
                    checked={form.detectMultipleLogin}
                    onChange={(e) => setForm((f) => ({ ...f, detectMultipleLogin: e.target.checked }))}
                  />
                  <span>Detect Multiple Logins</span>
                </label>
                {form.enableWebcam && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      className="accent-[#3760F8]"
                      checked={form.recordVideoClips}
                      onChange={(e) => setForm((f) => ({ ...f, recordVideoClips: e.target.checked }))}
                    />
                    <span>Record Violation Clips</span>
                  </label>
                )}
              </div>
            </div>

            <div className="pt-1 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                <div className="w-full sm:max-w-xs">
                  <Input
                    label="Max Violation Limit Before Auto-Submit"
                    type={form.headerWarningOnly ? 'text' : 'number'}
                    min="1"
                    max="50"
                    disabled={form.headerWarningOnly}
                    value={form.headerWarningOnly ? 'Unlimited' : String(form.maxViolations)}
                    onChange={(e) => setForm((f) => ({ ...f, maxViolations: Number(e.target.value) }))}
                  />
                </div>
                <label
                  className={`flex items-center gap-2 pb-2 text-xs font-semibold ${
                    form.headerWarningOnly
                      ? 'text-slate-400 cursor-not-allowed'
                      : 'text-slate-800 cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-[#3760F8] rounded"
                    disabled={form.headerWarningOnly}
                    checked={!form.headerWarningOnly && form.autoSubmitOnLimit !== false}
                    onChange={(e) => setForm((f) => ({ ...f, autoSubmitOnLimit: e.target.checked }))}
                  />
                  <span>Auto-Submit Exam When Limit Reached</span>
                </label>
              </div>

              <div className="rounded-[8px] border border-amber-200 bg-amber-50/70 p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Header Warning Only (Unlimited &amp; No Auto-Submit)
                    </span>
                    <Badge color={form.headerWarningOnly ? 'yellow' : 'gray'}>
                      {form.headerWarningOnly ? 'ON' : 'OFF'}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    Shows warnings only in the top header bar — no popup cards, unlimited warning count, and never auto-submits until time expires.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(form.headerWarningOnly)}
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
          </div>
        )}
      </div>

      {/* Leaderboard Settings */}
      <div className="border border-slate-200 rounded-[10px] p-4 space-y-2.5 bg-[#F7F8FC]/50">
        <p className="text-xs font-bold text-slate-800">Leaderboard Configuration</p>
        <div className="flex flex-wrap gap-4 text-xs text-slate-700">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="accent-[#3760F8]"
              checked={form.leaderboardEnabled}
              onChange={(e) => setForm((f) => ({ ...f, leaderboardEnabled: e.target.checked }))}
            />
            <span>Visible to Candidates</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="accent-[#3760F8]"
              checked={form.leaderboardAnonymous}
              onChange={(e) => setForm((f) => ({ ...f, leaderboardAnonymous: e.target.checked }))}
            />
            <span>Anonymize Candidate Names</span>
          </label>
        </div>
      </div>

      {/* Score & Results Configuration */}
      <div className="border border-slate-200 rounded-[10px] p-4 space-y-2.5 bg-[#F7F8FC]/50">
        <p className="text-xs font-bold text-slate-800">Score &amp; Results Configuration</p>
        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
          <input
            type="checkbox"
            className="w-4 h-4 text-[#3760F8] accent-[#3760F8] rounded cursor-pointer"
            checked={form.showTotalPointsEarned}
            onChange={(e) => setForm((f) => ({ ...f, showTotalPointsEarned: e.target.checked }))}
          />
          <span className="font-semibold text-slate-800">Show Total Points Earned to candidate after test submission</span>
        </label>
        <p className="text-[11px] text-slate-500 ml-6">
          When unchecked, candidate results page will confirm submission but conceal points and score details.
        </p>
      </div>

      {/* Candidate Feedback Form (Contest Only) */}
      <div className="border border-slate-200 rounded-[10px] p-4 space-y-2.5 bg-[#F7F8FC]/50">
        <p className="text-xs font-bold text-slate-800">Post-Submission Feedback Form (Contest Only)</p>
        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
          <input
            type="checkbox"
            className="w-4 h-4 text-[#3760F8] accent-[#3760F8] rounded cursor-pointer"
            checked={Boolean(form.feedbackEnabled)}
            onChange={(e) => setForm((f) => ({ ...f, feedbackEnabled: e.target.checked }))}
          />
          <span className="font-semibold text-slate-800">Enable Feedback Form after contest submission</span>
        </label>
        <p className="text-[11px] text-slate-500 ml-6">
          When enabled, the candidate&apos;s score is saved first and then a single-page 20-question feedback survey is displayed before showing results.
        </p>
      </div>

      {/* Coding Submission Limits & Execution Quotas */}
      <div className="border border-slate-200 rounded-[10px] p-4 space-y-3 bg-[#F7F8FC]/50">
        <div>
          <p className="text-xs font-bold text-slate-800">Coding Submission Limits &amp; Execution Quotas</p>
          <p className="text-[11px] text-slate-500">Configure compiler run rate limits and submission quotas for algorithmic challenges.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor={`${idPrefix}-codeRunCooldown`} className="text-[11px] font-bold text-slate-700">
                Code Run Cooling Time (seconds)
              </label>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    codeRunCooldownSeconds: (f.codeRunCooldownSeconds ?? 0) > 0 ? 0 : 15,
                  }))
                }
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                  (form.codeRunCooldownSeconds ?? 0) > 0
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                {(form.codeRunCooldownSeconds ?? 0) > 0 ? 'Enabled' : 'Disabled (0s)'}
              </button>
            </div>
            <Input
              id={`${idPrefix}-codeRunCooldown`}
              type="number"
              min="0"
              max="300"
              value={String(form.codeRunCooldownSeconds ?? 0)}
              onChange={(e) => {
                const raw = e.target.value;
                setForm((f) => ({
                  ...f,
                  codeRunCooldownSeconds: raw === '' ? 0 : Math.min(300, Math.max(0, Number(raw) || 0)),
                }));
              }}
              placeholder="0"
            />
            <p className="text-[10px] text-slate-500 mt-1">
              {(form.codeRunCooldownSeconds ?? 0) > 0
                ? `Disables Run & Submit for ${form.codeRunCooldownSeconds}s after each Run.`
                : 'Cooldown is turned OFF — candidates can run and submit immediately.'}
            </p>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-maxCodeSubmissions`} className="text-[11px] font-bold text-slate-700 block mb-1">
              Max Code Submissions per Question
            </label>
            <Input
              id={`${idPrefix}-maxCodeSubmissions`}
              type="number"
              min="1"
              max="50"
              value={String(form.maxCodeSubmissions ?? 3)}
              onChange={(e) => setForm((f) => ({ ...f, maxCodeSubmissions: Math.max(1, Number(e.target.value)) }))}
              placeholder="3"
            />
            <p className="text-[10px] text-slate-500 mt-1">Maximum number of times a candidate can submit code per challenge.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ContestsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const isSuper = useAdminAuthStore((s) => s.isSuperAdmin());
  const [showCreate, setShowCreate] = useState(false);
  const [editContest, setEditContest] = useState<Contest | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState(getDefaultForm());
  const [search, setSearch] = useState('');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [timingModal, setTimingModal] = useState<{ id: string; title: string } | null>(null);
  const [extensionMin, setExtensionMin] = useState('');
  const [timingReason, setTimingReason] = useState('');

  const { data: companiesRaw } = useQuery({
    queryKey: ['companies'],
    queryFn: () => companiesApi.list(),
    enabled: isSuper,
  });
  const companies: any[] = Array.isArray(companiesRaw)
    ? companiesRaw
    : Array.isArray((companiesRaw as any)?.data)
      ? (companiesRaw as any).data
      : [];

  const { data, isLoading } = useQuery({
    queryKey: ['contests', search, selectedCompanyId, page, limit],
    queryFn: () =>
      contestsApi.list({
        mode: 'contest',
        search: search || undefined,
        companyId: isSuper && selectedCompanyId ? selectedCompanyId : undefined,
        page,
        limit,
      }),
  });
  const contests: Contest[] = (data as { data?: Contest[] })?.data || [];
  const pagination = (data as { pagination?: { page: number; totalPages: number; total: number; limit: number } })?.pagination;

  const { data: rubricsData } = useQuery({
    queryKey: ['rubrics'],
    queryFn: rubricsApi.list,
  });
  const rubrics: Rubric[] = (rubricsData as Rubric[]) || [];

  const createMutation = useMutation({
    mutationFn: async () => {
      setErrorMsg(null);
      if (!form.title.trim()) {
        throw new Error('Contest title is required.');
      }
      if (form.title.trim().length < 3) {
        throw new Error('Contest title must be at least 3 characters.');
      }
      if (Number(form.durationMinutes) < 5) {
        throw new Error('Duration must be at least 5 minutes.');
      }

      const isManual = form.activationMode === 'manual';
      const startIso = isManual ? new Date().toISOString() : safeToIso(form.startTime, new Date());
      const endIso = isManual ? new Date(Date.now() + 365 * 86400000).toISOString() : safeToIso(form.endTime, new Date(Date.now() + 86400000));

      if (!isManual && new Date(startIso).getTime() < Date.now() - 2 * 60 * 1000) {
        throw new Error('Start window cannot be in the past. Pick today or a future date/time.');
      }
      if (!isManual && new Date(endIso).getTime() <= new Date(startIso).getTime()) {
        throw new Error('End window must be after the start window.');
      }

      return contestsApi.create({
        title: form.title.trim(),
        batchCode: form.batchCode?.trim() || undefined,
        description: form.description.trim() || undefined,
        instructions: form.instructions.trim() || undefined,
        activationMode: form.activationMode || 'scheduled',
        startTime: startIso,
        endTime: endIso,
        durationMinutes: Number(form.durationMinutes) || 60,
        rubricId: form.rubricId || undefined,
        questionStageId: form.questionStageId || undefined,
        questionStageCode: form.questionStageCode || undefined,
        proctorConfig: {
          enabled: form.proctorEnabled,
          detectTabSwitch: form.detectTabSwitch,
          detectWindowBlur: true,
          blockCopyPaste: form.blockCopyPaste,
          blockRightClick: form.blockRightClick,
          enforceFullscreen: form.enforceFullscreen,
          blockDevTools: true,
          blockPrintScreen: true,
          blockTextSelection: true,
          enableWebcam: form.enableWebcam,
          enableAudioMonitor: form.enableAudioMonitor,
          detectMultipleLogin: form.detectMultipleLogin,
          recordVideoClips: form.enableWebcam && form.recordVideoClips,
          maxViolations: Number(form.maxViolations) || 5,
          violationAction: form.headerWarningOnly || form.autoSubmitOnLimit === false ? 'warn' : 'auto_submit',
          autoSubmitOnLimit: form.headerWarningOnly ? false : form.autoSubmitOnLimit !== false,
          headerWarningOnly: Boolean(form.headerWarningOnly),
        },
        leaderboardConfig: {
          enabled: form.leaderboardEnabled,
          displayMode: form.leaderboardAnonymous ? 'anonymous' : 'with_names',
          topN: Number(form.leaderboardTopN) || 50,
          freezeMinutesBeforeEnd: 0,
        },
        sebConfig: {
          enabled: Boolean(form.sebEnabled),
          strictKeyValidation: form.sebStrictKeyValidation !== false,
          allowQuitAfterSubmit: form.sebAllowQuitAfterSubmit !== false,
          quitPassword: String(form.sebQuitPassword || '').trim(),
        },
        showTotalPointsEarned: form.showTotalPointsEarned,
        feedbackEnabled: Boolean(form.feedbackEnabled),
        codeRunCooldownSeconds: Number(form.codeRunCooldownSeconds) ?? 30,
        maxCodeSubmissions: Number(form.maxCodeSubmissions) ?? 3,
        enableMcq: form.enableMcq,
        expectedMcqCount: Number(form.expectedMcqCount) || 0,
        mcqQuestionsPerParticipant: Number(form.mcqQuestionsPerParticipant) || 0,
        enableFillBlank: form.enableFillBlank,
        expectedFillBlankCount: Number(form.expectedFillBlankCount) || 0,
        fillBlankQuestionsPerParticipant: Number(form.fillBlankQuestionsPerParticipant) || 0,
        enableCoding: form.enableCoding,
        expectedCodingCount: form.enableCoding ? (Number(form.expectedCodingCount) || 2) : 0,
        questionsPerParticipant: form.enableCoding ? (Number(form.questionsPerParticipant) || 2) : 0,
        questionAllocationMethod: form.questionAllocationMethod || 'round_robin',
      });
    },
    onSuccess: (newContest: any) => {
      qc.invalidateQueries({ queryKey: ['contests'] });
      setShowCreate(false);
      setForm(getDefaultForm());
      const newId = newContest?._id || newContest?.id;
      if (newId) {
        router.push(`/contests/${newId}`);
      }
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to create contest'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id }: { id: string }) => {
      setErrorMsg(null);
      if (form.title.trim() && form.title.trim().length < 3) {
        throw new Error('Contest title must be at least 3 characters.');
      }
      const isManual = form.activationMode === 'manual';
      const startIso = isManual ? new Date().toISOString() : (form.startTime ? safeToIso(form.startTime, new Date()) : undefined);
      const endIso = isManual ? new Date(Date.now() + 365 * 86400000).toISOString() : (form.endTime ? safeToIso(form.endTime, new Date(Date.now() + 86400000)) : undefined);

      return contestsApi.update(id, {
        title: form.title.trim(),
        batchCode: form.batchCode?.trim() || undefined,
        description: form.description.trim() || undefined,
        instructions: form.instructions.trim() || undefined,
        activationMode: form.activationMode || 'scheduled',
        startTime: startIso,
        endTime: endIso,
        durationMinutes: Number(form.durationMinutes) || 60,
        rubricId: form.rubricId || undefined,
        questionStageId: form.questionStageId || undefined,
        questionStageCode: form.questionStageCode || undefined,
        proctorConfig: {
          enabled: form.proctorEnabled,
          detectTabSwitch: form.detectTabSwitch,
          detectWindowBlur: true,
          blockCopyPaste: form.blockCopyPaste,
          blockRightClick: form.blockRightClick,
          enforceFullscreen: form.enforceFullscreen,
          blockDevTools: true,
          blockPrintScreen: true,
          blockTextSelection: true,
          enableWebcam: form.enableWebcam,
          enableAudioMonitor: form.enableAudioMonitor,
          detectMultipleLogin: form.detectMultipleLogin,
          recordVideoClips: form.enableWebcam && form.recordVideoClips,
          maxViolations: Number(form.maxViolations) || 5,
          violationAction: form.headerWarningOnly || form.autoSubmitOnLimit === false ? 'warn' : 'auto_submit',
          autoSubmitOnLimit: form.headerWarningOnly ? false : form.autoSubmitOnLimit !== false,
          headerWarningOnly: Boolean(form.headerWarningOnly),
        },
        leaderboardConfig: {
          enabled: form.leaderboardEnabled,
          displayMode: form.leaderboardAnonymous ? 'anonymous' : 'with_names',
          topN: Number(form.leaderboardTopN) || 50,
          freezeMinutesBeforeEnd: 0,
        },
        sebConfig: {
          enabled: Boolean(form.sebEnabled),
          strictKeyValidation: form.sebStrictKeyValidation !== false,
          allowQuitAfterSubmit: form.sebAllowQuitAfterSubmit !== false,
          quitPassword: String(form.sebQuitPassword || '').trim(),
        },
        showTotalPointsEarned: form.showTotalPointsEarned,
        feedbackEnabled: Boolean(form.feedbackEnabled),
        codeRunCooldownSeconds: Number(form.codeRunCooldownSeconds) ?? 30,
        maxCodeSubmissions: Number(form.maxCodeSubmissions) ?? 3,
        enableMcq: form.enableMcq,
        expectedMcqCount: Number(form.expectedMcqCount) || 0,
        mcqQuestionsPerParticipant: Number(form.mcqQuestionsPerParticipant) || 0,
        enableFillBlank: form.enableFillBlank,
        expectedFillBlankCount: Number(form.expectedFillBlankCount) || 0,
        fillBlankQuestionsPerParticipant: Number(form.fillBlankQuestionsPerParticipant) || 0,
        enableCoding: form.enableCoding,
        expectedCodingCount: form.enableCoding ? (Number(form.expectedCodingCount) || 2) : 0,
        questionsPerParticipant: form.enableCoding ? (Number(form.questionsPerParticipant) || 2) : 0,
        questionAllocationMethod: form.questionAllocationMethod || 'round_robin',
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contests'] });
      setEditContest(null);
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to update contest'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contestsApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contests'] });
      setDeleteId(null);
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => contestsApi.duplicate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['contests'] }),
  });

  const timingMutation = useMutation({
    mutationFn: ({ id, ext, reason }: { id: string; ext: number; reason: string }) =>
      contestsApi.adjustTiming(id, ext, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contests'] });
      setTimingModal(null);
      setExtensionMin('');
      setTimingReason('');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isTurnedOff }: { id: string; isTurnedOff: boolean }) =>
      contestsApi.toggleStatus(id, isTurnedOff),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contests'] });
    },
  });

  const openCreate = () => {
    setErrorMsg(null);
    setForm(getDefaultForm());
    setShowCreate(true);
  };

  const openEdit = (c: Contest) => {
    setErrorMsg(null);
    setEditContest(c);
    setForm({
      ...getDefaultForm(),
      activationMode: c.activationMode || 'scheduled',
      title: c.title,
      batchCode: c.batchCode || '',
      startTime: c.startTime?.slice(0, 16) || '',
      endTime: c.endTime?.slice(0, 16) || '',
      durationMinutes: c.durationMinutes || 60,
      rubricId: c.rubricId || '',
      questionStageId: (c as any).questionStageId || '',
      questionStageCode: (c as any).questionStageCode || '',
      description: c.description || '',
      instructions: c.instructions || '',
      proctorEnabled: c.proctorConfig?.enabled ?? true,
      detectTabSwitch: c.proctorConfig?.detectTabSwitch ?? true,
      blockCopyPaste: c.proctorConfig?.blockCopyPaste ?? true,
      enforceFullscreen: c.proctorConfig?.enforceFullscreen ?? true,
      blockRightClick: c.proctorConfig?.blockRightClick ?? true,
      enableWebcam: c.proctorConfig?.enableWebcam ?? true,
      enableAudioMonitor: c.proctorConfig?.enableAudioMonitor ?? true,
      detectMultipleLogin: c.proctorConfig?.detectMultipleLogin ?? true,
      recordVideoClips: c.proctorConfig?.recordVideoClips ?? true,
      maxViolations: c.proctorConfig?.maxViolations ?? 5,
      autoSubmitOnLimit:
        c.proctorConfig?.autoSubmitOnLimit !== undefined
          ? Boolean(c.proctorConfig.autoSubmitOnLimit)
          : true,
      headerWarningOnly: Boolean(c.proctorConfig?.headerWarningOnly),
      sebEnabled: Boolean(c.sebConfig?.enabled),
      sebStrictKeyValidation: c.sebConfig?.strictKeyValidation !== false,
      sebAllowQuitAfterSubmit: c.sebConfig?.allowQuitAfterSubmit !== false,
      sebQuitPassword: c.sebConfig?.quitPassword || '',
      leaderboardEnabled: c.leaderboardConfig?.enabled ?? true,
      leaderboardAnonymous: c.leaderboardConfig?.displayMode === 'anonymous',
      leaderboardTopN: c.leaderboardConfig?.topN ?? 50,
      showTotalPointsEarned: c.showTotalPointsEarned ?? true,
      feedbackEnabled: Boolean(c.feedbackEnabled),
      codeRunCooldownSeconds: c.codeRunCooldownSeconds ?? 30,
      maxCodeSubmissions: c.maxCodeSubmissions ?? 3,
      enableMcq: Boolean(c.enableMcq),
      expectedMcqCount: c.expectedMcqCount ?? 5,
      mcqQuestionsPerParticipant: (c as any).mcqQuestionsPerParticipant ?? c.expectedMcqCount ?? 5,
      enableFillBlank: Boolean((c as any).enableFillBlank),
      expectedFillBlankCount: (c as any).expectedFillBlankCount ?? 3,
      fillBlankQuestionsPerParticipant: (c as any).fillBlankQuestionsPerParticipant ?? (c as any).expectedFillBlankCount ?? 3,
      enableCoding: (c as any).enableCoding !== false,
      expectedCodingCount: c.expectedCodingCount ?? 2,
      questionsPerParticipant: c.questionsPerParticipant ?? 2,
      questionAllocationMethod: c.questionAllocationMethod || 'round_robin',
    });
  };

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const formatDatePart = (iso?: string) => {
    if (!iso) return '—';
    const dt = new Date(iso);
    if (isNaN(dt.getTime())) return '—';
    return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
  };

  const formatTimePart = (iso?: string) => {
    if (!iso) return '';
    const dt = new Date(iso);
    if (isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const columns = [
    {
      key: 'sno',
      header: 'S.No.',
      render: (c: Contest) => {
        const idx = contests.findIndex((item) => item._id === c._id);
        return (
          <span className="text-xs font-semibold text-slate-500 font-poppins tabular-nums">
            {(page - 1) * 10 + (idx >= 0 ? idx + 1 : 1)}
          </span>
        );
      },
    },
    {
      key: 'title',
      header: 'Name',
      render: (c: Contest) => {
        const parts: string[] = [];
        parts.push(`Coding: ${c.questionsPerParticipant || 2}/user`);
        if (c.enableMcq) parts.push(`${c.expectedMcqCount || 0} MCQ`);
        if ((c as any).enableFillBlank) parts.push(`${(c as any).expectedFillBlankCount || 0} Fill-in`);
        if (!c.showTotalPointsEarned) parts.push('Points Hidden');
        return (
          <div className="space-y-1 max-w-[320px]">
            <Link
              href={`/contests/${c._id}`}
              className="text-sm font-semibold text-slate-900 hover:text-[#3760F8] transition-colors block tracking-tight truncate"
            >
              {c.title}
            </Link>
            <div className="flex items-center gap-1.5 flex-wrap">
              {c.batchCode && (
                <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-[5px] bg-[#F4F6FF] text-[#3760F8] border border-[#D7E0FF] font-poppins tabular-nums">
                  {c.batchCode}
                </span>
              )}
              {c.proctorConfig?.enabled && (
                <span className="text-[10px] font-medium text-slate-500">
                  &middot; Proctored
                </span>
              )}
              {c.sebConfig?.enabled && (
                <span className="text-[10px] font-medium text-[#3760F8]">
                  &middot; SEB
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 font-poppins tabular-nums">
              {parts.join(' · ')} &middot; ID: {String(c._id || c.id).slice(-6)}
            </p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (c: Contest) => {
        const isManual = c.activationMode === 'manual';
        const computed = (c as any).computedStatus || c.status;
        const isCurrentlyOff = Boolean(c.isTurnedOff);
        const label = isCurrentlyOff ? 'Offline' : computed === 'live' ? 'Live' : computed.charAt(0).toUpperCase() + computed.slice(1);
        return (
          <div className="space-y-1 whitespace-nowrap">
            <Badge color={isCurrentlyOff ? 'red' : statusColor[computed] || 'gray'}>
              {label}
            </Badge>
            <p className="text-[10.5px] text-slate-400 font-medium">
              {isManual ? 'Manual' : 'Scheduled'} &middot; {c.durationMinutes}m
            </p>
          </div>
        );
      },
    },
    {
      key: 'startDate',
      header: 'Start Date',
      render: (c: Contest) =>
        c.activationMode === 'manual' ? (
          <span className="text-xs text-slate-500 font-medium">Manual</span>
        ) : (
          <div className="space-y-0.5 font-poppins tabular-nums">
            <p className="text-xs font-medium text-slate-800 whitespace-nowrap">{formatDatePart(c.startTime)}</p>
            <p className="text-[11px] text-slate-400 whitespace-nowrap">{formatTimePart(c.startTime)}</p>
          </div>
        ),
    },
    {
      key: 'endDate',
      header: 'End Date',
      render: (c: Contest) =>
        c.activationMode === 'manual' ? (
          <span className="text-xs text-slate-500 font-medium tabular-nums">{c.durationMinutes} mins</span>
        ) : (
          <div className="space-y-0.5 font-poppins tabular-nums">
            <p className="text-xs font-medium text-slate-800 whitespace-nowrap">{formatDatePart(c.endTime)}</p>
            <p className="text-[11px] text-slate-400 whitespace-nowrap">{formatTimePart(c.endTime)}</p>
          </div>
        ),
    },
    {
      key: 'session',
      header: 'Session',
      render: (c: Contest) => {
        const isOff = Boolean(c.isTurnedOff);
        return (
          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={!isOff}
              aria-label={`Toggle ${c.title} ${isOff ? 'ON' : 'OFF'}`}
              onClick={() => toggleMutation.mutate({ id: c._id, isTurnedOff: !isOff })}
              className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                !isOff ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${
                  !isOff ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-[5px] ${
                !isOff ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'
              }`}
            >
              {!isOff ? 'Live' : 'Closed'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      render: (c: Contest) => {
        const isOpen = openMenuId === c._id;
        return (
          <div className="flex items-center gap-1.5 relative">
            <Link href={`/contests/${c._id}`}>
              <Button variant="outline" size="sm" className="h-8 px-3 text-xs font-semibold rounded-[8px]">
                Manage
              </Button>
            </Link>
            <button
              type="button"
              title="Duplicate contest"
              onClick={() => duplicateMutation.mutate(c._id)}
              className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="More actions"
              onClick={() => setOpenMenuId(isOpen ? null : c._id)}
              className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
            {isOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setOpenMenuId(null)} />
                <div className="absolute right-0 top-9 z-30 w-36 bg-white rounded-[8px] border border-slate-200 shadow-lg py-1 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      openEdit(c);
                    }}
                    className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-slate-500" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setTimingModal({ id: c._id, title: c.title });
                    }}
                    className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    Extend Time
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setDeleteId(c._id);
                    }}
                    className="w-full px-3 py-2 text-left text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Assessment Contests</h1>
          <p className="text-xs text-slate-500 mt-1">
            Create, schedule, manage sections &amp; question banks, and monitor live exam environments
          </p>
        </div>
        <Button size="sm" onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
          Create Contest
        </Button>
      </div>

      {/* Search & Super Admin Company Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="flex-1 max-w-md">
          <Input
            placeholder="Filter contests by title or ID..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {isSuper && (
          <div className="w-full sm:w-64">
            <Select
              leftIcon={<Building2 className="w-3.5 h-3.5 text-slate-400" />}
              value={selectedCompanyId}
              onChange={(e) => {
                setSelectedCompanyId(e.target.value);
                setPage(1);
              }}
              aria-label="Filter contests by company"
            >
              <option value="">All Companies</option>
              {companies.map((comp: any) => (
                <option key={comp._id || comp.id} value={String(comp._id || comp.id)}>
                  {comp.name}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* Main Table */}
      <Table
        columns={columns}
        data={contests}
        loading={isLoading}
        rowKey={(c) => c._id}
        emptyMessage="No contests found. Click 'Create Contest' to launch your first assessment."
      />

      {pagination && (
        <Pagination
          page={page}
          totalPages={pagination.totalPages || 1}
          total={pagination.total || 0}
          limit={limit}
          onPageChange={(p) => setPage(p)}
          onLimitChange={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}

      {/* Create Contest Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create New Assessment Contest" size="lg">
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          {errorMsg && (
            <div className="flex items-center gap-2.5 p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <ContestFormInputs form={form} setForm={setForm} rubrics={rubrics} idPrefix="create" />

          <div className="flex gap-2.5 justify-end pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => createMutation.mutate()}
              loading={createMutation.isPending}
            >
              Create Contest
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Contest Modal */}
      <Modal open={!!editContest} onClose={() => setEditContest(null)} title="Edit Contest Settings" size="lg">
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          {errorMsg && (
            <div className="flex items-center gap-2.5 p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <ContestFormInputs form={form} setForm={setForm} rubrics={rubrics} idPrefix="edit" />

          <div className="flex gap-2.5 justify-end pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setEditContest(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => editContest && updateMutation.mutate({ id: editContest._id })}
              loading={updateMutation.isPending}
              disabled={!form.title.trim()}
            >
              Save Changes
            </Button>
          </div>
        </div>
      </Modal>

      {/* Adjust Timing Modal */}
      <Modal open={!!timingModal} onClose={() => setTimingModal(null)} title={`Extend Time &bull; ${timingModal?.title || ''}`}>
        <div className="space-y-4">
          <Input
            label="Extension Minutes"
            type="number"
            min="1"
            placeholder="e.g. 15"
            value={extensionMin}
            onChange={(e) => setExtensionMin(e.target.value)}
          />
          <Input
            label="Reason for Extension"
            placeholder="e.g. Platform network delay resolution"
            value={timingReason}
            onChange={(e) => setTimingReason(e.target.value)}
          />
          <div className="flex gap-2.5 justify-end pt-2">
            <Button variant="outline" size="sm" onClick={() => setTimingModal(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() =>
                timingModal &&
                timingMutation.mutate({
                  id: timingModal.id,
                  ext: Number(extensionMin),
                  reason: timingReason,
                })
              }
              loading={timingMutation.isPending}
              disabled={!extensionMin || !timingReason}
            >
              Apply Extension
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete Contest Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
        loading={deleteMutation.isPending}
        title="Delete Contest"
        message="Are you sure you want to delete this contest? All question associations, participant rosters, and attempts will be permanently erased."
        confirmLabel="Delete Contest"
        danger
      />
    </div>
  );
}
