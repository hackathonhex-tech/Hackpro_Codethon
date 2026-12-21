'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsApi, type SiteSettings } from '@/lib/api';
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
} from 'lucide-react';

export default function AdminSettingsPage() {
  const qc = useQueryClient();
  const { hasPermission } = useAdminAuthStore();
  const canUpdate = hasPermission('settings.update');

  const { data: settings, isLoading } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: settingsApi.get,
  });

  const [form, setForm] = useState<SiteSettings>({
    tempUploadEnabled: false,
    tempUploadAllowStudentUploads: true,
    tempUploadAllowStudentDelete: false,
    tempUploadMaxFileSizeMb: 50,
    tempUploadRetentionDays: 7,
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (settings) {
      setForm({
        tempUploadEnabled: Boolean(settings.tempUploadEnabled),
        tempUploadAllowStudentUploads: Boolean(settings.tempUploadAllowStudentUploads),
        tempUploadAllowStudentDelete: Boolean(settings.tempUploadAllowStudentDelete),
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
          ? 'Settings saved — Temporary File Upload pages are now VISIBLE across Admin & Student portals.'
          : 'Settings saved — Temporary File Upload pages are now HIDDEN across portals.',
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
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Platform Settings</h1>
              <p className="text-sm text-slate-500">
                Control temporary features, upload limits, and role-based portal visibility.
              </p>
            </div>
          </div>
        </div>

        {form.tempUploadEnabled && hasPermission('temp_uploads.view') && (
          <Link
            href="/temp-uploads"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3760F8] hover:bg-[#254EDB] text-white text-sm font-semibold shadow-xs transition-all"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Open Temp File Hub</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border text-sm font-medium ${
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
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
          <Lock className="w-4 h-4 shrink-0" />
          <span>Read-only view: your role has settings.view but not settings.update permission.</span>
        </div>
      )}

      {/* Master Temporary Feature Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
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
                When turned ON, the Temporary Upload page &amp; bottom links are shown in the Student Portal and Admin Sidebar (accepting Excel, PDF, ZIP, folders, and all file formats). Turn OFF to hide the feature completely.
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

        {/* Granular Configuration */}
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canUpdate}
                checked={form.tempUploadAllowStudentUploads}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tempUploadAllowStudentUploads: e.target.checked }))
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#3760F8] focus:ring-[#3760F8]"
              />
              <div>
                <p className="text-sm font-semibold text-slate-800">Allow Student Uploads</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Logged-in students can upload files &amp; folders from the Student Portal footer and /upload page.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canUpdate}
                checked={form.tempUploadAllowStudentDelete}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tempUploadAllowStudentDelete: e.target.checked }))
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#3760F8] focus:ring-[#3760F8]"
              />
              <div>
                <p className="text-sm font-semibold text-slate-800">Allow Students to Delete Own Files</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Leave unchecked to restrict deletion strictly to Administrators (temp_uploads.delete role).
                </p>
              </div>
            </label>
          </div>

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

          <div className="rounded-xl bg-[#EEF2FF]/60 border border-[#C7D2FE] px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700">
            <ShieldCheck className="w-4 h-4 text-[#3760F8] mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold text-slate-900">Role-Based Access:</span>{' '}
              Super Admins &amp; Admins have full access. Custom staff sub-roles can be granted granular{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.view</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.upload</code>,{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.download</code>, and{' '}
              <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">temp_uploads.delete</code>{' '}
              permissions inside <Link href="/roles" className="text-[#3760F8] font-semibold underline">Access Roles</Link>.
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
