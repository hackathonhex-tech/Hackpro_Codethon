'use client';

import { useState, useMemo, useRef, useEffect, Suspense } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { questionsApi, contestsApi, sectionsApi, questionBanksApi, resolveMediaUrl } from '@/lib/api';
import { PromptImageInput } from '@/components/ui/PromptImageInput';
import { QuestionStagesTab } from '@/components/questions/QuestionStagesTab';
import { ChainedQuestionBanksTab } from '@/components/questions/ChainedQuestionBanksTab';
import { getErrorMessage } from '@/lib/apiClient';
import { toast } from '@/store/toastStore';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Pagination } from '@/components/ui/Pagination';
import { PillTabs } from '@/components/ui/PillTabs';
import { Spinner } from '@/components/ui/Spinner';
import {
  FileQuestion,
  Code2,
  CheckSquare,
  ChevronDown,
  Check,
  RefreshCw,
  ArrowRight,
  Eye,
  CheckCircle2,
  AlertCircle,
  Layers,
  SendHorizontal,
  Plus,
  Trash2,
  Edit2,
  Image as ImageIcon,
  X,
  Database,
  Sparkles,
} from 'lucide-react';

interface BankQuestion {
  id?: string;
  _id?: string;
  contestId?: string;
  contestTitle?: string;
  contestBatchCode?: string | null;
  sectionId?: string;
  sectionTitle?: string | null;
  sourceQuestionId?: string;
  questionCode?: string;
  type: 'coding' | 'mcq' | 'fill_blank' | 'vibe_coding';
  title: string;
  statement?: string;
  marks: number;
  negativeMarks?: number;
  promptImageUrl?: string;
  isMultiSelect?: boolean;
  mcqOptions?: Array<{ id?: string; text: string; isCorrect: boolean }>;
  fillBlankConfig?: {
    promptImageUrl?: string;
    acceptedAnswers?: string[];
    caseSensitive?: boolean;
    trimWhitespace?: boolean;
    placeholder?: string;
  };
  codingConfig?: {
    inputFormat?: string;
    outputFormat?: string;
    constraints?: string;
    runCooldownSeconds?: number;
    testCases?: Array<{
      id?: string;
      input: string;
      expectedOutput?: string;
      output?: string;
      isHidden?: boolean;
      isSample?: boolean;
    }>;
  };
}

