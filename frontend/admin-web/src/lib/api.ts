import apiClient from './apiClient';

export const adminAuthApi = {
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
};

export const contestsApi = {
  list: async (params?: { status?: string; page?: number; limit?: number; search?: string; mode?: 'contest' | 'assessment_drive'; companyId?: string }) => {
    const res = await apiClient.get('/contests', { params });
    return res.data;
  },
  get: async (id: string) => {
    const res = await apiClient.get(`/contests/${id}`);
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/contests', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/contests/${id}`, data);
    return res.data.data;
  },
  adjustTiming: async (id: string, extensionMinutes: number, reason: string) => {
    const res = await apiClient.post(`/contests/${id}/timing`, { extensionMinutes, reason });
    return res.data.data;
  },
  duplicate: async (id: string) => {
    const res = await apiClient.post(`/contests/${id}/duplicate`);
    return res.data.data;
  },
  toggleStatus: async (id: string, isTurnedOff: boolean) => {
    const res = await apiClient.patch(`/contests/${id}/toggle-status`, { isTurnedOff });
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/contests/${id}`);
  },
  getSebConfigUrl: (id: string) => {
    const base = String(apiClient.defaults.baseURL || 'http://localhost:5000/api/v1').replace(/\/+$/, '');
    return `${base}/seb/config/${id}`;
  },
  getFeedback: async (id: string) => {
    const res = await apiClient.get(`/contests/${id}/feedback`);
    return res.data.data as {
      contestId: string;
      contestTitle: string;
      mode: string;
      feedbackEnabled: boolean;
      totalResponses: number;
      summary: Record<string, Record<string, number>>;
      feedbacks: any[];
    };
  },
};

export const participantsApi = {
  list: async (params?: { search?: string; page?: number; limit?: number; teamId?: string; contestId?: string }) => {
    const res = await apiClient.get('/participants', { params });
    return res.data;
  },
  get: async (id: string) => {
    const res = await apiClient.get(`/participants/${id}`);
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/participants', data);
    return res.data.data;
  },
  importCsv: async (csv: string, contestId?: string) => {
    const res = await apiClient.post(
      '/participants/import',
      { csv, ...(contestId && contestId !== 'all' ? { contestId } : {}) },
      { timeout: 180000 }
    );
    return res.data.data;
  },
  exportCsv: async (contestId?: string) => {
    const res = await apiClient.get('/participants/export', {
      params: contestId && contestId !== 'all' ? { contestId } : undefined,
      responseType: 'blob',
    });
    return res.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/participants/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string, contestId?: string) => {
    await apiClient.delete(`/participants/${id}`, {
      params: contestId && contestId !== 'all' ? { contestId } : undefined,
    });
  },
  deleteAll: async (contestId?: string) => {
    const res = await apiClient.delete('/participants/all', {
      params: contestId && contestId !== 'all' ? { contestId } : undefined,
    });
    return res.data.data;
  },
};

export const teamsApi = {
  list: async () => {
    const res = await apiClient.get('/teams');
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/teams', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/teams/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/teams/${id}`);
  },
};

export const assignmentsApi = {
  getByContest: async (contestId: string) => {
    const res = await apiClient.get(`/assignments/${contestId}`);
    return res.data.data;
  },
  assign: async (
    contestId: string,
    participantIds: string[],
    teamIds: string[],
    options?: { sendInvitation?: boolean; templateId?: string; includeMeta?: boolean }
  ) => {
    const res = await apiClient.post('/assignments/assign', {
      contestId,
      participantIds,
      teamIds,
      includeMeta: options?.includeMeta ?? true,
      ...(options?.sendInvitation ? { sendInvitation: true } : {}),
      ...(options?.templateId ? { templateId: options.templateId } : {}),
    });
    return res.data.data;
  },
  unassign: async (contestId: string, participantId?: string, teamId?: string) => {
    const res = await apiClient.post('/assignments/unassign', { contestId, participantId, teamId });
    return res.data.data;
  },
};

export const sectionsApi = {
  getByContest: async (contestId: string) => {
    const res = await apiClient.get(`/sections/contest/${contestId}`);
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/sections', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/sections/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/sections/${id}`);
  },
};

export const questionsApi = {
  listAll: async (params?: { contestId?: string; type?: string; search?: string }) => {
    const res = await apiClient.get('/questions', { params });
    return res.data.data;
  },
  assignToContest: async (data: { contestId: string; sectionId?: string; questionIds: string[] }) => {
    const res = await apiClient.post('/questions/assign', data);
    return res.data.data;
  },
  getByContest: async (contestId: string) => {
    const res = await apiClient.get(`/questions/contest/${contestId}`);
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/questions', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/questions/${id}`, data);
    return res.data.data;
  },
  toggleDisplayFields: async (id: string, toggles: Record<string, boolean>) => {
    const res = await apiClient.patch(`/questions/${id}/toggles`, toggles);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/questions/${id}`);
  },
};

export const rubricsApi = {
  list: async () => {
    const res = await apiClient.get('/rubrics');
    return res.data.data;
  },
  get: async (id: string) => {
    const res = await apiClient.get(`/rubrics/${id}`);
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/rubrics', data);
    return res.data.data;
  },
  clone: async (id: string, name?: string) => {
    const res = await apiClient.post(`/rubrics/${id}/clone`, { name });
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/rubrics/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/rubrics/${id}`);
  },
};

