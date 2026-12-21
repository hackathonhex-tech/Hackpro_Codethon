'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tempUploadsApi, settingsApi, type TempUploadItem } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { useAdminAuthStore } from '@/store/adminAuthStore';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Spinner } from '@/components/ui/Spinner';
import {
  UploadCloud,
  FolderUp,
  File as FileIcon,
  Folder,
  Download,
  Trash2,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Settings,
  FileSpreadsheet,
  FileArchive,
  FileText,
  Clock,
} from 'lucide-react';

interface QueuedFile {
  file: File;
  relativePath: string;
  folderName?: string;
}

interface UploadProgressItem {
  name: string;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  error?: string;
}

function formatBytes(bytes: number) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function getFileIcon(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    return <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />;
  }
  if (lower.endsWith('.zip') || lower.endsWith('.rar') || lower.endsWith('.7z') || lower.endsWith('.tar.gz')) {
    return <FileArchive className="w-4 h-4 text-amber-600 shrink-0" />;
  }
  if (lower.endsWith('.pdf') || lower.endsWith('.doc') || lower.endsWith('.docx')) {
    return <FileText className="w-4 h-4 text-rose-600 shrink-0" />;
  }
  return <FileIcon className="w-4 h-4 text-[#3760F8] shrink-0" />;
}

async function readDroppedEntries(dataTransfer: DataTransfer): Promise<QueuedFile[]> {
  const result: QueuedFile[] = [];

  async function walkEntry(entry: any, prefix = '', rootFolderName?: string): Promise<void> {
    if (!entry) return;
    if (entry.isFile) {
      const file: File = await new Promise((resolve, reject) => entry.file(resolve, reject));
      const rel = prefix ? `${prefix}/${file.name}` : file.name;
      result.push({
        file,
        relativePath: rel,
        folderName: rootFolderName,
      });
    } else if (entry.isDirectory) {
      const folderRoot = rootFolderName || entry.name;
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      const reader = entry.createReader();
      const readBatch = (): Promise<any[]> =>
        new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      let batch: any[] = [];
      do {
        batch = await readBatch();
        for (const child of batch) {
          await walkEntry(child, nextPrefix, folderRoot);
        }
      } while (batch.length > 0);
    }
  }

  const items = Array.from(dataTransfer.items || []);
  const entries = items.map((it) => (it as any).webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length > 0) {
    for (const entry of entries) {
      await walkEntry(entry);
    }
    return result;
  }

  return Array.from(dataTransfer.files || []).map((file) => ({
    file,
    relativePath: (file as any).webkitRelativePath || file.name,
  }));
}

