'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { contestsApi, questionBanksApi, companiesApi } from '@/lib/api';
import { useAdminAuthStore } from '@/store/adminAuthStore';
import { toast } from '@/store/toastStore';
import { getErrorMessage } from '@/lib/apiClient';
import { Table } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Pagination } from '@/components/ui/Pagination';
import {
  AssessmentDriveFormModal,
  getDefaultDriveForm,
  type AssessmentDriveFormState,
} from '@/components/contest/AssessmentDriveFormModal';
import {
  Plus,
  Edit2,
  Copy,
  Clock,
  Trash2,
  MoreVertical,
  Building2,
} from 'lucide-react';

interface AssessmentDrive {
  _id: string;
  id?: string;
  mode?: 'contest' | 'assessment_drive';
  title: string;
  batchCode?: string;
  questionBankId?: string;
  questionBankCode?: string;
  status: string;
  computedStatus?: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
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
  proctorConfig?: any;
  sebConfig?: any;
  activationMode?: 'scheduled' | 'manual';
  isTurnedOff?: boolean;
}

const statusColor: Record<string, 'gray' | 'green' | 'blue' | 'red'> = {
  draft: 'gray',
  scheduled: 'blue',
  live: 'green',
  completed: 'blue',
  ended: 'gray',
  archived: 'gray',
};

const safeToIso = (val: string | undefined, fallback: Date): string => {
  if (!val || typeof val !== 'string' || !val.trim()) return fallback.toISOString();
  const d = new Date(val);
  return isNaN(d.getTime()) ? fallback.toISOString() : d.toISOString();
};