function QuestionBankContent() {
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const initialSourceContest = searchParams.get('sourceContestId') || 'all';

  const dropdownRef = useRef<HTMLDivElement>(null);
  const [mainSection, setMainSection] = useState<'questions' | 'stages' | 'banks'>('questions');
  const [createBankSignal, setCreateBankSignal] = useState(0);
  const [sourceContestFilter, setSourceContestFilter] = useState<string>(initialSourceContest);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | 'coding' | 'mcq' | 'fill_blank' | 'vibe_coding'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Preview Modal
  const [previewQuestion, setPreviewQuestion] = useState<BankQuestion | null>(null);

  // Assign Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignIds, setAssignIds] = useState<string[]>([]);
  const [targetContestId, setTargetContestId] = useState<string>('');
  const [targetSectionId, setTargetSectionId] = useState<string>('');
  const [successMsg, _setSuccessMsg] = useState<string | null>(null);
  const setSuccessMsg = (msg: string | null) => {
    _setSuccessMsg(null);
    if (msg) toast.success(msg);
  };
  const [lastAssignedContestId, setLastAssignedContestId] = useState<string | null>(null);
  const [errorMsg, _setErrorMsg] = useState<string | null>(null);
  const setErrorMsg = (msg: string | null) => {
    _setErrorMsg(msg);
    if (msg) toast.error(msg);
  };
  const [deleteTarget, setDeleteTarget] = useState<{ ids: string[]; label: string } | null>(null);

  // Question Bank Pool Builder Modal
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankForm, setBankForm] = useState({
    code: '',
    name: '',
    description: '',
    assessmentMode: 'standard' as 'standard' | 'chained',
    stages: getDefaultChainedStages(),
    enableMcq: false,
    mcqQuestionsPerParticipant: 5,
    mcqQuestionIds: [] as string[],
    enableFillBlank: false,
    fillBlankQuestionsPerParticipant: 3,
    fillBlankQuestionIds: [] as string[],
    enableCoding: true,
    questionsPerParticipant: 2,
    codingQuestionIds: [] as string[],
    questionAllocationMethod: 'round_robin' as 'round_robin' | 'all' | 'random',
  });
  const [bankError, setBankError] = useState<string | null>(null);
  const [bankPickerSearch, setBankPickerSearch] = useState({ mcq: '', fill_blank: '', coding: '' });
  const [addQTargetStageOrder, setAddQTargetStageOrder] = useState<number | null>(null);

  // Add / Edit Question Directly in Question Bank Modal
  const [addQModalOpen, setAddQModalOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [addQAutoSelectInPool, setAddQAutoSelectInPool] = useState(false);
  const [addQError, setAddQError] = useState<string | null>(null);
  const [qType, setQType] = useState<'mcq' | 'fill_blank' | 'coding' | 'vibe_coding'>('fill_blank');
  const [qCommon, setQCommon] = useState({ questionCode: '', title: '', statement: '', marks: 10, negativeMarks: 0 });
  const [qMcqImageUrl, setQMcqImageUrl] = useState('');
  const [qMcqMultiSelect, setQMcqMultiSelect] = useState(false);
  const [qMcqOpts, setQMcqOpts] = useState([
    { text: '', isCorrect: true },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
  ]);
  const [qFillCfg, setQFillCfg] = useState({
    promptImageUrl: '',
    acceptedAnswersText: '',
    multiLineAnswer: false,
    caseSensitive: false,
    placeholder: 'Type the exact expected output or answer...',
  });
  const [qCodingCfg, setQCodingCfg] = useState({
    inputFormat: '',
    outputFormat: '',
    constraints: '',
    runCooldownSeconds: 0,
    testCases: [
      { input: '2\n3', output: '5', isHidden: false },
      { input: '10\n20', output: '30', isHidden: true },
    ],
  });
  const [qVivaCfg, setQVivaCfg] = useState({
    enabled: true,
    prompt: 'Explain your approach, logic, time complexity, and edge cases handled.',
    keywordsText: '',
    maxDurationSeconds: 90,
    codeWeightPercent: 70,
    vivaWeightPercent: 30,
    useSemanticAi: true,
  });

  const openAddQuestionModal = (
    preferredType?: 'mcq' | 'fill_blank' | 'coding' | 'vibe_coding',
    autoSelectInPool = false,
    targetStageOrder: number | null = null
  ) => {
    const resolvedType =
      preferredType || (typeFilter === 'all' ? 'fill_blank' : typeFilter);
    setQType(resolvedType);
    setEditingQuestionId(null);
    setAddQAutoSelectInPool(autoSelectInPool);
    setAddQTargetStageOrder(targetStageOrder);
    setAddQError(null);
    setQCommon({
      questionCode: '',
      title: '',
      statement: '',
      marks: resolvedType === 'coding' || resolvedType === 'vibe_coding' ? 50 : 10,
      negativeMarks: 0,
    });
    setQMcqOpts([
      { text: '', isCorrect: true },
      { text: '', isCorrect: false },
      { text: '', isCorrect: false },
      { text: '', isCorrect: false },
    ]);
    setQMcqImageUrl('');
    setQMcqMultiSelect(false);
    setQFillCfg({
      promptImageUrl: '',
      acceptedAnswersText: '',
      multiLineAnswer: false,
      caseSensitive: false,
      placeholder: 'Type the exact expected output or answer...',
    });
    setQCodingCfg({
      inputFormat: '',
      outputFormat: '',
      constraints: '',
      runCooldownSeconds: 0,
      testCases: [
        { input: '2\n3', output: '5', isHidden: false },
        { input: '10\n20', output: '30', isHidden: true },
      ],
    });
    setAddQModalOpen(true);
  };

  const openEditQuestionModal = (q: any) => {
    const id = getQId(q);
    if (!id) return;
    const rawType = String(q.type || 'mcq').toLowerCase();
    const resolvedType: 'mcq' | 'fill_blank' | 'coding' | 'vibe_coding' =
      rawType === 'vibe_coding'
        ? 'vibe_coding'
        : rawType === 'coding'
        ? 'coding'
        : rawType === 'fill_blank'
        ? 'fill_blank'
        : 'mcq';
    setEditingQuestionId(id);
    setAddQAutoSelectInPool(false);
    setAddQTargetStageOrder(null);
    setAddQError(null);
    setQType(resolvedType);
    setQCommon({
      questionCode: q.questionCode || '',
      title: q.title || '',
      statement: q.statement || '',
      marks: Number(q.marks) || (resolvedType === 'coding' || resolvedType === 'vibe_coding' ? 50 : 10),
      negativeMarks: Number(q.negativeMarks) || 0,
    });
    setQMcqImageUrl(q.promptImageUrl || '');
    setQMcqMultiSelect(Boolean(q.isMultiSelect));
    if (Array.isArray(q.mcqOptions) && q.mcqOptions.length > 0) {
      setQMcqOpts(
        q.mcqOptions.map((opt: any) => ({
          text: String(opt?.text || ''),
          isCorrect: Boolean(opt?.isCorrect),
        }))
      );
    } else {
      setQMcqOpts([
        { text: '', isCorrect: true },
        { text: '', isCorrect: false },
        { text: '', isCorrect: false },
        { text: '', isCorrect: false },
      ]);
    }
    const accepted = Array.isArray(q.fillBlankConfig?.acceptedAnswers)
      ? q.fillBlankConfig.acceptedAnswers
      : [];
    const hasMultiLine = accepted.some((a: string) => String(a || '').includes('\n'));
    setQFillCfg({
      promptImageUrl: q.fillBlankConfig?.promptImageUrl || '',
      acceptedAnswersText: accepted.join('\n'),
      multiLineAnswer: hasMultiLine,
      caseSensitive: Boolean(q.fillBlankConfig?.caseSensitive),
      placeholder: q.fillBlankConfig?.placeholder || 'Type the exact expected output or answer...',
    });
    const rawTcs = Array.isArray(q.codingConfig?.testCases) ? q.codingConfig.testCases : [];
    setQCodingCfg({
      inputFormat: q.codingConfig?.inputFormat || '',
      outputFormat: q.codingConfig?.outputFormat || '',
      constraints: q.codingConfig?.constraints || '',
      runCooldownSeconds: Number(q.codingConfig?.runCooldownSeconds) || 0,
      testCases:
        rawTcs.length > 0
          ? rawTcs.map((tc: any) => ({
              input: String(tc?.input || ''),
              output: String(tc?.expectedOutput ?? tc?.output ?? ''),
              isHidden: Boolean(tc?.isHidden),
            }))
          : [
              { input: '', output: '', isHidden: false },
              { input: '', output: '', isHidden: true },
            ],
    });
    setQVivaCfg({
      enabled: q.vivaConfig?.enabled !== false,
      prompt: q.vivaConfig?.prompt || 'Explain your approach, logic, time complexity, and edge cases handled.',
      keywordsText: Array.isArray(q.vivaConfig?.keywords) ? q.vivaConfig.keywords.join(', ') : '',
      maxDurationSeconds: Number(q.vivaConfig?.maxDurationSeconds) || 90,
      codeWeightPercent: Number(q.vivaConfig?.codeWeightPercent) ?? 70,
      vivaWeightPercent: Number(q.vivaConfig?.vivaWeightPercent) ?? 30,
      useSemanticAi: q.vivaConfig?.useSemanticAi !== false,
    });
    setAddQModalOpen(true);
  };

  const createBankQuestionMutation = useMutation({
    mutationFn: async () => {
      setAddQError(null);
      if (!qCommon.title.trim() || qCommon.title.trim().length < 2) {
        throw new Error('Question title must be at least 2 characters.');
      }
      const statement =
        qCommon.statement.trim() ||
        (qType === 'fill_blank'
          ? 'Inspect the prompt and enter the exact expected answer.'
          : qCommon.title.trim());

      if (qType === 'mcq') {
        const mcqOptions = qMcqOpts
          .filter((o) => o.text.trim().length > 0)
          .map((o, idx) => ({
            id: `opt_${Date.now()}_${idx}`,
            text: o.text.trim(),
            isCorrect: Boolean(o.isCorrect),
          }));
        if (mcqOptions.length < 2) throw new Error('Provide at least 2 MCQ options.');
        const correctCount = mcqOptions.filter((o) => o.isCorrect).length;
        if (correctCount === 0) throw new Error('Mark at least 1 option as correct.');
        if (!qMcqMultiSelect && correctCount > 1) {
          throw new Error('Single Choice questions can only have 1 correct answer.');
        }
        const payload = {
          contestId: 'global_bank',
          sectionId: '',
          ...(qCommon.questionCode.trim() ? { questionCode: qCommon.questionCode.trim().toUpperCase() } : {}),
          type: 'mcq',
          title: qCommon.title.trim(),
          statement,
          marks: Number(qCommon.marks) || 10,
          negativeMarks: Number(qCommon.negativeMarks) || 0,
          isMultiSelect: qMcqMultiSelect,
          promptImageUrl: qMcqImageUrl.trim(),
          mcqOptions,
        };
        return editingQuestionId
          ? questionsApi.update(editingQuestionId, payload)
          : questionsApi.create(payload);
      }

      if (qType === 'fill_blank') {
        const acceptedAnswers = qFillCfg.multiLineAnswer
          ? [
              qFillCfg.acceptedAnswersText
                .replace(/\r\n/g, '\n')
                .split('\n')
                .map((s) => s.trim())
                .join('\n')
                .trim(),
            ].filter(Boolean)
          : qFillCfg.acceptedAnswersText
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
        if (acceptedAnswers.length === 0) {
          throw new Error(
            qFillCfg.multiLineAnswer
              ? 'Enter the expected multi-line answer.'
              : 'Enter at least one accepted answer (one per line).'
          );
        }
        const payload = {
          contestId: 'global_bank',
          sectionId: '',
          ...(qCommon.questionCode.trim() ? { questionCode: qCommon.questionCode.trim().toUpperCase() } : {}),
          type: 'fill_blank',
          title: qCommon.title.trim(),
          statement,
          marks: Number(qCommon.marks) || 10,
          negativeMarks: Number(qCommon.negativeMarks) || 0,
          fillBlankConfig: {
            promptImageUrl: qFillCfg.promptImageUrl.trim(),
            acceptedAnswers,
            caseSensitive: Boolean(qFillCfg.caseSensitive),
            trimWhitespace: true,
            placeholder: qFillCfg.placeholder.trim() || 'Type the exact expected output or answer...',
          },
        };
        return editingQuestionId
          ? questionsApi.update(editingQuestionId, payload)
          : questionsApi.create(payload);
      }

      const testCases = qCodingCfg.testCases
        .filter((tc) => tc.output.trim().length > 0 || tc.input.trim().length > 0)
        .map((tc) => ({
          input: tc.input,
          expectedOutput: tc.output,
          isSample: !tc.isHidden,
          isHidden: Boolean(tc.isHidden),
        }));
      if (testCases.length === 0) {
        throw new Error('Provide at least 1 coding test case.');
      }
      const payload = {
        contestId: 'global_bank',
        sectionId: '',
        ...(qCommon.questionCode.trim() ? { questionCode: qCommon.questionCode.trim().toUpperCase() } : {}),
        type: qType === 'vibe_coding' ? 'vibe_coding' : 'coding',
        title: qCommon.title.trim(),
        statement,
        marks: Number(qCommon.marks) || 50,
        negativeMarks: Number(qCommon.negativeMarks) || 0,
        codingConfig: {
          inputFormat: qCodingCfg.inputFormat,
          outputFormat: qCodingCfg.outputFormat,
          constraints: qCodingCfg.constraints,
          runCooldownSeconds: Math.min(300, Math.max(0, Number(qCodingCfg.runCooldownSeconds) || 0)),
          testCases,
        },
        ...(qType === 'vibe_coding'
          ? {
              vivaConfig: {
                enabled: Boolean(qVivaCfg.enabled),
                prompt: qVivaCfg.prompt.trim() || 'Explain your approach, logic, and edge cases handled.',
                keywords: qVivaCfg.keywordsText
                  .split(/[\n,]+/)
                  .map((s) => s.trim())
                  .filter(Boolean),
                maxDurationSeconds: Math.min(300, Math.max(15, Number(qVivaCfg.maxDurationSeconds) || 90)),
                codeWeightPercent: Math.min(100, Math.max(0, Number(qVivaCfg.codeWeightPercent) || 70)),
                vivaWeightPercent: Math.min(100, Math.max(0, Number(qVivaCfg.vivaWeightPercent) || 30)),
                useSemanticAi: Boolean(qVivaCfg.useSemanticAi),
              },
            }
          : {}),
      };
      return editingQuestionId
        ? questionsApi.update(editingQuestionId, payload)
        : questionsApi.create(payload);
    },
    onSuccess: (created: any) => {
      const newId = String(created?.id || created?._id || '');
      if (addQAutoSelectInPool && newId) {
        setBankForm((prev) => {
          if (prev.assessmentMode === 'chained' && addQTargetStageOrder !== null) {
            return {
              ...prev,
              stages: prev.stages.map((st) => {
                if (st.stageOrder !== addQTargetStageOrder) return st;
                if (qType === 'mcq') {
                  return {
                    ...st,
                    enableMcq: true,
                    mcqQuestionIds: Array.from(new Set([...st.mcqQuestionIds, newId])),
                  };
                }
                if (qType === 'fill_blank') {
                  return {
                    ...st,
                    enableFillBlank: true,
                    fillBlankQuestionIds: Array.from(new Set([...st.fillBlankQuestionIds, newId])),
                  };
                }
                return {
                  ...st,
                  enableCoding: true,
                  codingQuestionIds: Array.from(new Set([...st.codingQuestionIds, newId])),
                };
              }),
            };
          }
          if (qType === 'mcq') {
            return {
              ...prev,
              enableMcq: true,
              mcqQuestionIds: Array.from(new Set([...prev.mcqQuestionIds, newId])),
            };
          }
          if (qType === 'fill_blank') {
            return {
              ...prev,
              enableFillBlank: true,
              fillBlankQuestionIds: Array.from(new Set([...prev.fillBlankQuestionIds, newId])),
            };
          }
          return {
            ...prev,
            enableCoding: true,
            codingQuestionIds: Array.from(new Set([...prev.codingQuestionIds, newId])),
          };
        });
      }
      const wasEditing = Boolean(editingQuestionId);
      setAddQModalOpen(false);
      setEditingQuestionId(null);
      setSuccessMsg(
        wasEditing
          ? `Question "${created?.title || qCommon.title}" updated.`
          : `Question "${created?.title || qCommon.title}" added to Question Bank.`
      );
      qc.invalidateQueries({ queryKey: ['question-bank'] });
      qc.invalidateQueries({ queryKey: ['question-bank-library'] });
      qc.invalidateQueries({ queryKey: ['question-stages'] });
      qc.invalidateQueries({ queryKey: ['question-banks'] });
    },
    onError: (err: any) => {
      setAddQError(getErrorMessage(err, editingQuestionId ? 'Failed to update question' : 'Failed to create question'));
    },
  });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const { data: contestsRaw } = useQuery({
    queryKey: ['admin-contests-list'],
    queryFn: () => contestsApi.list(),
  });
  const contests: any[] = Array.isArray(contestsRaw)
    ? contestsRaw
    : (contestsRaw as any)?.data || [];

  const { data: questionsRaw, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['question-bank', sourceContestFilter],
    queryFn: () =>
      questionsApi.listAll({
        ...(sourceContestFilter !== 'all' ? { contestId: sourceContestFilter } : {}),
      }),
  });
  const rawQuestionsList: BankQuestion[] = Array.isArray(questionsRaw) ? questionsRaw : [];
  // When viewing "All Contests", exclude cloned contest copies so questions don't appear duplicated
  const allQuestions: BankQuestion[] =
    sourceContestFilter === 'all'
      ? rawQuestionsList.filter(
          (q: any) => !q.sourceQuestionId || String(q.contestId || '') === 'global_bank'
        )
      : rawQuestionsList;

  const { data: allLibraryRaw } = useQuery({
    queryKey: ['question-bank-library'],
    queryFn: () => questionsApi.listAll({ contestId: 'global_bank' }),
  });
  const libraryQuestions: BankQuestion[] = Array.isArray(allLibraryRaw) ? allLibraryRaw : allQuestions;

  const { data: savedBanksRaw } = useQuery({
    queryKey: ['question-banks'],
    queryFn: () => questionBanksApi.list(),
  });
  const savedBanks: any[] = Array.isArray(savedBanksRaw) ? savedBanksRaw : [];

  const saveBankMutation = useMutation({
    mutationFn: () => {
      const payload =
        bankForm.assessmentMode === 'chained'
          ? {
              code: bankForm.code.trim().toUpperCase(),
              name: bankForm.name.trim(),
              description: bankForm.description,
              assessmentMode: 'chained' as const,
              stages: bankForm.stages.map((st, idx) => ({
                ...st,
                stageOrder: idx + 1,
                title: st.title.trim() || `Stage ${idx + 1}`,
                durationMinutes: Math.max(1, Number(st.durationMinutes) || 30),
                nextStageWaitSeconds: Math.min(3600, Math.max(0, Number(st.nextStageWaitSeconds ?? 30))),
                passingCriteria: {
                  metric: st.passingCriteria.metric,
                  minPassValue: Math.max(0, Number(st.passingCriteria.minPassValue) || 0),
                },
                ...(st.stageType === 'vibe_debug'
                  ? {
                      vibeConfig: {
                        maxPromptsPerQuestion: Math.max(1, Math.min(20, Number(st.vibeConfig?.maxPromptsPerQuestion) || 6)),
                        promptCooldownSeconds: Math.max(0, Math.min(60, Number(st.vibeConfig?.promptCooldownSeconds ?? 6))),
                        debugBugCount: Math.max(1, Math.min(5, Number(st.vibeConfig?.debugBugCount) || 2)),
                        primaryProvider: (st.vibeConfig?.primaryProvider || 'auto') as 'auto' | 'openai' | 'gemini' | 'groq',
                      },
                    }
                  : {}),
              })),
              questionAllocationMethod: bankForm.questionAllocationMethod,
            }
          : {
              ...bankForm,
              assessmentMode: 'standard' as const,
              stages: [],
              code: bankForm.code.trim().toUpperCase(),
              name: bankForm.name.trim(),
            };
      return editingBankId
        ? questionBanksApi.update(editingBankId, payload)
        : questionBanksApi.create(payload);
    },
    onSuccess: (saved: any) => {
      setBankError(null);
      setBankModalOpen(false);
      setEditingBankId(null);
      setSuccessMsg(`Question Bank Pool "${saved?.code || bankForm.code}" saved and ready for Assessment Drives.`);
      qc.invalidateQueries({ queryKey: ['question-banks'] });
    },
    onError: (err: any) => {
      setBankError(getErrorMessage(err, 'Failed to save Question Bank Pool'));
    },
  });

  const deleteBankMutation = useMutation({
    mutationFn: (id: string) => questionBanksApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['question-banks'] });
      toast.success('Question Bank pool deleted.', 'Deleted');
    },
    onError: (err: any) => {
      toast.error(getErrorMessage(err, 'Failed to delete Question Bank pool'));
    },
  });

  const deleteQuestionsMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(ids.map((id) => questionsApi.delete(id)));
      const deletedIds: string[] = [];
      let failedCount = 0;
      let lastError: any = null;
      results.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          deletedIds.push(ids[idx]);
        } else {
          const status = res.reason?.response?.status;
          // Treat 404 (already deleted) as resolved so stale rows clear immediately
          if (status === 404) {
            deletedIds.push(ids[idx]);
          } else {
            failedCount += 1;
            lastError = res.reason;
          }
        }
      });
      if (deletedIds.length === 0 && lastError) {
        throw lastError;
      }
      return { deletedIds, failedCount, lastError };
    },
    onSuccess: ({ deletedIds, failedCount, lastError }) => {
      const deletedSet = new Set(deletedIds);
      setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      if (previewQuestion && deletedSet.has(getQId(previewQuestion))) {
        setPreviewQuestion(null);
      }
      setDeleteTarget(null);
      if (failedCount > 0) {
        setErrorMsg(
          `Deleted ${deletedIds.length}, but ${failedCount} failed: ${getErrorMessage(lastError, 'Unknown error')}`
        );
      } else {
        setErrorMsg(null);
        setSuccessMsg(
          `Deleted ${deletedIds.length} question${deletedIds.length === 1 ? '' : 's'} from Question Bank.`
        );
      }
    },
    onError: (err: any) => {
      setDeleteTarget(null);
      setErrorMsg(getErrorMessage(err, 'Failed to delete question(s)'));
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['question-bank'] });
      qc.invalidateQueries({ queryKey: ['question-bank-library'] });
      qc.invalidateQueries({ queryKey: ['question-banks'] });
      qc.invalidateQueries({ queryKey: ['question-stages'] });
      qc.invalidateQueries({ queryKey: ['questions'] });
    },
  });

  const openCreateBankModal = () => {
    setEditingBankId(null);
    setBankError(null);
    setBankPickerSearch({ mcq: '', fill_blank: '', coding: '' });
    setBankForm({
      code: '',
      name: '',
      description: '',
      assessmentMode: 'standard',
      stages: getDefaultChainedStages(),
      enableMcq: false,
      mcqQuestionsPerParticipant: 5,
      mcqQuestionIds: [],
      enableFillBlank: false,
      fillBlankQuestionsPerParticipant: 3,
      fillBlankQuestionIds: [],
      enableCoding: true,
      questionsPerParticipant: 2,
      codingQuestionIds: [],
      questionAllocationMethod: 'round_robin',
    });
    setBankModalOpen(true);
  };

  const openEditBankModal = (bank: any) => {
    setEditingBankId(String(bank.id || bank._id));
    setBankError(null);
    setBankPickerSearch({ mcq: '', fill_blank: '', coding: '' });
    const isChained = bank.assessmentMode === 'chained' && Array.isArray(bank.stages) && bank.stages.length > 0;
    setBankForm({
      code: bank.code || '',
      name: bank.name || '',
      description: bank.description || '',
      assessmentMode: isChained ? 'chained' : 'standard',
      stages: isChained
        ? bank.stages.map((st: any, idx: number) => ({
            stageOrder: Number(st.stageOrder) || idx + 1,
            title: st.title || `Stage ${idx + 1}`,
            stageType: st.stageType === 'vibe_debug' ? 'vibe_debug' : 'standard',
            durationMinutes: Math.max(1, Number(st.durationMinutes) || 30),
            nextStageWaitSeconds: st.nextStageWaitSeconds !== undefined ? Math.min(3600, Math.max(0, Number(st.nextStageWaitSeconds) || 0)) : 30,
            passingCriteria: {
              metric: st.passingCriteria?.metric || 'score_points',
              minPassValue: Number(st.passingCriteria?.minPassValue) || 0,
            },
            vibeConfig: {
              maxPromptsPerQuestion: Number(st.vibeConfig?.maxPromptsPerQuestion) || 6,
              promptCooldownSeconds: Number(st.vibeConfig?.promptCooldownSeconds ?? 6),
              debugBugCount: Number(st.vibeConfig?.debugBugCount) || 2,
              primaryProvider: st.vibeConfig?.primaryProvider || 'auto',
            },
            enableMcq: Boolean(st.enableMcq),
            mcqQuestionsPerParticipant: Number(st.mcqQuestionsPerParticipant) || 0,
            mcqQuestionIds: Array.isArray(st.mcqQuestionIds) ? st.mcqQuestionIds.map(String) : [],
            enableFillBlank: Boolean(st.enableFillBlank),
            fillBlankQuestionsPerParticipant: Number(st.fillBlankQuestionsPerParticipant) || 0,
            fillBlankQuestionIds: Array.isArray(st.fillBlankQuestionIds) ? st.fillBlankQuestionIds.map(String) : [],
            enableCoding: Boolean(st.enableCoding),
            questionsPerParticipant: Number(st.questionsPerParticipant) || 0,
            codingQuestionIds: Array.isArray(st.codingQuestionIds) ? st.codingQuestionIds.map(String) : [],
          }))
        : getDefaultChainedStages(),
      enableMcq: Boolean(bank.enableMcq),
      mcqQuestionsPerParticipant: Number(bank.mcqQuestionsPerParticipant) || 5,
      mcqQuestionIds: Array.isArray(bank.mcqQuestionIds) ? bank.mcqQuestionIds.map(String) : [],
      enableFillBlank: Boolean(bank.enableFillBlank),
      fillBlankQuestionsPerParticipant: Number(bank.fillBlankQuestionsPerParticipant) || 3,
      fillBlankQuestionIds: Array.isArray(bank.fillBlankQuestionIds) ? bank.fillBlankQuestionIds.map(String) : [],
      enableCoding: bank.enableCoding !== false,
      questionsPerParticipant: Number(bank.questionsPerParticipant) || 2,
      codingQuestionIds: Array.isArray(bank.codingQuestionIds) ? bank.codingQuestionIds.map(String) : [],
      questionAllocationMethod: bank.questionAllocationMethod || 'round_robin',
    });
    setBankModalOpen(true);
  };

  const { data: targetSectionsRaw } = useQuery({
    queryKey: ['sections', targetContestId],
    queryFn: () => sectionsApi.getByContest(targetContestId),
    enabled: Boolean(assignModalOpen && targetContestId),
  });
  const targetSections: any[] = Array.isArray(targetSectionsRaw) ? targetSectionsRaw : [];

  useEffect(() => {
    if (targetSections.length > 0 && !targetSections.some((s) => String(s.id || s._id) === targetSectionId)) {
      setTargetSectionId(String(targetSections[0].id || targetSections[0]._id));
    } else if (targetSections.length === 0) {
      setTargetSectionId('');
    }
  }, [targetSections, targetSectionId]);

  const getQId = (q: BankQuestion) => String(q.id || q._id || '');

  const filteredQuestions = useMemo(() => {
    return allQuestions.filter((q) => {
      if (typeFilter !== 'all' && q.type !== typeFilter) return false;
      if (search.trim()) {
        const s = search.trim().toLowerCase();
        const match =
          (q.title || '').toLowerCase().includes(s) ||
          (q.statement || '').toLowerCase().includes(s) ||
          (q.contestTitle || '').toLowerCase().includes(s);
        if (!match) return false;
      }
      return true;
    });
  }, [allQuestions, typeFilter, search]);

  useEffect(() => {
    setPage(1);
  }, [typeFilter, search, sourceContestFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredQuestions.length / limit));
  const safePage = Math.min(page, totalPages);
  const paginatedQuestions = useMemo(() => {
    const start = (safePage - 1) * limit;
    return filteredQuestions.slice(start, start + limit);
  }, [filteredQuestions, safePage, limit]);

  const codingCount = allQuestions.filter((q) => q.type === 'coding').length;
  const mcqCount = allQuestions.filter((q) => q.type === 'mcq').length;
  const fillBlankCount = allQuestions.filter((q) => q.type === 'fill_blank').length;

  const activeSourceContest = contests.find(
    (c: any) => String(c.id || c._id) === String(sourceContestFilter)
  );

  const toggleSelect = (qid: string) => {
    setSelectedIds((prev) =>
      prev.includes(qid) ? prev.filter((id) => id !== qid) : [...prev, qid]
    );
  };

  const toggleSelectAll = () => {
    const visibleIds = filteredQuestions.map(getQId).filter(Boolean);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...visibleIds])));
    }
  };

  const openAssignModal = (ids: string[]) => {
    setErrorMsg(null);
    setAssignIds(ids);
    if (!targetContestId && contests.length > 0) {
      const other = contests.find((c: any) => String(c.id || c._id) !== sourceContestFilter) || contests[0];
      setTargetContestId(String(other.id || other._id));
    }
    setAssignModalOpen(true);
  };

  const assignMutation = useMutation({
    mutationFn: () => {
      setErrorMsg(null);
      return questionsApi.assignToContest({
        contestId: targetContestId,
        ...(targetSectionId ? { sectionId: targetSectionId } : {}),
        questionIds: assignIds,
      });
    },
    onSuccess: (res: any) => {
      const assignedCount = res?.assignedCount ?? 0;
      const skippedCount = res?.skippedCount ?? 0;
      const targetContest = contests.find((c: any) => String(c.id || c._id) === targetContestId);
      const contestName = targetContest?.title || 'target contest';

      setSuccessMsg(
        `Assigned ${assignedCount} question(s) into "${contestName}"` +
          (skippedCount > 0 ? ` (${skippedCount} already present skipped).` : '.')
      );
      setLastAssignedContestId(targetContestId);
      setAssignModalOpen(false);
      setSelectedIds([]);
      qc.invalidateQueries({ queryKey: ['questions', targetContestId] });
      qc.invalidateQueries({ queryKey: ['sections', targetContestId] });
      qc.invalidateQueries({ queryKey: ['question-bank'] });
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to assign questions to contest'));
    },
  });

  const allVisibleSelected =
    filteredQuestions.length > 0 &&
    filteredQuestions.every((q) => selectedIds.includes(getQId(q)));

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <FileQuestion className="w-6 h-6 text-[#3760F8]" />
              <span>Question Bank</span>
            </h1>
            <Badge color="primary">{allQuestions.length} Total Questions</Badge>
            {activeSourceContest && (
              <Badge color="neon">Source: {activeSourceContest.title}</Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            View all coding challenges and MCQs across contests, filter by source contest, and assign them into any contest.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openAddQuestionModal()}
            leftIcon={<Plus className="w-4 h-4 text-[#3760F8]" />}
          >
            Add Question
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setMainSection('banks');
              setCreateBankSignal((n) => n + 1);
            }}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Create Question Bank
          </Button>
          {selectedIds.length > 0 && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openAssignModal(selectedIds)}
                leftIcon={<SendHorizontal className="w-3.5 h-3.5" />}
              >
                Assign Selected to Contest ({selectedIds.length})
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() =>
                  setDeleteTarget({
                    ids: [...selectedIds],
                    label: `${selectedIds.length} selected question${selectedIds.length === 1 ? '' : 's'}`,
                  })
                }
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
              >
                Delete Selected ({selectedIds.length})
              </Button>
            </>
          )}
          {filteredQuestions.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={toggleSelectAll}
            >
              {allVisibleSelected ? 'Deselect All' : `Select All (${filteredQuestions.length})`}
            </Button>
          )}
        </div>
      </div>

      {/* Saved Question Bank Pools (Ready for Assessment Drives) */}
      <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#3760F8]" />
              <span>Saved Question Bank Pools</span>
              <Badge color="primary">{savedBanks.length}</Badge>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Build structured section pools (MCQ, Fill in the Blanks, Coding) with a Question Bank Code to attach directly when creating an Assessment Drive.
            </p>
          </div>
        </div>

        {savedBanks.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-slate-200 bg-[#F7F8FC]/70 px-4 py-5 text-center text-xs text-slate-500">
            No Question Bank Pools saved yet. Click <strong>Create Question Bank</strong> above to configure section pools and assign questions with a reusable code.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {savedBanks.map((bank: any) => (
              <div
                key={bank.id}
                className="p-4 rounded-[8px] border border-slate-200 bg-[#F7F8FC]/60 hover:border-[#3760F8]/40 transition-colors space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block font-poppins tabular-nums text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-[#EEF2FF] text-[#3760F8] border border-indigo-200">
                      {bank.code}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 mt-1.5 truncate">{bank.name}</h3>
                    {bank.description && (
                      <p className="text-[11px] text-slate-500 line-clamp-1">{bank.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditBankModal(bank)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-[#3760F8] hover:bg-white cursor-pointer"
                      title="Edit Question Bank Pool"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteBankMutation.mutate(bank.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-white cursor-pointer"
                      title="Delete Question Bank Pool"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {bank.assessmentMode === 'chained' && Array.isArray(bank.stages) && bank.stages.length > 0 ? (
                    <>
                      <Badge color="purple">
                        Chained • {bank.stages.length} Stages ({bank.totalDurationMinutes || 0}m)
                      </Badge>
                      {bank.stages.map((st: any) => (
                        <Badge key={st.stageOrder} color="gray">
                          S{st.stageOrder}: {st.durationMinutes}m (Pass &ge; {st.passingCriteria?.minPassValue ?? 0}{' '}
                          {st.passingCriteria?.metric === 'correct_count'
                            ? 'correct'
                            : st.passingCriteria?.metric === 'percentage'
                            ? '%'
                            : 'pts'})
                        </Badge>
                      ))}
                    </>
                  ) : (
                    <>
                      {bank.enableMcq && (
                        <Badge color="neon">
                          MCQ: {bank.mcqCount ?? bank.mcqQuestionIds?.length ?? 0} pool ({bank.mcqQuestionsPerParticipant}/user)
                        </Badge>
                      )}
                      {bank.enableFillBlank && (
                        <Badge color="yellow">
                          Fill-in: {bank.fillBlankCount ?? bank.fillBlankQuestionIds?.length ?? 0} pool ({bank.fillBlankQuestionsPerParticipant}/user)
                        </Badge>
                      )}
                      {bank.enableCoding && (
                        <Badge color="primary">
                          Coding: {bank.codingCount ?? bank.codingQuestionIds?.length ?? 0} pool ({bank.questionsPerParticipant}/user)
                        </Badge>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inline success banner replaced by global top-right 3s priority toast */}

      {/* 3-Section Question Bank Architecture Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'questions' as const, label: 'Questions', icon: FileQuestion, desc: 'MCQ · Fill Blank · Coding · Vibe Coding' },
          { id: 'stages' as const, label: 'Question Stages', icon: Layers, desc: 'Reusable Stage Codes (for Contests & Banks)' },
          { id: 'banks' as const, label: 'Question Bank', icon: Database, desc: 'Chained Multi-Round Blueprints (Assessment Drives)' },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mainSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMainSection(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                active
                  ? 'bg-[#3760F8] text-white border-[#3760F8] shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {mainSection === 'stages' && <QuestionStagesTab />}
      {mainSection === 'banks' && <ChainedQuestionBanksTab openCreateSignal={createBankSignal} />}

      {mainSection === 'questions' && (
        <>
      {/* Filter & Source Contest Dropdown Toolbar */}
      <div className="bg-white p-4 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
            <div className="w-full sm:w-64 shrink-0">
              <Input
                placeholder="Search by title, statement, contest..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <PillTabs
              items={[
                { id: 'all', label: 'All Types', count: allQuestions.length },
                { id: 'mcq', label: 'MCQ', count: mcqCount },
                { id: 'fill_blank', label: 'Fill in the Blanks', count: fillBlankCount },
                { id: 'coding', label: 'Coding', count: codingCount },
                { id: 'vibe_coding', label: 'Vibe Coding', count: allQuestions.filter((q) => q.type === 'vibe_coding').length },
              ]}
              activeId={typeFilter}
              onChange={(val) => setTypeFilter(val as 'all' | 'coding' | 'mcq' | 'fill_blank' | 'vibe_coding')}
              className="shrink-0"
            />
          </div>

          {/* Sleek Source Contest Dropdown */}
          <div className="flex items-center gap-2 self-end lg:self-auto" ref={dropdownRef}>
            <label className="text-xs font-semibold text-slate-500 whitespace-nowrap">Source Contest:</label>
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsDropdownOpen((prev) => !prev)}
                className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-full text-xs font-semibold bg-white hover:bg-[#F7F8FC] border border-slate-200/90 text-slate-800 shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-[#3760F8]/30 transition-all min-w-[230px] max-w-[340px] cursor-pointer"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="truncate">
                    {sourceContestFilter === 'global_bank'
                      ? 'Global Bank Only'
                      : activeSourceContest
                      ? activeSourceContest.title
                      : 'All Contests'}
                  </span>
                  {activeSourceContest?.batchCode && (
                    <span className="text-[10px] font-poppins tabular-nums font-bold bg-[#EEF2FF] text-[#3760F8] px-1.5 py-0.5 rounded-md shrink-0">
                      {activeSourceContest.batchCode}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                    isDropdownOpen ? 'rotate-180 text-[#3760F8]' : ''
                  }`}
                />
              </button>

              {isDropdownOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-80 bg-white rounded-[10px] border border-slate-200 shadow-xl overflow-hidden py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3 py-1.5 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Filter By Source Contest
                  </div>
                  <div className="max-h-64 overflow-y-auto py-1 divide-y divide-slate-50">
                    <button
                      type="button"
                      onClick={() => {
                        setSourceContestFilter('all');
                        setSelectedIds([]);
                        setIsDropdownOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 hover:bg-[#F7F8FC] transition-colors cursor-pointer ${
                        sourceContestFilter === 'all'
                          ? 'bg-[#EEF2FF]/80 text-[#3760F8] font-bold'
                          : 'text-slate-700 font-medium'
                      }`}
                    >
                      <div className="flex flex-col truncate pr-2">
                        <span className="truncate">All Contests</span>
                        <span className="text-[10px] font-poppins tabular-nums text-slate-400">Show questions from every contest</span>
                      </div>
                      {sourceContestFilter === 'all' && (
                        <div className="w-5 h-5 rounded-full bg-[#3760F8] text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                      )}
                    </button>

                    {contests.map((c: any) => {
                      const cid = String(c.id || c._id);
                      const isSelected = cid === String(sourceContestFilter);
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => {
                            setSourceContestFilter(cid);
                            setSelectedIds([]);
                            setIsDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 hover:bg-[#F7F8FC] transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#EEF2FF]/80 text-[#3760F8] font-bold'
                              : 'text-slate-700 font-medium'
                          }`}
                        >
                          <div className="flex flex-col truncate pr-2">
                            <span className="truncate">{c.title}</span>
                            <span className="text-[10px] font-poppins tabular-nums text-slate-400">
                              Batch: <strong className="text-slate-600">{c.batchCode || 'N/A'}</strong>
                            </span>
                          </div>
                          {isSelected && (
                            <div className="w-5 h-5 rounded-full bg-[#3760F8] text-white flex items-center justify-center shrink-0">
                              <Check className="w-3 h-3 stroke-[3]" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
              title="Refresh questions"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Questions List */}
      {isLoading ? (
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-16 text-center space-y-3 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <FileQuestion className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">No questions found</p>
          <p className="text-xs text-slate-400">
            {search || sourceContestFilter !== 'all'
              ? 'Try clearing the search query or switching the source contest filter, or add a new question directly.'
              : 'Add MCQ, Fill in the Blanks, or Coding questions directly into the Question Bank.'}
          </p>
          <div className="pt-1">
            <Button
              size="sm"
              onClick={() => openAddQuestionModal()}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Add {typeFilter === 'fill_blank' ? 'Fill in the Blanks' : typeFilter === 'mcq' ? 'MCQ' : typeFilter === 'coding' ? 'Coding' : ''} Question
            </Button>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] overflow-hidden divide-y divide-slate-100">
          {paginatedQuestions.map((q, idx) => {
            const qid = getQId(q);
            const isSelected = selectedIds.includes(qid);
            const testCasesCount = q.codingConfig?.testCases?.length || 0;
            const mcqOptionsCount = q.mcqOptions?.length || 0;

            return (
              <div
                key={qid || idx}
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 transition-colors ${
                  isSelected ? 'bg-[#EEF2FF]/60' : 'hover:bg-[#F7F8FC]/70'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(qid)}
                    className="w-4 h-4 mt-1 rounded text-[#3760F8] focus:ring-[#3760F8] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 tracking-tight">{q.title}</span>
                      <Badge color={q.type === 'coding' ? 'purple' : q.type === 'fill_blank' ? 'yellow' : 'primary'}>
                        {q.type === 'coding' ? (
                          <span className="inline-flex items-center gap-1">
                            <Code2 className="w-3 h-3" /> Coding
                          </span>
                        ) : q.type === 'fill_blank' ? (
                          <span>Fill in the Blanks</span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <CheckSquare className="w-3 h-3" /> MCQ
                          </span>
                        )}
                      </Badge>
                      <span className="text-[11px] font-poppins tabular-nums font-bold text-[#3760F8] bg-[#EEF2FF] px-2 py-0.5 rounded-md border border-[#C7D2FE]">
                        {q.marks} Marks
                      </span>
                      {q.contestTitle && (
                        <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                          From: {q.contestTitle}
                        </span>
                      )}
                      {q.type === 'coding' && (
                        <span className="text-[11px] text-slate-400 font-poppins tabular-nums">
                          {testCasesCount} test cases
                        </span>
                      )}
                      {q.type === 'mcq' && (
                        <span className="text-[11px] text-slate-400 font-poppins tabular-nums inline-flex items-center gap-1">
                          <span className="text-slate-600 font-semibold">
                            {q.isMultiSelect ? 'Multiple Choice' : 'Single Choice'}
                          </span>
                          {' • '}
                          {q.promptImageUrl && (
                            <span className="inline-flex items-center gap-1 text-[#3760F8] font-semibold">
                              <ImageIcon className="w-3 h-3" /> Image
                            </span>
                          )}
                          {q.promptImageUrl && ' • '}
                          {mcqOptionsCount} options
                        </span>
                      )}
                      {q.type === 'fill_blank' && (
                        <span className="text-[11px] text-slate-400 font-poppins tabular-nums inline-flex items-center gap-1">
                          {q.fillBlankConfig?.promptImageUrl && (
                            <span className="inline-flex items-center gap-1 text-[#3760F8] font-semibold">
                              <ImageIcon className="w-3 h-3" /> Image
                            </span>
                          )}
                          {q.fillBlankConfig?.promptImageUrl && ' • '}
                          {(q.fillBlankConfig?.acceptedAnswers || []).length} answer(s)
                        </span>
                      )}
                    </div>
                    {q.statement && (
                      <p className="text-xs text-slate-500 line-clamp-2">{q.statement}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs h-8 px-2.5 text-slate-600"
                    onClick={() => setPreviewQuestion(q)}
                    leftIcon={<Eye className="w-3.5 h-3.5" />}
                  >
                    Preview
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs h-8 px-2.5 text-[#3760F8] hover:bg-[#EEF2FF]"
                    onClick={() => openEditQuestionModal(q)}
                    leftIcon={<Edit2 className="w-3.5 h-3.5" />}
                    title="Edit question and answers"
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs h-8 px-3"
                    onClick={() => openAssignModal([qid])}
                  >
                    <span>Assign</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#3760F8] ml-1" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs h-8 px-2.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    onClick={() => setDeleteTarget({ ids: [qid], label: `"${q.title}"` })}
                    leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                    title="Delete question from Question Bank"
                  >
                    Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {filteredQuestions.length > 0 && (
        <Pagination
          page={safePage}
          totalPages={totalPages}
          total={filteredQuestions.length}
          limit={limit}
          onPageChange={(p) => setPage(p)}
          onLimitChange={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}
        </>
      )}

      {/* Assign to Contest Modal */}
      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title={`Assign ${assignIds.length} Question${assignIds.length === 1 ? '' : 's'} to Contest`}
      >
        <div className="space-y-4">
          {errorMsg && (
            <div className="flex items-center gap-2.5 p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="p-3.5 rounded-[8px] bg-[#EEF2FF]/70 border border-[#C7D2FE] text-xs text-slate-700">
            Selected questions will be cloned cleanly into the target contest so editing marks or test cases later will not affect the source contest. Already-assigned questions are automatically skipped.
          </div>

          <Select
            label="Target Contest *"
            selectSize="sm"
            value={targetContestId}
            onChange={(e) => setTargetContestId(e.target.value)}
          >
            <option value="">Select target contest...</option>
            {contests.map((c: any) => {
              const cid = String(c.id || c._id);
              return (
                <option key={cid} value={cid}>
                  {c.title} {c.batchCode ? `(${c.batchCode})` : ''}
                </option>
              );
            })}
          </Select>

          {targetContestId && (
            <div className="space-y-1.5">
              {targetSections.length > 0 ? (
                <Select
                  label="Target Section"
                  selectSize="sm"
                  value={targetSectionId}
                  onChange={(e) => setTargetSectionId(e.target.value)}
                >
                  {targetSections.map((sec: any) => {
                    const sid = String(sec.id || sec._id);
                    return (
                      <option key={sid} value={sid}>
                        {sec.title} ({sec.questionCount ?? 0} questions)
                      </option>
                    );
                  })}
                </Select>
              ) : (
                <div className="p-3 rounded-[8px] bg-[#F7F8FC] border border-slate-200 text-xs text-slate-500 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#3760F8] shrink-0" />
                  <span>No sections in this contest yet — a default &ldquo;Coding Assessment&rdquo; section will be created automatically.</span>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-2.5 justify-end pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setAssignModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!targetContestId || assignIds.length === 0}
              loading={assignMutation.isPending}
              onClick={() => assignMutation.mutate()}
            >
              Confirm Assignment
            </Button>
          </div>
        </div>
      </Modal>

      {/* Preview Question Modal */}
      <Modal
        open={!!previewQuestion}
        onClose={() => setPreviewQuestion(null)}
        title={previewQuestion?.title || 'Question Preview'}
        size="lg"
      >
        {previewQuestion && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge color={previewQuestion.type === 'coding' ? 'purple' : previewQuestion.type === 'fill_blank' ? 'yellow' : 'primary'}>
                {previewQuestion.type === 'fill_blank'
                  ? 'FILL IN THE BLANKS'
                  : previewQuestion.type.toUpperCase()}
              </Badge>
              <Badge color="gray">{previewQuestion.marks} Marks</Badge>
              {previewQuestion.contestTitle && (
                <Badge color="neon">Source: {previewQuestion.contestTitle}</Badge>
              )}
            </div>

            <div className="space-y-1">
              <h4 className="font-bold text-slate-800">Problem Statement</h4>
              <div className="p-3.5 rounded-[8px] bg-[#F7F8FC] border border-slate-200 whitespace-pre-wrap text-slate-700 leading-relaxed max-h-60 overflow-y-auto">
                {previewQuestion.statement || '—'}
              </div>
            </div>

            {previewQuestion.type === 'coding' && previewQuestion.codingConfig && (
              <div className="space-y-3">
                {previewQuestion.codingConfig.inputFormat && (
                  <div>
                    <h4 className="font-bold text-slate-800 mb-1">Input Format</h4>
                    <p className="p-2.5 rounded-lg bg-[#F7F8FC] border border-slate-200 whitespace-pre-wrap text-slate-600">
                      {previewQuestion.codingConfig.inputFormat}
                    </p>
                  </div>
                )}
                {previewQuestion.codingConfig.outputFormat && (
                  <div>
                    <h4 className="font-bold text-slate-800 mb-1">Output Format</h4>
                    <p className="p-2.5 rounded-lg bg-[#F7F8FC] border border-slate-200 whitespace-pre-wrap text-slate-600">
                      {previewQuestion.codingConfig.outputFormat}
                    </p>
                  </div>
                )}
                <div>
                  <h4 className="font-bold text-slate-800 mb-1">
                    Test Cases ({previewQuestion.codingConfig.testCases?.length || 0})
                  </h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {(previewQuestion.codingConfig.testCases || []).map((tc, i) => (
                      <div key={tc.id || i} className="p-2.5 rounded-[8px] border border-slate-200 bg-white space-y-1 font-poppins tabular-nums">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>Case #{i + 1}</span>
                          <span>{tc.isHidden ? 'Hidden' : 'Sample'}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="bg-[#F7F8FC] p-1.5 rounded">
                            <span className="text-slate-400 block text-[10px]">Input:</span>
                            <pre className="whitespace-pre-wrap text-slate-700">{tc.input || '—'}</pre>
                          </div>
                          <div className="bg-[#F7F8FC] p-1.5 rounded">
                            <span className="text-slate-400 block text-[10px]">Expected:</span>
                            <pre className="whitespace-pre-wrap text-slate-700">{tc.expectedOutput || tc.output || '—'}</pre>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {previewQuestion.type === 'mcq' && (
              <div className="space-y-3">
                {previewQuestion.promptImageUrl && (
                  <div className="space-y-1.5">
                    <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#3760F8]" />
                      <span>Prompt Image</span>
                    </h4>
                    <div className="p-3 rounded-[8px] bg-[#F7F8FC] border border-slate-200 flex items-center justify-center">
                      <img
                        src={resolveMediaUrl(previewQuestion.promptImageUrl)}
                        alt={previewQuestion.title || 'MCQ prompt image'}
                        className="max-h-72 w-auto max-w-full rounded-lg object-contain bg-white border border-slate-200"
                      />
                    </div>
                  </div>
                )}

                {(previewQuestion.mcqOptions?.length || 0) > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-slate-800">Options</h4>
                      <Badge color="gray">
                        {previewQuestion.isMultiSelect ? 'Multiple Choice' : 'Single Choice'}
                      </Badge>
                    </div>
                    <div className="space-y-1.5">
                      {previewQuestion.mcqOptions?.map((opt, idx) => (
                        <div
                          key={opt.id || idx}
                          className={`p-2.5 rounded-[8px] border flex items-center justify-between ${
                            opt.isCorrect
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <span>{opt.text}</span>
                          {opt.isCorrect && <Badge color="green">Correct</Badge>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {previewQuestion.type === 'fill_blank' && previewQuestion.fillBlankConfig && (
              <div className="space-y-3">
                {previewQuestion.fillBlankConfig.promptImageUrl && (
                  <div className="space-y-1.5">
                    <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#3760F8]" />
                      <span>Prompt Image</span>
                    </h4>
                    <div className="p-3 rounded-[8px] bg-[#F7F8FC] border border-slate-200 flex items-center justify-center">
                      <img
                        src={resolveMediaUrl(previewQuestion.fillBlankConfig.promptImageUrl)}
                        alt={previewQuestion.title || 'Question prompt image'}
                        className="max-h-72 w-auto max-w-full rounded-lg object-contain bg-white border border-slate-200"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-800">Accepted Exact Answers</h4>
                    <Badge color="gray">
                      {previewQuestion.fillBlankConfig.caseSensitive ? 'Case-sensitive' : 'Case-insensitive'}
                    </Badge>
                  </div>
                  {(previewQuestion.fillBlankConfig.acceptedAnswers || []).length > 0 ? (
                    <p className="text-xs text-slate-800 font-medium leading-relaxed whitespace-pre-wrap">
                      {(previewQuestion.fillBlankConfig.acceptedAnswers || []).join(', ')}
                    </p>
                  ) : (
                    <p className="text-slate-400 italic">No accepted answers configured.</p>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => {
                  const id = getQId(previewQuestion);
                  if (id) {
                    setDeleteTarget({ ids: [id], label: `"${previewQuestion.title}"` });
                  }
                }}
              >
                Delete Question
              </Button>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setPreviewQuestion(null)}>
                  Close
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    const id = getQId(previewQuestion);
                    setPreviewQuestion(null);
                    if (id) openAssignModal([id]);
                  }}
                >
                  Assign to Contest
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Structured Section Pools & Round Robin Question Bank Builder Modal */}
      <Modal
        open={bankModalOpen}
        onClose={() => setBankModalOpen(false)}
        title={editingBankId ? `Edit Question Bank (${bankForm.code})` : 'Create Question Bank Pool'}
        size="xl"
      >
        <div className="space-y-4">
          {bankError && (
            <div className="p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{bankError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Question Bank Code *</label>
              <Input
                placeholder="e.g. QB-JAVA-2026"
                value={bankForm.code}
                onChange={(e) => setBankForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Question Bank Name *</label>
              <Input
                placeholder="e.g. Java Full-Stack Hiring Pool"
                value={bankForm.name}
                onChange={(e) => setBankForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description (Optional)</label>
            <Input
              placeholder="Brief summary of topics or difficulty level..."
              value={bankForm.description}
              onChange={(e) => setBankForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>

          {/* Assessment Structure Selector: Standard vs Chained Multi-Stage */}
          <div className="rounded-[10px] border border-slate-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-slate-900">Assessment Structure Mode</p>
              <p className="text-[11px] text-slate-500">
                Choose Standard single-round or Chained multi-stage with per-stage timers and pass thresholds.
              </p>
            </div>
            <div className="inline-flex rounded-[8px] border border-slate-200 bg-[#F7F8FC] p-1 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setBankForm((p) => ({ ...p, assessmentMode: 'standard' }))}
                className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-all cursor-pointer ${
                  bankForm.assessmentMode === 'standard'
                    ? 'bg-[#3760F8] text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Standard Pool
              </button>
              <button
                type="button"
                onClick={() => setBankForm((p) => ({ ...p, assessmentMode: 'chained' }))}
                className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-all cursor-pointer ${
                  bankForm.assessmentMode === 'chained'
                    ? 'bg-[#3760F8] text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Chained Stages
              </button>
            </div>
          </div>

          {bankForm.assessmentMode === 'chained' ? (
            <div className="rounded-[10px] border border-slate-200 bg-[#F7F8FC]/70 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#3760F8]" />
                    <span>Chained Stages, Per-Stage Timers &amp; Passing Gates</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Candidates must pass each stage&apos;s threshold to unlock the next round. Stage 3 supports Vibe Coding &amp; Debug.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setBankForm((p) => ({
                      ...p,
                      stages: [
                        ...p.stages,
                        {
                          stageOrder: p.stages.length + 1,
                          title: `Stage ${p.stages.length + 1}`,
                          stageType: 'standard',
                          durationMinutes: 30,
                          nextStageWaitSeconds: 30,
                          passingCriteria: { metric: 'score_points', minPassValue: 20 },
                          enableMcq: false,
                          mcqQuestionsPerParticipant: 5,
                          mcqQuestionIds: [],
                          enableFillBlank: false,
                          fillBlankQuestionsPerParticipant: 3,
                          fillBlankQuestionIds: [],
                          enableCoding: true,
                          questionsPerParticipant: 2,
                          codingQuestionIds: [],
                        },
                      ],
                    }))
                  }
                  leftIcon={<Plus className="w-3.5 h-3.5 text-[#3760F8]" />}
                >
                  Add Stage
                </Button>
              </div>

              <div className="space-y-4">
                {bankForm.stages.map((stage, stageIdx) => {
                  const updateStage = (patch: Partial<BankStageForm>) =>
                    setBankForm((p) => ({
                      ...p,
                      stages: p.stages.map((s, idx) => (idx === stageIdx ? { ...s, ...patch } : s)),
                    }));

                  return (
                    <div key={stageIdx} className="rounded-[10px] border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-md bg-[#EEF2FF] text-[#3760F8] font-poppins font-bold text-xs flex items-center justify-center">
                            {stageIdx + 1}
                          </span>
                          <span className="text-xs font-bold text-slate-900">Stage {stageIdx + 1}</span>
                          {stage.stageType === 'vibe_debug' && (
                            <Badge color="purple">Vibe Coding + Debug</Badge>
                          )}
                        </div>
                        {bankForm.stages.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setBankForm((p) => ({
                                ...p,
                                stages: p.stages
                                  .filter((_, idx) => idx !== stageIdx)
                                  .map((s, idx) => ({ ...s, stageOrder: idx + 1 })),
                              }))
                            }
                            className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                          >
                            Remove Stage
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Stage Title *</label>
                          <Input
                            value={stage.title}
                            onChange={(e) => updateStage({ title: e.target.value })}
                            placeholder={`Stage ${stageIdx + 1} Title`}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Stage Timer (mins) *</label>
                          <Input
                            type="number"
                            min={1}
                            value={stage.durationMinutes}
                            onChange={(e) =>
                              updateStage({ durationMinutes: Math.max(1, Number(e.target.value) || 15) })
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Stage Mode</label>
                          <Select
                            selectSize="sm"
                            value={stage.stageType}
                            onChange={(e) => {
                              const nextType = e.target.value === 'vibe_debug' ? 'vibe_debug' : 'standard';
                              updateStage({
                                stageType: nextType,
                                ...(nextType === 'vibe_debug'
                                  ? {
                                      enableCoding: true,
                                      enableMcq: false,
                                      enableFillBlank: false,
                                      vibeConfig: stage.vibeConfig || {
                                        maxPromptsPerQuestion: 6,
                                        promptCooldownSeconds: 6,
                                        debugBugCount: 2,
                                        primaryProvider: 'auto',
                                      },
                                    }
                                  : {}),
                              });
                            }}
                          >
                            <option value="standard">Standard (MCQ / Fill-in / Coding)</option>
                            <option value="vibe_debug">Vibe Coding &amp; Debug</option>
                          </Select>
                        </div>
                      </div>

                      {stage.stageType === 'vibe_debug' && (
                        <div className="p-3 rounded-[8px] bg-violet-50/70 border border-violet-200/80 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-violet-900 uppercase tracking-wider">
                              Vibe Coding &amp; AI Debug Configuration
                            </span>
                            <span className="text-[10px] font-semibold text-violet-700 bg-white px-2 py-0.5 rounded-full border border-violet-200">
                              Prompt &rarr; Pass Samples &rarr; Debug Logical Bugs (Prompt Locked)
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Max Prompts / Q
                              </label>
                              <Input
                                type="number"
                                min={1}
                                max={20}
                                value={stage.vibeConfig?.maxPromptsPerQuestion ?? 6}
                                onChange={(e) =>
                                  updateStage({
                                    vibeConfig: {
                                      maxPromptsPerQuestion: Math.max(1, Math.min(20, Number(e.target.value) || 6)),
                                      promptCooldownSeconds: stage.vibeConfig?.promptCooldownSeconds ?? 6,
                                      debugBugCount: stage.vibeConfig?.debugBugCount ?? 2,
                                      primaryProvider: stage.vibeConfig?.primaryProvider ?? 'auto',
                                    },
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Cooldown (secs)
                              </label>
                              <Input
                                type="number"
                                min={0}
                                max={60}
                                value={stage.vibeConfig?.promptCooldownSeconds ?? 6}
                                onChange={(e) =>
                                  updateStage({
                                    vibeConfig: {
                                      maxPromptsPerQuestion: stage.vibeConfig?.maxPromptsPerQuestion ?? 6,
                                      promptCooldownSeconds: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                                      debugBugCount: stage.vibeConfig?.debugBugCount ?? 2,
                                      primaryProvider: stage.vibeConfig?.primaryProvider ?? 'auto',
                                    },
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Debug Bugs Injected
                              </label>
                              <Input
                                type="number"
                                min={1}
                                max={5}
                                value={stage.vibeConfig?.debugBugCount ?? 2}
                                onChange={(e) =>
                                  updateStage({
                                    vibeConfig: {
                                      maxPromptsPerQuestion: stage.vibeConfig?.maxPromptsPerQuestion ?? 6,
                                      promptCooldownSeconds: stage.vibeConfig?.promptCooldownSeconds ?? 6,
                                      debugBugCount: Math.max(1, Math.min(5, Number(e.target.value) || 2)),
                                      primaryProvider: stage.vibeConfig?.primaryProvider ?? 'auto',
                                    },
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                AI Model Routing
                              </label>
                              <Select
                                selectSize="sm"
                                value={stage.vibeConfig?.primaryProvider ?? 'auto'}
                                onChange={(e) =>
                                  updateStage({
                                    vibeConfig: {
                                      maxPromptsPerQuestion: stage.vibeConfig?.maxPromptsPerQuestion ?? 6,
                                      promptCooldownSeconds: stage.vibeConfig?.promptCooldownSeconds ?? 6,
                                      debugBugCount: stage.vibeConfig?.debugBugCount ?? 2,
                                      primaryProvider: (e.target.value || 'auto') as 'auto' | 'openai' | 'gemini' | 'groq',
                                    },
                                  })
                                }
                              >
                                <option value="auto">Auto Failover (OpenAI -&gt; Gemini -&gt; Groq)</option>
                                <option value="openai">OpenAI Primary (GPT-4.1 mini)</option>
                                <option value="gemini">Gemini Primary (2.5 Flash)</option>
                                <option value="groq">Groq Primary (OSS 120B)</option>
                              </Select>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-[8px] bg-[#EEF2FF]/45 border border-indigo-200/70">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Passing Criteria Rule *
                          </label>
                          <Select
                            selectSize="sm"
                            value={stage.passingCriteria.metric}
                            onChange={(e) =>
                              updateStage({
                                passingCriteria: {
                                  ...stage.passingCriteria,
                                  metric: e.target.value as 'score_points' | 'correct_count' | 'percentage',
                                },
                              })
                            }
                          >
                            <option value="correct_count">Minimum Correct Answers (Count)</option>
                            <option value="score_points">Minimum Total Stage Score (Points)</option>
                            <option value="percentage">Minimum Percentage (%)</option>
                          </Select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Minimum Value to Qualify *
                          </label>
                          <Input
                            type="number"
                            min={0}
                            value={stage.passingCriteria.minPassValue}
                            onChange={(e) =>
                              updateStage({
                                passingCriteria: {
                                  ...stage.passingCriteria,
                                  minPassValue: Math.max(0, Number(e.target.value) || 0),
                                },
                              })
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Next Round Wait (secs)
                          </label>
                          <Input
                            type="number"
                            min={0}
                            max={3600}
                            value={stage.nextStageWaitSeconds ?? 30}
                            onChange={(e) =>
                              updateStage({
                                nextStageWaitSeconds: Math.min(3600, Math.max(0, Number(e.target.value) || 0)),
                              })
                            }
                          />
                        </div>
                      </div>

                      {(
                        [
                          {
                            key: 'mcq' as const,
                            title: 'MCQ Questions',
                            enabledField: 'enableMcq' as const,
                            perCandidateField: 'mcqQuestionsPerParticipant' as const,
                            idsField: 'mcqQuestionIds' as const,
                            qType: 'mcq' as const,
                          },
                          {
                            key: 'fill_blank' as const,
                            title: 'Fill in the Blanks Questions',
                            enabledField: 'enableFillBlank' as const,
                            perCandidateField: 'fillBlankQuestionsPerParticipant' as const,
                            idsField: 'fillBlankQuestionIds' as const,
                            qType: 'fill_blank' as const,
                          },
                          {
                            key: 'coding' as const,
                            title: 'Coding Questions',
                            enabledField: 'enableCoding' as const,
                            perCandidateField: 'questionsPerParticipant' as const,
                            idsField: 'codingQuestionIds' as const,
                            qType: 'coding' as const,
                          },
                        ] as const
                      ).map((sec) => {
                        const isEnabled = stage[sec.enabledField];
                        const selectedSet = new Set(stage[sec.idsField]);
                        const typePool = libraryQuestions.filter((q) => q.type === sec.qType);
                        const qSearch = bankPickerSearch[sec.key].trim().toLowerCase();
                        const visiblePool = qSearch
                          ? typePool.filter(
                              (q) =>
                                (q.title || '').toLowerCase().includes(qSearch) ||
                                (q.contestTitle || '').toLowerCase().includes(qSearch)
                            )
                          : typePool;

                        return (
                          <div key={sec.key} className="rounded-[8px] border border-slate-200 bg-[#FAFBFD] p-3 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-800">
                                <input
                                  type="checkbox"
                                  checked={isEnabled}
                                  onChange={(e) =>
                                    updateStage({
                                      [sec.enabledField]: e.target.checked,
                                      ...(e.target.checked && Number(stage[sec.perCandidateField]) === 0
                                        ? { [sec.perCandidateField]: sec.qType === 'coding' ? 2 : 5 }
                                        : {}),
                                    } as Partial<BankStageForm>)
                                  }
                                  className="w-4 h-4 rounded accent-[#3760F8]"
                                />
                                <span>{sec.title}</span>
                              </label>
                              <span
                                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                  isEnabled ? 'bg-indigo-50 text-[#3760F8]' : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {isEnabled ? `Enabled (${selectedSet.size} selected)` : 'Disabled'}
                              </span>
                            </div>

                            {isEnabled && (
                              <div className="space-y-2 pt-1.5 border-t border-slate-100">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                      Questions per Candidate *
                                    </label>
                                    <Input
                                      type="number"
                                      min={1}
                                      value={stage[sec.perCandidateField]}
                                      onChange={(e) =>
                                        updateStage({
                                          [sec.perCandidateField]: Math.max(1, Number(e.target.value) || 1),
                                        } as Partial<BankStageForm>)
                                      }
                                    />
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Input
                                      placeholder="Search questions..."
                                      value={bankPickerSearch[sec.key]}
                                      onChange={(e) =>
                                        setBankPickerSearch((p) => ({ ...p, [sec.key]: e.target.value }))
                                      }
                                    />
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-9 text-[11px] px-2.5 shrink-0"
                                      onClick={() => openAddQuestionModal(sec.qType, true, stageIdx + 1)}
                                      leftIcon={<Plus className="w-3 h-3 text-[#3760F8]" />}
                                    >
                                      Add
                                    </Button>
                                  </div>
                                </div>

                                <div className="max-h-32 overflow-y-auto rounded-[8px] border border-slate-200 divide-y divide-slate-100 bg-white">
                                  {visiblePool.length === 0 ? (
                                    <p className="p-2.5 text-[11px] text-slate-400 text-center">
                                      No {sec.qType.replace('_', ' ')} questions in Question Bank yet.
                                    </p>
                                  ) : (
                                    visiblePool.map((q) => {
                                      const qid = getQId(q);
                                      const checked = selectedSet.has(qid);
                                      return (
                                        <label
                                          key={qid}
                                          className={`flex items-center justify-between gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-[#F7F8FC] ${
                                            checked ? 'bg-indigo-50/60 font-semibold text-slate-900' : 'text-slate-700'
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() => {
                                                const cur = stage[sec.idsField];
                                                const next = checked
                                                  ? cur.filter((id) => id !== qid)
                                                  : [...cur, qid];
                                                updateStage({ [sec.idsField]: next } as Partial<BankStageForm>);
                                              }}
                                              className="w-3.5 h-3.5 rounded accent-[#3760F8]"
                                            />
                                            <span className="truncate">{q.title}</span>
                                          </div>
                                          <span className="text-[10px] font-poppins tabular-nums text-slate-400 shrink-0">
                                            {q.marks}m
                                          </span>
                                        </label>
                                      );
                                    })
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-[8px] border border-indigo-200 bg-indigo-50/60 px-3.5 py-2 text-xs font-semibold text-indigo-900 flex flex-wrap items-center gap-2 font-poppins tabular-nums">
                <CheckCircle2 className="w-4 h-4 text-[#3760F8] shrink-0" />
                <span>
                  Chained Blueprint ({bankForm.stages.length} Stages •{' '}
                  {bankForm.stages.reduce((s, st) => s + (Number(st.durationMinutes) || 0), 0)} mins total)
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-[10px] border border-slate-200 bg-[#F7F8FC]/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-[#3760F8]" />
                  <span>Structured Section Pools &amp; Round Robin Allocation</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Configure pools in exact exam order: MCQ &rarr; Fill in the Blanks &rarr; Coding. Select questions from your Question Bank for each enabled section.
                </p>
              </div>
              <Badge color="primary">Pool Blueprint</Badge>
            </div>

            {(
              [
                {
                  key: 'mcq' as const,
                  title: '1. Multiple Choice Questions (MCQ Pool)',
                  enabledField: 'enableMcq' as const,
                  perCandidateField: 'mcqQuestionsPerParticipant' as const,
                  idsField: 'mcqQuestionIds' as const,
                  qType: 'mcq' as const,
                },
                {
                  key: 'fill_blank' as const,
                  title: '2. Fill in the Blanks (Image Output Pool)',
                  enabledField: 'enableFillBlank' as const,
                  perCandidateField: 'fillBlankQuestionsPerParticipant' as const,
                  idsField: 'fillBlankQuestionIds' as const,
                  qType: 'fill_blank' as const,
                },
                {
                  key: 'coding' as const,
                  title: '3. Coding Assessment (Compiler Pool)',
                  enabledField: 'enableCoding' as const,
                  perCandidateField: 'questionsPerParticipant' as const,
                  idsField: 'codingQuestionIds' as const,
                  qType: 'coding' as const,
                },
              ] as const
            ).map((sec) => {
              const isEnabled = bankForm[sec.enabledField];
              const selectedSet = new Set(bankForm[sec.idsField]);
              const typePool = libraryQuestions.filter((q) => q.type === sec.qType);
              const qSearch = bankPickerSearch[sec.key].trim().toLowerCase();
              const visiblePool = qSearch
                ? typePool.filter(
                    (q) =>
                      (q.title || '').toLowerCase().includes(qSearch) ||
                      (q.contestTitle || '').toLowerCase().includes(qSearch)
                  )
                : typePool;

              return (
                <div key={sec.key} className="rounded-[8px] border border-slate-200 bg-white p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2.5 cursor-pointer text-xs font-bold text-slate-900">
                      <input
                        type="checkbox"
                        checked={isEnabled}
                        onChange={(e) =>
                          setBankForm((p) => ({ ...p, [sec.enabledField]: e.target.checked }))
                        }
                        className="w-4 h-4 rounded accent-[#3760F8]"
                      />
                      <span>{sec.title}</span>
                    </label>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                        isEnabled ? 'bg-indigo-50 text-[#3760F8]' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {isEnabled ? `Enabled (${selectedSet.size} selected)` : 'Disabled'}
                    </span>
                  </div>

                  {isEnabled && (
                    <div className="space-y-3 pt-1 border-t border-slate-100">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Questions per Candidate (Round Robin) *
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={bankForm[sec.perCandidateField]}
                            onChange={(e) =>
                              setBankForm((p) => ({
                                ...p,
                                [sec.perCandidateField]: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Filter Available {sec.qType.replace('_', ' ').toUpperCase()} Questions
                          </label>
                          <Input
                            placeholder="Search questions..."
                            value={bankPickerSearch[sec.key]}
                            onChange={(e) =>
                              setBankPickerSearch((p) => ({ ...p, [sec.key]: e.target.value }))
                            }
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-500">
                          Select existing questions or create a new one:
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px] px-2.5"
                          onClick={() => openAddQuestionModal(sec.qType, true)}
                          leftIcon={<Plus className="w-3 h-3 text-[#3760F8]" />}
                        >
                          Add {sec.qType === 'fill_blank' ? 'Fill-in' : sec.qType.toUpperCase()} Question
                        </Button>
                      </div>

                      <div className="max-h-40 overflow-y-auto rounded-[8px] border border-slate-200 divide-y divide-slate-100 bg-[#F7F8FC]/40">
                        {visiblePool.length === 0 ? (
                          <div className="p-3 text-center space-y-2">
                            <p className="text-[11px] text-slate-400">
                              No {sec.qType.replace('_', ' ')} questions found in Question Bank.
                            </p>
                          </div>
                        ) : (
                          visiblePool.map((q) => {
                            const qid = getQId(q);
                            const checked = selectedSet.has(qid);
                            return (
                              <label
                                key={qid}
                                className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-white ${
                                  checked ? 'bg-indigo-50/60 font-semibold text-slate-900' : 'text-slate-700'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setBankForm((p) => {
                                        const cur = p[sec.idsField];
                                        const next = checked
                                          ? cur.filter((id) => id !== qid)
                                          : [...cur, qid];
                                        return { ...p, [sec.idsField]: next };
                                      });
                                    }}
                                    className="w-3.5 h-3.5 rounded accent-[#3760F8]"
                                  />
                                  <span className="truncate">{q.title}</span>
                                </div>
                                <span className="text-[10px] font-poppins tabular-nums text-slate-400 shrink-0">
                                  {q.marks}m &bull; {q.contestTitle || 'Bank'}
                                </span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="rounded-[8px] border border-indigo-200 bg-indigo-50/60 px-3.5 py-2 text-xs font-semibold text-indigo-800 flex flex-wrap items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#3760F8]" />
              <span>
                Round Robin Allocation:
                {bankForm.enableMcq ? ` ${bankForm.mcqQuestionsPerParticipant}/${bankForm.mcqQuestionIds.length} MCQ` : ''}
                {bankForm.enableFillBlank ? ` • ${bankForm.fillBlankQuestionsPerParticipant}/${bankForm.fillBlankQuestionIds.length} Fill-in` : ''}
                {bankForm.enableCoding ? ` • ${bankForm.questionsPerParticipant}/${bankForm.codingQuestionIds.length} Coding` : ''}
              </span>
            </div>
          </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setBankModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={saveBankMutation.isPending}
              disabled={!bankForm.code.trim() || !bankForm.name.trim()}
              onClick={() => saveBankMutation.mutate()}
            >
              {editingBankId ? 'Update Question Bank' : 'Save Question Bank'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Question Directly to Question Bank Modal */}
      <Modal
        open={addQModalOpen}
        onClose={() => {
          setAddQModalOpen(false);
          setEditingQuestionId(null);
        }}
        title={editingQuestionId ? 'Edit Question & Answers' : 'Add Question to Question Bank'}
        size="xl"
      >
        <div className="space-y-4">
          {addQError && (
            <div className="p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{addQError}</span>
            </div>
          )}

          {/* Question Type Pills */}
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: 'mcq', label: 'MCQ' },
                { id: 'fill_blank', label: 'Fill in the Blanks' },
                { id: 'coding', label: 'Coding' },
                { id: 'vibe_coding', label: 'Vibe Coding' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setQType(t.id);
                  setQCommon((p) => ({ ...p, marks: t.id === 'coding' || t.id === 'vibe_coding' ? 50 : 10 }));
                }}
                className={`px-3.5 py-1.5 rounded-[8px] text-xs font-bold border transition-all cursor-pointer ${
                  qType === t.id
                    ? 'bg-[#3760F8] text-white border-[#3760F8]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-[#F7F8FC]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input
              label="Question ID (Unique)"
              placeholder={
                qType === 'mcq'
                  ? 'e.g. MCQ-001'
                  : qType === 'fill_blank'
                    ? 'e.g. FB-001'
                    : qType === 'vibe_coding'
                      ? 'e.g. VIBE-001'
                      : 'e.g. COD-001'
              }
              value={qCommon.questionCode}
              onChange={(e) => setQCommon((p) => ({ ...p, questionCode: e.target.value.toUpperCase() }))}
            />
            <div className="sm:col-span-2">
              <Input
                label="Question Title *"
                placeholder={
                  qType === 'fill_blank'
                    ? 'e.g. Predict Output of Nested Loop'
                    : qType === 'mcq'
                      ? 'e.g. Time Complexity of Binary Search'
                      : qType === 'vibe_coding'
                        ? 'e.g. Debug Cart Discount Logic'
                        : 'e.g. Two Sum Problem'
                }
                value={qCommon.title}
                onChange={(e) => setQCommon((p) => ({ ...p, title: e.target.value }))}
              />
            </div>
            <Input
              label="Marks *"
              type="number"
              min={1}
              value={String(qCommon.marks)}
              onChange={(e) => setQCommon((p) => ({ ...p, marks: Math.max(1, Number(e.target.value) || 1) }))}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Problem Statement *</label>
            <textarea
              rows={3}
              placeholder="Write the question prompt or instructions..."
              value={qCommon.statement}
              onChange={(e) => setQCommon((p) => ({ ...p, statement: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-[8px] border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30"
            />
          </div>

          {qType === 'mcq' && (
            <div className="space-y-3 bg-[#F7F8FC] p-4 rounded-[10px] border border-slate-200">
              <PromptImageInput
                value={qMcqImageUrl}
                onChange={setQMcqImageUrl}
                purpose="mcq_prompt"
                label="Prompt Image (Optional — e.g. code snippet or diagram)"
                enableGlobalPaste={addQModalOpen && qType === 'mcq'}
                onError={(msg) => {
                  if (msg) setAddQError(msg);
                }}
              />

              <div className="space-y-1.5 pt-1">
                <span className="block text-xs font-semibold text-slate-700">Question Answer Mode *</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQMcqMultiSelect(false);
                      setQMcqOpts((opts) => {
                        const firstIdx = opts.findIndex((o) => o.isCorrect);
                        const targetIdx = firstIdx >= 0 ? firstIdx : 0;
                        return opts.map((o, i) => ({ ...o, isCorrect: i === targetIdx }));
                      });
                    }}
                    className={`px-3 py-2 rounded-[8px] border text-left transition-all cursor-pointer ${
                      !qMcqMultiSelect
                        ? 'border-[#3760F8] bg-[#EEF2FF] text-[#254EDB]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-[#F7F8FC]'
                    }`}
                  >
                    <div className="text-xs font-bold">Single Choice</div>
                    <div className="text-[10px] opacity-80">Candidate selects 1 correct answer</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQMcqMultiSelect(true)}
                    className={`px-3 py-2 rounded-[8px] border text-left transition-all cursor-pointer ${
                      qMcqMultiSelect
                        ? 'border-[#3760F8] bg-[#EEF2FF] text-[#254EDB]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-[#F7F8FC]'
                    }`}
                  >
                    <div className="text-xs font-bold">Multiple Choice</div>
                    <div className="text-[10px] opacity-80">Candidate can select multiple answers</div>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-bold text-slate-800">
                  {qMcqMultiSelect
                    ? 'MCQ Options (check all correct answers)'
                    : 'MCQ Options (select the single correct answer)'}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  onClick={() => setQMcqOpts((p) => [...p, { text: '', isCorrect: false }])}
                >
                  + Add Option
                </Button>
              </div>
              {qMcqOpts.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type={qMcqMultiSelect ? 'checkbox' : 'radio'}
                    name="qBankMcqCorrect"
                    checked={opt.isCorrect}
                    onChange={(e) =>
                      setQMcqOpts((p) =>
                        p.map((o, i) =>
                          qMcqMultiSelect
                            ? i === idx
                              ? { ...o, isCorrect: e.target.checked }
                              : o
                            : { ...o, isCorrect: i === idx }
                        )
                      )
                    }
                    className="w-4 h-4 accent-[#3760F8] cursor-pointer shrink-0"
                    title={qMcqMultiSelect ? 'Mark as correct' : 'Select single correct option'}
                  />
                  <div className="flex-1">
                    <Input
                      placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                      value={opt.text}
                      onChange={(e) =>
                        setQMcqOpts((p) =>
                          p.map((o, i) => (i === idx ? { ...o, text: e.target.value } : o))
                        )
                      }
                    />
                  </div>
                  {qMcqOpts.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setQMcqOpts((p) => {
                          const filtered = p.filter((_, i) => i !== idx);
                          if (!qMcqMultiSelect && !filtered.some((o) => o.isCorrect) && filtered[0]) {
                            filtered[0] = { ...filtered[0], isCorrect: true };
                          }
                          return filtered;
                        })
                      }
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-white cursor-pointer"
                      title="Remove option"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {qType === 'fill_blank' && (
            <div className="space-y-3 bg-[#F7F8FC] p-4 rounded-[10px] border border-slate-200">
              <PromptImageInput
                value={qFillCfg.promptImageUrl}
                onChange={(url) => setQFillCfg((p) => ({ ...p, promptImageUrl: url }))}
                purpose="fill_blank_prompt"
                enableGlobalPaste={addQModalOpen && qType === 'fill_blank'}
                onError={(msg) => {
                  if (msg) setAddQError(msg);
                }}
              />

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    {qFillCfg.multiLineAnswer
                      ? 'Expected Multi-Line Answer *'
                      : 'Accepted Exact Answers (One per line) *'}
                  </label>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#3760F8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={qFillCfg.multiLineAnswer}
                      onChange={(e) => setQFillCfg((p) => ({ ...p, multiLineAnswer: e.target.checked }))}
                      className="w-3.5 h-3.5 accent-[#3760F8]"
                    />
                    <span>Multi-line output answer (e.g. dog ↵ cat)</span>
                  </label>
                </div>
                <textarea
                  rows={4}
                  placeholder={qFillCfg.multiLineAnswer ? 'dog\ncat' : '42\nforty two'}
                  value={qFillCfg.acceptedAnswersText}
                  onChange={(e) => setQFillCfg((p) => ({ ...p, acceptedAnswersText: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-[8px] border border-slate-200 text-xs font-poppins tabular-nums text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qFillCfg.caseSensitive}
                  onChange={(e) => setQFillCfg((p) => ({ ...p, caseSensitive: e.target.checked }))}
                  className="w-4 h-4 accent-[#3760F8]"
                />
                <span>Case-sensitive matching</span>
              </label>
            </div>
          )}

          {(qType === 'coding' || qType === 'vibe_coding') && (
            <div className="space-y-3 bg-[#F7F8FC] p-4 rounded-[10px] border border-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Input Format
                  </label>
                  <textarea
                    rows={4}
                    placeholder={'The first line contains an integer N.\nThe second line contains N space-separated integers.'}
                    value={qCodingCfg.inputFormat}
                    onChange={(e) => setQCodingCfg((p) => ({ ...p, inputFormat: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[8px] border border-slate-200 bg-white text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30 resize-y"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Output Format
                  </label>
                  <textarea
                    rows={4}
                    placeholder={'Print the result on a new line.\nFormat each metric as shown in the example.'}
                    value={qCodingCfg.outputFormat}
                    onChange={(e) => setQCodingCfg((p) => ({ ...p, outputFormat: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[8px] border border-slate-200 bg-white text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30 resize-y"
                  />
                </div>
              </div>

              {/* Per-Question Compiler Run Cooldown (supports 0s = OFF) */}
              <div className="p-3 rounded-[8px] bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800">Compiler Run Cooldown (seconds)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setQCodingCfg((p) => ({
                          ...p,
                          runCooldownSeconds: (p.runCooldownSeconds || 0) > 0 ? 0 : 15,
                        }))
                      }
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                        (qCodingCfg.runCooldownSeconds || 0) > 0
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {(qCodingCfg.runCooldownSeconds || 0) > 0 ? 'Enabled' : 'Disabled (0s)'}
                    </button>
                  </div>
                  <p className="text-[10.5px] text-slate-500 mt-0.5">
                    {(qCodingCfg.runCooldownSeconds || 0) > 0
                      ? `Wait ${qCodingCfg.runCooldownSeconds}s after each Run before Run/Submit re-enables.`
                      : 'Cooldown is OFF — candidates can Run and Submit immediately without waiting.'}
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={String(qCodingCfg.runCooldownSeconds ?? 0)}
                  onChange={(e) =>
                    setQCodingCfg((p) => ({
                      ...p,
                      runCooldownSeconds:
                        e.target.value === '' ? 0 : Math.min(300, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-24 px-3 py-1.5 rounded-[8px] border border-slate-200 text-xs font-poppins tabular-nums text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30 shrink-0"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Test Cases</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    onClick={() =>
                      setQCodingCfg((p) => ({
                        ...p,
                        testCases: [...p.testCases, { input: '', output: '', isHidden: true }],
                      }))
                    }
                  >
                    + Add Test Case
                  </Button>
                </div>
                {qCodingCfg.testCases.map((tc, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center bg-white p-2.5 rounded-[8px] border border-slate-200">
                    <textarea
                      rows={2}
                      placeholder="Input"
                      value={tc.input}
                      onChange={(e) =>
                        setQCodingCfg((p) => ({
                          ...p,
                          testCases: p.testCases.map((t, i) => (i === idx ? { ...t, input: e.target.value } : t)),
                        }))
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-poppins tabular-nums"
                    />
                    <textarea
                      rows={2}
                      placeholder="Expected Output"
                      value={tc.output}
                      onChange={(e) =>
                        setQCodingCfg((p) => ({
                          ...p,
                          testCases: p.testCases.map((t, i) => (i === idx ? { ...t, output: e.target.value } : t)),
                        }))
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-poppins tabular-nums"
                    />
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tc.isHidden}
                        onChange={(e) =>
                          setQCodingCfg((p) => ({
                            ...p,
                            testCases: p.testCases.map((t, i) =>
                              i === idx ? { ...t, isHidden: e.target.checked } : t
                            ),
                          }))
                        }
                      />
                      <span>Hidden</span>
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}

          {qType === 'vibe_coding' && (
            <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-purple-900">
                    Spoken Self-Explanation (Viva) Rubric
                  </span>
                  <p className="text-[11px] text-purple-700">
                    Single-take webcam recording evaluated via Groq Whisper + flexible keyword matching.
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-purple-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={qVivaCfg.enabled}
                    onChange={(e) => setQVivaCfg((p) => ({ ...p, enabled: e.target.checked }))}
                    className="w-4 h-4 accent-purple-600"
                  />
                  <span>Enabled</span>
                </label>
              </div>

              {qVivaCfg.enabled && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-purple-800 mb-1">
                      Viva Prompt Shown to Candidate
                    </label>
                    <textarea
                      rows={3}
                      placeholder={'1. Explain your approach and data structures used.\n2. Why is your solution handling edge cases this way?'}
                      value={qVivaCfg.prompt}
                      onChange={(e) => setQVivaCfg((p) => ({ ...p, prompt: e.target.value }))}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-purple-200 bg-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-purple-400/30 resize-y"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-purple-800 mb-1">
                      Expected Keywords (comma or new-line separated; use | for aliases, e.g. binary search, O(log n) | log n)
                    </label>
                    <textarea
                      rows={2}
                      value={qVivaCfg.keywordsText}
                      onChange={(e) => setQVivaCfg((p) => ({ ...p, keywordsText: e.target.value }))}
                      placeholder="binary search, hash map | hashmap, edge case"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-purple-800 mb-1">Code + Debug %</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={qVivaCfg.codeWeightPercent}
                        onChange={(e) => {
                          const v = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                          setQVivaCfg((p) => ({ ...p, codeWeightPercent: v, vivaWeightPercent: 100 - v }));
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-purple-800 mb-1">Self-Explanation %</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={qVivaCfg.vivaWeightPercent}
                        onChange={(e) => {
                          const v = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                          setQVivaCfg((p) => ({ ...p, vivaWeightPercent: v, codeWeightPercent: 100 - v }));
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-purple-800 mb-1">Max Recording (s)</label>
                      <input
                        type="number"
                        min={15}
                        max={300}
                        value={qVivaCfg.maxDurationSeconds}
                        onChange={(e) =>
                          setQVivaCfg((p) => ({ ...p, maxDurationSeconds: Number(e.target.value) || 90 }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-medium text-purple-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={qVivaCfg.useSemanticAi}
                      onChange={(e) => setQVivaCfg((p) => ({ ...p, useSemanticAi: e.target.checked }))}
                      className="w-3.5 h-3.5 accent-purple-600"
                    />
                    <span>Enable low-token AI semantic check (60% keywords + 40% AI, falls back to 100% keywords on timeout)</span>
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setAddQModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={createBankQuestionMutation.isPending}
              onClick={() => createBankQuestionMutation.mutate()}
            >
              {editingQuestionId ? 'Save Changes' : 'Save Question to Bank'}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && deleteTarget.ids.length > 0) {
            deleteQuestionsMutation.mutate(deleteTarget.ids);
          }
        }}
        title="Delete Question"
        message={
          deleteTarget
            ? `Permanently delete ${deleteTarget.label} from the Question Bank? Any saved Question Bank Pool references to it will also be cleaned up.`
            : ''
        }
        confirmLabel="Delete"
        loading={deleteQuestionsMutation.isPending}
        danger
      />
    </div>
  );
}

interface BankStageForm {
  stageOrder: number;
  title: string;
  stageType: 'standard' | 'vibe_debug';
  durationMinutes: number;
  nextStageWaitSeconds?: number;
  passingCriteria: {
    metric: 'score_points' | 'correct_count' | 'percentage';
    minPassValue: number;
  };
  vibeConfig?: {
    maxPromptsPerQuestion: number;
    promptCooldownSeconds: number;
    debugBugCount: number;
    primaryProvider: 'auto' | 'openai' | 'gemini' | 'groq';
  };
  enableMcq: boolean;
  mcqQuestionsPerParticipant: number;
  mcqQuestionIds: string[];
  enableFillBlank: boolean;
  fillBlankQuestionsPerParticipant: number;
  fillBlankQuestionIds: string[];
  enableCoding: boolean;
  questionsPerParticipant: number;
  codingQuestionIds: string[];
}

const getDefaultChainedStages = (): BankStageForm[] => [
  {
    stageOrder: 1,
    title: 'Stage 1: Aptitude (MCQ)',
    stageType: 'standard',
    durationMinutes: 15,
    nextStageWaitSeconds: 30,
    passingCriteria: { metric: 'correct_count', minPassValue: 6 },
    enableMcq: true,
    mcqQuestionsPerParticipant: 10,
    mcqQuestionIds: [],
    enableFillBlank: false,
    fillBlankQuestionsPerParticipant: 0,
    fillBlankQuestionIds: [],
    enableCoding: false,
    questionsPerParticipant: 0,
    codingQuestionIds: [],
  },
  {
    stageOrder: 2,
    title: 'Stage 2: Core + Coding',
    stageType: 'standard',
    durationMinutes: 60,
    nextStageWaitSeconds: 30,
    passingCriteria: { metric: 'score_points', minPassValue: 30 },
    enableMcq: true,
    mcqQuestionsPerParticipant: 3,
    mcqQuestionIds: [],
    enableFillBlank: true,
    fillBlankQuestionsPerParticipant: 5,
    fillBlankQuestionIds: [],
    enableCoding: true,
    questionsPerParticipant: 2,
    codingQuestionIds: [],
  },
  {
    stageOrder: 3,
    title: 'Stage 3: Vibe Coding & Debug',
    stageType: 'vibe_debug',
    durationMinutes: 45,
    passingCriteria: { metric: 'score_points', minPassValue: 20 },
    vibeConfig: {
      maxPromptsPerQuestion: 6,
      promptCooldownSeconds: 6,
      debugBugCount: 2,
      primaryProvider: 'auto',
    },
    enableMcq: false,
    mcqQuestionsPerParticipant: 0,
    mcqQuestionIds: [],
    enableFillBlank: false,
    fillBlankQuestionsPerParticipant: 0,
    fillBlankQuestionIds: [],
    enableCoding: true,
    questionsPerParticipant: 2,
    codingQuestionIds: [],
  },
];

export default function QuestionBankPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      }
    >
      <QuestionBankContent />
    </Suspense>
  );
}
