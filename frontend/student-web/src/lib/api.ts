import apiClient from './apiClient';

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1').replace(/\/api(\/v1)?\/?$/, '');
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
}

export const authApi = {
  login: async (identifier: string, password: string) => {
    const res = await apiClient.post('/auth/login', { identifier, password });
    return res.data.data;
  },

  me: async () => {
    const res = await apiClient.get('/auth/me');
    return res.data.data.user;
  },

  logout: async () => {
    await apiClient.post('/auth/logout');
  },

  refresh: async () => {
    const res = await apiClient.post('/auth/refresh');
    return res.data.data;
  },

  forgotPassword: async (email: string) => {
    const res = await apiClient.post('/auth/forgot-password', { email });
    return res.data.data;
  },

  resetPassword: async (token: string, newPassword: string) => {
    const res = await apiClient.post('/auth/reset-password', { token, newPassword });
    return res.data.data;
  },
};

export const contestApi = {
  joinBatch: async (batchCode: string) => {
    const res = await apiClient.post('/student/contests/join-batch', { batchCode });
    return res.data.data;
  },

  getAssigned: async () => {
    const res = await apiClient.get('/student/contests');
    return res.data.data;
  },

  getContest: async (contestId: string) => {
    const res = await apiClient.get(`/student/contests/${contestId}`);
    return res.data.data;
  },

  startAttempt: async (
    contestId: string,
    payload?: {
      rulesAccepted?: boolean;
      privacyAccepted?: boolean;
      baselineFaceDataUrl?: string;
      baselineFaceLeftDataUrl?: string;
      baselineFaceRightDataUrl?: string;
      baselineFaceUrl?: string;
      mediaVerified?: boolean;
    }
  ) => {
    const res = await apiClient.post(`/student/contests/${contestId}/start`, payload || {});
    return res.data.data;
  },

  getAttemptState: async (contestId: string) => {
    const res = await apiClient.get(`/student/contests/${contestId}/state`);
    return res.data.data;
  },

  saveAnswer: async (
    contestId: string,
    payload: {
      questionId: string;
      selectedOptions?: string[];
      textAnswer?: string;
      isMarkedForReview?: boolean;
      draftCode?: string;
      language?: string;
    }
  ) => {
    const res = await apiClient.post(`/student/contests/${contestId}/answers`, payload);
    return res.data.data;
  },

  runCode: async (
    contestId: string,
    payload: { questionId: string; code: string; language: string; customInput?: string }
  ) => {
    const res = await apiClient.post(`/student/contests/${contestId}/run`, payload, { timeout: 45000 });
    return res.data.data;
  },

  submitCode: async (
    contestId: string,
    payload: { questionId: string; code: string; language: string }
  ) => {
    const res = await apiClient.post(`/student/contests/${contestId}/submit-code`, payload, { timeout: 45000 });
    return res.data.data;
  },

  finishAttempt: async (contestId: string, reason: string = 'user_submit') => {
    const res = await apiClient.post(`/student/contests/${contestId}/finish`, {
      reason,
    });
    return res.data.data;
  },
};

export const leaderboardApi = {
  get: async (contestId: string) => {
    const res = await apiClient.get(`/leaderboard/${contestId}`);
    return res.data.data;
  },
};

export const proctorApi = {
  getUploadUrl: async (payload: {
    contestId: string;
    attemptId?: string;
    kind: 'baseline_face' | 'snapshot' | 'video_clip';
    contentType: string;
  }) => {
    const res = await apiClient.post('/proctor/upload-url', payload);
    return res.data.data as {
      mode: 'r2' | 'local_media';
      uploadUrl: string;
      key: string | null;
      bucket?: string;
    };
  },

  uploadMediaBlob: async (params: {
    contestId: string;
    attemptId?: string;
    kind: 'baseline_face' | 'snapshot' | 'video_clip';
    blob: Blob;
    contentType: string;
    filename?: string;
  }): Promise<{ key?: string; url?: string }> => {
    try {
      const presigned = await proctorApi.getUploadUrl({
        contestId: params.contestId,
        attemptId: params.attemptId,
        kind: params.kind,
        contentType: params.contentType,
      });

      if (presigned.mode === 'r2' && presigned.uploadUrl && presigned.key) {
        const putRes = await fetch(presigned.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': params.contentType },
          body: params.blob,
        });
        if (putRes.ok) {
          return { key: presigned.key };
        }
      }
    } catch {
      // Fallback below for image snapshots when direct-to-R2 PUT is unavailable
    }

    if (params.contentType.startsWith('image/') && params.blob.size <= 2.4 * 1024 * 1024) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Blob read failed'));
        reader.readAsDataURL(params.blob);
      });
      const res = await apiClient.post('/media/upload', {
        dataUrl,
        filename: params.filename || 'evidence.webp',
        purpose: params.kind,
      });
      return { url: res.data.data?.url };
    }

    return {};
  },

  logEvent: async (payload: {
    contestId: string;
    attemptId?: string;
    type: string;
    severity?: 'clean' | 'low' | 'medium' | 'high';
    evidenceKey?: string;
    evidenceUrl?: string;
    clipKey?: string;
    clipUrl?: string;
    clipBeforeKey?: string;
    clipBeforeUrl?: string;
    clipAfterKey?: string;
    clipAfterUrl?: string;
    details?: Record<string, any>;
  }) => {
    const res = await apiClient.post('/proctor/events', payload);
    return res.data.data;
  },

  attachClip: async (payload: {
    eventIds: string[];
    clipBeforeKey?: string;
    clipBeforeUrl?: string;
    clipAfterKey?: string;
    clipAfterUrl?: string;
  }) => {
    const res = await apiClient.post('/proctor/events/attach-clip', payload);
    return res.data.data;
  },
};