export default function AssessmentDrivesPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const isSuper = useAdminAuthStore((s) => s.isSuperAdmin());
  const [search, setSearch] = useState('');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [showCreate, setShowCreate] = useState(false);
  const [editDrive, setEditDrive] = useState<AssessmentDrive | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [timingModal, setTimingModal] = useState<{ id: string; title: string } | null>(null);
  const [extensionMin, setExtensionMin] = useState('');
  const [timingReason, setTimingReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState<AssessmentDriveFormState>(getDefaultDriveForm);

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

  const { data: drivesData, isLoading } = useQuery({
    queryKey: ['assessment-drives', search, selectedCompanyId, page, limit],
    queryFn: () =>
      contestsApi.list({
        mode: 'assessment_drive',
        search: search || undefined,
        companyId: isSuper && selectedCompanyId ? selectedCompanyId : undefined,
        page,
        limit,
      }),
  });
  const drives: AssessmentDrive[] = (drivesData as { data?: AssessmentDrive[] })?.data || [];
  const pagination = (drivesData as { pagination?: { page: number; totalPages: number; total: number; limit: number } })?.pagination;

  const { data: questionBanksRaw } = useQuery({
    queryKey: ['question-banks'],
    queryFn: () => questionBanksApi.list(),
  });
  const questionBanks: any[] = Array.isArray(questionBanksRaw) ? questionBanksRaw : [];

  const buildPayload = (asDraft = false) => {
    const isManual = form.activationMode === 'manual';
    const startIso = isManual
      ? new Date().toISOString()
      : safeToIso(form.startTime, new Date());
    const endIso = isManual
      ? new Date(Date.now() + 365 * 86400000).toISOString()
      : safeToIso(form.endTime, new Date(Date.now() + 86400000));

    return {
      mode: 'assessment_drive' as const,
      title: form.title.trim(),
      batchCode: form.batchCode?.trim() || undefined,
      questionBankId: form.questionBankId || undefined,
      questionBankCode: form.questionBankCode || undefined,
      questionStageId: form.questionStageId || undefined,
      questionStageCode: form.questionStageCode || undefined,
      description: form.description.trim() || undefined,
      instructions: form.instructions.trim() || undefined,
      activationMode: form.activationMode,
      isTurnedOff: asDraft ? true : isManual ? true : false,
      startTime: startIso,
      endTime: endIso,
      durationMinutes: Number(form.durationMinutes) || 60,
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
        violationAction: form.headerWarningOnly || !form.autoSubmitOnLimit ? 'warn' : 'auto_submit',
        autoSubmitOnLimit: form.headerWarningOnly ? false : form.autoSubmitOnLimit,
        headerWarningOnly: Boolean(form.headerWarningOnly),
      },
      leaderboardConfig: { enabled: false, displayMode: 'with_names', topN: 50, freezeMinutesBeforeEnd: 0 },
      sebConfig: {
        enabled: form.sebEnabled,
        strictKeyValidation: form.sebStrictKeyValidation,
        allowQuitAfterSubmit: form.sebAllowQuitAfterSubmit,
        quitPassword: form.sebQuitPassword.trim(),
      },
    };
  };

  const createMutation = useMutation({
    mutationFn: async (asDraft: boolean) => {
      setErrorMsg(null);
      if (!form.title.trim() || form.title.trim().length < 3) {
        throw new Error('Assessment title must be at least 3 characters.');
      }
      if (form.title.trim().length > 25) {
        throw new Error('Assessment title must be at most 25 characters.');
      }
      if (!form.batchCode.trim() || form.batchCode.trim().length < 6) {
        throw new Error('Batch code must have at least 6 characters.');
      }
      if (
        !form.questionBankId.trim() &&
        !form.questionBankCode.trim() &&
        !form.questionStageId?.trim() &&
        !form.questionStageCode?.trim()
      ) {
        throw new Error('Please assign a Question Bank or Stage Code before creating this assessment.');
      }
      const payload = buildPayload(asDraft);
      if (form.activationMode !== 'manual') {
        const startMs = new Date(payload.startTime).getTime();
        const endMs = new Date(payload.endTime).getTime();
        if (startMs < Date.now() - 2 * 60 * 1000) {
          throw new Error('Start window cannot be in the past. Pick today or a future date/time.');
        }
        if (endMs <= startMs) {
          throw new Error('End window must be after the start window.');
        }
      }
      return contestsApi.create(payload);
    },
    onSuccess: (created: any) => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      setShowCreate(false);
      setForm(getDefaultDriveForm());
      toast.success(`Assessment "${created?.title || 'drive'}" created.`, 'Created');
      const newId = created?._id || created?.id;
      if (newId) {
        router.push(`/assessment-drives/${newId}?tab=assignments`);
      }
    },
    onError: (err: any) => {
      const msg = getErrorMessage(err, 'Failed to create assessment drive');
      setErrorMsg(msg);
      toast.error(msg);
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, asDraft }: { id: string; asDraft: boolean }) => {
      setErrorMsg(null);
      if (!form.title.trim() || form.title.trim().length < 3) {
        throw new Error('Assessment title must be at least 3 characters.');
      }
      if (form.title.trim().length > 25) {
        throw new Error('Assessment title must be at most 25 characters.');
      }
      if (!form.batchCode.trim() || form.batchCode.trim().length < 6) {
        throw new Error('Batch code must have at least 6 characters.');
      }
      if (
        !form.questionBankId.trim() &&
        !form.questionBankCode.trim() &&
        !form.questionStageId?.trim() &&
        !form.questionStageCode?.trim()
      ) {
        throw new Error('Please assign a Question Bank or Stage Code before saving this assessment.');
      }
      const payload = buildPayload(asDraft);
      if (form.activationMode !== 'manual') {
        const startMs = new Date(payload.startTime).getTime();
        const endMs = new Date(payload.endTime).getTime();
        if (endMs <= startMs) {
          throw new Error('End window must be after the start window.');
        }
      }
      // Do not overwrite active toggle status on normal save unless Save Draft clicked
      if (!asDraft) {
        delete (payload as any).isTurnedOff;
      }
      return contestsApi.update(id, payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      setEditDrive(null);
      toast.success('Assessment changes saved.', 'Updated');
    },
    onError: (err: any) => {
      const msg = getErrorMessage(err, 'Failed to update assessment drive');
      setErrorMsg(msg);
      toast.error(msg);
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isTurnedOff }: { id: string; isTurnedOff: boolean }) =>
      contestsApi.toggleStatus(id, isTurnedOff),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      toast.success(vars.isTurnedOff ? 'Assessment closed.' : 'Assessment is now live.', 'Status Updated');
    },
    onError: (err: any) => toast.error(getErrorMessage(err, 'Failed to toggle status')),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => contestsApi.duplicate(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      toast.success('Assessment duplicated.', 'Duplicated');
    },
    onError: (err: any) => toast.error(getErrorMessage(err, 'Failed to duplicate assessment')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contestsApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      setDeleteId(null);
      toast.success('Assessment deleted permanently.', 'Deleted');
    },
    onError: (err: any) => toast.error(getErrorMessage(err, 'Failed to delete assessment')),
  });

  const timingMutation = useMutation({
    mutationFn: ({ id, ext, reason }: { id: string; ext: number; reason: string }) =>
      contestsApi.adjustTiming(id, ext, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      setTimingModal(null);
      setExtensionMin('');
      setTimingReason('');
      toast.success('Assessment timing extended.', 'Updated');
    },
    onError: (err: any) => toast.error(getErrorMessage(err, 'Failed to extend timing')),
  });

  const openEdit = (d: AssessmentDrive) => {
    setErrorMsg(null);
    setEditDrive(d);
    const pad = (n: number) => String(n).padStart(2, '0');
    const toLocalInput = (iso?: string) => {
      if (!iso) return '';
      const dt = new Date(iso);
      if (isNaN(dt.getTime())) return iso.slice(0, 16);
      return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    };

    setForm({
      ...getDefaultDriveForm(),
      title: d.title || '',
      batchCode: d.batchCode || '',
      questionBankId: d.questionBankId || '',
      questionBankCode: d.questionBankCode || '',
      activationMode: d.activationMode || 'scheduled',
      startTime: toLocalInput(d.startTime),
      endTime: toLocalInput(d.endTime),
      durationMinutes: d.durationMinutes || 180,
      description: d.description || '',
      instructions: d.instructions || '',
      proctorEnabled: d.proctorConfig?.enabled ?? true,
      detectTabSwitch: d.proctorConfig?.detectTabSwitch ?? true,
      blockCopyPaste: d.proctorConfig?.blockCopyPaste ?? true,
      enforceFullscreen: d.proctorConfig?.enforceFullscreen ?? true,
      blockRightClick: d.proctorConfig?.blockRightClick ?? true,
      enableWebcam: d.proctorConfig?.enableWebcam ?? true,
      enableAudioMonitor: d.proctorConfig?.enableAudioMonitor ?? true,
      detectMultipleLogin: d.proctorConfig?.detectMultipleLogin ?? true,
      recordVideoClips: d.proctorConfig?.recordVideoClips ?? true,
      maxViolations: d.proctorConfig?.maxViolations ?? 5,
      autoSubmitOnLimit: d.proctorConfig?.autoSubmitOnLimit !== false,
      headerWarningOnly: Boolean(d.proctorConfig?.headerWarningOnly),
      sebEnabled: Boolean(d.sebConfig?.enabled),
      sebStrictKeyValidation: d.sebConfig?.strictKeyValidation !== false,
      sebAllowQuitAfterSubmit: d.sebConfig?.allowQuitAfterSubmit !== false,
      sebQuitPassword: d.sebConfig?.quitPassword || '',
    });
  };

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);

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
      render: (c: AssessmentDrive) => {
        const idx = drives.findIndex((d) => d._id === c._id);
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
      render: (c: AssessmentDrive) => {
        const parts: string[] = [];
        if (c.enableCoding !== false) parts.push(`Coding: ${c.questionsPerParticipant || 2}/user`);
        if (c.enableMcq) parts.push(`${c.mcqQuestionsPerParticipant || c.expectedMcqCount || 0} MCQ`);
        if (c.enableFillBlank) parts.push(`${c.fillBlankQuestionsPerParticipant || c.expectedFillBlankCount || 0} Fill-in`);
        return (
          <div className="space-y-1 max-w-[300px]">
            <Link
              href={`/assessment-drives/${c._id}?tab=assignments`}
              className="text-sm font-semibold text-slate-900 hover:text-[#3760F8] transition-colors block tracking-tight truncate"
            >
              {c.title}
            </Link>
            <div className="flex items-center gap-1.5 flex-wrap">
              {c.batchCode && (
                <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-[6px] bg-[#EEF2FF]/90 text-[#3760F8] font-poppins tabular-nums">
                  {c.batchCode}
                </span>
              )}
              {c.questionBankCode && (
                <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-[6px] bg-slate-100/90 text-slate-600 font-poppins tabular-nums">
                  QB: {c.questionBankCode}
                </span>
              )}
              {c.proctorConfig?.enabled && (
                <span className="text-[10.5px] font-medium text-slate-500">
                  &middot; Proctored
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
      render: (c: AssessmentDrive) => {
        const isManual = c.activationMode === 'manual';
        const computed = c.computedStatus || c.status;
        const isCurrentlyOff = Boolean(c.isTurnedOff) || (isManual && computed !== 'live');
        const label = isCurrentlyOff ? 'Offline' : computed === 'live' ? 'Live' : computed.charAt(0).toUpperCase() + computed.slice(1);
        return (
          <div className="space-y-1">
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
      render: (c: AssessmentDrive) =>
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
      render: (c: AssessmentDrive) =>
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
      render: (c: AssessmentDrive) => {
        const isOff = Boolean(c.isTurnedOff) || (c.activationMode === 'manual' && (c.computedStatus || c.status) !== 'live');
        const isToggling = toggleMutation.isPending && toggleMutation.variables?.id === c._id;
        return (
          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={!isOff}
              aria-busy={isToggling}
              disabled={isToggling}
              aria-label={`Toggle ${c.title} ${isOff ? 'ON' : 'OFF'}`}
              onClick={() => toggleMutation.mutate({ id: c._id, isTurnedOff: !isOff })}
              className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                isToggling ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              } ${!isOff ? 'bg-emerald-500' : 'bg-slate-300'}`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${
                  !isOff ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
            <span
              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-[8px] ${
                isToggling
                  ? 'bg-slate-100 text-slate-500'
                  : !isOff
                  ? 'bg-emerald-50/80 text-emerald-700'
                  : 'bg-rose-50/80 text-rose-600'
              }`}
            >
              {isToggling ? 'Updating...' : !isOff ? 'Live' : 'Closed'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      render: (c: AssessmentDrive) => {
        const isOpen = openMenuId === c._id;
        return (
          <div className="flex items-center gap-1.5 relative">
            <Link href={`/assessment-drives/${c._id}?tab=assignments`}>
              <Button variant="outline" size="sm" className="h-8 px-3 text-xs font-semibold rounded-[8px]">
                Manage
              </Button>
            </Link>
            <button
              type="button"
              title="Duplicate assessment"
              onClick={() => duplicateMutation.mutate(c._id)}
              className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="More actions"
              onClick={(e) => {
                if (isOpen) {
                  setOpenMenuId(null);
                  setMenuPos(null);
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const openUp = window.innerHeight - rect.bottom < 155;
                setMenuPos(
                  openUp
                    ? { bottom: window.innerHeight - rect.top + 6, right: window.innerWidth - rect.right }
                    : { top: rect.bottom + 6, right: window.innerWidth - rect.right }
                );
                setOpenMenuId(c._id);
              }}
              className="w-8 h-8 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
            {isOpen && menuPos && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => {
                    setOpenMenuId(null);
                    setMenuPos(null);
                  }}
                />
                <div
                  className="fixed z-50 w-36 bg-white rounded-[8px] border border-slate-200/90 shadow-xl py-1 text-xs font-medium"
                  style={{ top: menuPos.top, bottom: menuPos.bottom, right: menuPos.right }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setMenuPos(null);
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
                      setMenuPos(null);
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
                      setMenuPos(null);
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Assessment Drives</h1>
          <p className="text-xs text-slate-500 mt-1">
            Create, schedule, attach Question Bank pools, assign candidates with email invitations, and export unified reports
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setErrorMsg(null);
            setForm(getDefaultDriveForm());
            setShowCreate(true);
          }}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Create Assessment
        </Button>
      </div>

      {/* Search & Super Admin Company Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="flex-1 max-w-md">
          <Input
            placeholder="Filter assessments by title or ID..."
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
              aria-label="Filter assessments by company"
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
        data={drives}
        loading={isLoading}
        rowKey={(c) => c._id}
        emptyMessage="No assessment drives found. Click 'Create Assessment' to launch your first assessment drive."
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

      {/* Two-Column Create Modal */}
      <AssessmentDriveFormModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create New Assessment Drive"
        form={form}
        setForm={setForm}
        questionBanks={questionBanks}
        loading={createMutation.isPending}
        errorMsg={errorMsg}
        submitLabel="Create Assessment"
        onSubmit={(asDraft) => createMutation.mutate(Boolean(asDraft))}
      />

      {/* Two-Column Edit Modal */}
      <AssessmentDriveFormModal
        open={Boolean(editDrive)}
        onClose={() => setEditDrive(null)}
        title={`Edit Assessment Drive • ${editDrive ? editDrive.title : ''}`}
        form={form}
        setForm={setForm}
        questionBanks={questionBanks}
        loading={updateMutation.isPending}
        errorMsg={errorMsg}
        submitLabel="Save Assessment"
        allowPastStart
        onSubmit={(asDraft) =>
          editDrive && updateMutation.mutate({ id: editDrive._id, asDraft: Boolean(asDraft) })
        }
      />

      {/* Adjust Timing Modal */}
      <Modal open={!!timingModal} onClose={() => setTimingModal(null)} title={`Extend Time • ${timingModal?.title || ''}`}>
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
            placeholder="e.g. Technical verification buffer"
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

      {/* Delete Assessment Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
        loading={deleteMutation.isPending}
        title="Delete Assessment Drive"
        message="Are you sure you want to delete this assessment drive? All assignments, attendance, and candidate attempts will be permanently deleted."
        confirmLabel="Delete Assessment"
        danger
      />
    </div>
  );
}
