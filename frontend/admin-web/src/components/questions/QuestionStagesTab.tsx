'use client';

import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { questionStagesApi, questionsApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { toast } from '@/store/toastStore';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  Layers,
  Clock,
  CheckSquare,
  FileText,
  Code2,
  Sparkles,
  Check,
} from 'lucide-react';

type QType = 'mcq' | 'fill_blank' | 'coding' | 'vibe_coding';

interface StageFormState {
  stageCode: string;
  name: string;
  description: string;
  durationMinutes: number;
  nextStageWaitSeconds: number;
  enableMcq: boolean;
  mcqQuestionsPerParticipant: number;
  mcqQuestionIds: string[];
  enableFillBlank: boolean;
  fillBlankQuestionsPerParticipant: number;
  fillBlankQuestionIds: string[];
  enableCoding: boolean;
  questionsPerParticipant: number;
  codingQuestionIds: string[];
  enableVibeCoding: boolean;
  vibeCodingQuestionsPerParticipant: number;
  vibeCodingQuestionIds: string[];
  vibeConfig: {
    maxPromptsPerQuestion: number;
    promptCooldownSeconds: number;
    debugBugCount: number;
    primaryProvider: 'auto' | 'openai' | 'gemini' | 'groq';
  };
}

const EMPTY_FORM: StageFormState = {
  stageCode: '',
  name: '',
  description: '',
  durationMinutes: 30,
  nextStageWaitSeconds: 30,
  enableMcq: false,
  mcqQuestionsPerParticipant: 1,
  mcqQuestionIds: [],
  enableFillBlank: false,
  fillBlankQuestionsPerParticipant: 1,
  fillBlankQuestionIds: [],
  enableCoding: false,
  questionsPerParticipant: 1,
  codingQuestionIds: [],
  enableVibeCoding: false,
  vibeCodingQuestionsPerParticipant: 1,
  vibeCodingQuestionIds: [],
  vibeConfig: {
    maxPromptsPerQuestion: 8,
    promptCooldownSeconds: 8,
    debugBugCount: 2,
    primaryProvider: 'auto',
  },
};

