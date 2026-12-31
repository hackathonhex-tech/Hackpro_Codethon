'use client';
import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { assignmentsApi, participantsApi, emailTemplatesApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Spinner } from '@/components/ui/Spinner';
import { Badge } from '@/components/ui/Badge';
import { PillTabs } from '@/components/ui/PillTabs';
import { Modal } from '@/components/ui/Modal';
import { TablePagination } from '@/components/ui/TablePagination';
import {
  Users,
  CheckCircle2,
  User,
  AlertCircle,
  AlertTriangle,
  Plus,
  Trash2,
  UploadCloud,
  Mail,
  FileText,
  Send,
} from 'lucide-react';

interface Participant {
  _id?: string;
  id?: string;
  rollNumber: string;
  name: string;
  email: string;
  department?: string;
}

interface RawAssignment {
  id?: string;
  _id?: string;
  contestId: string;
  participantId?: string | null;
  teamId?: string | null;
  participant?: Participant | null;
}

export function ContestAssignmentsTab({
  contestId,
  isAssessmentDrive = false,
}: {
  contestId: string;
  isAssessmentDrive?: boolean;
}) {
  const qc = useQueryClient();

  // Mode: 'individual' or 'email_draft' (Assessment Drives)
  const [mode, setMode] = useState<'individual' | 'email_draft'>('individual');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [unassignedPage, setUnassignedPage] = useState(1);
  const [unassignedPageSize, setUnassignedPageSize] = useState(20);
  const [assignedPage, setAssignedPage] = useState(1);
  const [assignedPageSize, setAssignedPageSize] = useState(20);
  const [selectedCandidates, setSelectedCandidates] = useState<string[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [assignPopupTargets, setAssignPopupTargets] = useState<string[] | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTab, setImportTab] = useState<'csv' | 'single'>('csv');
  const [csvText, setCsvText] = useState('');
  const [singleForm, setSingleForm] = useState({ name: '', email: '', rollNumber: '', department: '' });
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<{
    message: string;
    ids: string[];
    emails: string[];
    rolls: string[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [assignProgress, setAssignProgress] = useState<{
    done: number;
    total: number;
    assigned: number;
    skipped: number;
  } | null>(null);

  const { data: assignmentsData, isLoading: aLoading } = useQuery({
    queryKey: ['assignments', contestId],
    queryFn: () => assignmentsApi.getByContest(contestId),
  });

  const rawAssignments: RawAssignment[] = useMemo(() => {
    if (!assignmentsData) return [];
    if (Array.isArray(assignmentsData)) return assignmentsData;
    if (Array.isArray((assignmentsData as any).assignments)) return (assignmentsData as any).assignments;
    return [];
  }, [assignmentsData]);

  const assignedParticipantIds = useMemo(() => {
    const set = new Set<string>();
    rawAssignments.forEach((a) => {
      if (a.participantId) set.add(String(a.participantId));
      if (a.participant?._id) set.add(String(a.participant._id));
      if (a.participant?.id) set.add(String(a.participant.id));
    });
    return set;
  }, [rawAssignments]);

  const { data: participantsData, isLoading: pLoading } = useQuery({
    queryKey: ['participants-contest', contestId],
    queryFn: () => participantsApi.list({ contestId, limit: 5000 }),
  });
  const participants: Participant[] = (participantsData as { data?: Participant[] })?.data || [];

  const { data: templatesRaw } = useQuery({
    queryKey: ['email-templates'],
    queryFn: emailTemplatesApi.list,
    enabled: isAssessmentDrive,
  });
  const emailTemplates: any[] = Array.isArray(templatesRaw) ? templatesRaw : [];

  const returnToPath = isAssessmentDrive
    ? `/assessment-drives/${contestId}?tab=assignments`
    : `/contests/${contestId}?tab=assignments`;
  const addImportHref = `/participants?contestId=${encodeURIComponent(contestId)}&returnTo=${encodeURIComponent(returnToPath)}`;

  const assignMutation = useMutation({
    mutationFn: async (payload: {
      participantIds: string[];
      teamIds: string[];
      sendInvitation?: boolean;
      templateId?: string;
    }) => {
      setErrorMsg(null);
      setStatusBanner(null);

      const ids = payload.participantIds || [];
      const CHUNK_SIZE = 50;

      // Single small request (or team assignment)
      if (ids.length <= CHUNK_SIZE) {
        if (ids.length > 1) {
          setAssignProgress({ done: 0, total: ids.length, assigned: 0, skipped: 0 });
        }
        try {
          const res = await assignmentsApi.assign(contestId, ids, payload.teamIds, {
            sendInvitation: payload.sendInvitation,
            templateId: payload.templateId,
            includeMeta: true,
          });
          if (ids.length > 1) {
            const skippedDups = Array.isArray(res?.duplicateParticipants) ? res.duplicateParticipants : [];
            setAssignProgress({
              done: ids.length,
              total: ids.length,
              assigned: Math.max(0, ids.length - skippedDups.length),
              skipped: skippedDups.length,
            });
          }
          return res;
        } finally {
          setAssignProgress(null);
        }
      }

      // Chunked bulk assignment with live progress bar (prevents 90s timeout on large cohorts)
      let totalAssigned = 0;
      let totalSent = 0;
      let totalFailed = 0;
      let hasInvitationResult = false;
      const allDuplicateParticipants: any[] = [];

      setAssignProgress({ done: 0, total: ids.length, assigned: 0, skipped: 0 });
      try {
        for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
          const chunk = ids.slice(i, i + CHUNK_SIZE);
          const res: any = await assignmentsApi.assign(
            contestId,
            chunk,
            i === 0 ? payload.teamIds : [],
            {
              sendInvitation: payload.sendInvitation,
              templateId: payload.templateId,
              includeMeta: true,
            }
          );

          const skippedDups = Array.isArray(res?.duplicateParticipants) ? res.duplicateParticipants : [];
          allDuplicateParticipants.push(...skippedDups);
          totalAssigned += Math.max(0, chunk.length - skippedDups.length);

          if (res?.invitationResult) {
            hasInvitationResult = true;
            totalSent += res.invitationResult.successful ?? 0;
            totalFailed += res.invitationResult.failed ?? 0;
          }

          setAssignProgress({
            done: Math.min(i + chunk.length, ids.length),
            total: ids.length,
            assigned: totalAssigned,
            skipped: allDuplicateParticipants.length,
          });
        }

        return {
          totalAssigned,
          duplicateParticipants: allDuplicateParticipants,
          invitationResult: hasInvitationResult
            ? { successful: totalSent, failed: totalFailed }
            : null,
        };
      } finally {
        setAssignProgress(null);
        qc.invalidateQueries({ queryKey: ['assignments', contestId] });
        qc.invalidateQueries({ queryKey: ['attendance', contestId] });
        qc.invalidateQueries({ queryKey: ['contest-invitations', contestId] });
      }
    },
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['assignments', contestId] });
      qc.invalidateQueries({ queryKey: ['attendance', contestId] });
      qc.invalidateQueries({ queryKey: ['contest-invitations', contestId] });
      setSelectedCandidates([]);
      setAssignPopupTargets(null);

      const skippedDups = Array.isArray(res?.duplicateParticipants) ? res.duplicateParticipants : [];
      if (skippedDups.length > 0) {
        setDuplicateWarning({
          message: `${skippedDups.length} duplicate candidate(s) were skipped because their email or Unique ID is already assigned (${skippedDups.slice(0, 10).map((d: any) => d.email || d.rollNumber || d.name).join(', ')}${skippedDups.length > 10 ? ', ...' : ''}).`,
          ids: skippedDups.map((d: any) => String(d.id || d.participantId || '')).filter(Boolean),
          emails: skippedDups.map((d: any) => String(d.email || '').toLowerCase()).filter(Boolean),
          rolls: skippedDups.map((d: any) => String(d.rollNumber || '').toUpperCase()).filter(Boolean),
        });
      }

      if (res?.invitationResult) {
        const sent = res.invitationResult.successful ?? 0;
        const failed = res.invitationResult.failed ?? 0;
        setStatusBanner(
          `Assigned candidate(s) and dispatched ${sent} invitation email(s)${
            failed > 0 ? ` (${failed} failed — check Invitations tab)` : ' with unique portal passwords (Batch Code withheld).'
          }`
        );
      } else if (typeof res?.totalAssigned === 'number' && res.totalAssigned > 0) {
        setStatusBanner(`Successfully assigned ${res.totalAssigned} candidate(s) to this contest.`);
      }
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to assign candidates'));
    },
  });

  const unassignMutation = useMutation({
    mutationFn: (payload: { participantId?: string; teamId?: string }) => {
      setErrorMsg(null);
      return assignmentsApi.unassign(contestId, payload.participantId, payload.teamId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assignments', contestId] });
      qc.invalidateQueries({ queryKey: ['attendance', contestId] });
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to remove from contest'));
    },
  });

  const getPId = (p: Participant) => String(p._id || p.id || '');

  // Unassigned Individuals
  const unassignedCandidates = useMemo(() => {
    return participants.filter((p) => {
      const pid = getPId(p);
      if (assignedParticipantIds.has(pid)) return false;
      if (!candidateSearch.trim()) return true;
      const q = candidateSearch.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.rollNumber.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        (p.department && p.department.toLowerCase().includes(q))
      );
    });
  }, [participants, assignedParticipantIds, candidateSearch]);

  // Assigned Individuals
  const assignedCandidates = useMemo(() => {
    return participants.filter((p) => {
      const pid = getPId(p);
      if (!assignedParticipantIds.has(pid)) return false;
      if (!candidateSearch.trim()) return true;
      const q = candidateSearch.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.rollNumber.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        (p.department && p.department.toLowerCase().includes(q))
      );
    });
  }, [participants, assignedParticipantIds, candidateSearch]);

  const unassignedTotalPages = Math.max(1, Math.ceil(unassignedCandidates.length / unassignedPageSize));
  const safeUnassignedPage = Math.min(Math.max(1, unassignedPage), unassignedTotalPages);
  const pagedUnassignedCandidates = useMemo(() => {
    const start = (safeUnassignedPage - 1) * unassignedPageSize;
    return unassignedCandidates.slice(start, start + unassignedPageSize);
  }, [unassignedCandidates, safeUnassignedPage, unassignedPageSize]);

  const assignedTotalPages = Math.max(1, Math.ceil(assignedCandidates.length / assignedPageSize));
  const safeAssignedPage = Math.min(Math.max(1, assignedPage), assignedTotalPages);
  const pagedAssignedCandidates = useMemo(() => {
    const start = (safeAssignedPage - 1) * assignedPageSize;
    return assignedCandidates.slice(start, start + assignedPageSize);
  }, [assignedCandidates, safeAssignedPage, assignedPageSize]);

  const duplicateAnalysis = useMemo(() => {
    const enrolledEmails = new Set(
      participants
        .filter((p) => assignedParticipantIds.has(getPId(p)))
        .map((p) => String(p.email || '').toLowerCase().trim())
        .filter(Boolean)
    );
    const enrolledRolls = new Set(
      participants
        .filter((p) => assignedParticipantIds.has(getPId(p)))
        .map((p) => String(p.rollNumber || '').toUpperCase().trim())
        .filter(Boolean)
    );

    const unassignedEmailCounts = new Map<string, number>();
    const unassignedRollCounts = new Map<string, number>();
    for (const p of unassignedCandidates) {
      const e = String(p.email || '').toLowerCase().trim();
      const r = String(p.rollNumber || '').toUpperCase().trim();
      if (e) unassignedEmailCounts.set(e, (unassignedEmailCounts.get(e) || 0) + 1);
      if (r) unassignedRollCounts.set(r, (unassignedRollCounts.get(r) || 0) + 1);
    }

    const reasonById = new Map<string, string>();
    for (const p of unassignedCandidates) {
      const pid = getPId(p);
      const e = String(p.email || '').toLowerCase().trim();
      const r = String(p.rollNumber || '').toUpperCase().trim();

      if (enrolledEmails.has(e)) {
        reasonById.set(pid, 'Duplicate email — already enrolled');
      } else if (enrolledRolls.has(r)) {
        reasonById.set(pid, 'Duplicate Unique ID — already enrolled');
      } else if (e && (unassignedEmailCounts.get(e) || 0) > 1) {
        reasonById.set(pid, 'Duplicate email in available list');
      } else if (r && (unassignedRollCounts.get(r) || 0) > 1) {
        reasonById.set(pid, 'Duplicate Unique ID in available list');
      } else if (
        duplicateWarning &&
        (duplicateWarning.ids.includes(pid) ||
          (e && duplicateWarning.emails.includes(e)) ||
          (r && duplicateWarning.rolls.includes(r)))
      ) {
        reasonById.set(pid, 'Already assigned');
      }
    }

    return { enrolledEmails, enrolledRolls, reasonById };
  }, [participants, assignedParticipantIds, unassignedCandidates, duplicateWarning]);

  const toggleSelectCandidate = (id: string) => {
    setSelectedCandidates((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllUnassigned = () => {
    if (selectedCandidates.length === unassignedCandidates.length) {
      setSelectedCandidates([]);
    } else {
      setSelectedCandidates(unassignedCandidates.map(getPId));
    }
  };

  const triggerCandidateAssign = (ids: string[]) => {
    if (ids.length === 0) return;

    const validIds: string[] = [];
    const seenBatchEmails = new Set<string>();
    const seenBatchRolls = new Set<string>();
    const blocked: { id: string; label: string; email: string; roll: string }[] = [];

    for (const id of ids) {
      const p = participants.find((item) => getPId(item) === id);
      if (!p) continue;
      const e = String(p.email || '').toLowerCase().trim();
      const r = String(p.rollNumber || '').toUpperCase().trim();

      const conflictsWithEnrolled =
        duplicateAnalysis.enrolledEmails.has(e) || duplicateAnalysis.enrolledRolls.has(r);
      const conflictsWithinSelection =
        (e && seenBatchEmails.has(e)) || (r && seenBatchRolls.has(r));

      if (conflictsWithEnrolled || conflictsWithinSelection) {
        blocked.push({ id, label: `${p.name} (${p.email || p.rollNumber})`, email: e, roll: r });
        continue;
      }

      if (e) seenBatchEmails.add(e);
      if (r) seenBatchRolls.add(r);
      validIds.push(id);
    }

    if (blocked.length > 0) {
      setDuplicateWarning({
        message: `Duplicate candidate warning: ${blocked.map((b) => b.label).join(', ')} cannot be assigned twice (matching email or Unique ID).`,
        ids: blocked.map((b) => b.id),
        emails: blocked.map((b) => b.email).filter(Boolean),
        rolls: blocked.map((b) => b.roll).filter(Boolean),
      });
    } else {
      setDuplicateWarning(null);
    }

    if (validIds.length === 0) return;

    if (isAssessmentDrive) {
      setAssignPopupTargets(validIds);
    } else {
      assignMutation.mutate({ participantIds: validIds, teamIds: [] });
    }
  };

  const isLoading = aLoading || pLoading;

  return (
    <div className="space-y-6">
      {/* Top Controls Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Users className="w-5 h-5 text-[#3760F8]" />
            <span>{isAssessmentDrive ? 'Assessment Participant Assignment' : 'Contest Participant Assignment'}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isAssessmentDrive
              ? 'Assign individual candidates and choose an Email Draft template to dispatch unique portal passwords automatically.'
              : 'Manage individual candidate enrollments and assignment access for this contest.'}
          </p>
        </div>

        {/* Modern Pill Mode Selector */}
        {isAssessmentDrive && (
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-bold text-slate-500 whitespace-nowrap">Allocation Target:</span>
            <PillTabs<'individual' | 'email_draft'>
              items={[
                { id: 'individual', label: 'Individual Participants', icon: <User className="w-3.5 h-3.5" /> },
                { id: 'email_draft', label: 'Email Draft', icon: <Mail className="w-3.5 h-3.5" /> },
              ]}
              activeId={mode}
              onChange={(m) => {
                setMode(m);
                setSelectedCandidates([]);
              }}
            />
          </div>
        )}
      </div>

      {duplicateWarning && (
        <div className="p-3.5 bg-orange-50 border border-orange-300 text-orange-900 rounded-[8px] text-xs font-semibold flex items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
            <span>{duplicateWarning.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setDuplicateWarning(null)}
            className="text-orange-700 underline text-[11px] shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {statusBanner && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-[8px] text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusBanner}</span>
          </div>
          <button type="button" onClick={() => setStatusBanner(null)} className="text-emerald-700 underline text-[11px] cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-[8px] text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      ) : mode === 'email_draft' && isAssessmentDrive ? (
        /* ================== EMAIL DRAFT TEMPLATES VIEW ================== */
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-6 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#3760F8]" />
                <span>Saved Email Invitation Templates</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Select a default template code here or pick one in the popup whenever assigning candidates. Candidates receive a unique password automatically (Batch Code is excluded).
              </p>
            </div>
            <Link href={`/invitations?contestId=${contestId}`}>
              <Button size="sm" variant="outline" leftIcon={<Mail className="w-3.5 h-3.5" />}>
                Create / Manage Templates &rarr;
              </Button>
            </Link>
          </div>

          {emailTemplates.length === 0 ? (
            <div className="text-center py-12 space-y-3 border border-dashed border-slate-200 rounded-[8px] bg-[#F7F8FC]/50">
              <p className="text-xs text-slate-500">
                No custom email templates created yet. The system default invitation template will be used, or you can create custom templates in Invitations.
              </p>
              <Link href={`/invitations?contestId=${contestId}`}>
                <Button size="sm" leftIcon={<Plus className="w-3.5 h-3.5" />}>
                  Create Email Template in Invitations
                </Button>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {emailTemplates.map((tpl: any) => {
                const isDefault = selectedTemplateId === tpl.templateId;
                return (
                  <div
                    key={tpl.id}
                    onClick={() => setSelectedTemplateId(isDefault ? '' : tpl.templateId)}
                    className={`p-4 rounded-[8px] border cursor-pointer transition-all space-y-2 ${
                      isDefault
                        ? 'border-[#3760F8] bg-[#EEF2FF]/70 ring-2 ring-[#3760F8]/15'
                        : 'border-slate-200 bg-[#F7F8FC]/60 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-poppins tabular-nums text-[11px] font-extrabold px-2 py-0.5 rounded bg-white border border-indigo-200 text-[#3760F8]">
                        {tpl.templateId}
                      </span>
                      {isDefault && <Badge color="green">Selected Default</Badge>}
                    </div>
                    <p className="text-xs font-bold text-slate-900 truncate">{tpl.subject}</p>
                    <p className="text-[11px] text-slate-500 line-clamp-3 whitespace-pre-line">{tpl.content}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ================== INDIVIDUAL PARTICIPANTS VIEW ================== */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: Available / Unassigned */}
          <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col h-[600px]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <User className="w-4 h-4 text-[#3760F8]" />
                  <span>Available Individual Candidates</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {unassignedCandidates.length} contest candidates ready to assign
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-7 px-2.5"
                  leftIcon={<UploadCloud className="w-3 h-3" />}
                  onClick={() => {
                    setImportError(null);
                    setImportModalOpen(true);
                  }}
                >
                  Add / Import
                </Button>
                {unassignedCandidates.length > 0 && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs h-7 px-2"
                      disabled={assignMutation.isPending}
                      onClick={selectAllUnassigned}
                    >
                      {selectedCandidates.length === unassignedCandidates.length ? 'Deselect All' : 'Select All'}
                    </Button>
                    {assignProgress && assignProgress.total > 0 ? (
                      <div className="relative h-8 min-w-[168px] rounded-[8px] bg-[#EEF2FF] border border-[#C7D4FC] overflow-hidden flex items-center justify-center px-3 shadow-xs">
                        <div
                          className="absolute inset-y-0 left-0 bg-[#3760F8] transition-all duration-300 ease-out"
                          style={{
                            width: `${Math.max(4, Math.round((assignProgress.done / assignProgress.total) * 100))}%`,
                          }}
                        />
                        <span className="relative z-10 text-[11px] font-semibold font-poppins tabular-nums whitespace-nowrap text-[#1A1B24] drop-shadow-[0_0_2px_rgba(255,255,255,0.85)]">
                          Assigning {assignProgress.done} / {assignProgress.total} (
                          {Math.round((assignProgress.done / assignProgress.total) * 100)}%)
                        </span>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        className="text-xs h-7 px-3 bg-[#3760F8] hover:bg-[#254EDB]"
                        disabled={unassignedCandidates.length === 0 || assignMutation.isPending}
                        loading={assignMutation.isPending}
                        onClick={() => {
                          const targets = selectedCandidates.length > 0 ? selectedCandidates : unassignedCandidates.map(getPId);
                          triggerCandidateAssign(targets);
                        }}
                      >
                        {selectedCandidates.length > 0
                          ? `Assign Selected (${selectedCandidates.length})`
                          : `Assign All (${unassignedCandidates.length})`}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="mb-3">
              <Input
                placeholder="Search candidates by name, Unique ID, or email..."
                value={candidateSearch}
                onChange={(e) => {
                  setCandidateSearch(e.target.value);
                  setUnassignedPage(1);
                  setAssignedPage(1);
                }}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {unassignedCandidates.length === 0 ? (
                <div className="text-center py-14 px-4 space-y-3">
                  <p className="text-xs text-slate-400">
                    {candidateSearch
                      ? 'No matching candidates found.'
                      : participants.length === 0
                      ? 'No participants have been added or imported for this contest yet.'
                      : 'All contest candidates are already enrolled.'}
                  </p>
                  {!candidateSearch && participants.length === 0 && (
                    <Link href={addImportHref}>
                      <Button size="sm" variant="outline" leftIcon={<UploadCloud className="w-3.5 h-3.5 text-[#3760F8]" />}>
                        Import Participants for This Contest
                      </Button>
                    </Link>
                  )}
                </div>
              ) : (
                pagedUnassignedCandidates.map((p) => {
                  const pid = getPId(p);
                  const isSelected = selectedCandidates.includes(pid);
                  const dupReason = duplicateAnalysis.reasonById.get(pid);
                  return (
                    <div
                      key={pid}
                      className={`flex items-center justify-between p-3 rounded-[8px] border transition-colors ${
                        dupReason
                          ? 'border-orange-400 bg-orange-50/90 ring-1 ring-orange-200'
                          : isSelected
                          ? 'border-[#3760F8] bg-[#EEF2FF]'
                          : 'border-slate-100 hover:border-slate-200 bg-[#F7F8FC]/50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectCandidate(pid)}
                          className="w-4 h-4 rounded text-[#3760F8] focus:ring-[#3760F8] cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-bold text-xs ${dupReason ? 'text-orange-950' : 'text-slate-900'}`}>
                              {p.name}
                            </span>
                            <span
                              className={`text-[10px] font-poppins tabular-nums px-1.5 py-0.5 rounded border font-semibold ${
                                dupReason
                                  ? 'bg-orange-100 border-orange-300 text-orange-800'
                                  : 'bg-white border-slate-200 text-slate-600'
                              }`}
                            >
                              {p.rollNumber}
                            </span>
                            {dupReason && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 border border-orange-300">
                                {dupReason}
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] truncate ${dupReason ? 'text-orange-700' : 'text-slate-400'}`}>
                            {p.email}
                          </div>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        variant="outline"
                        className={`text-xs h-7 px-2.5 shrink-0 ${
                          dupReason ? 'border-orange-300 text-orange-800 bg-orange-100/70 hover:bg-orange-100' : ''
                        }`}
                        disabled={assignMutation.isPending}
                        onClick={() => triggerCandidateAssign([pid])}
                      >
                        {dupReason ? 'Duplicate' : 'Assign →'}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
            <TablePagination
              compact
              page={safeUnassignedPage}
              pageSize={unassignedPageSize}
              totalItems={unassignedCandidates.length}
              onPageChange={setUnassignedPage}
              onPageSizeChange={(size) => {
                setUnassignedPageSize(size);
                setUnassignedPage(1);
              }}
            />
          </div>

          {/* Right: Enrolled Individuals */}
          <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col h-[600px]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Enrolled Candidates ({assignedCandidates.length})</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Currently permitted to participate in this contest
                </p>
              </div>
            </div>

            <div className="mb-3">
              <Input
                placeholder="Search enrolled candidates..."
                value={candidateSearch}
                onChange={(e) => {
                  setCandidateSearch(e.target.value);
                  setUnassignedPage(1);
                  setAssignedPage(1);
                }}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {assignedCandidates.length === 0 ? (
                <div className="text-center py-16 text-xs text-slate-400">
                  No individual candidates assigned to this contest yet.
                </div>
              ) : (
                pagedAssignedCandidates.map((p) => {
                  const pid = getPId(p);
                  return (
                    <div
                      key={pid}
                      className="flex items-center justify-between p-3 rounded-[8px] border border-slate-100 bg-white hover:border-slate-200 transition-colors"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-slate-900">{p.name}</span>
                          <span className="text-[10px] font-poppins tabular-nums bg-slate-100 px-1.5 py-0.5 rounded text-slate-600 font-semibold">
                            {p.rollNumber}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">{p.email}</div>
                      </div>

                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-xs h-7 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                        disabled={unassignMutation.isPending}
                        onClick={() => unassignMutation.mutate({ participantId: pid })}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                        Remove
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
            <TablePagination
              compact
              page={safeAssignedPage}
              pageSize={assignedPageSize}
              totalItems={assignedCandidates.length}
              onPageChange={setAssignedPage}
              onPageSizeChange={(size) => {
                setAssignedPageSize(size);
                setAssignedPage(1);
              }}
            />
          </div>
        </div>
      )}

      {/* Email Template Selection Popup on Student Assignment (Assessment Drive) */}
      <Modal
        open={Boolean(assignPopupTargets && assignPopupTargets.length > 0)}
        onClose={() => setAssignPopupTargets(null)}
        title={`Assign ${assignPopupTargets?.length || 0} Candidate(s) & Send Email Invitation`}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Select an Email Invitation Template to dispatch right after assigning{' '}
            <strong>{assignPopupTargets?.length || 0} candidate(s)</strong>. Each candidate will receive their registered email and a unique portal password automatically (Batch Code is not included in the email).
          </p>

          <Select
            label="Select Email Template ID"
            selectSize="sm"
            value={selectedTemplateId}
            onChange={(e) => setSelectedTemplateId(e.target.value)}
          >
            <option value="">Default HACKPRO Assessment Invitation</option>
            {emailTemplates.map((tpl: any) => (
              <option key={tpl.id} value={tpl.templateId}>
                {tpl.templateId} — {tpl.subject}
              </option>
            ))}
          </Select>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <Button
              variant="outline"
              size="sm"
              disabled={assignMutation.isPending}
              onClick={() =>
                assignPopupTargets &&
                assignMutation.mutate({
                  participantIds: assignPopupTargets,
                  teamIds: [],
                  sendInvitation: false,
                })
              }
            >
              Assign Without Email
            </Button>
            <Button
              size="sm"
              loading={assignMutation.isPending}
              leftIcon={<Send className="w-3.5 h-3.5" />}
              onClick={() =>
                assignPopupTargets &&
                assignMutation.mutate({
                  participantIds: assignPopupTargets,
                  teamIds: [],
                  sendInvitation: true,
                  templateId: selectedTemplateId || undefined,
                })
              }
            >
              Assign &amp; Send Email
            </Button>
          </div>
        </div>
      </Modal>

      {/* Inline Add Candidate / Bulk CSV Import Modal (Zero redirect away from assessment) */}
      <Modal
        open={importModalOpen}
        onClose={() => !importBusy && setImportModalOpen(false)}
        title="Add or Import Candidates"
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
            <button
              type="button"
              onClick={() => setImportTab('csv')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                importTab === 'csv' ? 'bg-[#3760F8] text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Bulk CSV Import
            </button>
            <button
              type="button"
              onClick={() => setImportTab('single')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                importTab === 'single' ? 'bg-[#3760F8] text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Single Candidate
            </button>
          </div>

          {importError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
              {importError}
            </div>
          )}

          {importTab === 'csv' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Columns: <strong>name, email, rollNumber, department</strong>
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Choose CSV File</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => setCsvText(String(reader.result || ''));
                      reader.readAsText(file);
                    }}
                  />
                </label>
              </div>
              <textarea
                rows={7}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={'name,email,rollNumber,department\nArun Kumar,arun@example.com,EMP101,CSE'}
                className="w-full p-3 text-xs font-mono rounded-lg border border-slate-300 focus:border-[#3760F8] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" disabled={importBusy} onClick={() => setImportModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  loading={importBusy}
                  disabled={!csvText.trim()}
                  onClick={async () => {
                    setImportBusy(true);
                    setImportError(null);
                    try {
                      await participantsApi.importCsv(csvText, contestId);
                      setCsvText('');
                      setImportModalOpen(false);
                      setStatusBanner('Candidates imported directly into this assessment.');
                      qc.invalidateQueries({ queryKey: ['participants'] });
                      qc.invalidateQueries({ queryKey: ['participants-contest', contestId] });
                      qc.invalidateQueries({ queryKey: ['assignments', contestId] });
                    } catch (err: any) {
                      setImportError(getErrorMessage(err, 'CSV import failed.'));
                    } finally {
                      setImportBusy(false);
                    }
                  }}
                >
                  Import Candidates
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Candidate Name *"
                  value={singleForm.name}
                  onChange={(e) => setSingleForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Arun Kumar"
                />
                <Input
                  label="Email Address *"
                  type="email"
                  value={singleForm.email}
                  onChange={(e) => setSingleForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="arun@example.com"
                />
                <Input
                  label="Unique ID / Roll Number"
                  value={singleForm.rollNumber}
                  onChange={(e) => setSingleForm((p) => ({ ...p, rollNumber: e.target.value.toUpperCase() }))}
                  placeholder="EMP101"
                />
                <Input
                  label="Department"
                  value={singleForm.department}
                  onChange={(e) => setSingleForm((p) => ({ ...p, department: e.target.value }))}
                  placeholder="CSE"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" disabled={importBusy} onClick={() => setImportModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  loading={importBusy}
                  disabled={!singleForm.name.trim() || !singleForm.email.trim()}
                  onClick={async () => {
                    setImportBusy(true);
                    setImportError(null);
                    try {
                      const created: any = await participantsApi.create({
                        ...singleForm,
                        contestId,
                        contestIds: [contestId],
                      });
                      setSingleForm({ name: '', email: '', rollNumber: '', department: '' });
                      setImportModalOpen(false);
                      setStatusBanner(
                        created?.alreadyExistedGlobally
                          ? 'Existing candidate linked directly to this assessment (visible in Participants).'
                          : 'Candidate added directly to this assessment and Participants roster.'
                      );
                      qc.invalidateQueries({ queryKey: ['participants'] });
                      qc.invalidateQueries({ queryKey: ['participants-contest', contestId] });
                      qc.invalidateQueries({ queryKey: ['assignments', contestId] });
                    } catch (err: any) {
                      setImportError(getErrorMessage(err, 'Failed to add candidate.'));
                    } finally {
                      setImportBusy(false);
                    }
                  }}
                >
                  Add Candidate
                </Button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