export const questionBanksApi = {
  list: async () => {
    const res = await apiClient.get('/question-banks');
    return res.data.data;
  },
  get: async (id: string) => {
    const res = await apiClient.get(`/question-banks/${id}`);
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/question-banks', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/question-banks/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/question-banks/${id}`);
  },
};

export const questionStagesApi = {
  list: async () => {
    const res = await apiClient.get('/question-stages');
    return res.data.data;
  },
  get: async (id: string) => {
    const res = await apiClient.get(`/question-stages/${id}`);
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/question-stages', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/question-stages/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/question-stages/${id}`);
  },
};

export interface EmailTemplatePayload {
  templateId: string;
  subject: string;
  content: string;
  companyName?: string;
  assessmentDate?: string;
  startTime?: string;
  endTime?: string;
  durationText?: string;
  supportedOs?: string;
  sebGuideUrl?: string;
  sebDownloadUrl?: string;
  supportEmail?: string;
  supportPhone?: string;
  supportUrl?: string;
  companyWebsite?: string;
}

export const emailTemplatesApi = {
  list: async () => {
    const res = await apiClient.get('/email-templates');
    return res.data.data;
  },
  create: async (data: EmailTemplatePayload) => {
    const res = await apiClient.post('/email-templates', data);
    return res.data.data;
  },
  update: async (id: string, data: Partial<EmailTemplatePayload>) => {
    const res = await apiClient.patch(`/email-templates/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/email-templates/${id}`);
  },
};

export const invitationsApi = {
  getStatus: async (contestId: string, params?: { page?: number; limit?: number; search?: string; status?: string }) => {
    const res = await apiClient.get(`/contests/${contestId}/invitations`, { params });
    return res.data.data;
  },
  send: async (contestId: string, participantIds?: string[], templateId?: string) => {
    const res = await apiClient.post(`/contests/${contestId}/invitations/send`, {
      participantIds,
      ...(templateId ? { templateId } : {}),
    });
    return res.data;
  },
  resendFailed: async (contestId: string) => {
    const res = await apiClient.post(`/contests/${contestId}/invitations/resend-failed`);
    return res.data;
  },
};

export const attendanceApi = {
  getByContest: async (contestId: string, params?: any) => {
    const res = await apiClient.get(`/attendance/${contestId}`, { params });
    return res.data.data;
  },
  exportCsv: async (contestId: string) => {
    const res = await apiClient.get(`/attendance/${contestId}/export`, { responseType: 'blob' });
    return res.data;
  },
  mark: async (contestId: string, userId: string, status: string) => {
    const res = await apiClient.post(`/attendance/${contestId}/mark`, { userId, status });
    return res.data.data;
  },
};

export const proctoringApi = {
  getFeed: async (contestId: string) => {
    const res = await apiClient.get('/proctor/feed', { params: { contestId } });
    return res.data.data;
  },
  getAttemptEvents: async (attemptId: string) => {
    const res = await apiClient.get(`/proctor/attempt/${attemptId}`);
    return res.data.data;
  },
  getContestReports: async (
    contestId: string,
    params?: { page?: number; limit?: number; search?: string; risk?: string; includeMedia?: boolean }
  ) => {
    const res = await apiClient.get(`/proctor/reports/${contestId}`, { params });
    return res.data.data;
  },
  getCandidateReport: async (contestId: string, attemptOrUserId: string) => {
    const res = await apiClient.get(`/proctor/report/${contestId}/${attemptOrUserId}`);
    return res.data.data;
  },
  deleteCandidateReport: async (contestId: string, attemptOrUserId: string) => {
    const res = await apiClient.delete(`/proctor/report/${contestId}/${attemptOrUserId}`);
    return res.data.data;
  },
};

export const leaderboardApi = {
  get: async (contestId: string, params?: { page?: number; limit?: number; search?: string }) => {
    const res = await apiClient.get(`/leaderboard/${contestId}`, { params });
    return res.data.data;
  },
};

export const analyticsApi = {
  getDashboard: async (contestId?: string) => {
    const res = await apiClient.get('/analytics/dashboard', { params: { contestId } });
    return res.data.data;
  },
  exportCsv: async (contestId?: string) => {
    const res = await apiClient.get('/analytics/export', { params: { contestId }, responseType: 'blob' });
    return res.data;
  },
};