export default function AdminTempUploadsPage() {
  const qc = useQueryClient();
  const { hasPermission } = useAdminAuthStore();
  const canView = hasPermission('temp_uploads.view');
  const canUpload = hasPermission('temp_uploads.upload');
  const canDownload = hasPermission('temp_uploads.download');
  const canDelete = hasPermission('temp_uploads.delete');
  const canAccessSettings = hasPermission('settings.view');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'admin' | 'folders'>('all');
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadProgressItem[]>([]);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'file' | 'folder';
    id: string;
    label: string;
  } | null>(null);

  const { data: publicSettings, isLoading: settingsLoading } = useQuery({
    queryKey: ['public-settings'],
    queryFn: settingsApi.getPublic,
  });

  const featureEnabled = Boolean(publicSettings?.tempUploadEnabled);

  const { data: listData, isLoading: listLoading, refetch } = useQuery({
    queryKey: ['admin-temp-uploads', search],
    queryFn: () => tempUploadsApi.list({ search: search.trim() || undefined }),
    enabled: featureEnabled && canView,
  });

  const items: TempUploadItem[] = useMemo(() => listData?.items || [], [listData]);

  const filteredItems = useMemo(() => {
    if (roleFilter === 'student') return items.filter((i) => i.uploaderRoleType === 'student');
    if (roleFilter === 'admin') return items.filter((i) => i.uploaderRoleType === 'admin');
    if (roleFilter === 'folders') return items.filter((i) => Boolean(i.folderGroupId));
    return items;
  }, [items, roleFilter]);

  const { folders, standaloneFiles } = useMemo(() => {
    const folderMap = new Map<string, { folderGroupId: string; folderName: string; files: TempUploadItem[] }>();
    const standalone: TempUploadItem[] = [];

    for (const item of filteredItems) {
      if (item.folderGroupId) {
        const existing = folderMap.get(item.folderGroupId);
        if (existing) {
          existing.files.push(item);
        } else {
          folderMap.set(item.folderGroupId, {
            folderGroupId: item.folderGroupId,
            folderName: item.folderName || 'Uploaded Folder',
            files: [item],
          });
        }
      } else {
        standalone.push(item);
      }
    }

    return {
      folders: Array.from(folderMap.values()),
      standaloneFiles: standalone,
    };
  }, [filteredItems]);

  const stats = useMemo(() => {
    const totalBytes = items.reduce((acc, i) => acc + (i.sizeBytes || 0), 0);
    const studentCount = items.filter((i) => i.uploaderRoleType === 'student').length;
    const adminCount = items.filter((i) => i.uploaderRoleType === 'admin').length;
    return { total: items.length, studentCount, adminCount, totalBytes };
  }, [items]);

  const uploadQueuedFiles = async (queued: QueuedFile[]) => {
    if (!queued.length) return;
    setBannerMsg(null);
    const folderGroupMap = new Map<string, string>();

    setUploadQueue(
      queued.map((q) => ({
        name: q.relativePath || q.file.name,
        progress: 0,
        status: 'uploading',
      }))
    );

    let successCount = 0;
    let failCount = 0;

    for (let idx = 0; idx < queued.length; idx++) {
      const q = queued[idx];
      let folderName = q.folderName;
      if (!folderName && q.relativePath.includes('/')) {
        folderName = q.relativePath.split('/')[0];
      }
      let folderGroupId: string | undefined;
      if (folderName) {
        if (!folderGroupMap.has(folderName)) {
          folderGroupMap.set(
            folderName,
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `fld_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
          );
        }
        folderGroupId = folderGroupMap.get(folderName);
      }

      try {
        const presigned = await tempUploadsApi.presign({
          filename: q.file.name,
          relativePath: q.relativePath,
          folderName,
          folderGroupId,
          contentType: q.file.type || 'application/octet-stream',
          sizeBytes: q.file.size,
          note: note.trim() || undefined,
        });

        await tempUploadsApi.uploadBinary(presigned, q.file, (pct) => {
          setUploadQueue((prev) =>
            prev.map((row, rIdx) => (rIdx === idx ? { ...row, progress: pct } : row))
          );
        });

        await tempUploadsApi.confirm({
          uploadId: presigned.uploadId,
          key: presigned.key,
          storageMode: presigned.mode,
          filename: q.file.name,
          relativePath: q.relativePath,
          folderName,
          folderGroupId,
          contentType: presigned.contentType,
          sizeBytes: q.file.size,
          note: note.trim() || undefined,
        });

        successCount++;
        setUploadQueue((prev) =>
          prev.map((row, rIdx) => (rIdx === idx ? { ...row, progress: 100, status: 'done' } : row))
        );
      } catch (err) {
        failCount++;
        const msg = getErrorMessage(err, 'Upload failed');
        setUploadQueue((prev) =>
          prev.map((row, rIdx) => (rIdx === idx ? { ...row, status: 'error', error: msg } : row))
        );
      }
    }

    qc.invalidateQueries({ queryKey: ['admin-temp-uploads'] });
    if (successCount > 0 && failCount === 0) {
      setBannerMsg({ type: 'success', text: `Uploaded ${successCount} file(s) successfully.` });
      setNote('');
    } else if (failCount > 0) {
      setBannerMsg({
        type: 'error',
        text: `Uploaded ${successCount} file(s), ${failCount} failed. Check item errors below.`,
      });
    }
  };

  const deleteMutation = useMutation({
    mutationFn: async (target: { type: 'file' | 'folder'; id: string }) => {
      if (target.type === 'folder') {
        return tempUploadsApi.deleteFolder(target.id);
      }
      return tempUploadsApi.deleteFile(target.id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-temp-uploads'] });
      setBannerMsg({ type: 'success', text: 'Deleted successfully.' });
      setDeleteTarget(null);
    },
    onError: (err) => {
      setBannerMsg({ type: 'error', text: getErrorMessage(err, 'Delete failed') });
      setDeleteTarget(null);
    },
  });

  const purgeMutation = useMutation({
    mutationFn: tempUploadsApi.purgeExpired,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['admin-temp-uploads'] });
      setBannerMsg({ type: 'success', text: `Purged ${res.purgedCount} expired file(s).` });
    },
    onError: (err) => {
      setBannerMsg({ type: 'error', text: getErrorMessage(err, 'Purge failed') });
    },
  });

  if (settingsLoading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[60vh]">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!featureEnabled) {
    return (
      <div className="p-8 max-w-2xl mx-auto mt-10 bg-white rounded-2xl border border-slate-200 shadow-xs text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
          <UploadCloud className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Temporary File Upload Hub is Turned OFF</h1>
        <p className="text-sm text-slate-500">
          This temporary feature is currently hidden across the Student and Admin portals. Enable it in Settings to activate uploads and downloads.
        </p>
        {canAccessSettings && (
          <Link
            href="/settings"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#3760F8] hover:bg-[#254EDB] text-white text-sm font-semibold"
          >
            <Settings className="w-4 h-4" />
            <span>Go to Settings</span>
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Temporary File Hub</h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
              Temporary Feature
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Upload or download Excel sheets, PDFs, ZIP archives, folders, and any file format shared across roles.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Refresh
          </Button>
          {canDelete && (
            <Button
              variant="outline"
              size="sm"
              loading={purgeMutation.isPending}
              onClick={() => purgeMutation.mutate()}
            >
              <Clock className="w-3.5 h-3.5 mr-1.5" />
              Purge Expired
            </Button>
          )}
          {canAccessSettings && (
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <Settings className="w-3.5 h-3.5" />
              Settings
            </Link>
          )}
        </div>
      </div>

      {bannerMsg && (
        <div
          className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border text-sm font-medium ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {bannerMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{bannerMsg.text}</span>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500 uppercase">Total Files</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{stats.total}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500 uppercase">Student Uploads</p>
          <p className="text-2xl font-extrabold text-[#3760F8] mt-1">{stats.studentCount}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500 uppercase">Admin / Staff Uploads</p>
          <p className="text-2xl font-extrabold text-emerald-600 mt-1">{stats.adminCount}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500 uppercase">Total Storage</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{formatBytes(stats.totalBytes)}</p>
        </div>
      </div>

      {/* Upload Dropzone (role-gated) */}
      {canUpload && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Upload Files or Entire Folder</h2>
              <p className="text-xs text-slate-500">
                Supports all formats (Excel, PDF, ZIP, images, code, docs, binaries) up to{' '}
                {publicSettings?.tempUploadMaxFileSizeMb || 50} MB per file.
              </p>
            </div>
            <input
              type="text"
              placeholder="Optional description or label..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full sm:w-72 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30 focus:border-[#3760F8]"
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setIsDragging(false);
              const dropped = await readDroppedEntries(e.dataTransfer);
              await uploadQueuedFiles(dropped);
            }}
            className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
              isDragging
                ? 'border-[#3760F8] bg-[#EEF2FF]/60'
                : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
            }`}
          >
            <UploadCloud className="w-8 h-8 mx-auto text-[#3760F8] mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              Drag &amp; drop any files or folders here
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Excel (.xlsx, .csv), PDF, ZIP archives, source folders, documents, and more
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []).map((file) => ({
                    file,
                    relativePath: file.name,
                  }));
                  e.target.value = '';
                  await uploadQueuedFiles(files);
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                // @ts-expect-error non-standard folder selection attribute
                webkitdirectory=""
                directory=""
                className="hidden"
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []).map((file) => {
                    const rel = (file as any).webkitRelativePath || file.name;
                    const folderName = rel.includes('/') ? rel.split('/')[0] : 'Uploaded Folder';
                    return { file, relativePath: rel, folderName };
                  });
                  e.target.value = '';
                  await uploadQueuedFiles(files);
                }}
              />
              <Button size="sm" onClick={() => fileInputRef.current?.click()}>
                <FileIcon className="w-3.5 h-3.5 mr-1.5" />
                Select Files
              </Button>
              <Button variant="outline" size="sm" onClick={() => folderInputRef.current?.click()}>
                <FolderUp className="w-3.5 h-3.5 mr-1.5" />
                Select Folder
              </Button>
            </div>
          </div>

          {uploadQueue.length > 0 && (
            <div className="space-y-2 max-h-44 overflow-y-auto pt-1">
              {uploadQueue.map((u, i) => (
                <div key={`${u.name}-${i}`} className="flex items-center gap-3 text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80">
                  <span className="truncate flex-1 font-medium text-slate-700">{u.name}</span>
                  <div className="w-28 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        u.status === 'error' ? 'bg-rose-500' : u.status === 'done' ? 'bg-emerald-500' : 'bg-[#3760F8]'
                      }`}
                      style={{ width: `${u.progress}%` }}
                    />
                  </div>
                  <span className="w-16 text-right font-mono text-[11px] text-slate-500">
                    {u.status === 'error' ? 'Failed' : `${u.progress}%`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter & Repository Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Uploads' },
                { id: 'student', label: 'Students' },
                { id: 'admin', label: 'Admin / Staff' },
                { id: 'folders', label: 'Folders' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setRoleFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  roleFilter === tab.id
                    ? 'bg-[#EEF2FF] text-[#3760F8]'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search filename, folder, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30 focus:border-[#3760F8]"
            />
          </div>
        </div>

        {listLoading ? (
          <div className="p-10 flex justify-center">
            <Spinner />
          </div>
        ) : folders.length === 0 && standaloneFiles.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No temporary files uploaded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {/* Grouped Folders */}
            {folders.map((grp) => {
              const first = grp.files[0];
              const totalFolderBytes = grp.files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
              const isOpen = Boolean(expandedFolders[grp.folderGroupId]);
              return (
                <div key={grp.folderGroupId} className="bg-slate-50/40">
                  <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFolders((prev) => ({
                          ...prev,
                          [grp.folderGroupId]: !prev[grp.folderGroupId],
                        }))
                      }
                      className="flex items-center gap-3 text-left min-w-0 flex-1"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
                        <Folder className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {grp.folderName}{' '}
                          <span className="text-xs font-medium text-slate-500">
                            ({grp.files.length} files · {formatBytes(totalFolderBytes)})
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          Uploaded by <span className="font-semibold text-slate-700">{first.uploaderName}</span> (
                          {first.uploaderRole}) · {new Date(first.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {canDownload && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => tempUploadsApi.downloadFolderZip(grp.folderGroupId, grp.folderName)}
                        >
                          <Download className="w-3.5 h-3.5 mr-1.5" />
                          Download ZIP
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-rose-600 border-rose-200 hover:bg-rose-50"
                          onClick={() =>
                            setDeleteTarget({
                              type: 'folder',
                              id: grp.folderGroupId,
                              label: `${grp.folderName} (${grp.files.length} files)`,
                            })
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          Delete
                        </Button>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="pl-14 pr-5 pb-3 space-y-1.5">
                      {grp.files.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white border border-slate-200/80 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {getFileIcon(f.filename)}
                            <span className="truncate font-medium text-slate-700">{f.relativePath || f.filename}</span>
                            <span className="text-slate-400 shrink-0">{formatBytes(f.sizeBytes)}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {canDownload && (
                              <button
                                onClick={() => tempUploadsApi.downloadFile(f.id, f.filename)}
                                className="text-[#3760F8] hover:underline font-semibold"
                              >
                                Download
                              </button>
                            )}
                            {canDelete && (
                              <button
                                onClick={() =>
                                  setDeleteTarget({ type: 'file', id: f.id, label: f.filename })
                                }
                                className="text-rose-600 hover:underline font-semibold"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Standalone Files */}
            {standaloneFiles.map((file) => (
              <div key={file.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                    {getFileIcon(file.filename)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 truncate">{file.filename}</p>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          file.uploaderRoleType === 'student'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {file.uploaderRole}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {file.uploaderName} ({file.uploaderEmail || 'N/A'}) · {formatBytes(file.sizeBytes)} ·{' '}
                      {new Date(file.createdAt).toLocaleString()}
                      {file.note ? ` · "${file.note}"` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canDownload && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => tempUploadsApi.downloadFile(file.id, file.filename)}
                    >
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                      Download
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-rose-600 border-rose-200 hover:bg-rose-50"
                      onClick={() =>
                        setDeleteTarget({ type: 'file', id: file.id, label: file.filename })
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.type === 'folder' ? 'Delete Uploaded Folder?' : 'Delete Uploaded File?'}
        message={`Are you sure you want to permanently delete "${deleteTarget?.label}"? This removes it from object storage and cannot be undone.`}
        confirmLabel="Delete Permanently"
        danger
        loading={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate({ type: deleteTarget.type, id: deleteTarget.id });
        }}
      />
    </div>
  );
}
