'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/authStore';
import { studentSettingsApi, studentTempUploadsApi, type StudentTempUploadItem } from '@/lib/api';
import { Button } from '@/components/ui/Button';

function getErrorMessage(err: any, fallback = 'An unexpected error occurred'): string {
  if (!err) return fallback;
  return (
    err?.response?.data?.error?.message ||
    err?.response?.data?.message ||
    err?.message ||
    fallback
  );
}
import { Spinner } from '@/components/ui/Spinner';
import {
  ArrowLeft,
  UploadCloud,
  FolderUp,
  File as FileIcon,
  Folder,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Lock,
  FileSpreadsheet,
  FileArchive,
  FileText,
  ChevronDown,
  ChevronRight,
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
  if (lower.endsWith('.zip') || lower.endsWith('.rar') || lower.endsWith('.7z')) {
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
      result.push({ file, relativePath: rel, folderName: rootFolderName });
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

export default function StudentTempUploadPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { isAuthenticated, isLoading: authLoading, initAuth } = useAuthStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [note, setNote] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadProgressItem[]>([]);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace('/login');
    }
  }, [authLoading, isAuthenticated, router]);

  const { data: settings, isLoading: settingsLoading } = useQuery({
    queryKey: ['student-public-settings'],
    queryFn: studentSettingsApi.getPublic,
    enabled: isAuthenticated,
  });

  const enabled = Boolean(settings?.tempUploadEnabled);
  const allowUpload = Boolean(settings?.tempUploadAllowStudentUploads);
  const allowDelete = Boolean(settings?.tempUploadAllowStudentDelete);

  const { data: listData, isLoading: listLoading } = useQuery({
    queryKey: ['student-temp-uploads'],
    queryFn: () => studentTempUploadsApi.list(),
    enabled: isAuthenticated && enabled,
  });

  const items: StudentTempUploadItem[] = useMemo(() => listData?.items || [], [listData]);

  const { folders, standaloneFiles } = useMemo(() => {
    const folderMap = new Map<string, { folderGroupId: string; folderName: string; files: StudentTempUploadItem[] }>();
    const standalone: StudentTempUploadItem[] = [];
    for (const item of items) {
      if (item.folderGroupId) {
        const grp = folderMap.get(item.folderGroupId);
        if (grp) grp.files.push(item);
        else {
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
    return { folders: Array.from(folderMap.values()), standaloneFiles: standalone };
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
        const presigned = await studentTempUploadsApi.presign({
          filename: q.file.name,
          relativePath: q.relativePath,
          folderName,
          folderGroupId,
          contentType: q.file.type || 'application/octet-stream',
          sizeBytes: q.file.size,
          note: note.trim() || undefined,
        });

        await studentTempUploadsApi.uploadBinary(presigned, q.file, (pct) => {
          setUploadQueue((prev) =>
            prev.map((row, rIdx) => (rIdx === idx ? { ...row, progress: pct } : row))
          );
        });

        await studentTempUploadsApi.confirm({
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

    qc.invalidateQueries({ queryKey: ['student-temp-uploads'] });
    if (successCount > 0 && failCount === 0) {
      setBannerMsg({ type: 'success', text: `Uploaded ${successCount} file(s) successfully.` });
      setNote('');
    } else if (failCount > 0) {
      setBannerMsg({ type: 'error', text: `Uploaded ${successCount} file(s), ${failCount} failed.` });
    }
  };

  const deleteMutation = useMutation({
    mutationFn: async (target: { type: 'file' | 'folder'; id: string }) => {
      if (target.type === 'folder') return studentTempUploadsApi.deleteFolder(target.id);
      return studentTempUploadsApi.deleteFile(target.id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['student-temp-uploads'] });
      setBannerMsg({ type: 'success', text: 'Deleted successfully.' });
    },
    onError: (err) => {
      setBannerMsg({ type: 'error', text: getErrorMessage(err, 'Delete failed') });
    },
  });

  if (authLoading || settingsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated) return null;

  if (!enabled) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">Temporary Upload Page Unavailable</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            This temporary feature is currently turned OFF by the administrator.
          </p>
          <Button variant="outline" onClick={() => router.push('/dashboard')}>
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Back to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/dashboard')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-xl hover:bg-slate-100 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Dashboard
            </button>
            <div className="h-4 w-px bg-slate-200" />
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900">Temporary File Upload</h1>
          </div>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#EEF2FF] text-[#3760F8] border border-[#C7D2FE]">
            All Formats Accepted
          </span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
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

        {/* Upload Section */}
        {allowUpload ? (
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Upload Files or Folder</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Accepted: Excel (.xlsx/.csv), PDF, ZIP/RAR, folders, docs, code, or any file format (max{' '}
                  {settings?.tempUploadMaxFileSizeMb || 50} MB per file).
                </p>
              </div>
              <input
                type="text"
                placeholder="Optional note or description..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full sm:w-64 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#3760F8]/30 focus:border-[#3760F8]"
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
              className={`border-2 border-dashed rounded-2xl p-8 text-center transition-colors ${
                isDragging
                  ? 'border-[#3760F8] bg-[#EEF2FF]/60'
                  : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
              }`}
            >
              <UploadCloud className="w-10 h-10 mx-auto text-[#3760F8] mb-3" />
              <p className="text-sm font-bold text-slate-800">
                Drag &amp; drop files or folders here
              </p>
              <p className="text-xs text-slate-500 mt-1 mb-5">
                Files are securely uploaded and available to authorized administrators for download.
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
              <div className="space-y-2 max-h-44 overflow-y-auto">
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
        ) : (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 font-medium">
            Student uploads are currently paused by administrator, though you can still view your uploaded files below.
          </div>
        )}

        {/* My Uploaded Files & Folders */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900">
              My Uploaded Files ({items.length})
            </h2>
            {!allowDelete && items.length > 0 && (
              <span className="text-[11px] text-slate-400 font-medium">
                Deletion is restricted to Administrators
              </span>
            )}
          </div>

          {listLoading ? (
            <div className="p-8 flex justify-center">
              <Spinner />
            </div>
          ) : folders.length === 0 && standaloneFiles.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              You haven&apos;t uploaded any temporary files yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {folders.map((grp) => {
                const isOpen = Boolean(expandedFolders[grp.folderGroupId]);
                const totalBytes = grp.files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
                return (
                  <div key={grp.folderGroupId} className="bg-slate-50/40">
                    <div className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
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
                        <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
                          <Folder className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {grp.folderName}{' '}
                            <span className="text-xs font-medium text-slate-500">
                              ({grp.files.length} files · {formatBytes(totalBytes)})
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {new Date(grp.files[0].createdAt).toLocaleString()}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            studentTempUploadsApi.downloadFolderZip(grp.folderGroupId, grp.folderName)
                          }
                        >
                          <Download className="w-3.5 h-3.5 mr-1.5" />
                          Download ZIP
                        </Button>
                        {allowDelete && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-rose-600 border-rose-200 hover:bg-rose-50"
                            onClick={() =>
                              deleteMutation.mutate({ type: 'folder', id: grp.folderGroupId })
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {isOpen && (
                      <div className="pl-14 pr-6 pb-3 space-y-1.5">
                        {grp.files.map((f) => (
                          <div
                            key={f.id}
                            className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white border border-slate-200/80 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {getFileIcon(f.filename)}
                              <span className="truncate font-medium text-slate-700">
                                {f.relativePath || f.filename}
                              </span>
                              <span className="text-slate-400 shrink-0">{formatBytes(f.sizeBytes)}</span>
                            </div>
                            <button
                              onClick={() => studentTempUploadsApi.downloadFile(f.id, f.filename)}
                              className="text-[#3760F8] hover:underline font-semibold shrink-0"
                            >
                              Download
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {standaloneFiles.map((file) => (
                <div key={file.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                      {getFileIcon(file.filename)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{file.filename}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatBytes(file.sizeBytes)} · {new Date(file.createdAt).toLocaleString()}
                        {file.note ? ` · "${file.note}"` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => studentTempUploadsApi.downloadFile(file.id, file.filename)}
                    >
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                      Download
                    </Button>
                    {allowDelete && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-rose-600 border-rose-200 hover:bg-rose-50"
                        onClick={() => deleteMutation.mutate({ type: 'file', id: file.id })}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
