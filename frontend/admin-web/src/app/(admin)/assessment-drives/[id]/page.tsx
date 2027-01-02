'use client';
import { useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { contestsApi, questionBanksApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { useAdminAuthStore } from '@/store/adminAuthStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ContestAssignmentsTab } from '@/components/contest/ContestAssignmentsTab';
import { ContestInvitationsTab } from '@/components/contest/ContestInvitationsTab';
import { ContestAttendanceTab } from '@/components/contest/ContestAttendanceTab';
import { ContestReportsTab } from '@/components/contest/ContestReportsTab';
import {
  AssessmentDriveFormModal,
  getDefaultDriveForm,
  type AssessmentDriveFormState,
} from '@/components/contest/AssessmentDriveFormModal';
import {
  ArrowLeft,
  Users,
  Mail,
  UserCheck,
  FileBarChart2,
  Edit2,
  Power,
  PowerOff,
  BarChart3,
  Layers,
  Lock,
  Download,
} from 'lucide-react';

export default function AssessmentDriveHubPage() {
  const params = useParams();
  const contestId = params.id as string;
  const router = useRouter();
  const searchParams = useSearchParams();
  const qc = useQueryClient();
  const { hasPermission } = useAdminAuthStore();

  const rawTab = searchParams.get('tab') || 'assignments';
  const activeTab = ['assignments', 'invitations', 'attendance', 'reports'].includes(rawTab)
    ? rawTab
    : 'assignments';

  const setTab = (tab: string) => {
    router.push(`/assessment-drives/${contestId}?tab=${tab}`);
  };

  const [showEditModal, setShowEditModal] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [form, setForm] = useState<AssessmentDriveFormState>(getDefaultDriveForm);

  const { data: drive } = useQuery({
    queryKey: ['contest', contestId],
    queryFn: () => contestsApi.get(contestId),
  });

  const { data: questionBanksRaw } = useQuery({
    queryKey: ['question-banks'],
    queryFn: () => questionBanksApi.list(),
  });
  const questionBanks: any[] = Array.isArray(questionBanksRaw) ? questionBanksRaw : [];

  const isOff =
    Boolean(drive?.isTurnedOff) ||
    (drive?.activationMode === 'manual' && (drive?.computedStatus || drive?.status) !== 'live');

  const toggleMutation = useMutation({
    mutationFn: (nextTurnOff: boolean) => contestsApi.toggleStatus(contestId, nextTurnOff),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contest', contestId] });
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (asDraft: boolean) => {
      setEditError(null);
      if (!form.title.trim() || form.title.trim().length < 3) {
        throw new Error('Assessment title must be at least 3 characters.');
      }
      if (form.title.trim().length > 25) {
        throw new Error('Assessment title must be at most 25 characters.');
      }
      if (!form.batchCode.trim() || form.batchCode.trim().length < 6) {
        throw new Error('Batch code must have at least 6 characters.');
      }
      const isManual = form.activationMode === 'manual';
      const startIso = isManual
        ? new Date().toISOString()
        : new Date(form.startTime || Date.now()).toISOString();
      const endIso = isManual
        ? new Date(Date.now() + 365 * 86400000).toISOString()
        : new Date(form.endTime || Date.now() + 86400000).toISOString();

      return contestsApi.update(contestId, {
        mode: 'assessment_drive',
        title: form.title.trim(),
        batchCode: form.batchCode.trim() || undefined,
        questionBankId: form.questionBankId || undefined,
        questionBankCode: form.questionBankCode || undefined,
        description: form.description.trim() || undefined,
        instructions: form.instructions.trim() || undefined,
        activationMode: form.activationMode,
        ...(asDraft ? { isTurnedOff: true } : {}),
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
          violationAction: form.autoSubmitOnLimit ? 'auto_submit' : 'warn',
          autoSubmitOnLimit: form.autoSubmitOnLimit,
        },
        sebConfig: {
          enabled: form.sebEnabled,
          strictKeyValidation: form.sebStrictKeyValidation,
          allowQuitAfterSubmit: form.sebAllowQuitAfterSubmit,
          quitPassword: form.sebQuitPassword.trim(),
        },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contest', contestId] });
      qc.invalidateQueries({ queryKey: ['assessment-drives'] });
      setShowEditModal(false);
    },
    onError: (err: any) => {
      setEditError(getErrorMessage(err, 'Failed to update assessment drive'));
    },
  });

  const openEdit = () => {
    if (!drive) return;
    setEditError(null);
    const pad = (n: number) => String(n).padStart(2, '0');
    const toLocalInput = (iso?: string) => {
      if (!iso) return '';
      const dt = new Date(iso);
      if (isNaN(dt.getTime())) return iso.slice(0, 16);
      return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    };

    setForm({
      ...getDefaultDriveForm(),
      title: drive.title || '',
      batchCode: drive.batchCode || '',
      questionBankId: drive.questionBankId || '',
      questionBankCode: drive.questionBankCode || '',
      activationMode: drive.activationMode || 'scheduled',
      startTime: toLocalInput(drive.startTime),
      endTime: toLocalInput(drive.endTime),
      durationMinutes: drive.durationMinutes || 180,
      description: drive.description || '',
      instructions: drive.instructions || '',
      proctorEnabled: drive.proctorConfig?.enabled ?? true,
      detectTabSwitch: drive.proctorConfig?.detectTabSwitch ?? true,
      blockCopyPaste: drive.proctorConfig?.blockCopyPaste ?? true,
      enforceFullscreen: drive.proctorConfig?.enforceFullscreen ?? true,
      blockRightClick: drive.proctorConfig?.blockRightClick ?? true,
      enableWebcam: drive.proctorConfig?.enableWebcam ?? true,
      enableAudioMonitor: drive.proctorConfig?.enableAudioMonitor ?? true,
      detectMultipleLogin: drive.proctorConfig?.detectMultipleLogin ?? true,
      recordVideoClips: drive.proctorConfig?.recordVideoClips ?? true,
      maxViolations: drive.proctorConfig?.maxViolations ?? 5,
      autoSubmitOnLimit: drive.proctorConfig?.autoSubmitOnLimit !== false,
      sebEnabled: Boolean(drive.sebConfig?.enabled),
      sebStrictKeyValidation: drive.sebConfig?.strictKeyValidation !== false,
      sebAllowQuitAfterSubmit: drive.sebConfig?.allowQuitAfterSubmit !== false,
      sebQuitPassword: drive.sebConfig?.quitPassword || '',
    });
    setShowEditModal(true);
  };

  const TABS = [
    { key: 'assignments', label: 'Assignments', icon: Users },
    { key: 'invitations', label: 'Email Invitations', icon: Mail },
    { key: 'attendance', label: 'Live Attendance', icon: UserCheck },
    { key: 'reports', label: 'Candidate Reports', icon: FileBarChart2 },
  ];

  const computedStatus = drive?.computedStatus || drive?.status || 'draft';

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Unified Two-Row Header */}
      <div className="space-y-2.5 print:hidden">
        <Link
          href="/assessment-drives"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#3760F8] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Assessment Drives</span>
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight leading-tight">
                {drive?.title || 'Assessment Management'}
              </h1>
              {drive?.sebConfig?.enabled && (
                <span className="text-xs font-semibold px-2.5 py-1 rounded-[8px] bg-[#EEF2FF]/90 text-[#3760F8] inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  SEB Locked
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5 flex-wrap text-xs text-slate-500">
              {drive?.batchCode && (
                <span className="font-poppins tabular-nums">
                  Batch: <span className="font-medium text-slate-700">{drive.batchCode}</span>
                </span>
              )}
              {drive?.batchCode && drive?.questionBankCode && <span className="text-slate-300">&bull;</span>}
              {drive?.questionBankCode && (
                <span className="font-poppins tabular-nums">
                  QB: <span className="font-medium text-slate-700">{drive.questionBankCode}</span>
                </span>
              )}
              {(drive?.batchCode || drive?.questionBankCode) && <span className="text-slate-300">&bull;</span>}
              <span>Centralized Hub &bull; Assignments, Invitations, Attendance &amp; Unified Candidate Reports</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            {/* Sleek Live / Closed Toggle Switch */}
            <button
              type="button"
              role="switch"
              aria-checked={!isOff}
              disabled={toggleMutation.isPending}
              onClick={() => toggleMutation.mutate(!isOff)}
              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-white border border-[#E0E1F5] hover:border-[#C7D2FE] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              title={toggleMutation.isPending ? 'Updating status...' : isOff ? 'Turn Assessment ON' : 'Turn Assessment OFF'}
            >
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
                  !isOff ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 mt-0.5 ${
                    !isOff ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-[8px] ${
                  toggleMutation.isPending
                    ? 'bg-slate-100/90 text-slate-500'
                    : !isOff
                    ? 'bg-emerald-50/80 text-emerald-700'
                    : 'bg-rose-50/80 text-rose-600'
                }`}
              >
                {toggleMutation.isPending ? 'Updating...' : !isOff ? 'Live' : 'Closed'}
              </span>
            </button>
            <Button
              variant="outline"
              size="sm"
              className="whitespace-nowrap"
              onClick={openEdit}
              leftIcon={<Edit2 className="w-3.5 h-3.5 text-[#3760F8]" />}
            >
              Edit Assessment
            </Button>
            {drive?.sebConfig?.enabled && (
              <a href={contestsApi.getSebConfigUrl(contestId)} download>
                <Button variant="outline" size="sm" className="whitespace-nowrap" leftIcon={<Download className="w-3.5 h-3.5 text-[#3760F8]" />}>
                  Download .seb Config
                </Button>
              </a>
            )}
            {hasPermission('reports.view') && (
              <Link href={`/reports/${contestId}`}>
                <Button variant="outline" size="sm" className="whitespace-nowrap" leftIcon={<BarChart3 className="w-3.5 h-3.5 text-slate-500" />}>
                  Analytics Report
                </Button>
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Tab Navigation Strip */}
      <div className="flex items-center gap-2 border-b border-slate-200/80 pb-2 overflow-x-auto print:hidden">
        {TABS.map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-[8px] text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-[#3760F8] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400'}`} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content Views */}
      {activeTab === 'assignments' ? (
        <ContestAssignmentsTab contestId={contestId} isAssessmentDrive />
      ) : activeTab === 'invitations' ? (
        <ContestInvitationsTab contestId={contestId} batchCode={drive?.batchCode} />
      ) : activeTab === 'attendance' ? (
        <ContestAttendanceTab contestId={contestId} />
      ) : (
        <ContestReportsTab contestId={contestId} driveMeta={drive} />
      )}

      {/* Two-Column Edit Modal */}
      <AssessmentDriveFormModal
        open={showEditModal}
        onClose={() => setShowEditModal(false)}
        title={`Edit Assessment Drive • ${drive?.title || ''}`}
        form={form}
        setForm={setForm}
        questionBanks={questionBanks}
        loading={updateMutation.isPending}
        errorMsg={editError}
        submitLabel="Save Assessment"
        allowPastStart
        onSubmit={(asDraft) => updateMutation.mutate(Boolean(asDraft))}
      />
    </div>
  );
}
