'use client';

import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { questionsApi, contestsApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Spinner } from '@/components/ui/Spinner';
import { AlertCircle, CheckCircle2, Code2, CheckSquare, Layers } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  contestId: string;
  sections: Array<{ _id: string; id?: string; title: string }>;
  defaultSectionId?: string;
  existingQuestions: Array<{ _id?: string; id?: string; sourceQuestionId?: string }>;
}

export function ContestQuestionAssignModal({
  open,
  onClose,
  contestId,
  sections,
  defaultSectionId,
  existingQuestions,
}: Props) {
  const qc = useQueryClient();
  const [sourceContestId, setSourceContestId] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'coding' | 'mcq' | 'fill_blank'>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetSectionId, setTargetSectionId] = useState<string>(defaultSectionId || '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setSelectedIds([]);
      if (defaultSectionId) {
        setTargetSectionId(defaultSectionId);
      } else if (sections.length > 0) {
        setTargetSectionId(String(sections[0]._id || sections[0].id || ''));
      } else {
        setTargetSectionId('');
      }
    }
  }, [open, defaultSectionId, sections]);

  const { data: contestsRaw } = useQuery({
    queryKey: ['admin-contests-list'],
    queryFn: () => contestsApi.list(),
    enabled: open,
  });
  const contests: any[] = Array.isArray(contestsRaw)
    ? contestsRaw
    : (contestsRaw as any)?.data || [];

  const { data: bankRaw, isLoading } = useQuery({
    queryKey: ['question-bank', sourceContestId],
    queryFn: () =>
      questionsApi.listAll({
        ...(sourceContestId !== 'all' ? { contestId: sourceContestId } : {}),
      }),
    enabled: open,
  });
  const bankQuestions: any[] = Array.isArray(bankRaw) ? bankRaw : [];

  // Set of IDs and sourceQuestionIds already present in this contest
  const alreadyAssignedSet = useMemo(() => {
    const set = new Set<string>();
    for (const eq of existingQuestions) {
      if (eq._id) set.add(String(eq._id));
      if (eq.id) set.add(String(eq.id));
      if (eq.sourceQuestionId) set.add(String(eq.sourceQuestionId));
    }
    return set;
  }, [existingQuestions]);

  const filteredQuestions = useMemo(() => {
    return bankQuestions.filter((q) => {
      // Exclude questions that originate directly in the current contest when viewing 'all'
      if (sourceContestId === 'all' && String(q.contestId) === String(contestId)) return false;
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
  }, [bankQuestions, sourceContestId, contestId, typeFilter, search]);

  const isAlreadyAssigned = (q: any) => {
    const qid = String(q.id || q._id || '');
    const rootId = String(q.sourceQuestionId || qid);
    return alreadyAssignedSet.has(qid) || alreadyAssignedSet.has(rootId);
  };

  const assignableQuestions = filteredQuestions.filter((q) => !isAlreadyAssigned(q));

  const toggleSelect = (qid: string) => {
    setSelectedIds((prev) =>
      prev.includes(qid) ? prev.filter((id) => id !== qid) : [...prev, qid]
    );
  };

  const toggleSelectAll = () => {
    const assignableIds = assignableQuestions.map((q) => String(q.id || q._id));
    const allSelected =
      assignableIds.length > 0 && assignableIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(assignableIds);
    }
  };

  const assignMutation = useMutation({
    mutationFn: () => {
      setErrorMsg(null);
      return questionsApi.assignToContest({
        contestId,
        ...(targetSectionId ? { sectionId: targetSectionId } : {}),
        questionIds: selectedIds,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['questions', contestId] });
      qc.invalidateQueries({ queryKey: ['sections', contestId] });
      qc.invalidateQueries({ queryKey: ['question-bank'] });
      onClose();
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to assign questions'));
    },
  });

  const otherContests = contests.filter((c: any) => String(c.id || c._id) !== String(contestId));

  return (
    <Modal open={open} onClose={onClose} title="Assign Questions from Question Bank" size="lg">
      <div className="space-y-4">
        {errorMsg && (
          <div className="flex items-center gap-2.5 p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Filter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="sm:col-span-1">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Source Contest</label>
            <select
              value={sourceContestId}
              onChange={(e) => {
                setSourceContestId(e.target.value);
                setSelectedIds([]);
              }}
              className="w-full rounded-[8px] border border-slate-200 bg-[#F7F8FC] px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#3760F8] focus:bg-white focus:outline-hidden"
            >
              <option value="all">All Other Contests &amp; Bank</option>
              {otherContests.map((c: any) => {
                const cid = String(c.id || c._id);
                return (
                  <option key={cid} value={cid}>
                    {c.title} {c.batchCode ? `(${c.batchCode})` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="sm:col-span-1">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Question Type</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | 'coding' | 'mcq' | 'fill_blank')}
              className="w-full rounded-[8px] border border-slate-200 bg-[#F7F8FC] px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#3760F8] focus:bg-white focus:outline-hidden"
            >
              <option value="all">All Types</option>
              <option value="mcq">MCQ Only</option>
              <option value="fill_blank">Fill in the Blanks Only</option>
              <option value="coding">Coding Only</option>
            </select>
          </div>

          <div className="sm:col-span-1">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Target Section</label>
            {sections.length > 0 ? (
              <select
                value={targetSectionId}
                onChange={(e) => setTargetSectionId(e.target.value)}
                className="w-full rounded-[8px] border border-slate-200 bg-[#F7F8FC] px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#3760F8] focus:bg-white focus:outline-hidden"
              >
                {sections.map((sec) => {
                  const sid = String(sec._id || sec.id || '');
                  return (
                    <option key={sid} value={sid}>
                      {sec.title}
                    </option>
                  );
                })}
              </select>
            ) : (
              <div className="rounded-[8px] border border-slate-200 bg-[#F7F8FC] px-3 py-2 text-[11px] text-slate-500 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#3760F8] shrink-0" />
                <span>Auto-creates section</span>
              </div>
            )}
          </div>
        </div>

        {/* Search + Select All Bar */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex-1">
            <Input
              placeholder="Search questions by title or statement..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {assignableQuestions.length > 0 && (
            <Button size="sm" variant="outline" onClick={toggleSelectAll}>
              {assignableQuestions.every((q) => selectedIds.includes(String(q.id || q._id)))
                ? 'Deselect All'
                : `Select All (${assignableQuestions.length})`}
            </Button>
          )}
        </div>

        {/* Questions Checklist */}
        <div className="border border-slate-200 rounded-[10px] overflow-hidden bg-white max-h-80 overflow-y-auto divide-y divide-slate-100">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner size="md" />
            </div>
          ) : filteredQuestions.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400">
              No questions found in the Question Bank matching these filters.
            </div>
          ) : (
            filteredQuestions.map((q) => {
              const qid = String(q.id || q._id || '');
              const assigned = isAlreadyAssigned(q);
              const isSelected = selectedIds.includes(qid);

              return (
                <label
                  key={qid}
                  className={`flex items-start gap-3 p-3.5 transition-colors ${
                    assigned
                      ? 'bg-[#F7F8FC]/80 opacity-65 cursor-not-allowed'
                      : isSelected
                      ? 'bg-[#EEF2FF]/70 cursor-pointer'
                      : 'hover:bg-[#F7F8FC] cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={assigned}
                    checked={assigned || isSelected}
                    onChange={() => !assigned && toggleSelect(qid)}
                    className="w-4 h-4 mt-0.5 rounded text-[#3760F8] focus:ring-[#3760F8] shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900">{q.title}</span>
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
                      <span className="text-[10px] font-poppins tabular-nums font-bold text-[#3760F8] bg-[#EEF2FF] px-1.5 py-0.5 rounded">
                        {q.marks} Marks
                      </span>
                      {q.contestTitle && (
                        <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          From: {q.contestTitle}
                        </span>
                      )}
                      {assigned && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                          <CheckCircle2 className="w-3 h-3" /> Already Assigned
                        </span>
                      )}
                    </div>
                    {q.statement && (
                      <p className="text-[11px] text-slate-500 line-clamp-1">{q.statement}</p>
                    )}
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <span className="text-xs text-slate-500 font-medium">
            {selectedIds.length} question{selectedIds.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={selectedIds.length === 0}
              loading={assignMutation.isPending}
              onClick={() => assignMutation.mutate()}
            >
              Assign Selected ({selectedIds.length})
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
