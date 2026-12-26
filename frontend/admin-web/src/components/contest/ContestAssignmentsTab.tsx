'use client';
import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { assignmentsApi, participantsApi, teamsApi, emailTemplatesApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { Badge } from '@/components/ui/Badge';
import { PillTabs } from '@/components/ui/PillTabs';
import { Modal } from '@/components/ui/Modal';
import {
  Users,
  Network,
  CheckCircle2,
  Search,
  User,
  AlertCircle,
  Plus,
  Trash2,
  ArrowRight,
  Filter,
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

interface Team {
  _id?: string;
  id?: string;
  name: string;
  memberIds: string[];
}

interface RawAssignment {
  id?: string;
  _id?: string;
  contestId: string;
  participantId?: string | null;
  teamId?: string | null;
  participant?: Participant | null;
  team?: Team | null;
}

export function ContestAssignmentsTab({
  contestId,
  isAssessmentDrive = false,
}: {
  contestId: string;
  isAssessmentDrive?: boolean;
}) {
  const qc = useQueryClient();

  // Mode: 'individual' or 'team' (Contests) / 'email_draft' (Assessment Drives)
  const [mode, setMode] = useState<'individual' | 'team' | 'email_draft'>('individual');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [selectedCandidates, setSelectedCandidates] = useState<string[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [assignPopupTargets, setAssignPopupTargets] = useState<string[] | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const assignedTeamIds = useMemo(() => {
    const set = new Set<string>();
    rawAssignments.forEach((a) => {
      if (a.teamId) set.add(String(a.teamId));
      if (a.team?._id) set.add(String(a.team._id));
      if (a.team?.id) set.add(String(a.team.id));
    });
    return set;
  }, [rawAssignments]);

  const { data: participantsData, isLoading: pLoading } = useQuery({
    queryKey: ['participants-contest', contestId],
    queryFn: () => participantsApi.list({ contestId, limit: 5000 }),
  });
  const participants: Participant[] = (participantsData as { data?: Participant[] })?.data || [];

  const { data: teamsData, isLoading: tLoading } = useQuery({
    queryKey: ['teams'],
    queryFn: teamsApi.list,
    enabled: !isAssessmentDrive,
  });
  const teams: Team[] = (teamsData as Team[]) || [];

  const { data: templatesRaw } = useQuery({
    queryKey: ['email-templates'],
    queryFn: emailTemplatesApi.list,
    enabled: isAssessmentDrive,
  });
  const emailTemplates: any[] = Array.isArray(templatesRaw) ? templatesRaw : [];

  const assignMutation = useMutation({
    mutationFn: (payload: {
      participantIds: string[];
      teamIds: string[];
      sendInvitation?: boolean;
      templateId?: string;
    }) => {
      setErrorMsg(null);
      setStatusBanner(null);
      return assignmentsApi.assign(contestId, payload.participantIds, payload.teamIds, {
        sendInvitation: payload.sendInvitation,
        templateId: payload.templateId,
      });
    },
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['assignments', contestId] });
      qc.invalidateQueries({ queryKey: ['attendance', contestId] });
      qc.invalidateQueries({ queryKey: ['contest-invitations', contestId] });
      setSelectedCandidates([]);
      setAssignPopupTargets(null);
      if (res?.invitationResult) {
        const sent = res.invitationResult.successful ?? 0;
        const failed = res.invitationResult.failed ?? 0;
        setStatusBanner(
          `Assigned candidate(s) and dispatched ${sent} invitation email(s)${
            failed > 0 ? ` (${failed} failed — check Invitations tab)` : ' with unique portal passwords (Batch Code withheld).'
          }`
        );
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
  const getTId = (t: Team) => String(t._id || t.id || '');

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

  // Unassigned Teams
  const unassignedTeams = useMemo(() => {
    return teams.filter((t) => {
      const tid = getTId(t);
      if (assignedTeamIds.has(tid)) return false;
      if (!teamSearch.trim()) return true;
      const q = teamSearch.toLowerCase();
      return t.name.toLowerCase().includes(q);
    });
  }, [teams, assignedTeamIds, teamSearch]);

  // Assigned Teams
  const assignedTeamsList = useMemo(() => {
    return teams.filter((t) => {
      const tid = getTId(t);
      if (!assignedTeamIds.has(tid)) return false;
      if (!teamSearch.trim()) return true;
      const q = teamSearch.toLowerCase();
      return t.name.toLowerCase().includes(q);
    });
  }, [teams, assignedTeamIds, teamSearch]);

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

  const handleBulkAssignCandidates = () => {
    if (selectedCandidates.length === 0) return;
    assignMutation.mutate({ participantIds: selectedCandidates, teamIds: [] });
  };

  const triggerCandidateAssign = (ids: string[]) => {
    if (ids.length === 0) return;
    if (isAssessmentDrive) {
      setAssignPopupTargets(ids);
    } else {
      assignMutation.mutate({ participantIds: ids, teamIds: [] });
    }
  };

  const isLoading = aLoading || pLoading || (!isAssessmentDrive && tLoading);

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
              : 'Choose whether to allocate only individual candidates or only teams for this contest.'}
          </p>
        </div>

        {/* Modern Pill Mode Selector */}
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-bold text-slate-500 whitespace-nowrap">Allocation Target:</span>
          {isAssessmentDrive ? (
            <PillTabs<'individual' | 'email_draft'>
              items={[
                { id: 'individual', label: 'Individual Participants', icon: <User className="w-3.5 h-3.5" /> },
                { id: 'email_draft', label: 'Email Draft', icon: <Mail className="w-3.5 h-3.5" /> },
              ]}
              activeId={mode === 'email_draft' ? 'email_draft' : 'individual'}
              onChange={(m) => {
                setMode(m);
                setSelectedCandidates([]);
              }}
            />
          ) : (
            <PillTabs<'individual' | 'team'>
              items={[
                { id: 'individual', label: 'Individual Participants', icon: <User className="w-3.5 h-3.5" /> },
                { id: 'team', label: 'Teams Only', icon: <Users className="w-3.5 h-3.5" /> },
              ]}
              activeId={mode === 'team' ? 'team' : 'individual'}
              onChange={(m) => {
                setMode(m);
                setSelectedCandidates([]);
              }}
            />
          )}
        </div>
      </div>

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
      ) : mode === 'individual' ? (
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
                <Link href={`/participants?contestId=${contestId}`}>
                  <Button size="sm" variant="outline" className="text-xs h-7 px-2.5" leftIcon={<UploadCloud className="w-3 h-3" />}>
                    Add / Import
                  </Button>
                </Link>
                {unassignedCandidates.length > 0 && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs h-7 px-2"
                      onClick={selectAllUnassigned}
                    >
                      {selectedCandidates.length === unassignedCandidates.length ? 'Deselect All' : 'Select All'}
                    </Button>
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
                  </>
                )}
              </div>
            </div>

            <div className="mb-3">
              <Input
                placeholder="Search candidates by name, Superset ID, or email..."
                value={candidateSearch}
                onChange={(e) => setCandidateSearch(e.target.value)}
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
                    <Link href={`/participants?contestId=${contestId}`}>
                      <Button size="sm" variant="outline" leftIcon={<UploadCloud className="w-3.5 h-3.5 text-[#3760F8]" />}>
                        Import Participants for This Contest
                      </Button>
                    </Link>
                  )}
                </div>
              ) : (
                unassignedCandidates.map((p) => {
                  const pid = getPId(p);
                  const isSelected = selectedCandidates.includes(pid);
                  return (
                    <div
                      key={pid}
                      className={`flex items-center justify-between p-3 rounded-[8px] border transition-colors ${
                        isSelected
                          ? 'border-[#3760F8] bg-[#EEF2FF]'
                          : 'border-slate-100 hover:border-slate-200 bg-[#F7F8FC]/50'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectCandidate(pid)}
                          className="w-4 h-4 rounded text-[#3760F8] focus:ring-[#3760F8] cursor-pointer"
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-slate-900">{p.name}</span>
                            <span className="text-[10px] font-poppins tabular-nums bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-600 font-semibold">
                              {p.rollNumber}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">{p.email}</div>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs h-7 px-2.5"
                        disabled={assignMutation.isPending}
                        onClick={() => triggerCandidateAssign([pid])}
                      >
                        Assign &rarr;
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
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
                onChange={(e) => setCandidateSearch(e.target.value)}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {assignedCandidates.length === 0 ? (
                <div className="text-center py-16 text-xs text-slate-400">
                  No individual candidates assigned to this contest yet.
                </div>
              ) : (
                assignedCandidates.map((p) => {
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
          </div>
        </div>
      ) : (
        /* ================== TEAMS VIEW ================== */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: Available Teams */}
          <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col h-[600px]">
            <div className="pb-3 border-b border-slate-100 mb-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Network className="w-4 h-4 text-[#3760F8]" />
                <span>Available Teams ({unassignedTeams.length})</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Teams not yet registered in this contest
              </p>
            </div>

            <div className="mb-3">
              <Input
                placeholder="Search teams by name..."
                value={teamSearch}
                onChange={(e) => setTeamSearch(e.target.value)}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {unassignedTeams.length === 0 ? (
                <div className="text-center py-16 text-xs text-slate-400">
                  {teamSearch ? 'No matching teams found.' : 'All teams have been assigned.'}
                </div>
              ) : (
                unassignedTeams.map((t) => {
                  const tid = getTId(t);
                  return (
                    <div
                      key={tid}
                      className="flex items-center justify-between p-3.5 rounded-[8px] border border-slate-100 bg-[#F7F8FC]/50 hover:border-slate-200 transition-colors"
                    >
                      <div>
                        <h4 className="font-bold text-xs text-slate-900">{t.name}</h4>
                        <span className="text-[11px] text-slate-400 mt-0.5 inline-block">
                          {t.memberIds?.length || 0} Members
                        </span>
                      </div>

                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs h-7 px-3"
                        disabled={assignMutation.isPending}
                        onClick={() => assignMutation.mutate({ participantIds: [], teamIds: [tid] })}
                      >
                        Assign Team &rarr;
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Enrolled Teams */}
          <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] flex flex-col h-[600px]">
            <div className="pb-3 border-b border-slate-100 mb-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Enrolled Teams ({assignedTeamsList.length})</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Teams assigned to compete in this contest
              </p>
            </div>

            <div className="mb-3">
              <Input
                placeholder="Search enrolled teams..."
                value={teamSearch}
                onChange={(e) => setTeamSearch(e.target.value)}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {assignedTeamsList.length === 0 ? (
                <div className="text-center py-16 text-xs text-slate-400">
                  No teams currently assigned to this contest.
                </div>
              ) : (
                assignedTeamsList.map((t) => {
                  const tid = getTId(t);
                  return (
                    <div
                      key={tid}
                      className="flex items-center justify-between p-3.5 rounded-[8px] border border-slate-100 bg-white hover:border-slate-200 transition-colors"
                    >
                      <div>
                        <h4 className="font-bold text-xs text-slate-900">{t.name}</h4>
                        <span className="text-[11px] text-slate-400 mt-0.5 inline-block">
                          {t.memberIds?.length || 0} Members
                        </span>
                      </div>

                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-xs h-7 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                        disabled={unassignMutation.isPending}
                        onClick={() => unassignMutation.mutate({ teamId: tid })}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                        Remove Team
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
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

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Select Email Template ID
            </label>
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-[8px] border border-slate-200 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#3760F8]"
            >
              <option value="">Default HACKPRO Assessment Invitation</option>
              {emailTemplates.map((tpl: any) => (
                <option key={tpl.id} value={tpl.templateId}>
                  {tpl.templateId} — {tpl.subject}
                </option>
              ))}
            </select>
          </div>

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
    </div>
  );
}