export const reportsApi = {
  get: async (contestId: string) => {
    const res = await apiClient.get(`/reports/${contestId}`);
    return res.data.data;
  },
  updateOverrides: async (contestId: string, overrides: any, note?: string) => {
    const res = await apiClient.post(`/reports/${contestId}/override`, { overrides, note });
    return res.data.data;
  },
  reset: async (contestId: string) => {
    const res = await apiClient.post(`/reports/${contestId}/reset`);
    return res.data.data;
  },
  exportCsv: async (contestId: string) => {
    const res = await apiClient.get(`/reports/${contestId}/export`, { responseType: 'blob' });
    return res.data;
  },
};

export const submissionsApi = {
  getLocked: async (params?: { contestId?: string; search?: string; page?: number; limit?: number } | string) => {
    const query = typeof params === 'string' ? { contestId: params } : params;
    const res = await apiClient.get('/submissions', { params: query });
    return res.data;
  },
  revoke: async (payload: { attemptId: string; reason: string; extensionMinutes?: number; resetAnswers?: boolean }) => {
    const res = await apiClient.post('/submissions/revoke', payload);
    return res.data.data;
  },
};

export const usersApi = {
  list: async (params?: any) => {
    const res = await apiClient.get('/users', { params: { limit: 1000, ...params } });
    return res.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/users', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/users/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/users/${id}`);
  },
};

export const companiesApi = {
  list: async () => {
    const res = await apiClient.get('/companies');
    return res.data.data;
  },
  create: async (data: { name: string; description?: string }) => {
    const res = await apiClient.post('/companies', data);
    return res.data.data;
  },
  update: async (id: string, data: { name?: string; description?: string; isActive?: boolean }) => {
    const res = await apiClient.patch(`/companies/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/companies/${id}`);
  },
};

export const rolesApi = {
  list: async (params?: { companyId?: string }) => {
    const res = await apiClient.get('/roles', { params });
    return res.data.data;
  },
  getPermissions: async () => {
    const res = await apiClient.get('/roles/permissions');
    return res.data.data;
  },
  create: async (data: any) => {
    const res = await apiClient.post('/roles', data);
    return res.data.data;
  },
  update: async (id: string, data: any) => {
    const res = await apiClient.patch(`/roles/${id}`, data);
    return res.data.data;
  },
  delete: async (id: string) => {
    await apiClient.delete(`/roles/${id}`);
  },
};

export const auditLogsApi = {
  list: async (limit = 100) => {
    const res = await apiClient.get('/audit-logs', { params: { limit } });
    return res.data.data;
  },
};

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1').replace(/\/api(\/v1)?\/?$/, '');
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
}

export const mediaApi = {
  upload: async (dataUrl: string, filename = 'question-image.png', purpose = 'question_image') => {
    const res = await apiClient.post('/media/upload', { dataUrl, filename, purpose });
    return res.data.data as { id: string; url: string; contentType: string; byteLength: number };
  },
};

export interface SiteSettings {
  id?: string;
  tempUploadEnabled: boolean;
  tempUploadAllowAllCreatedRoles: boolean;
  tempUploadAllowedRoleIds: string[];
  tempUploadAllowRoleDownload: boolean;
  tempUploadMaxFileSizeMb: number;
  tempUploadRetentionDays: number;
  updatedAt?: string | null;
}

export interface TempUploadItem {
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
  uploadedBy: string;
  uploaderName: string;
  uploaderEmail: string;
  uploaderRole: string;
  uploaderRoleId?: string | null;
  uploaderRoleType: 'admin' | 'staff';
  createdAt: string;
  expiresAt: string;
}

export const settingsApi = {
  getPublic: async (): Promise<SiteSettings> => {
    const res = await apiClient.get('/settings/public');
    return res.data.data;
  },
  get: async (): Promise<SiteSettings> => {
    const res = await apiClient.get('/settings');
    return res.data.data;
  },
  update: async (payload: Partial<SiteSettings>): Promise<SiteSettings> => {
    const res = await apiClient.patch('/settings', payload);
    return res.data.data;
  },
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const tempUploadsApi = {
  list: async (params?: { search?: string; roleType?: 'student' | 'admin'; includeExpired?: boolean }) => {
    const res = await apiClient.get('/temp-uploads', { params });
    return res.data.data as { items: TempUploadItem[]; settings: SiteSettings };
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
    return res.data.data as TempUploadItem;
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
      triggerBlobDownload(blobRes.data, info.filename || fallbackName);
    }
  },
  downloadFolderZip: async (folderGroupId: string, folderName = 'folder') => {
    const res = await apiClient.get(`/temp-uploads/folder/${folderGroupId}/download`, {
      responseType: 'blob',
      timeout: 300000,
    });
    triggerBlobDownload(res.data, `${folderName}.zip`);
  },
  deleteFile: async (id: string) => {
    const res = await apiClient.delete(`/temp-uploads/${id}`);
    return res.data.data;
  },
  deleteFolder: async (folderGroupId: string) => {
    const res = await apiClient.delete(`/temp-uploads/folder/${folderGroupId}`);
    return res.data.data;
  },
  purgeExpired: async () => {
    const res = await apiClient.post('/temp-uploads/purge-expired');
    return res.data.data as { purgedCount: number };
  },
};
