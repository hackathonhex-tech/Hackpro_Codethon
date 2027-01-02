'use client';

import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { invitationsApi, emailTemplatesApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Select } from '@/components/ui/Select';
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
} from 'lucide-react';

export function ContestInvitationsTab({
  contestId,
  batchCode,
}: {
  contestId: string;
  batchCode?: string;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'delivered' | 'pending' | 'failed'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<string>('');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: invData, isLoading, refetch, isFetching } = useQuery<any>({
    queryKey: ['contest-invitations', contestId],
    queryFn: () => invitationsApi.getStatus(contestId),
    enabled: Boolean(contestId),
  });

  const { data: templatesRaw } = useQuery<any[]>({
    queryKey: ['email-templates'],
    queryFn: emailTemplatesApi.list,
  });
  const templates: any[] = Array.isArray(templatesRaw) ? templatesRaw : [];

  const rows: any[] = useMemo(() => {
    const raw =
      invData?.participants ||
      invData?.candidates ||
      invData?.invitations ||
      invData?.records ||
      (Array.isArray(invData) ? invData : []);
    return Array.isArray(raw) ? raw : [];
  }, [invData]);

  const getRowStatus = (r: any): 'delivered' | 'failed' | 'pending' => {
    const raw = String(r.invitationStatus || r.status || r.deliveryStatus || 'pending').toLowerCase();
    if (raw === 'sent' || raw === 'delivered') return 'delivered';
    if (raw === 'failed') return 'failed';
    return 'pending';
  };

  const stats = useMemo(() => {
    const delivered = rows.filter((r) => getRowStatus(r) === 'delivered').length;
    const failed = rows.filter((r) => getRowStatus(r) === 'failed').length;
    const pending = Math.max(0, rows.length - delivered - failed);
    return { total: rows.length, delivered, pending, failed };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const norm = getRowStatus(r);
      if (statusFilter !== 'all' && norm !== statusFilter) return false;
      if (!q) return true;
      return (
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.email || '').toLowerCase().includes(q) ||
        String(r.rollNumber || r.uniqueId || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const sendMutation = useMutation({
    mutationFn: async (participantIds?: string[]) => {
      setBanner(null);
      return invitationsApi.send(contestId, participantIds, templateId || undefined);
    },
    onSuccess: (res: any) => {
      const sent = res?.data?.successful ?? res?.successful ?? 0;
      const failed = res?.data?.failed ?? res?.failed ?? 0;
      setBanner({
        type: failed > 0 && sent === 0 ? 'err' : 'ok',
        text: `Dispatched ${sent} invitation email(s)${failed > 0 ? ` (${failed} failed)` : ''}.`,
      });
      setSelectedIds([]);
      qc.invalidateQueries({ queryKey: ['contest-invitations', contestId] });
    },
    onError: (err: any) => {
      setBanner({ type: 'err', text: getErrorMessage(err, 'Failed to send invitations.') });
    },
  });

  const resendFailedMutation = useMutation({
    mutationFn: () => invitationsApi.resendFailed(contestId),
    onSuccess: () => {
      setBanner({ type: 'ok', text: 'Queued resend for failed invitations.' });
      qc.invalidateQueries({ queryKey: ['contest-invitations', contestId] });
    },
    onError: (err: any) => {
      setBanner({ type: 'err', text: getErrorMessage(err, 'Failed to resend failed invitations.') });
    },
  });

  const getRowId = (r: any) => String(r.participantId || r.id || r._id || r.email || '');
  const toggleRow = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const pendingIds = rows
    .filter((r) => getRowStatus(r) !== 'delivered')
    .map(getRowId)
    .filter(Boolean);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-5 shadow-[0_3px_14px_-4px_rgba(15,23,42,0.05)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Mail className="w-5 h-5 text-[#3760F8]" />
            <span>Email Invitations</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Send and track candidate invitations directly inside this assessment without leaving the page.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border border-[#E0E1F5] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between px-4 py-2.5 rounded-[8px] border text-xs font-semibold ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline ml-3 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Candidates</span>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{stats.total}</div>
        </div>
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 flex items-center justify-between">
            Sent <CheckCircle2 className="w-4 h-4" />
          </span>
          <div className="text-2xl font-bold text-emerald-600 tabular-nums">{stats.delivered}</div>
        </div>
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 flex items-center justify-between">
            Pending <Clock className="w-4 h-4" />
          </span>
          <div className="text-2xl font-bold text-amber-600 tabular-nums">{stats.pending}</div>
        </div>
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-600 flex items-center justify-between">
            Failed <AlertTriangle className="w-4 h-4" />
          </span>
          <div className="text-2xl font-bold text-rose-600 tabular-nums">{stats.failed}</div>
        </div>
      </div>

      {/* Controls Toolbar */}
      <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search candidate name, email, unique ID..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-[8px] border border-[#E0E1F5] focus:border-[#3760F8] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              selectSize="sm"
              wrapperClassName="w-auto min-w-[220px]"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              <option value="">Default System Invitation</option>
              {templates.map((tpl: any) => (
                <option key={tpl.id || tpl.templateId} value={tpl.templateId}>
                  {tpl.templateId} — {tpl.subject}
                </option>
              ))}
            </Select>

            {stats.failed > 0 && (
              <Button
                size="sm"
                variant="outline"
                loading={resendFailedMutation.isPending}
                onClick={() => resendFailedMutation.mutate()}
              >
                Resend Failed ({stats.failed})
              </Button>
            )}

            <Button
              size="sm"
              loading={sendMutation.isPending}
              disabled={selectedIds.length === 0 && pendingIds.length === 0}
              onClick={() => sendMutation.mutate(selectedIds.length > 0 ? selectedIds : pendingIds)}
              leftIcon={<Send className="w-3.5 h-3.5" />}
            >
              {selectedIds.length > 0
                ? `Send Selected (${selectedIds.length})`
                : pendingIds.length > 0
                ? `Send Pending (${pendingIds.length})`
                : 'All Invitations Sent'}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${stats.total})` },
              { id: 'delivered', label: `Sent (${stats.delivered})` },
              { id: 'pending', label: `Pending (${stats.pending})` },
              { id: 'failed', label: `Failed (${stats.failed})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                statusFilter === f.id
                  ? 'bg-[#1A1B24] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-[10px] border border-slate-200/80 shadow-[0_2px_12px_-2px_rgba(15,23,42,0.04)] overflow-hidden">
        {isLoading ? (
          <div className="p-10 flex justify-center">
            <Spinner />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No candidates match this filter. Assign or import candidates in the Assignments tab first.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs divide-y divide-slate-200/80">
              <thead className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                <tr className="divide-x divide-slate-100">
                  <th className="px-4 py-3.5 w-10 text-left">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          selectedIds.length === filtered.length ? [] : filtered.map(getRowId).filter(Boolean)
                        )
                      }
                      className="cursor-pointer"
                    >
                      {selectedIds.length === filtered.length && filtered.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-[#3760F8]" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="px-5 py-3.5 text-left">Candidate &amp; Unique ID</th>
                  <th className="px-5 py-3.5 text-left">Email</th>
                  <th className="px-5 py-3.5 text-left">Batch Code</th>
                  <th className="px-5 py-3.5 text-left">Status</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((r: any) => {
                  const rid = getRowId(r);
                  const checked = selectedIds.includes(rid);
                  const rowStatus = getRowStatus(r);
                  const isDelivered = rowStatus === 'delivered';
                  const isFailed = rowStatus === 'failed';
                  return (
                    <tr key={rid} className="divide-x divide-slate-100 hover:bg-[#F8FAFC]/80 transition-colors">
                      <td className="px-4 py-3.5">
                        <button type="button" onClick={() => toggleRow(rid)} className="cursor-pointer">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#3760F8]" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{r.name || 'Candidate'}</div>
                        <div className="text-[11px] text-slate-500 font-poppins tabular-nums">{r.rollNumber || r.uniqueId || '—'}</div>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">{r.email}</td>
                      <td className="px-5 py-3.5">
                        <span className="px-2.5 py-1 rounded-[8px] bg-[#EEF2FF]/90 text-[#3760F8] font-semibold text-[11px] tabular-nums">
                          {r.batchCode || batchCode || '—'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-semibold ${
                            isDelivered
                              ? 'bg-emerald-50/80 text-emerald-700'
                              : isFailed
                              ? 'bg-rose-50/80 text-rose-600'
                              : 'bg-amber-50/80 text-amber-700'
                          }`}
                        >
                          {isDelivered ? 'Sent' : isFailed ? 'Failed' : 'Pending'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          loading={sendMutation.isPending}
                          onClick={() => sendMutation.mutate([rid])}
                        >
                          {isDelivered ? 'Resend' : 'Send'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
