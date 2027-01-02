'use client';

import { useState, useMemo, Suspense, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { contestsApi, invitationsApi, emailTemplatesApi } from '@/lib/api';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Pagination } from '@/components/ui/Pagination';
import {
  Mail,
  Send,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  CheckSquare,
  Square,
  Eye,
  Filter,
  ShieldCheck,
  RotateCcw,
  ChevronDown,
  Check,
  Plus,
  Edit2,
  Trash2,
  FileText,
  X,
} from 'lucide-react';

const OFFICIAL_INVITE_SUBJECT = 'Assessment Invitation | {{companyName}} – {{assessmentTitle}}';

const OFFICIAL_INVITE_CONTENT = `Dear {{candidateName}},

Greetings from Hackpro!

As part of the {{companyName}} recruitment/selection process, you have been invited to participate in an online assessment.

Please read the assessment details and instructions carefully. If your assessment requires Secure Exam Browser (SEB), you must complete the installation and system preparation steps before the scheduled assessment.

1. Assessment Details
Assessment Name: {{assessmentTitle}}
Company Name: {{companyName}}
Assessment Date: {{assessmentDate}}
Assessment Start Time: {{startTime}} IST
Assessment End Time: {{endTime}} IST
Assessment Duration: {{duration}}
Assessment Portal: {{portalUrl}}

2. Your Login Credentials
Registered Email: {{email}}
Unique Portal Password: {{password}}
Batch Code: To be announced by the assessment coordinator before the assessment begins.

Important: You must enter your Registered Email, Unique Portal Password, and Batch Code to access the assessment.

3. System Requirements
Before the assessment, ensure that your system meets the following requirements:
- Use a laptop or desktop.
- Ensure you have administrator access to your system if SEB installation requires it.
- Use a supported operating system: {{supportedOs}}.
- Ensure you have a stable internet connection.
- Keep your device connected to a power source.
- Ensure your webcam and microphone are working, if required.
- Close unnecessary applications and browser tabs.
- Disable VPN or proxy connections.
- Disable screen-sharing applications and remote desktop tools.
- Ensure your system date and time are correctly configured.

4. Secure Exam Browser (SEB) Installation Instructions
Important: If your assessment is configured to use SEB, installing and using Secure Exam Browser is mandatory.

Please complete the following steps before the assessment:

Step 1: Check Your System
- Ensure your laptop/desktop meets the specified system requirements.
- Verify that you have administrator access.
- Ensure your internet connection is stable.
- Close unnecessary applications before installation.

Step 2: Prepare Your System
- Disable VPN or proxy connections.
- Close screen-sharing and remote desktop applications.
- Remove or disable browser extensions if instructed by the assessment administrator.
- Ensure antivirus or firewall settings do not block SEB. Do not disable security protections unless explicitly instructed through an approved Hackpro support procedure.

Step 3: Download and Install SEB
- Refer to the SEB installation guide: {{sebGuideUrl}}
- Download Secure Exam Browser from the official link: {{sebDownloadUrl}}
- Follow the installation instructions carefully.
- Complete the installation before the assessment date.
- Restart your system if required.

Step 4: Verify SEB Installation
- Open SEB and verify that it launches successfully.
- Check whether your system meets the assessment requirements.
- If you encounter installation or compatibility issues, contact Hackpro technical support before the assessment.

5. Assessment Login Instructions
On the scheduled assessment date, follow these steps:
1. Open Secure Exam Browser if your assessment requires SEB. Otherwise, use Google Chrome or Microsoft Edge.
2. Visit the Hackpro assessment portal: {{portalUrl}}
3. Enter your Registered Email ID.
4. Enter your Unique Portal Password.
5. Enter the Batch Code announced by your assessment coordinator.
6. Click the Login/Continue button.
7. Read the instructions displayed on the screen.
8. Start your assessment when permitted.

6. Important Assessment Instructions
- Log in within the scheduled assessment time window.
- Keep your login credentials confidential.
- Enter the correct Batch Code provided by your coordinator.
- Do not refresh or close the assessment window while attempting the test unless instructed.
- Do not switch tabs or open unauthorized applications.
- Do not attempt to exit SEB during the assessment.
- Maintain a stable internet connection throughout the assessment.
- Follow all assessment and proctoring guidelines.
- Ensure that your answers are submitted successfully before leaving the assessment.

Important: Candidates attempting to log in outside the permitted assessment time window may not be allowed to access the assessment.

7. Technical Support
For any assessment-related queries, login difficulties, or SEB installation issues, please contact:

Hackpro Assessment Support Team
Email: {{supportEmail}}
Phone: {{supportPhone}}
Support Portal: {{supportUrl}}

We strongly recommend completing the SEB installation and system compatibility checks at least one day before the scheduled assessment.

Please ensure that you are ready before the assessment begins to avoid last-minute technical difficulties.

We wish you all the best for your assessment!

Regards,
Hackpro Assessment Team
{{companyWebsite}}`;

const INITIAL_TEMPLATE_FORM = {
  templateId: '',
  subject: OFFICIAL_INVITE_SUBJECT,
  content: OFFICIAL_INVITE_CONTENT,
  companyName: '',
  assessmentDate: '',
  startTime: '',
  endTime: '',
  durationText: '',
  supportedOs: 'Windows 10 / 11 (64-bit) or macOS 12+',
  sebGuideUrl: 'https://contest.hackpro.in/seb-setup',
  sebDownloadUrl: 'https://safeexambrowser.org/download_en.html',
  supportEmail: 'support@hackpro.in',
  supportPhone: '',
  supportUrl: 'https://contest.hackpro.in',
  companyWebsite: 'https://hackpro.in',
};

