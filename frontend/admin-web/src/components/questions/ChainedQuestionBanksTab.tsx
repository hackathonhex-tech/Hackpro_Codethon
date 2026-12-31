'use client';

import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { questionBanksApi, questionStagesApi } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Plus, Pencil, Trash2, Search, Database, ArrowRight } from 'lucide-react';

interface BankRoundDraft {
  stageId: string;
  stageCode: string;
  stageName: string;
  durationMinutes: number;
  metric: 'score_points' | 'correct_count' | 'percentage';
  minPassValue: number;
  nextStageWaitSeconds: number;
}

export function ChainedQuestionBanksTab({ openCreateSignal = 0 }: { openCreateSignal?: number }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rounds, setRounds] = useState<BankRoundDraft[]>([
    { stageId: '', stageCode: '', stageName: '', durationMinutes: 30, metric: 'correct_count', minPassValue: 1, nextStageWaitSeconds: 30 },
  ]);

  const { data: banks = [], isLoading } = useQuery<any[]>({
    queryKey: ['question-banks'],
    queryFn: () => questionBanksApi.list(),
  });

  const { data: stages = [] } = useQuery<any[]>({
    queryKey: ['question-stages'],
    queryFn: () => questionStagesApi.list(),
  });

  const stageById = useMemo(() => {
    const map = new Map<string, any>();
    for (const s of stages) map.set(String(s.id || s._id), s);
    return map;
  }, [stages]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const validRounds = rounds.filter((r) => r.stageId || r.stageCode);
      if (validRounds.length < 1) {
        throw new Error('Add at least 1 Question Stage to create a Question Bank.');
      }
      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim(),
        assessmentMode: 'chained',
        stages: validRounds.map((r, idx) => {
          const picked = stageById.get(r.stageId);
          return {
            stageOrder: idx + 1,
            stageId: r.stageId || undefined,
            stageCode: r.stageCode || picked?.stageCode || undefined,
            title: picked?.name || r.stageName || `Round ${idx + 1}`,
            durationMinutes: Math.max(1, Number(r.durationMinutes || picked?.durationMinutes) || 30),
            nextStageWaitSeconds: Math.min(3600, Math.max(0, Number(r.nextStageWaitSeconds) || 0)),
            passingCriteria: {
              metric: r.metric,
              minPassValue: Math.max(0, Number(r.minPassValue) || 0),
            },
          };
        }),
      };
      if (editingId) return questionBanksApi.update(editingId, payload);
      return questionBanksApi.create(payload);
    },
    onSuccess: () => {
      setNotice({ type: 'ok', text: editingId ? 'Question Bank updated.' : 'Question Bank created.' });
      qc.invalidateQueries({ queryKey: ['question-banks'] });
      setModalOpen(false);
      setEditingId(null);
    },
    onError: (err: any) => {
      setNotice({ type: 'err', text: err?.response?.data?.error?.message || err?.message || 'Failed to save Question Bank.' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => questionBanksApi.delete(id),
    onSuccess: () => {
      setNotice({ type: 'ok', text: 'Question Bank deleted.' });
      qc.invalidateQueries({ queryKey: ['question-banks'] });
    },
    onError: (err: any) => {
      setNotice({ type: 'err', text: err?.response?.data?.error?.message || 'Failed to delete Question Bank.' });
    },
  });

  const openCreate = () => {
    setEditingId(null);
    setCode('');
    setName('');
    setDescription('');
    setRounds([
      { stageId: '', stageCode: '', stageName: '', durationMinutes: 30, metric: 'correct_count', minPassValue: 1, nextStageWaitSeconds: 30 },
    ]);
    setModalOpen(true);
  };

  useEffect(() => {
    if (openCreateSignal > 0) {
      openCreate();
    }
  }, [openCreateSignal]);

  const openEdit = (bank: any) => {
    setEditingId(String(bank.id || bank._id));
    setCode(bank.code || '');
    setName(bank.name || '');
    setDescription(bank.description || '');
    const mapped: BankRoundDraft[] = Array.isArray(bank.stages) && bank.stages.length > 0
      ? bank.stages.map((st: any) => ({
          stageId: st.stageId ? String(st.stageId) : '',
          stageCode: st.stageCode || '',
          stageName: st.title || '',
          durationMinutes: Number(st.durationMinutes) || 30,
          metric: st.passingCriteria?.metric || 'correct_count',
          minPassValue: Number(st.passingCriteria?.minPassValue) || 0,
          nextStageWaitSeconds: st.nextStageWaitSeconds !== undefined ? Number(st.nextStageWaitSeconds) : 30,
        }))
      : [
          { stageId: '', stageCode: '', stageName: '', durationMinutes: 30, metric: 'correct_count', minPassValue: 1, nextStageWaitSeconds: 30 },
        ];
    setRounds(mapped);
    setModalOpen(true);
  };

  const filteredBanks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return banks;
    return banks.filter(
      (b: any) =>
        String(b.code || '').toLowerCase().includes(q) ||
        String(b.name || '').toLowerCase().includes(q)
    );
  }, [banks, search]);

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`flex items-center justify-between px-4 py-2.5 rounded-xl border text-xs font-semibold ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline ml-3 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Question Banks by unique bank code or name..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:border-[#385DF5] focus:outline-none"
          />
        </div>
        <Button onClick={openCreate} size="sm" className="gap-1.5">
          <Plus className="w-4 h-4" />
          <span>Create Question Bank</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Loading Question Banks...
        </div>
      ) : filteredBanks.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-12 text-center space-y-2">
          <Database className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">No Question Banks yet</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Group reusable Question Stages into a chained multi-round Assessment Drive Question Bank. Assign each round by Stage Code and set its passing marks — no rebuilding questions!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredBanks.map((bank: any) => (
            <div
              key={bank.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 shadow-xs hover:border-[#385DF5]/40 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold tracking-wide">
                      {bank.code}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 mt-1.5">{bank.name}</h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(bank)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-[#385DF5] hover:bg-blue-50 cursor-pointer"
                      title="Edit Question Bank"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Delete Question Bank "${bank.code}"?`)) {
                          deleteMutation.mutate(bank.id);
                        }
                      }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Delete Question Bank"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {bank.description && <p className="text-xs text-slate-500">{bank.description}</p>}

                <div className="flex flex-wrap items-center gap-1.5">
                  {(bank.stages || []).map((st: any, idx: number) => (
                    <div key={idx} className="inline-flex items-center gap-1.5">
                      <span className="px-2.5 py-1 rounded-lg bg-[#F7F8FC] border border-slate-200 text-[11px] font-semibold text-slate-700">
                        R{st.stageOrder}: {st.title || st.stageCode}{' '}
                        <span className="text-slate-400">({st.durationMinutes || 30}m)</span>{' '}
                        <span className="text-[#385DF5]">
                          &bull; Min {st.passingCriteria?.minPassValue ?? 0}{' '}
                          {st.passingCriteria?.metric === 'correct_count'
                            ? 'correct'
                            : st.passingCriteria?.metric === 'percentage'
                            ? '%'
                            : 'pts'}
                        </span>
                      </span>
                      {idx < (bank.stages || []).length - 1 && (
                        <ArrowRight className="w-3 h-3 text-slate-300" />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">
                  {(bank.stages || []).length} Rounds &bull; {bank.totalDurationMinutes || 0} mins total
                </span>
                <span>{bank.totalQuestions || 0} total Qs</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Chained Question Bank Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Chained Question Bank' : 'Create Chained Question Bank (Assessment Drives)'}
        size="xl"
      >
        <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Unique Question Bank Code *
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. QB-DRIVE-2026"
                className="w-full px-3 py-2 text-xs font-semibold uppercase rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Name *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Campus Hiring 3-Round Blueprint"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description (Optional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what Assessment Drive this chained blueprint is for"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#385DF5] focus:outline-none"
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                Link Reusable Question Stages &amp; Set Passing Marks
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setRounds((p) => [
                    ...p,
                    { stageId: '', stageCode: '', stageName: '', durationMinutes: 30, metric: 'correct_count', minPassValue: 1, nextStageWaitSeconds: 30 },
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Round
              </Button>
            </div>

            {stages.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Create at least 1 stage in the <strong>Question Stages</strong> tab first so you can link it here by Stage Code.
              </div>
            ) : (
              <div className="space-y-3">
                {rounds.map((r, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EEF2FF] border border-[#C7D4FC] text-[#385DF5] text-[11px] font-bold">
                        Round {idx + 1}{r.stageName ? ` — ${r.stageName}` : ''}
                      </span>
                      <button
                        type="button"
                        disabled={rounds.length <= 1}
                        onClick={() => setRounds((prev) => prev.filter((_, i) => i !== idx))}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400 cursor-pointer transition-colors"
                        title="Remove round"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Question Stage (by Stage Code)
                      </label>
                      <select
                        value={r.stageId}
                        onChange={(e) => {
                          const picked = stageById.get(e.target.value);
                          setRounds((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    stageId: e.target.value,
                                    stageCode: picked?.stageCode || '',
                                    stageName: picked?.name || '',
                                    durationMinutes: Number(picked?.durationMinutes) || item.durationMinutes || 30,
                                    nextStageWaitSeconds: picked?.nextStageWaitSeconds ?? item.nextStageWaitSeconds,
                                  }
                                : item
                            )
                          );
                        }}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-[#385DF5] focus:outline-none"
                      >
                        <option value="">Select Stage Code...</option>
                        {stages.map((st: any) => (
                          <option key={st.id} value={st.id}>
                            {st.stageCode} — {st.name} ({st.totalQuestions || 0} Qs, {st.durationMinutes}m)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Duration (mins)</label>
                        <input
                          type="number"
                          min={1}
                          value={r.durationMinutes}
                          onChange={(e) =>
                            setRounds((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, durationMinutes: Math.max(1, Number(e.target.value) || 1) } : item
                              )
                            )
                          }
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-[#385DF5] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Pass Metric</label>
                        <select
                          value={r.metric}
                          onChange={(e) =>
                            setRounds((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, metric: e.target.value as any } : item
                              )
                            )
                          }
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-[#385DF5] focus:outline-none"
                        >
                          <option value="correct_count">Correct Count</option>
                          <option value="score_points">Score Points</option>
                          <option value="percentage">Percentage %</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {r.metric === 'correct_count'
                            ? 'Min Correct Answers'
                            : r.metric === 'percentage'
                            ? 'Min Percentage (%)'
                            : 'Min Pass Marks'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={r.minPassValue}
                          onChange={(e) =>
                            setRounds((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, minPassValue: Math.max(0, Number(e.target.value) || 0) } : item
                              )
                            )
                          }
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-[#385DF5] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Wait Timer (s)</label>
                        <input
                          type="number"
                          min={0}
                          max={3600}
                          value={r.nextStageWaitSeconds}
                          onChange={(e) =>
                            setRounds((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, nextStageWaitSeconds: Math.min(3600, Math.max(0, Number(e.target.value) || 0)) }
                                  : item
                              )
                            )
                          }
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-[#385DF5] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              disabled={!code.trim() || !name.trim()}
            >
              {editingId ? 'Save Changes' : 'Create Question Bank'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
