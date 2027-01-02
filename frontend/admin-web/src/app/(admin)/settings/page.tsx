'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rolesApi, settingsApi, type SiteSettings } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { useAdminAuthStore } from '@/store/adminAuthStore';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import {
  Settings,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  ArrowRight,
  Save,
  Lock,
  Users,
} from 'lucide-react';

interface RoleOption {
  id: string;
  _id?: string;
  name: string;
  description?: string;
}

export default function AdminSettingsPage() {
  const qc = useQueryClient();
  const { hasPermission } = useAdminAuthStore();
  const canUpdate = hasPermission('settings.update');

  const { data: settings, isLoading } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: settingsApi.get,
  });

  const { data: rolesData } = useQuery({
    queryKey: ['roles'],
    queryFn: () => rolesApi.list(),
  });

  const staffRoles: RoleOption[] = useMemo(() => {
    const raw: RoleOption[] = Array.isArray(rolesData) ? rolesData : (rolesData as any)?.data || [];
    return raw.filter((r) => {
      const id = String(r.id || r._id || '').toLowerCase();
      return id !== 'student' && id !== 'super_admin' && id !== 'admin';
    });
  }, [rolesData]);

  const [form, setForm] = useState<SiteSettings>({
    tempUploadEnabled: false,
    tempUploadAllowAllCreatedRoles: true,
    tempUploadAllowedRoleIds: [],
    tempUploadAllowRoleDownload: false,
    tempUploadMaxFileSizeMb: 50,
    tempUploadRetentionDays: 7,
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (settings) {
      setForm({
        tempUploadEnabled: Boolean(settings.tempUploadEnabled),
        tempUploadAllowAllCreatedRoles: settings.tempUploadAllowAllCreatedRoles !== false,
        tempUploadAllowedRoleIds: Array.isArray(settings.tempUploadAllowedRoleIds)
          ? settings.tempUploadAllowedRoleIds
          : [],
        tempUploadAllowRoleDownload: Boolean(settings.tempUploadAllowRoleDownload),
        tempUploadMaxFileSizeMb: Number(settings.tempUploadMaxFileSizeMb) || 50,
        tempUploadRetentionDays: Number(settings.tempUploadRetentionDays) || 7,
      });
    }
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: (payload: Partial<SiteSettings>) => settingsApi.update(payload),
    onSuccess: (updated) => {
      qc.setQueryData(['admin-settings'], updated);
      qc.invalidateQueries({ queryKey: ['public-settings'] });
      setFeedback({
        type: 'success',
        text: updated.tempUploadEnabled
          ? 'Settings saved — Temp File Hub is now VISIBLE to Admin and authorized staff roles.'
          : 'Settings saved — Temp File Hub is now HIDDEN across the Admin Console.',
      });
    },
    onError: (err) => {
      setFeedback({ type: 'error', text: getErrorMessage(err, 'Failed to save settings') });
    },
  });

  const handleToggleMaster = () => {
    if (!canUpdate) return;
    const nextVal = !form.tempUploadEnabled;
    setForm((prev) => ({ ...prev, tempUploadEnabled: nextVal }));
    setFeedback(null);
    saveMutation.mutate({ ...form, tempUploadEnabled: nextVal });
  };

  const toggleAllowedRole = (roleId: string) => {
    setForm((prev) => {
      const exists = prev.tempUploadAllowedRoleIds.includes(roleId);
      return {
        ...prev,
        tempUploadAllowedRoleIds: exists
          ? prev.tempUploadAllowedRoleIds.filter((id) => id !== roleId)
          : [...prev.tempUploadAllowedRoleIds, roleId],
      };
    });
  };

  if (isLoading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[60vh]">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-[8px] bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Platform Settings</h1>
            <p className="text-sm text-slate-500">
              Turn temporary features on/off and choose which created staff roles can upload files.
            </p>
          </div>
        </div>

        {form.tempUploadEnabled && (
          <Link
            href="/temp-uploads"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#3760F8] hover:bg-[#254EDB] text-white text-sm font-semibold shadow-xs transition-all"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Open Temp File Hub</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 px-4 py-3 rounded-[8px] border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {!canUpdate && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-[8px] bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
          <Lock className="w-4 h-4 shrink-0" />
          <span>Read-only view: your role has settings.view but not settings.update permission.</span>
        </div>
      )}

      {/* Master Temporary Feature Card */}
      <div className="bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-[8px] flex items-center justify-center shrink-0 ${
                form.tempUploadEnabled
                  ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border border-slate-200'
              }`}
            >
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold text-slate-900">Temporary File Upload Feature</h2>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    form.tempUploadEnabled
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {form.tempUploadEnabled ? 'ON — Visible' : 'OFF — Hidden'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-xl">
                When turned ON, the Temp File Hub page appears in the Admin Console (accepting Excel, PDF, ZIP, folders, and all file formats) for Admins and enabled created staff roles. Students never have upload access.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!canUpdate || saveMutation.isPending}
            onClick={handleToggleMaster}
            className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
              form.tempUploadEnabled ? 'bg-emerald-500' : 'bg-slate-300'
            }`}
            aria-label="Toggle Temporary File Upload Feature"
          >
            <span
              className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                form.tempUploadEnabled ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Role-Based Configuration */}
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-start gap-3 p-4 rounded-[8px] border border-slate-200 bg-[#F7F8FC]/50 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canUpdate}
                checked={form.tempUploadAllowAllCreatedRoles}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tempUploadAllowAllCreatedRoles: e.target.checked }))
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#3760F8] focus:ring-[#3760F8]"
              />
              <div>
                <p className="text-sm font-semibold text-slate-800">Allow All Created Staff Roles to Upload</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  When checked, every staff role you created in Access Roles gets upload access immediately when this feature is ON.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 p-4 rounded-[8px] border border-slate-200 bg-[#F7F8FC]/50 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canUpdate}
                checked={form.tempUploadAllowRoleDownload}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tempUploadAllowRoleDownload: e.target.checked }))
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#3760F8] focus:ring-[#3760F8]"
              />
              <div>
                <p className="text-sm font-semibold text-slate-800">Allow Staff Roles to Download All Files</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Admins &amp; Super Admins can always view, download, and delete all uploaded files.
                </p>
              </div>
            </label>
          </div>

          {!form.tempUploadAllowAllCreatedRoles && (
            <div className="rounded-[8px] border border-slate-200 p-4 bg-[#F7F8FC]/50 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#3760F8]" />
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Select Specific Created Roles Allowed to Upload
                  </span>
                </div>
                <Link href="/roles" className="text-xs font-semibold text-[#3760F8] hover:underline">
                  Manage Access Roles
                </Link>
              </div>

              {staffRoles.length === 0 ? (
                <p className="text-xs text-slate-500">No custom staff roles found.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {staffRoles.map((role) => {
                    const id = String(role.id || role._id);
                    const checked = form.tempUploadAllowedRoleIds.includes(id);
                    return (
                      <label
                        key={id}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-[8px] border text-xs font-semibold cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#EEF2FF] border-[#C7D2FE] text-[#3760F8]'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-[#F7F8FC]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!canUpdate}
                          checked={checked}
                          onChange={() => toggleAllowedRole(id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-[#3760F8]"
                        />
                        <span className="truncate">{role.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Input
              label="Max File Size (MB)"
              type="number"
              min={1}
              max={250}
              disabled={!canUpdate}
              value={form.tempUploadMaxFileSizeMb}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  tempUploadMaxFileSizeMb: Math.max(1, Math.min(250, Number(e.target.value) || 50)),
                }))
              }
            />
            <Input
              label="Auto-Expiry Retention (Days)"
              type="number"
              min={1}
              max={90}
              disabled={!canUpdate}
              value={form.tempUploadRetentionDays}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  tempUploadRetentionDays: Math.max(1, Math.min(90, Number(e.target.value) || 7)),
                }))
              }
            />
          </div>

          <div className="rounded-[8px] bg-[#EEF2FF]/60 border border-[#C7D2FE] px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700">
            <ShieldCheck className="w-4 h-4 text-[#3760F8] mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold text-slate-900">Admin &amp; Role Access:</span>{' '}
              Super Admins &amp; Admins always have full upload, download, and delete access. You can also fine-tune{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.view</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.upload</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.download</code>, and{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.delete</code>{' '}
              per role in <Link href="/roles" className="text-[#3760F8] font-semibold underline">Access Roles</Link>.
            </div>
          </div>

          {canUpdate && (
            <div className="flex justify-end pt-2">
              <Button
                onClick={() => saveMutation.mutate(form)}
                loading={saveMutation.isPending}
                className="inline-flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                <span>Save Settings</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
