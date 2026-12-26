'use client';
import { useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { contestsApi, questionBanksApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ContestAssignmentsTab } from '@/components/contest/ContestAssignmentsTab';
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
      {/* Header matching Contests Hub */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div className="flex items-start sm:items-center gap-3">
          <Link
            href="/assessment-drives"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-slate-200 bg-white hover:bg-[#F7F8FC] text-xs font-semibold text-slate-700"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Assessment Drives</span>
          </Link>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                {drive?.title || 'Assessment Management'}
              </h1>
              <Badge color={isOff ? 'red' : computedStatus === 'live' ? 'green' : 'blue'}>
                {isOff ? 'OFFLINE (OFF)' : computedStatus === 'live' ? 'LIVE (ON)' : String(computedStatus).toUpperCase()}
              </Badge>
              {drive?.batchCode && (
                <span className="text-xs font-bold font-poppins tabular-nums px-2.5 py-0.5 rounded-md bg-[#EEF2FF] text-[#3760F8] border border-[#C7D2FE]">
                  Batch: {drive.batchCode}
                </span>
              )}
              {drive?.questionBankCode && (
                <span className="text-xs font-bold font-poppins tabular-nums px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5" />
                  QB: {drive.questionBankCode}
                </span>
              )}
              {drive?.sebConfig?.enabled && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-[#EEF2FF] text-[#3760F8] border border-indigo-200 inline-flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" />
                  SEB Locked
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Centralized Hub &bull; Assignments, Invitations, Attendance &amp; Unified Candidate Reports
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant={isOff ? 'primary' : 'outline'}
            size="sm"
            className={
              isOff
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-semibold'
                : 'text-rose-700 hover:bg-rose-50 border-rose-300 font-semibold'
            }
            onClick={() => toggleMutation.mutate(!isOff)}
            loading={toggleMutation.isPending}
            leftIcon={isOff ? <Power className="w-3.5 h-3.5" /> : <PowerOff className="w-3.5 h-3.5" />}
          >
            {isOff ? 'Turn Assessment ON' : 'Turn Assessment OFF'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={openEdit}
            leftIcon={<Edit2 className="w-3.5 h-3.5 text-[#3760F8]" />}
          >
            Edit Assessment
          </Button>
          {drive?.sebConfig?.enabled && (
            <a href={contestsApi.getSebConfigUrl(contestId)} download>
              <Button variant="outline" size="sm" leftIcon={<Download className="w-3.5 h-3.5 text-[#3760F8]" />}>
                Download .seb Config
              </Button>
            </a>
          )}
          <Link href={`/reports/${contestId}`}>
            <Button variant="outline" size="sm" leftIcon={<BarChart3 className="w-3.5 h-3.5 text-slate-500" />}>
              Analytics Report
            </Button>
          </Link>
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
        <div className="bg-white p-6 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#3760F8]" />
                <span>Candidate Email Invitations</span>
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Send invitation emails containing each candidate&apos;s unique portal password and login URL (Batch Code is intentionally withheld until the assessment begins).
              </p>
            </div>
            <Link href={`/invitations?contestId=${contestId}`}>
              <Button size="sm" leftIcon={<Mail className="w-3.5 h-3.5" />}>
                Open Full Invitations Hub &rarr;
              </Button>
            </Link>
          </div>
        </div>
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