const TEMPLATE_PLACEHOLDERS = [
  '{{companyName}}',
  '{{assessmentTitle}}',
  '{{candidateName}}',
  '{{assessmentDate}}',
  '{{startTime}}',
  '{{endTime}}',
  '{{duration}}',
  '{{portalUrl}}',
  '{{email}}',
  '{{password}}',
  '{{supportedOs}}',
  '{{sebGuideUrl}}',
  '{{sebDownloadUrl}}',
  '{{supportEmail}}',
  '{{supportPhone}}',
  '{{supportUrl}}',
  '{{companyWebsite}}',
];

function InvitationsContent() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialContestId = searchParams.get('contestId') || '';

  const [selectedContestId, setSelectedContestId] = useState<string>(initialContestId);
  const [isContestDropdownOpen, setIsContestDropdownOpen] = useState(false);
  const contestDropdownRef = useRef<HTMLDivElement>(null);
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'delivered' | 'pending' | 'failed'>('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewCandidate, setPreviewCandidate] = useState<any>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const templateContentRef = useRef<HTMLTextAreaElement>(null);
  const [templateForm, setTemplateForm] = useState(INITIAL_TEMPLATE_FORM);
  const [actionSuccessMsg, setActionSuccessMsg] = useState('');
  const [actionErrorMsg, setActionErrorMsg] = useState('');
  const [batchProgress, setBatchProgress] = useState<{
    inProgress: boolean;
    currentBatch: number;
    totalBatches: number;
    sentCount: number;
    totalCount: number;
  } | null>(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contestDropdownRef.current && !contestDropdownRef.current.contains(e.target as Node)) {
        setIsContestDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch contests list
  const { data: contestsRaw } = useQuery({
    queryKey: ['admin-contests-list'],
    queryFn: () => contestsApi.list(),
  });

  const { data: emailTemplatesRaw } = useQuery({
    queryKey: ['email-templates'],
    queryFn: () => emailTemplatesApi.list(),
  });
  const emailTemplates: any[] = Array.isArray(emailTemplatesRaw) ? emailTemplatesRaw : [];

  const saveTemplateMutation = useMutation({
    mutationFn: () =>
      editingTemplateId
        ? emailTemplatesApi.update(editingTemplateId, templateForm)
        : emailTemplatesApi.create(templateForm),
    onSuccess: (saved: any) => {
      setTemplateModalOpen(false);
      setEditingTemplateId(null);
      setActionSuccessMsg(`Email template "${saved?.templateId || templateForm.templateId}" saved.`);
      setTimeout(() => setActionSuccessMsg(''), 5000);
      queryClient.invalidateQueries({ queryKey: ['email-templates'] });
    },
    onError: (err: any) => {
      setActionErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to save template');
      setTimeout(() => setActionErrorMsg(''), 5000);
    },
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: (id: string) => emailTemplatesApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['email-templates'] });
    },
  });

  const contests: any[] = Array.isArray(contestsRaw)
    ? contestsRaw
    : (contestsRaw as any)?.data || [];

  // Set default contest if none selected
  const activeContestId = selectedContestId || (contests.length > 0 ? (contests[0].id || contests[0]._id) : '');

  // Fetch invitations data for selected contest (server-side paginated)
  const {
    data: invitationData,
    isLoading: isLoadingData,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['contest-invitations', activeContestId, page, limit, statusFilter, searchQuery],
    queryFn: () =>
      invitationsApi.getStatus(activeContestId, {
        page,
        limit,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: searchQuery.trim() || undefined,
      }),
    enabled: Boolean(activeContestId),
    refetchInterval: 15000,
  });

  // Mutations
  const sendMutation = useMutation({
    mutationFn: ({ contestId, ids, templateId }: { contestId: string; ids?: string[]; templateId?: string }) =>
      invitationsApi.send(contestId, ids, templateId),
    onSuccess: (res: any) => {
      const successful = res?.data?.successful ?? res?.successful ?? 0;
      const failed = res?.data?.failed ?? res?.failed ?? 0;
      setActionSuccessMsg(`Invitations processed successfully: ${successful} dispatched, ${failed} failed.`);
      setActionErrorMsg('');
      setTimeout(() => setActionSuccessMsg(''), 6000);
      setSelectedParticipantIds(new Set());
      queryClient.invalidateQueries({ queryKey: ['contest-invitations', activeContestId] });
    },
    onError: (err: any) => {
      const msg = err.response?.data?.error?.message || err.message || 'Failed to dispatch invitations';
      setActionErrorMsg(msg);
      setTimeout(() => setActionErrorMsg(''), 6000);
    },
  });

  const resendFailedMutation = useMutation({
    mutationFn: (contestId: string) => invitationsApi.resendFailed(contestId),
    onSuccess: (res: any) => {
      const successful = res?.data?.successful ?? res?.successful ?? 0;
      setActionSuccessMsg(`Resent failed invitations: ${successful} dispatched.`);
      setActionErrorMsg('');
      setTimeout(() => setActionSuccessMsg(''), 6000);
      queryClient.invalidateQueries({ queryKey: ['contest-invitations', activeContestId] });
    },
    onError: (err: any) => {
      const msg = err.response?.data?.error?.message || err.message || 'Failed to resend invitations';
      setActionErrorMsg(msg);
      setTimeout(() => setActionErrorMsg(''), 6000);
    },
  });

  const handleSendBatches = async (idsToSend?: string[]) => {
    if (!activeContestId) return;

    let targets: string[] = [];
    if (idsToSend && idsToSend.length > 0) {
      targets = idsToSend;
    } else {
      const fullRes: any = await invitationsApi.getStatus(activeContestId, { status: 'pending' });
      const allPending: any[] = fullRes?.participants || [];
      const failedRes: any = await invitationsApi.getStatus(activeContestId, { status: 'failed' });
      const allFailed: any[] = failedRes?.participants || [];
      const seen = new Set<string>();
      for (const p of [...allPending, ...allFailed]) {
        const pid = String(p.participantId);
        if (!seen.has(pid)) {
          seen.add(pid);
          targets.push(pid);
        }
      }
    }

    if (targets.length === 0) {
      setActionErrorMsg('No eligible pending candidates found to send invitations.');
      setTimeout(() => setActionErrorMsg(''), 4000);
      return;
    }

    const BATCH_SIZE = 20;
    const chunks: string[][] = [];
    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      chunks.push(targets.slice(i, i + BATCH_SIZE));
    }

    setActionErrorMsg('');
    setActionSuccessMsg('');
    setBatchProgress({
      inProgress: true,
      currentBatch: 1,
      totalBatches: chunks.length,
      sentCount: 0,
      totalCount: targets.length,
    });

    let totalDispatched = 0;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      setBatchProgress({
        inProgress: true,
        currentBatch: i + 1,
        totalBatches: chunks.length,
        sentCount: totalDispatched,
        totalCount: targets.length,
      });

      try {
        const res: any = await invitationsApi.send(
          activeContestId,
          chunk,
          selectedTemplateId || undefined
        );
        const successful = res?.data?.successful ?? res?.successful ?? chunk.length;
        totalDispatched += successful;
        queryClient.invalidateQueries({ queryKey: ['contest-invitations', activeContestId] });
      } catch (err: any) {
        const msg = err.response?.data?.error?.message || err.message || 'Invitation dispatch error';
        setActionErrorMsg(`Batch ${i + 1}/${chunks.length} stopped: ${msg}. Dispatched ${totalDispatched} emails before pausing.`);
        setBatchProgress(null);
        queryClient.invalidateQueries({ queryKey: ['contest-invitations', activeContestId] });
        return;
      }
    }

    setBatchProgress(null);
    setSelectedParticipantIds(new Set());
    setActionSuccessMsg(`All invitations processed: successfully dispatched ${totalDispatched} emails in ${chunks.length} safe batches.`);
    setTimeout(() => setActionSuccessMsg(''), 7000);
    queryClient.invalidateQueries({ queryKey: ['contest-invitations', activeContestId] });
  };

  const contestMeta = invitationData?.contest;
  const stats = invitationData?.stats || { total: 0, delivered: 0, pending: 0, failed: 0 };
  const participants: any[] = invitationData?.participants || [];
  const pagination = invitationData?.pagination;

  // Already filtered & paginated server-side
  const filteredParticipants = participants;

  // Checkbox helpers
  const isAllSelected =
    filteredParticipants.length > 0 &&
    filteredParticipants.every((p) => selectedParticipantIds.has(p.participantId));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedParticipantIds(new Set());
    } else {
      const allIds = new Set(filteredParticipants.map((p) => p.participantId));
      setSelectedParticipantIds(allIds);
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedParticipantIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="p-6 sm:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header Card */}
      <div className="bg-white p-6 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#3760F8]/10 text-[#3760F8] rounded-[8px] shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Email Invitation Hub</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1.5 max-w-xl leading-relaxed">
            Dispatch official assessment invitations with unique batch codes, candidate credentials, and direct login instructions via Brevo automated email delivery.
          </p>
        </div>

        {/* Aligned Template Actions + Assessment Switcher */}
        <div className="flex flex-col sm:items-end gap-2.5 shrink-0" ref={contestDropdownRef}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTemplatesDrawer((v) => !v)}
              className="h-9 px-3.5 rounded-[8px] text-xs font-bold border border-slate-200 bg-white hover:bg-[#F7F8FC] text-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-[#3760F8]" />
              <span>Mail Templates ({emailTemplates.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingTemplateId(null);
                setTemplateForm({
                  ...INITIAL_TEMPLATE_FORM,
                  durationText: contestMeta?.durationMinutes ? `${contestMeta.durationMinutes} Minutes` : '',
                });
                setTemplateModalOpen(true);
              }}
              className="h-9 px-3.5 rounded-[8px] text-xs font-bold bg-[#3760F8] hover:bg-[#254EDB] text-white inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Email Template</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-500 whitespace-nowrap">Assessment:</label>
            <div className="relative">
              {(() => {
                const currentContestObj = contests.find((c: any) => (c.id || c._id) === activeContestId) || contests[0];
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setIsContestDropdownOpen((prev) => !prev)}
                      className="h-9 flex items-center justify-between gap-3 px-3.5 rounded-[8px] text-xs font-semibold bg-[#F7F8FC] hover:bg-white border border-slate-200/90 text-slate-800 shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-[#3760F8]/30 transition-all min-w-[230px] max-w-[300px] cursor-pointer"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="truncate">{currentContestObj?.title || 'Select Contest'}</span>
                        {currentContestObj?.batchCode && (
                          <span className="text-[10px] font-poppins tabular-nums font-bold bg-[#EEF2FF] text-[#3760F8] px-1.5 py-0.5 rounded-md shrink-0">
                            {currentContestObj.batchCode}
                          </span>
                        )}
                      </div>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${isContestDropdownOpen ? 'rotate-180 text-[#3760F8]' : ''}`} />
                    </button>

                    {isContestDropdownOpen && (
                      <div className="absolute right-0 top-full mt-1.5 w-80 bg-white rounded-[10px] border border-slate-200 shadow-xl overflow-hidden py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                        <div className="px-3 py-1.5 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Available Assessments
                        </div>
                        <div className="max-h-60 overflow-y-auto py-1 divide-y divide-slate-50">
                          {contests.map((c: any) => {
                            const cid = c.id || c._id;
                            const isSelected = cid === activeContestId;
                            return (
                              <button
                                key={cid}
                                type="button"
                                onClick={() => {
                                  setSelectedContestId(cid);
                                  setSelectedParticipantIds(new Set());
                                  setIsContestDropdownOpen(false);
                                }}
                                className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 hover:bg-[#F7F8FC] transition-colors cursor-pointer ${
                                  isSelected ? 'bg-[#EEF2FF]/80 text-[#3760F8] font-bold' : 'text-slate-700 font-medium'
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
                  </>
                );
              })()}
            </div>

            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="h-9 w-9 inline-flex items-center justify-center rounded-[8px] border border-slate-200 bg-white hover:bg-[#F7F8FC] text-slate-600 transition cursor-pointer shrink-0"
              title="Refresh status"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {actionSuccessMsg && (
        <div className="p-4 rounded-[8px] bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2 shadow-2xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {actionErrorMsg && (
        <div className="p-4 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2 shadow-2xs">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{actionErrorMsg}</span>
        </div>
      )}

      {batchProgress && (
        <div className="p-4 rounded-[10px] bg-indigo-50 border border-indigo-200 text-indigo-900 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#3760F8] animate-spin" />
              <span>Sending Invitations in Safe Batches...</span>
            </span>
            <span className="font-poppins tabular-nums text-indigo-700">
              Batch {batchProgress.currentBatch} of {batchProgress.totalBatches} ({Math.round((batchProgress.currentBatch / batchProgress.totalBatches) * 100)}%)
            </span>
          </div>
          <div className="w-full bg-indigo-200/60 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-[#3760F8] h-2.5 rounded-full transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.round((batchProgress.currentBatch / batchProgress.totalBatches) * 100))}%`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-indigo-700 font-medium">
            <span>
              Dispatched <strong>{batchProgress.sentCount}</strong> of <strong>{batchProgress.totalCount}</strong> emails safely (20 per batch)
            </span>
            <span className="text-slate-500 italic">Please keep this browser window open</span>
          </div>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
            Total Candidates
          </span>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 mt-1">{stats.total}</div>
          <span className="text-[11px] text-slate-500 mt-1 block">Enrolled in contest batch</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider block">
              Delivered
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-700 mt-1">{stats.delivered}</div>
          <span className="text-[11px] text-slate-500 mt-1 block">Successfully sent via SMTP</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider block">
              Pending
            </span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-700 mt-1">{stats.pending}</div>
          <span className="text-[11px] text-slate-500 mt-1 block">Awaiting invitation dispatch</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-rose-600 uppercase tracking-wider block">
              Failed
            </span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-rose-700 mt-1">{stats.failed}</div>
          <span className="text-[11px] text-slate-500 mt-1 block">Delivery error / bounced</span>
        </div>
      </div>

      {/* Action Controls & Filters */}
      <div className="bg-white p-4 sm:p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search candidate name, email, unique ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 rounded-[8px] text-xs bg-[#F7F8FC] border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <Select
              selectSize="sm"
              wrapperClassName="w-auto min-w-[210px]"
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              aria-label="Select Email Template"
            >
              <option value="">Default System Invitation</option>
              {emailTemplates.map((tpl: any) => (
                <option key={tpl.id} value={tpl.templateId}>
                  Template: {tpl.templateId}
                </option>
              ))}
            </Select>

            {selectedParticipantIds.size > 0 && (
              <button
                onClick={() => handleSendBatches(Array.from(selectedParticipantIds))}
                disabled={Boolean(batchProgress?.inProgress) || sendMutation.isPending}
                className="px-4 py-2 rounded-[8px] bg-[#3760F8] text-white text-xs font-bold hover:bg-[#254EDB] transition flex items-center gap-1.5 shadow-sm disabled:opacity-60 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {batchProgress?.inProgress
                    ? 'Processing Batches...'
                    : `Send to Selected (${selectedParticipantIds.size})`}
                </span>
              </button>
            )}

            <button
              onClick={() => handleSendBatches()}
              disabled={Boolean(batchProgress?.inProgress) || sendMutation.isPending || stats.total === 0 || stats.pending === 0}
              className="px-4 py-2 rounded-[8px] bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition flex items-center gap-1.5 shadow-sm disabled:opacity-60 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>
                {batchProgress?.inProgress
                  ? `Sending Batch ${batchProgress.currentBatch}/${batchProgress.totalBatches}...`
                  : stats.pending === 0
                  ? 'All Invitations Sent'
                  : `Send to All (${stats.pending} Pending)`}
              </span>
            </button>

            {stats.failed > 0 && (
              <button
                onClick={() => resendFailedMutation.mutate(activeContestId)}
                disabled={resendFailedMutation.isPending}
                className="px-4 py-2 rounded-[8px] bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition flex items-center gap-1.5 shadow-sm disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{resendFailedMutation.isPending ? 'Resending...' : `Resend Failed (${stats.failed})`}</span>
              </button>
            )}

            <button
              onClick={() => {
                setPreviewCandidate(participants[0] || null);
                setShowPreviewModal(true);
              }}
              className="px-3.5 py-2 rounded-[8px] bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview Template</span>
            </button>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex items-center gap-2 border-t border-slate-100 pt-3 flex-wrap">
          <span className="text-[11px] font-bold text-slate-400 mr-2 flex items-center gap-1">
            <Filter className="w-3 h-3" /> Filter Status:
          </span>
          {[
            { id: 'all', label: `All (${stats.total})` },
            { id: 'delivered', label: `Delivered (${stats.delivered})` },
            { id: 'pending', label: `Pending (${stats.pending})` },
            { id: 'failed', label: `Failed (${stats.failed})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id as any)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Participants Table */}
      <div className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-[#F7F8FC] border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-3 px-4 w-10 text-center">
                  <button onClick={toggleSelectAll} className="cursor-pointer text-slate-500">
                    {isAllSelected ? (
                      <CheckSquare className="w-4 h-4 text-[#3760F8]" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-4">Candidate Name & Unique ID</th>
                <th className="py-3 px-4">Registered Email</th>
                <th className="py-3 px-4">Batch Code</th>
                <th className="py-3 px-4">Delivery Status</th>
                <th className="py-3 px-4">Last Sent</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoadingData ? (
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3.5 px-4"><div className="w-4 h-4 bg-slate-200 rounded mx-auto" /></td>
                    <td className="py-3.5 px-4"><div className="w-32 h-4 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="w-40 h-4 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="w-16 h-4 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="w-20 h-5 bg-slate-200 rounded-full" /></td>
                    <td className="py-3.5 px-4"><div className="w-24 h-4 bg-slate-200 rounded" /></td>
                    <td className="py-3.5 px-4 text-right"><div className="w-16 h-7 bg-slate-200 rounded-lg ml-auto" /></td>
                  </tr>
                ))
              ) : filteredParticipants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 text-xs">
                    No participants match your query.
                  </td>
                </tr>
              ) : (
                filteredParticipants.map((p) => {
                  const isChecked = selectedParticipantIds.has(p.participantId);
                  return (
                    <tr
                      key={p.participantId}
                      className={`hover:bg-[#F7F8FC]/80 transition ${isChecked ? 'bg-blue-50/40' : ''}`}
                    >
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => toggleSelectOne(p.participantId)}
                          className="cursor-pointer text-slate-500"
                        >
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-[#3760F8]" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        <div>{p.name}</div>
                        <div className="text-[11px] font-poppins tabular-nums text-slate-400 font-normal">
                          {p.rollNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-poppins tabular-nums text-[11px] text-slate-700">{p.email}</td>
                      <td className="py-3 px-4">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-poppins tabular-nums font-bold text-[11px] border border-blue-200">
                          {p.batchCode}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {p.invitationStatus === 'delivered' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Sent
                          </span>
                        ) : p.invitationStatus === 'failed' ? (
                          <span
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 cursor-help"
                            title={p.errorMsg || 'Failed to dispatch email'}
                          >
                            <AlertTriangle className="w-3 h-3 text-rose-600" /> Failed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-3 h-3 text-amber-600" /> Pending
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {p.lastSentAt ? new Date(p.lastSentAt).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() =>
                            sendMutation.mutate({
                              contestId: activeContestId,
                              ids: [p.participantId],
                              templateId: selectedTemplateId || undefined,
                            })
                          }
                          disabled={sendMutation.isPending}
                          className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-[#3760F8] hover:text-white text-slate-700 text-[11px] font-bold transition cursor-pointer"
                        >
                          {p.invitationStatus === 'delivered' ? 'Resend' : 'Send'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pagination && (
        <Pagination
          page={page}
          totalPages={pagination.totalPages || 1}
          total={pagination.total || 0}
          limit={limit}
          pageSizeOptions={[10, 20, 50, 100]}
          onPageChange={(p) => setPage(p)}
          onLimitChange={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}

      {/* Email Template Preview Modal */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] max-w-2xl w-full border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#F7F8FC]">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#3760F8]" />
                <h3 className="font-bold text-sm text-slate-900">Email Invitation Preview</h3>
              </div>
              <button
                onClick={() => setShowPreviewModal(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {(() => {
                const activeTpl = emailTemplates.find((t: any) => t.templateId === selectedTemplateId);
                const previewEmail = previewCandidate?.email || 'student@domain.com';
                const previewName = previewCandidate?.name || 'Candidate Name';
                const previewTitle = contestMeta?.title || 'Online Assessment';
                const previewDur = `${contestMeta?.durationMinutes || 60} Minutes`;

                if (activeTpl) {
                  const previewMap: Record<string, string> = {
                    '{{candidateName}}': previewName,
                    '[Candidate Name]': previewName,
                    '{{companyName}}': activeTpl.companyName || 'Hackpro Partner',
                    '[Company Name]': activeTpl.companyName || 'Hackpro Partner',
                    '{{assessmentTitle}}': previewTitle,
                    '{{contestTitle}}': previewTitle,
                    '[Assessment Name]': previewTitle,
                    '{{assessmentDate}}': activeTpl.assessmentDate || 'As Scheduled',
                    '[Date]': activeTpl.assessmentDate || 'As Scheduled',
                    '{{startTime}}': activeTpl.startTime || 'As Scheduled',
                    '[Start Time]': activeTpl.startTime || 'As Scheduled',
                    '{{endTime}}': activeTpl.endTime || 'As Scheduled',
                    '[End Time]': activeTpl.endTime || 'As Scheduled',
                    '{{duration}}': activeTpl.durationText || previewDur,
                    '{{durationMinutes}}': String(contestMeta?.durationMinutes || 60),
                    '[Duration]': activeTpl.durationText || previewDur,
                    '{{portalUrl}}': contestMeta?.portalUrl || 'https://contest.hackpro.in/login',
                    '{{email}}': previewEmail,
                    '[Candidate Email]': previewEmail,
                    '{{password}}': 'HP@Sample9X',
                    '[Unique Password]': 'HP@Sample9X',
                    '{{supportedOs}}': activeTpl.supportedOs || 'Windows 10 / 11 (64-bit) or macOS 12+',
                    '[Supported OS]': activeTpl.supportedOs || 'Windows 10 / 11 (64-bit) or macOS 12+',
                    '{{sebGuideUrl}}': activeTpl.sebGuideUrl || 'https://contest.hackpro.in/seb-setup',
                    '[SEB Installation Guide URL]': activeTpl.sebGuideUrl || 'https://contest.hackpro.in/seb-setup',
                    '{{sebDownloadUrl}}': activeTpl.sebDownloadUrl || 'https://safeexambrowser.org/download_en.html',
                    '[SEB Download URL]': activeTpl.sebDownloadUrl || 'https://safeexambrowser.org/download_en.html',
                    '{{supportEmail}}': activeTpl.supportEmail || 'support@hackpro.in',
                    '[Support Email]': activeTpl.supportEmail || 'support@hackpro.in',
                    '{{supportPhone}}': activeTpl.supportPhone || '+91-XXXXXXXXXX',
                    '[Support Contact Number]': activeTpl.supportPhone || '+91-XXXXXXXXXX',
                    '{{supportUrl}}': activeTpl.supportUrl || 'https://contest.hackpro.in',
                    '[Technical Support URL]': activeTpl.supportUrl || 'https://contest.hackpro.in',
                    '{{companyWebsite}}': activeTpl.companyWebsite || 'https://hackpro.in',
                    '[Company Website]': activeTpl.companyWebsite || 'https://hackpro.in',
                  };
                  let renderedSubj = activeTpl.subject || 'Assessment Invitation';
                  let renderedBody = activeTpl.content || '';
                  for (const [k, v] of Object.entries(previewMap)) {
                    renderedSubj = renderedSubj.split(k).join(v);
                    renderedBody = renderedBody.split(k).join(v);
                  }
                  return (
                    <>
                      <div className="p-3 bg-[#F7F8FC] rounded-[8px] border border-slate-200 text-xs text-slate-600 space-y-1">
                        <div><strong>Template:</strong> {activeTpl.templateId}</div>
                        <div><strong>Recipient:</strong> {previewName} &lt;{previewEmail}&gt;</div>
                        <div><strong>Subject:</strong> {renderedSubj}</div>
                      </div>
                      <div className="border border-slate-200 rounded-[10px] p-6 bg-white shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
                        <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed">{renderedBody}</pre>
                      </div>
                    </>
                  );
                }

                return (
                  <>
                    <div className="p-3 bg-[#F7F8FC] rounded-[8px] border border-slate-200 text-xs text-slate-600 space-y-1">
                      <div>
                        <strong>Sender:</strong> HACKPRO Assessment &lt;saravanan@hackpro.in&gt;
                      </div>
                      <div>
                        <strong>Recipient:</strong> {previewName} &lt;{previewEmail}&gt;
                      </div>
                      <div>
                        <strong>Subject:</strong> [Invitation] Assessment Access: {previewTitle}
                      </div>
                    </div>

                    {/* Rendered Default Card Box */}
                    <div className="border border-slate-200 rounded-[10px] p-6 bg-white space-y-4 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                        <span className="font-extrabold text-[#3760F8] tracking-wider text-sm">
                          HACKPRO ASSESSMENT
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          Official Invitation
                        </span>
                      </div>

                      <div className="space-y-2">
                        <h4 className="font-bold text-base text-slate-900">Online Assessment Invitation</h4>
                        <p className="text-xs text-slate-600">
                          Hello {previewName}, you have been enrolled in{' '}
                          <strong>{previewTitle}</strong>.
                        </p>
                      </div>

                      <div className="p-4 rounded-[8px] bg-[#F7F8FC] border border-slate-200 text-xs space-y-2">
                        <div className="flex justify-between">
                          <span className="text-slate-500 font-medium">Contest Duration:</span>
                          <span className="font-bold text-slate-900">{previewDur}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500 font-medium">Registered Email:</span>
                          <span className="font-bold text-slate-900 font-poppins tabular-nums">{previewEmail}</span>
                        </div>
                      </div>

                      <div className="p-4 rounded-[8px] bg-indigo-50/70 border-2 border-dashed border-indigo-300 text-center space-y-1">
                        <span className="text-[10px] font-black tracking-widest text-indigo-700 uppercase block">
                          Assessment Access Key
                        </span>
                        <span className="text-sm sm:text-base font-bold text-slate-800 block">
                          Your Batch Code will be announced before the assessment begins.
                        </span>
                        <span className="text-[11px] text-indigo-600 block">
                          (You will enter Email + Unique Password + Batch Code to begin)
                        </span>
                      </div>

                      <div className="p-4 rounded-[8px] border border-slate-200 bg-white space-y-2.5">
                        <h5 className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-[#3760F8]" />
                          Participant Login Instructions:
                        </h5>
                        <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-4 leading-relaxed">
                          <li>
                            Open the examination portal:{' '}
                            <a
                              href="https://contest.hackpro.in/login"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#3760F8] underline font-medium hover:text-blue-700 break-all"
                            >
                              https://contest.hackpro.in/login
                            </a>
                          </li>
                          <li>Enter your registered email ID and unique portal password.</li>
                          <li>Enter the Batch Code announced by your coordinator.</li>
                        </ol>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="px-6 py-3 border-t border-slate-200 bg-[#F7F8FC] flex justify-end">
              <button
                onClick={() => setShowPreviewModal(false)}
                className="px-4 py-1.5 rounded-[8px] bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved Mail Templates Drawer / Panel */}
      {showTemplatesDrawer && (
        <div className="bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#3760F8]" />
                <span>Saved Email Templates</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Reusable drafts selectable during student assignment or manual invitation dispatch. Batch codes are never exposed in emails.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTemplatesDrawer(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {emailTemplates.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-[8px]">
              No custom email templates created yet. Click <strong>Create Email Template</strong> to add one.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {emailTemplates.map((tpl: any) => (
                <div key={tpl.id} className="p-4 rounded-[8px] border border-slate-200 bg-[#F7F8FC]/70 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-poppins tabular-nums text-[11px] font-extrabold px-2 py-0.5 rounded bg-[#EEF2FF] text-[#3760F8]">
                      {tpl.templateId}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTemplateId(tpl.id);
                          setTemplateForm({
                            templateId: tpl.templateId || '',
                            subject: tpl.subject || OFFICIAL_INVITE_SUBJECT,
                            content: tpl.content || OFFICIAL_INVITE_CONTENT,
                            companyName: tpl.companyName || '',
                            assessmentDate: tpl.assessmentDate || '',
                            startTime: tpl.startTime || '',
                            endTime: tpl.endTime || '',
                            durationText: tpl.durationText || '',
                            supportedOs: tpl.supportedOs || 'Windows 10 / 11 (64-bit) or macOS 12+',
                            sebGuideUrl: tpl.sebGuideUrl || 'https://contest.hackpro.in/seb-setup',
                            sebDownloadUrl: tpl.sebDownloadUrl || 'https://safeexambrowser.org/download_en.html',
                            supportEmail: tpl.supportEmail || 'support@hackpro.in',
                            supportPhone: tpl.supportPhone || '',
                            supportUrl: tpl.supportUrl || 'https://contest.hackpro.in',
                            companyWebsite: tpl.companyWebsite || 'https://hackpro.in',
                          });
                          setTemplateModalOpen(true);
                        }}
                        className="p-1 rounded text-slate-500 hover:text-[#3760F8] cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTemplateMutation.mutate(tpl.id)}
                        className="p-1 rounded text-slate-500 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs font-bold text-slate-900 truncate">{tpl.subject}</p>
                  <p className="text-[11px] text-slate-500 line-clamp-2 whitespace-pre-line">{tpl.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Email Template Modal */}
      {templateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] border border-slate-200 max-w-4xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 border-b border-slate-200 bg-[#F7F8FC] flex items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {editingTemplateId ? `Edit Email Template (${templateForm.templateId})` : 'Create Email Invitation Template'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Fill in company, schedule, SEB setup, and support fields below—placeholders in your email body auto-populate per candidate.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setTemplateForm((p) => ({
                      ...p,
                      subject: OFFICIAL_INVITE_SUBJECT,
                      content: OFFICIAL_INVITE_CONTENT,
                    }))
                  }
                  className="px-3 py-1.5 rounded-[8px] bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#3760F8] text-[11px] font-bold cursor-pointer"
                >
                  Load Official SEB Template
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 overflow-y-auto space-y-5">
              {/* Row 1: Template ID & Subject */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Template ID *</label>
                  <input
                    type="text"
                    placeholder="e.g. TCS_DRIVE_2026"
                    value={templateForm.templateId}
                    onChange={(e) => setTemplateForm((p) => ({ ...p, templateId: e.target.value.toUpperCase() }))}
                    className="w-full px-3.5 py-2 rounded-[8px] text-xs border border-slate-200 bg-white font-poppins tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mail Subject *</label>
                  <input
                    type="text"
                    placeholder="Assessment Invitation | {{companyName}} – {{assessmentTitle}}"
                    value={templateForm.subject}
                    onChange={(e) => setTemplateForm((p) => ({ ...p, subject: e.target.value }))}
                    className="w-full px-3.5 py-2 rounded-[8px] text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                  />
                </div>
              </div>

              {/* Row 2: Company, Date, Schedule & Duration */}
              <div className="p-4 rounded-[10px] bg-[#F7F8FC] border border-slate-200/80 space-y-3">
                <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
                  Assessment &amp; Company Fields
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Company Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Acme Corp"
                      value={templateForm.companyName}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, companyName: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Assessment Date</label>
                    <input
                      type="text"
                      placeholder="Auto from contest or e.g. 28 Dec 2026"
                      value={templateForm.assessmentDate}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, assessmentDate: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Duration Label</label>
                    <input
                      type="text"
                      placeholder="e.g. 90 Minutes"
                      value={templateForm.durationText}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, durationText: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start Time (IST)</label>
                    <input
                      type="text"
                      placeholder="Auto from contest or e.g. 10:00 AM"
                      value={templateForm.startTime}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, startTime: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">End Time (IST)</label>
                    <input
                      type="text"
                      placeholder="Auto from contest or e.g. 11:30 AM"
                      value={templateForm.endTime}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, endTime: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supported OS</label>
                    <input
                      type="text"
                      placeholder="Windows 10 / 11 (64-bit) or macOS 12+"
                      value={templateForm.supportedOs}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, supportedOs: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                </div>
              </div>

              {/* Row 3: SEB & Technical Support Links */}
              <div className="p-4 rounded-[10px] bg-[#F7F8FC] border border-slate-200/80 space-y-3">
                <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
                  SEB Setup &amp; Support Details
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">SEB Download URL</label>
                    <input
                      type="text"
                      value={templateForm.sebDownloadUrl}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, sebDownloadUrl: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">SEB Guide URL</label>
                    <input
                      type="text"
                      value={templateForm.sebGuideUrl}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, sebGuideUrl: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Company Website</label>
                    <input
                      type="text"
                      value={templateForm.companyWebsite}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, companyWebsite: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Support Email</label>
                    <input
                      type="text"
                      value={templateForm.supportEmail}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, supportEmail: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Support Contact Number</label>
                    <input
                      type="text"
                      placeholder="e.g. +91-9876543210"
                      value={templateForm.supportPhone}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, supportPhone: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Support Portal URL</label>
                    <input
                      type="text"
                      value={templateForm.supportUrl}
                      onChange={(e) => setTemplateForm((p) => ({ ...p, supportUrl: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                    />
                  </div>
                </div>
              </div>

              {/* Row 4: Clickable Placeholder Chips + Body */}
              <div className="space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="block text-xs font-semibold text-slate-700">Mail Content *</label>
                  <span className="text-[11px] text-slate-400">
                    Click any variable tag below to insert it at the cursor:
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TEMPLATE_PLACEHOLDERS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => {
                        const ta = templateContentRef.current;
                        if (!ta) {
                          setTemplateForm((p) => ({ ...p, content: `${p.content}${token}` }));
                          return;
                        }
                        const start = ta.selectionStart ?? templateForm.content.length;
                        const end = ta.selectionEnd ?? templateForm.content.length;
                        const nextVal =
                          templateForm.content.slice(0, start) + token + templateForm.content.slice(end);
                        setTemplateForm((p) => ({ ...p, content: nextVal }));
                        requestAnimationFrame(() => {
                          ta.focus();
                          ta.setSelectionRange(start + token.length, start + token.length);
                        });
                      }}
                      className="px-2 py-0.5 rounded-md bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#3760F8] border border-[#C7D2FE] font-poppins tabular-nums text-[10px] font-semibold cursor-pointer"
                    >
                      {token}
                    </button>
                  ))}
                </div>
                <textarea
                  ref={templateContentRef}
                  rows={12}
                  value={templateForm.content}
                  onChange={(e) => setTemplateForm((p) => ({ ...p, content: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-[8px] text-xs border border-slate-200 bg-white font-sans leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
                />
                <p className="text-[11px] text-slate-500">
                  Note: Both <code className="font-poppins tabular-nums">{'{{variable}}'}</code> and <code className="font-poppins tabular-nums">[Variable]</code> tags are replaced automatically on send. Unique Portal Passwords are generated per student, and Batch Codes are never emailed.
                </p>
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-[#F7F8FC] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="px-4 py-1.5 rounded-[8px] border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  saveTemplateMutation.isPending ||
                  !templateForm.templateId.trim() ||
                  !templateForm.subject.trim() ||
                  !templateForm.content.trim()
                }
                onClick={() => saveTemplateMutation.mutate()}
                className="px-4 py-1.5 rounded-[8px] bg-[#3760F8] text-white text-xs font-bold hover:bg-[#254EDB] disabled:opacity-50 cursor-pointer"
              >
                {saveTemplateMutation.isPending ? 'Saving...' : 'Save Template'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function InvitationsPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={8} cols={6} />}>
      <InvitationsContent />
    </Suspense>
  );
}
