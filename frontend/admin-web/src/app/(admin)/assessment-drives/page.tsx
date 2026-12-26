'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { contestsApi, questionBanksApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Table } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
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
  Power,
  PowerOff,
  Layers,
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
  const [search, setSearch] = useState('');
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

  const { data: drivesData, isLoading } = useQuery({
    queryKey: ['assessment-drives', search, page, limit],
    queryFn: () => contestsApi.list({ mode: 'assessment_drive', search: search || undefined, page, limit }),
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
      if (!form.questionBankId.trim() && !form.questionBankCode.trim()) {
        throw new Error('Please assign a Question Bank before creating this assessment.');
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
      const newId = created?._id || created?.id;
      if (newId) {
        router.push(`/assessment-drives/${newId}?tab=assignments`);
      }
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to create assessment drive'));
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
      if (!form.questionBankId.trim() && !form.questionBankCode.trim()) {
        throw new Error('Please assign a Question Bank before saving this assessment.');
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
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to update assessment drive'));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isTurnedOff }: { id: string; isTurnedOff: boolean }) =>
      contestsApi.toggleStatus(id, isTurnedOff),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assessment-drives'] }),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => contestsApi.duplicate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assessment-drives'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contestsApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      setDeleteId(null);
    },
  });

  const timingMutation = useMutation({
    mutationFn: ({ id, ext, reason }: { id: string; ext: number; reason: string }) =>
      contestsApi.adjustTiming(id, ext, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      setTimingModal(null);
      setExtensionMin('');
      setTimingReason('');
    },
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

  const columns = [
    {
      key: 'title',
      header: 'Assessment Title',
      render: (c: AssessmentDrive) => (
        <div>
          <Link
            href={`/assessment-drives/${c._id}?tab=assignments`}
            className="font-semibold text-slate-900 hover:text-[#3760F8] transition-colors block tracking-tight"
          >
            {c.title}
          </Link>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            <span className="text-[11px] text-slate-400 font-poppins tabular-nums">ID: {String(c._id || c.id).slice(-6)}</span>
            {c.batchCode && (
              <span className="text-[10px] font-bold font-poppins tabular-nums px-2 py-0.5 rounded-md bg-[#EEF2FF] text-[#3760F8] border border-[#C7D2FE]">
                Batch: {c.batchCode}
              </span>
            )}
            {c.questionBankCode && (
              <span className="text-[10px] font-bold font-poppins tabular-nums px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                <Layers className="w-3 h-3" />
                QB: {c.questionBankCode}
              </span>
            )}
            {c.enableCoding !== false && (
              <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                Coding: {c.questionsPerParticipant || 2}/user
              </span>
            )}
            {c.enableMcq && (
              <span className="text-[10px] font-semibold text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded">
                +{c.mcqQuestionsPerParticipant || c.expectedMcqCount || 0} MCQ
              </span>
            )}
            {c.enableFillBlank && (
              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                +{c.fillBlankQuestionsPerParticipant || c.expectedFillBlankCount || 0} Fill-in
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (c: AssessmentDrive) => {
        const isManual = c.activationMode === 'manual';
        const computed = c.computedStatus || c.status;
        const isCurrentlyOff = Boolean(c.isTurnedOff) || (isManual && computed !== 'live');
        return (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge color={isManual ? 'purple' : 'blue'}>
              {isManual ? 'MANUAL' : 'SCHEDULED'}
            </Badge>
            <Badge color={isCurrentlyOff ? 'red' : statusColor[computed] || 'gray'}>
              {isCurrentlyOff ? 'OFFLINE (OFF)' : computed === 'live' ? 'LIVE (ON)' : computed.toUpperCase()}
            </Badge>
          </div>
        );
      },
    },
    {
      key: 'duration',
      header: 'Duration',
      render: (c: AssessmentDrive) => (
        <span className="text-xs font-poppins tabular-nums font-medium text-slate-700">{c.durationMinutes} mins</span>
      ),
    },
    {
      key: 'timing',
      header: 'Timing & Schedule',
      render: (c: AssessmentDrive) => (
        <div className="text-xs text-slate-600 space-y-0.5">
          {c.activationMode === 'manual' ? (
            <p className="font-medium flex items-center gap-1 text-slate-700">
              <Power className={`w-3 h-3 ${!c.isTurnedOff && (c.computedStatus || c.status) === 'live' ? 'text-emerald-600' : 'text-slate-400'}`} />
              <span>{!c.isTurnedOff && (c.computedStatus || c.status) === 'live' ? 'Manually Turned ON' : 'Manual Switch (OFF)'}</span>
            </p>
          ) : (
            <>
              <p>Start: {new Date(c.startTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</p>
              <p>End: {new Date(c.endTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</p>
            </>
          )}
        </div>
      ),
    },
    {
      key: 'security',
      header: 'Proctoring',
      render: (c: AssessmentDrive) => (
        <div className="flex flex-wrap gap-1">
          <Badge color={c.proctorConfig?.enabled ? 'neon' : 'gray'}>
            {c.proctorConfig?.enabled ? 'Strict Lock' : 'Standard'}
          </Badge>
          {c.sebConfig?.enabled && <Badge color="blue">SEB Locked</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (c: AssessmentDrive) => {
        const isOff = Boolean(c.isTurnedOff) || (c.activationMode === 'manual' && (c.computedStatus || c.status) !== 'live');
        return (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Link href={`/assessment-drives/${c._id}?tab=assignments`}>
              <Button variant="ghost" size="sm">
                Manage
              </Button>
            </Link>
            <Button
              variant={isOff ? 'primary' : 'outline'}
              size="sm"
              className={
                isOff
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-semibold'
                  : 'text-rose-700 hover:bg-rose-50 border-rose-300 font-semibold'
              }
              onClick={() => toggleMutation.mutate({ id: c._id, isTurnedOff: !isOff })}
              leftIcon={isOff ? <Power className="w-3.5 h-3.5" /> : <PowerOff className="w-3.5 h-3.5" />}
            >
              {isOff ? 'Turn ON' : 'Turn OFF'}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => openEdit(c)} leftIcon={<Edit2 className="w-3.5 h-3.5" />}>
              Edit
            </Button>
            <Button variant="ghost" size="sm" onClick={() => duplicateMutation.mutate(c._id)} leftIcon={<Copy className="w-3.5 h-3.5" />}>
              Clone
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setTimingModal({ id: c._id, title: c.title })}
              leftIcon={<Clock className="w-3.5 h-3.5" />}
            >
              Extend
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
              onClick={() => setDeleteId(c._id)}
              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Delete
            </Button>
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

      {/* Search Bar */}
      <div className="max-w-md">
        <Input
          placeholder="Filter assessments by title or ID..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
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
