'use client';
import { useState, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { assignmentsApi, participantsApi, contestsApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { Badge } from '@/components/ui/Badge';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Users,
  CheckCircle2,
  UserCheck,
  Search,
  AlertCircle,
  AlertTriangle,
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

export default function AssignmentsPage() {
  const { contestId } = useParams<{ contestId: string }>();
  const qc = useQueryClient();

  const [candidateSearch, setCandidateSearch] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<{
    message: string;
    ids: string[];
    emails: string[];
    rolls: string[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: contestData } = useQuery({
    queryKey: ['contest', contestId],
    queryFn: () => contestsApi.get(contestId),
  });
  const contest = contestData as { title?: string; description?: string } | null;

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

  const { data: participantsData } = useQuery({
    queryKey: ['participants-all'],
    queryFn: () => participantsApi.list({ limit: 5000 }),
  });
  const participants: Participant[] = (participantsData as { data?: Participant[] })?.data || [];

  const assignMutation = useMutation({
    mutationFn: (payload: { participantIds: string[]; teamIds: string[] }) => {
      setErrorMsg(null);
      return assignmentsApi.assign(contestId, payload.participantIds, payload.teamIds, {
        includeMeta: true,
      });
    },
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['assignments', contestId] });
      const skipped = Array.isArray(res?.duplicateParticipants) ? res.duplicateParticipants : [];
      if (skipped.length > 0) {
        setDuplicateWarning({
          message: `Duplicate candidate warning: ${skipped.map((d: any) => d.email || d.rollNumber || d.name).join(', ')} already assigned.`,
          ids: skipped.map((d: any) => String(d.id || d.participantId || '')).filter(Boolean),
          emails: skipped.map((d: any) => String(d.email || '').toLowerCase()).filter(Boolean),
          rolls: skipped.map((d: any) => String(d.rollNumber || '').toUpperCase()).filter(Boolean),
        });
      }
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to assign candidate to contest'));
    },
  });

  const unassignMutation = useMutation({
    mutationFn: (payload: { participantId?: string; teamId?: string }) => {
      setErrorMsg(null);
      return assignmentsApi.unassign(contestId, payload.participantId, payload.teamId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assignments', contestId] });
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to remove candidate from contest'));
    },
  });

  const getPId = (p: Participant) => String(p._id || p.id || '');

  // Filtered Candidate Collections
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

  const duplicateReasonById = useMemo(() => {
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
    const map = new Map<string, string>();
    for (const p of unassignedCandidates) {
      const pid = getPId(p);
      const e = String(p.email || '').toLowerCase().trim();
      const r = String(p.rollNumber || '').toUpperCase().trim();
      if (enrolledEmails.has(e)) map.set(pid, 'Duplicate email');
      else if (enrolledRolls.has(r)) map.set(pid, 'Duplicate Superset ID');
      else if (
        duplicateWarning &&
        (duplicateWarning.ids.includes(pid) ||
          (e && duplicateWarning.emails.includes(e)) ||
          (r && duplicateWarning.rolls.includes(r)))
      ) {
        map.set(pid, 'Already assigned');
      }
    }
    return map;
  }, [participants, assignedParticipantIds, unassignedCandidates, duplicateWarning]);

  const handleAssignCandidate = (p: Participant) => {
    const pid = getPId(p);
    const reason = duplicateReasonById.get(pid);
    if (reason) {
      setDuplicateWarning({
        message: `Duplicate candidate warning: ${p.name} (${p.email || p.rollNumber}) cannot be assigned (${reason}).`,
        ids: [pid],
        emails: [String(p.email || '').toLowerCase()].filter(Boolean),
        rolls: [String(p.rollNumber || '').toUpperCase()].filter(Boolean),
      });
      return;
    }
    setDuplicateWarning(null);
    assignMutation.mutate({ participantIds: [pid], teamIds: [] });
  };

  if (aLoading && !assignmentsData) {
    return (
      <div className="flex justify-center items-center py-32">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <div className="p-6 sm:p-8 space-y-7 max-w-7xl mx-auto">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Link
            href={`/contests/${contestId}?tab=assignments`}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#3760F8] hover:text-[#254EDB] px-3 py-1.5 rounded-[8px] bg-[#3760F8]/10 hover:bg-[#3760F8]/15 transition-colors border border-[#3760F8]/20"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Contest Management</span>
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Contest Enrollment Assignments</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {contest?.title || 'Contest'} &bull; Assign individual candidates
            </p>
          </div>
        </div>
      </div>

      {duplicateWarning && (
        <div className="flex items-center justify-between gap-2.5 p-3.5 rounded-[8px] bg-orange-50 border border-orange-300 text-orange-900 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
            <span>{duplicateWarning.message}</span>
          </div>
          <button type="button" onClick={() => setDuplicateWarning(null)} className="underline text-[11px] cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Global Error Banner */}
      {errorMsg && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium animate-in fade-in duration-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* SECTION 1: CANDIDATES ALLOCATION */}
        <div className="space-y-3.5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#3760F8]" />
              <h2 className="text-sm font-bold text-slate-900 tracking-tight">Individual Candidates</h2>
              <span className="text-xs text-slate-400 font-poppins tabular-nums">
                ({assignedCandidates.length} enrolled / {participants.length} total)
              </span>
            </div>
            <div className="w-full sm:w-72">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search candidates by name, roll, email..."
                  value={candidateSearch}
                  onChange={(e) => setCandidateSearch(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-[8px] pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#3760F8]/20 focus:border-[#3760F8] transition-all"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Unassigned Candidates */}
            <div className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] overflow-hidden flex flex-col h-[380px]">
              <div className="px-5 py-3.5 border-b border-slate-100 bg-[#F7F8FC]/70 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-slate-400" />
                  <span className="font-bold text-slate-700 text-xs tracking-tight uppercase">Unassigned Candidates</span>
                </div>
                <span className="text-xs font-bold text-slate-600 bg-white border border-slate-200 px-2.5 py-0.5 rounded-full">
                  {unassignedCandidates.length} Available
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-1">
                {unassignedCandidates.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500 mb-2 stroke-1" />
                    <p className="text-xs font-medium text-slate-600">
                      {candidateSearch ? 'No matching candidates found' : 'All registered candidates are enrolled'}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {candidateSearch ? 'Try clearing your search query' : 'Register more in the Candidates tab'}
                    </p>
                  </div>
                ) : (
                  unassignedCandidates.map((p) => {
                    const pid = getPId(p);
                    const dupReason = duplicateReasonById.get(pid);
                    return (
                      <div
                        key={pid}
                        className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-[8px] transition-colors group ${
                          dupReason
                            ? 'bg-orange-50/90 border border-orange-300'
                            : 'hover:bg-[#F7F8FC]/80'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                              dupReason ? 'bg-orange-100 text-orange-800' : 'bg-[#3760F8]/10 text-[#3760F8]'
                            }`}
                          >
                            {p.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-xs font-semibold tracking-tight block truncate ${dupReason ? 'text-orange-950' : 'text-slate-900'}`}>
                                {p.name}
                              </span>
                              {dupReason && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-800 border border-orange-300">
                                  {dupReason}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-poppins tabular-nums">
                              <span>{p.rollNumber}</span>
                              {p.department && (
                                <>
                                  <span>&bull;</span>
                                  <span className="font-sans text-slate-500">{p.department}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleAssignCandidate(p)}
                          loading={assignMutation.isPending && assignMutation.variables?.participantIds?.includes(pid)}
                          className={`shrink-0 text-xs ${
                            dupReason
                              ? 'border-orange-300 text-orange-800 bg-orange-100/70 hover:bg-orange-100'
                              : 'hover:border-[#3760F8] hover:text-[#3760F8]'
                          }`}
                        >
                          <span>{dupReason ? 'Duplicate' : 'Assign'}</span>
                          <ArrowRight className={`w-3 h-3 ${dupReason ? 'text-orange-600' : 'text-[#3760F8]'}`} />
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Enrolled Candidates */}
            <div className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] overflow-hidden flex flex-col h-[380px]">
              <div className="px-5 py-3.5 border-b border-emerald-100 bg-emerald-50/40 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="font-bold text-emerald-900 text-xs tracking-tight uppercase">Enrolled Candidates</span>
                </div>
                <span className="text-xs font-bold text-emerald-700 bg-emerald-100/80 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  {assignedCandidates.length} Enrolled
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-1">
                {assignedCandidates.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
                    <UserCheck className="w-8 h-8 text-slate-300 mb-2 stroke-1" />
                    <p className="text-xs font-medium text-slate-600">No candidates enrolled in this contest yet</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Click &quot;Assign&quot; on available candidates to enroll them</p>
                  </div>
                ) : (
                  assignedCandidates.map((p) => {
                    const pid = getPId(p);
                    return (
                      <div
                        key={pid}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#F7F8FC]/80 rounded-[8px] transition-colors group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs shrink-0">
                            {p.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-slate-900 tracking-tight block truncate">
                              {p.name}
                            </span>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-poppins tabular-nums">
                              <span>{p.rollNumber}</span>
                              {p.department && (
                                <>
                                  <span>&bull;</span>
                                  <span className="font-sans text-slate-500">{p.department}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => unassignMutation.mutate({ participantId: pid })}
                          disabled={unassignMutation.isPending && unassignMutation.variables?.participantId === pid}
                          className="shrink-0 text-xs font-medium text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2.5 py-1 rounded-lg transition-colors"
                        >
                          {unassignMutation.isPending && unassignMutation.variables?.participantId === pid ? (
                            'Removing...'
                          ) : (
                            'Remove'
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
    </div>
  );
}