export interface StudentPublicSettings {
  tempUploadEnabled: boolean;
  tempUploadAllowStudentUploads: boolean;
  tempUploadAllowStudentDelete: boolean;
  tempUploadMaxFileSizeMb: number;
  tempUploadRetentionDays: number;
}

export interface StudentTempUploadItem {
  id: string;
  key: string;
  storageMode: 'r2' | 'local';
  filename: string;
  relativePath: string;
  folderName?: string | null;
  folderGroupId?: string | null;
  contentType: string;
  sizeBytes: number;
  note?: string;
  createdAt: string;
  expiresAt: string;
}

function triggerStudentBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const studentSettingsApi = {
  getPublic: async (): Promise<StudentPublicSettings> => {
    const res = await apiClient.get('/settings/public');
    return res.data.data;
  },
};

export const studentTempUploadsApi = {
  list: async (search?: string) => {
    const res = await apiClient.get('/temp-uploads', {
      params: search ? { search } : undefined,
    });
    return res.data.data as { items: StudentTempUploadItem[]; settings: StudentPublicSettings };
  },
  presign: async (payload: {
    filename: string;
    relativePath?: string;
    folderName?: string;
    folderGroupId?: string;
    contentType?: string;
    sizeBytes: number;
    note?: string;
  }) => {
    const res = await apiClient.post('/temp-uploads/presign', payload);
    return res.data.data as {
      mode: 'r2' | 'local';
      uploadId: string;
      key: string;
      uploadUrl: string;
      contentType: string;
      filename: string;
      relativePath: string;
      folderName?: string | null;
    };
  },
  uploadBinary: async (
    presigned: { mode: 'r2' | 'local'; uploadUrl: string; contentType: string },
    file: File,
    onProgress?: (pct: number) => void
  ) => {
    if (presigned.mode === 'r2') {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', presigned.uploadUrl, true);
        xhr.setRequestHeader('Content-Type', presigned.contentType || 'application/octet-stream');
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && onProgress) {
            onProgress(Math.round((ev.loaded / ev.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`R2 upload failed (${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error('Network error during file upload'));
        xhr.send(file);
      });
      return;
    }

    await apiClient.put(presigned.uploadUrl, file, {
      headers: { 'Content-Type': 'application/octet-stream' },
      timeout: 300000,
      onUploadProgress: (ev) => {
        if (ev.total && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      },
    });
  },
  confirm: async (payload: {
    uploadId: string;
    key: string;
    storageMode: 'r2' | 'local';
    filename: string;
    relativePath?: string;
    folderName?: string;
    folderGroupId?: string;
    contentType?: string;
    sizeBytes: number;
    note?: string;
  }) => {
    const res = await apiClient.post('/temp-uploads/confirm', payload);
    return res.data.data as StudentTempUploadItem;
  },
  downloadFile: async (id: string, fallbackName = 'download') => {
    const res = await apiClient.get(`/temp-uploads/${id}/download`);
    const info = res.data.data as { mode: 'r2' | 'local'; downloadUrl?: string; downloadPath?: string; filename: string };
    if (info.mode === 'r2' && info.downloadUrl) {
      const a = document.createElement('a');
      a.href = info.downloadUrl;
      a.download = info.filename || fallbackName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    if (info.downloadPath) {
      const blobRes = await apiClient.get(info.downloadPath, { responseType: 'blob', timeout: 300000 });
      triggerStudentBlobDownload(blobRes.data, info.filename || fallbackName);
    }
  },
  downloadFolderZip: async (folderGroupId: string, folderName = 'folder') => {
    const res = await apiClient.get(`/temp-uploads/folder/${folderGroupId}/download`, {
      responseType: 'blob',
      timeout: 300000,
    });
    triggerStudentBlobDownload(res.data, `${folderName}.zip`);
  },
  deleteFile: async (id: string) => {
    const res = await apiClient.delete(`/temp-uploads/${id}`);
    return res.data.data;
  },
  deleteFolder: async (folderGroupId: string) => {
    const res = await apiClient.delete(`/temp-uploads/folder/${folderGroupId}`);
    return res.data.data;
  },
};