export function QuestionStagesTab() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<StageFormState>(EMPTY_FORM);
  const [pickerSearch, setPickerSearch] = useState('');
  const [activePickerType, setActivePickerType] = useState<QType>('mcq');

  const { data: stages = [], isLoading } = useQuery<any[]>({
    queryKey: ['question-stages'],
    queryFn: () => questionStagesApi.list(),
  });

  const { data: allQuestions = [] } = useQuery<any[]>({
    queryKey: ['questions-global-pool'],
    queryFn: () => questionsApi.listAll({ contestId: 'global_bank' }),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const enableMcq = Boolean(form.enableMcq || form.mcqQuestionIds.length > 0);
      const enableFillBlank = Boolean(form.enableFillBlank || form.fillBlankQuestionIds.length > 0);
      const enableCoding = Boolean(form.enableCoding || form.codingQuestionIds.length > 0);
      const enableVibeCoding = Boolean(form.enableVibeCoding || form.vibeCodingQuestionIds.length > 0);

      const safeInt = (val: unknown, fallback: number, min = 0, max = 9999) => {
        const n = Math.round(Number(val));
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
      };

      const stageCode = form.stageCode.trim().toUpperCase();
      const name = form.name.trim();
      if (stageCode.length < 2) throw new Error('Stage code must be at least 2 characters.');
      if (name.length < 2) throw new Error('Stage name must be at least 2 characters.');
      if (
        form.mcqQuestionIds.length === 0 &&
        form.fillBlankQuestionIds.length === 0 &&
        form.codingQuestionIds.length === 0 &&
        form.vibeCodingQuestionIds.length === 0
      ) {
        throw new Error('Select at least one question for this stage before saving.');
      }

      const payload = {
        stageCode,
        name,
        description: (form.description || '').trim(),
        durationMinutes: safeInt(form.durationMinutes, 30, 1, 1440),
        nextStageWaitSeconds: safeInt(form.nextStageWaitSeconds, 30, 0, 3600),
        enableMcq,
        mcqQuestionIds: form.mcqQuestionIds,
        mcqQuestionsPerParticipant: enableMcq
          ? form.mcqQuestionIds.length
          : 0,
        enableFillBlank,
        fillBlankQuestionIds: form.fillBlankQuestionIds,
        fillBlankQuestionsPerParticipant: enableFillBlank
          ? form.fillBlankQuestionIds.length
          : 0,
        enableCoding,
        codingQuestionIds: form.codingQuestionIds,
        questionsPerParticipant: enableCoding
          ? form.codingQuestionIds.length
          : 0,
        enableVibeCoding,
        vibeCodingQuestionIds: form.vibeCodingQuestionIds,
        vibeCodingQuestionsPerParticipant: enableVibeCoding
          ? form.vibeCodingQuestionIds.length
          : 0,
        ...(enableVibeCoding
          ? {
              vibeConfig: {
                maxPromptsPerQuestion: safeInt(form.vibeConfig?.maxPromptsPerQuestion, 8, 1, 100),
                promptCooldownSeconds: safeInt(form.vibeConfig?.promptCooldownSeconds, 8, 0, 300),
                debugBugCount: safeInt(form.vibeConfig?.debugBugCount, 2, 0, 20),
                primaryProvider: form.vibeConfig?.primaryProvider || 'auto',
              },
            }
          : {}),
      };
      if (editingId) return questionStagesApi.update(editingId, payload);
      return questionStagesApi.create(payload);
    },
    onSuccess: () => {
      toast.success(editingId ? 'Question stage updated.' : 'Question stage created.', editingId ? 'Updated' : 'Created');
      qc.invalidateQueries({ queryKey: ['question-stages'] });
      setModalOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    },
    onError: (err: any) => {
      toast.error(getErrorMessage(err, 'Failed to save stage.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => questionStagesApi.delete(id),
    onSuccess: () => {
      toast.success('Question stage deleted.', 'Deleted');
      qc.invalidateQueries({ queryKey: ['question-stages'] });
    },
    onError: (err: any) => {
      toast.error(getErrorMessage(err, 'Failed to delete stage.'));
    },
  });

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setPickerSearch('');
    setActivePickerType('mcq');
    setModalOpen(true);
  };

  const openEdit = (st: any) => {
    setEditingId(String(st.id || st._id));
    setForm({
      stageCode: st.stageCode || '',
      name: st.name || '',
      description: st.description || '',
      durationMinutes: Number(st.durationMinutes) || 30,
      nextStageWaitSeconds: st.nextStageWaitSeconds !== undefined ? Number(st.nextStageWaitSeconds) : 30,
      enableMcq: Boolean(st.enableMcq),
      mcqQuestionsPerParticipant: Number(st.mcqQuestionsPerParticipant) || 1,
      mcqQuestionIds: Array.isArray(st.mcqQuestionIds) ? st.mcqQuestionIds.map(String) : [],
      enableFillBlank: Boolean(st.enableFillBlank),
      fillBlankQuestionsPerParticipant: Number(st.fillBlankQuestionsPerParticipant) || 1,
      fillBlankQuestionIds: Array.isArray(st.fillBlankQuestionIds) ? st.fillBlankQuestionIds.map(String) : [],
      enableCoding: Boolean(st.enableCoding),
      questionsPerParticipant: Number(st.questionsPerParticipant) || 1,
      codingQuestionIds: Array.isArray(st.codingQuestionIds) ? st.codingQuestionIds.map(String) : [],
      enableVibeCoding: Boolean(st.enableVibeCoding),
      vibeCodingQuestionsPerParticipant: Number(st.vibeCodingQuestionsPerParticipant) || 1,
      vibeCodingQuestionIds: Array.isArray(st.vibeCodingQuestionIds) ? st.vibeCodingQuestionIds.map(String) : [],
      vibeConfig: {
        maxPromptsPerQuestion: Number(st.vibeConfig?.maxPromptsPerQuestion) || 8,
        promptCooldownSeconds: st.vibeConfig?.promptCooldownSeconds !== undefined ? Number(st.vibeConfig.promptCooldownSeconds) : 8,
        debugBugCount: Number(st.vibeConfig?.debugBugCount) || 2,
        primaryProvider: st.vibeConfig?.primaryProvider || 'auto',
      },
    });
    const firstEnabled: QType = st.enableMcq
      ? 'mcq'
      : st.enableFillBlank
      ? 'fill_blank'
      : st.enableCoding
      ? 'coding'
      : st.enableVibeCoding
      ? 'vibe_coding'
      : 'mcq';
    setActivePickerType(firstEnabled);
    setPickerSearch('');
    setModalOpen(true);
  };

  const toggleQuestionId = (type: QType, qid: string) => {
    setForm((prev) => {
      const key =
        type === 'mcq'
          ? 'mcqQuestionIds'
          : type === 'fill_blank'
          ? 'fillBlankQuestionIds'
          : type === 'coding'
          ? 'codingQuestionIds'
          : 'vibeCodingQuestionIds';
      const exists = prev[key].includes(qid);
      return {
        ...prev,
        [key]: exists ? prev[key].filter((id) => id !== qid) : [...prev[key], qid],
      };
    });
  };

  const filteredStages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stages;
    return stages.filter(
      (s: any) =>
        String(s.stageCode || '').toLowerCase().includes(q) ||
        String(s.name || '').toLowerCase().includes(q)
    );
  }, [stages, search]);

  const pickerQuestions = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return allQuestions.filter((item: any) => {
      if (item.type !== activePickerType) return false;
      if (!q) return true;
      return (
        String(item.title || '').toLowerCase().includes(q) ||
        String(item.questionCode || '').toLowerCase().includes(q)
      );
    });
  }, [allQuestions, activePickerType, pickerSearch]);

  const selectedIdsForActiveType =
    activePickerType === 'mcq'
      ? form.mcqQuestionIds
      : activePickerType === 'fill_blank'
      ? form.fillBlankQuestionIds
      : activePickerType === 'coding'
      ? form.codingQuestionIds
      : form.vibeCodingQuestionIds;

  const totalSelectedQuestions = useMemo(() => {
    const ids = new Set<string>([
      ...(form.enableMcq ? form.mcqQuestionIds : []),
      ...(form.enableFillBlank ? form.fillBlankQuestionIds : []),
      ...(form.enableCoding ? form.codingQuestionIds : []),
      ...(form.enableVibeCoding ? form.vibeCodingQuestionIds : []),
    ]);
    return ids.size;
  }, [form]);

  const totalSelectedMarks = useMemo(() => {
    const ids = new Set<string>([
      ...(form.enableMcq ? form.mcqQuestionIds : []),
      ...(form.enableFillBlank ? form.fillBlankQuestionIds : []),
      ...(form.enableCoding ? form.codingQuestionIds : []),
      ...(form.enableVibeCoding ? form.vibeCodingQuestionIds : []),
    ]);
    let sum = 0;
    for (const q of allQuestions) {
      if (ids.has(String(q.id || q._id))) {
        sum += Number(q.marks) || 0;
      }
    }
    return sum;
  }, [allQuestions, form]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search stages by unique stage code or name..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:border-[#385DF5] focus:outline-none"
          />
        </div>
        <Button onClick={openCreate} size="sm" className="gap-1.5">
          <Plus className="w-4 h-4" />
          <span>Create Stage</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Loading question stages...
        </div>
      ) : filteredStages.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-12 text-center space-y-2">
          <Layers className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">No Question Stages yet</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Create reusable stages with a unique Stage Code (e.g. STG-MCQ-1) combining any mix of MCQ, Fill in the Blanks, Coding, or Vibe Coding questions. Link them into Question Banks for Assessment Drives, or assign them directly to Contests.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredStages.map((st: any) => (
            <div
              key={st.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 shadow-xs hover:border-[#385DF5]/40 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#EEF2FF] border border-[#C7D4FC] text-[#385DF5] text-[11px] font-bold tracking-wide">
                      {st.stageCode}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 mt-1.5">{st.name}</h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(st)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-[#385DF5] hover:bg-blue-50 cursor-pointer"
                      title="Edit stage"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Delete stage "${st.stageCode}"?`)) {
                          deleteMutation.mutate(st.id);
                        }
                      }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Delete stage"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {st.description && <p className="text-xs text-slate-500 line-clamp-2">{st.description}</p>}

                <div className="flex flex-wrap gap-1.5">
                  {st.enableMcq && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-semibold">
                      MCQ: {st.mcqCount || 0}
                    </span>
                  )}
                  {st.enableFillBlank && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-semibold">
                      Fill Blank: {st.fillBlankCount || 0}
                    </span>
                  )}
                  {st.enableCoding && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                      Coding: {st.codingCount || 0}
                    </span>
                  )}
                  {st.enableVibeCoding && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 text-[11px] font-semibold">
                      Vibe: {st.vibeCodingCount || 0}
                    </span>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Clock className="w-3.5 h-3.5" />
                  {st.durationMinutes} min &bull; Wait {st.nextStageWaitSeconds ?? 30}s
                </span>
                <span className="font-semibold text-slate-700">
                  {st.totalQuestions || 0} Qs &bull; {st.totalMarks || 0} marks
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Stage Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Question Stage' : 'Create Reusable Question Stage'}
        size="xl"
      >
        <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Unique Stage Code *
              </label>
              <input
                type="text"
                value={form.stageCode}
                onChange={(e) => setForm((p) => ({ ...p, stageCode: e.target.value.toUpperCase() }))}
                placeholder="e.g. STG-MCQ-01"
                className="w-full px-3 py-2 text-xs font-semibold uppercase rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Stage Name *</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Aptitude & MCQ Round"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Stage Duration (Minutes) *
              </label>
              <input
                type="number"
                min={1}
                value={form.durationMinutes}
                onChange={(e) => setForm((p) => ({ ...p, durationMinutes: Math.max(1, Number(e.target.value) || 1) }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Wait Timer Before Next Stage (Seconds)
              </label>
              <input
                type="number"
                min={0}
                max={3600}
                value={form.nextStageWaitSeconds}
                onChange={(e) =>
                  setForm((p) => ({ ...p, nextStageWaitSeconds: Math.min(3600, Math.max(0, Number(e.target.value) || 0)) }))
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description (Optional)</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Short note about what this stage covers"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
            />
          </div>

          {/* Question Type Composition */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700">
                Select Question Types Included in This Stage (Single or Combined)
              </label>
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EEF2FF] border border-[#C7D4FC] text-[#385DF5] text-[11px] font-bold">
                <span>Total Selected: {totalSelectedQuestions} Q{totalSelectedQuestions === 1 ? '' : 's'}</span>
                <span className="text-[#94A3B8]">&bull;</span>
                <span>{totalSelectedMarks} Marks</span>
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { key: 'enableMcq' as const, type: 'mcq' as QType, label: 'MCQ', icon: CheckSquare, count: form.mcqQuestionIds.length },
                { key: 'enableFillBlank' as const, type: 'fill_blank' as QType, label: 'Fill in Blanks', icon: FileText, count: form.fillBlankQuestionIds.length },
                { key: 'enableCoding' as const, type: 'coding' as QType, label: 'Coding', icon: Code2, count: form.codingQuestionIds.length },
                { key: 'enableVibeCoding' as const, type: 'vibe_coding' as QType, label: 'Vibe Coding', icon: Sparkles, count: form.vibeCodingQuestionIds.length },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = form[opt.key];
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setForm((p) => ({ ...p, [opt.key]: !p[opt.key] }));
                      if (!active) setActivePickerType(opt.type);
                    }}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                      active
                        ? 'bg-[#EEF2FF] border-[#385DF5] text-[#385DF5]'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Icon className="w-3.5 h-3.5" />
                      {opt.label}
                    </span>
                    <span className="text-[11px] font-bold">{opt.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Question Picker for Enabled Types */}
          {(form.enableMcq || form.enableFillBlank || form.enableCoding || form.enableVibeCoding) && (
            <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    form.enableMcq && { type: 'mcq' as QType, label: `MCQ (${form.mcqQuestionIds.length})` },
                    form.enableFillBlank && { type: 'fill_blank' as QType, label: `Fill Blank (${form.fillBlankQuestionIds.length})` },
                    form.enableCoding && { type: 'coding' as QType, label: `Coding (${form.codingQuestionIds.length})` },
                    form.enableVibeCoding && { type: 'vibe_coding' as QType, label: `Vibe Coding (${form.vibeCodingQuestionIds.length})` },
                  ]
                    .filter(Boolean)
                    .map((t: any) => (
                      <button
                        key={t.type}
                        type="button"
                        onClick={() => setActivePickerType(t.type)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                          activePickerType === t.type
                            ? 'bg-[#385DF5] text-white'
                            : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                </div>
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Filter by Question ID or title..."
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white focus:border-[#385DF5] focus:outline-none w-56"
                />
              </div>

              <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg">
                {pickerQuestions.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 text-center">
                    No {activePickerType.replace('_', ' ')} questions found in the Questions repository. Create them in the Questions tab first.
                  </p>
                ) : (
                  pickerQuestions.map((q: any) => {
                    const qid = String(q.id || q._id);
                    const selected = selectedIdsForActiveType.includes(qid);
                    return (
                      <button
                        key={qid}
                        type="button"
                        onClick={() => toggleQuestionId(activePickerType, qid)}
                        className={`w-full px-3 py-2.5 flex items-center justify-between gap-3 text-left text-xs cursor-pointer hover:bg-slate-50 ${
                          selected ? 'bg-blue-50/70' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              selected ? 'bg-[#385DF5] border-[#385DF5] text-white' : 'border-slate-300'
                            }`}
                          >
                            {selected && <Check className="w-3 h-3" />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {q.questionCode && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                                  {q.questionCode}
                                </span>
                              )}
                              <span className="font-semibold text-slate-800 truncate">{q.title}</span>
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                          {q.marks ?? 10} marks
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Vibe Coding AI Config — shown ONLY on the Vibe Coding tab, never on normal Coding */}
          {form.enableVibeCoding && activePickerType === 'vibe_coding' && (
            <div className="space-y-2 p-3 rounded-xl bg-purple-50/60 border border-purple-200">
              <div className="text-[11px] font-semibold text-purple-800">
                Vibe Coding AI Settings (applies only to Vibe Coding questions &mdash; not normal Coding)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-purple-800 mb-1">Max AI Prompts</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.vibeConfig.maxPromptsPerQuestion}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      vibeConfig: {
                        ...p.vibeConfig,
                        maxPromptsPerQuestion: e.target.value === '' ? 1 : Math.min(100, Math.max(1, Number(e.target.value) || 1)),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-purple-800 mb-1">Cooldown (s)</label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={form.vibeConfig.promptCooldownSeconds}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      vibeConfig: {
                        ...p.vibeConfig,
                        promptCooldownSeconds: e.target.value === '' ? 0 : Math.min(300, Math.max(0, Number(e.target.value) || 0)),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-purple-800 mb-1">Debug Bugs</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={form.vibeConfig.debugBugCount}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      vibeConfig: {
                        ...p.vibeConfig,
                        debugBugCount: e.target.value === '' ? 0 : Math.min(20, Math.max(0, Number(e.target.value) || 0)),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-purple-800 mb-1">AI Provider</label>
                <select
                  value={form.vibeConfig.primaryProvider}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      vibeConfig: { ...p.vibeConfig, primaryProvider: e.target.value as any },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                >
                  <option value="auto">Auto</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Gemini</option>
                  <option value="groq">Groq</option>
                </select>
              </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              disabled={!form.stageCode.trim() || !form.name.trim()}
            >
              {editingId ? 'Save Changes' : 'Create Stage'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
