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
  login: async (identifier: string, password: string, batchCode?: string) => {
    const res = await apiClient.post('/auth/login', {
      identifier,
      password,
      ...(batchCode && batchCode.trim() ? { batchCode: batchCode.trim() } : {}),
    });
    return res.data.data;
  },

  me: async () => {
    const res = await apiClient.get('/auth/me');
    return res.data.data.user;
  },

  logout: async () => {
    const refreshToken =
      typeof window !== 'undefined' ? sessionStorage.getItem('refresh_token') : null;
    await apiClient.post('/auth/logout', refreshToken ? { refreshToken } : {});
  },

  refresh: async () => {
    const refreshToken =
      typeof window !== 'undefined' ? sessionStorage.getItem('refresh_token') : null;
    const res = await apiClient.post('/auth/refresh', refreshToken ? { refreshToken } : {});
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

  uploadProfilePhoto: async (dataUrl: string) => {
    const res = await apiClient.post('/auth/profile-photo', { dataUrl });
    return res.data.data as { profilePhotoUrl: string; avatarChoice: 'photo' };
  },

  updateAvatarPreference: async (avatarChoice: 'male' | 'female' | 'photo') => {
    const res = await apiClient.patch('/auth/avatar', { avatarChoice });
    return res.data.data as { avatarChoice: 'male' | 'female' | 'photo' };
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

  createSebLaunch: async (contestId: string) => {
    const portalUrl = typeof window !== 'undefined' ? window.location.origin : undefined;
    const res = await apiClient.post(`/seb/launch/${contestId}`, { portalUrl });
    return res.data.data as {
      launchToken: string;
      configKey: string;
      downloadUrl: string;
      deepLinkUrl: string;
    };
  },

  getSebInstallers: async () => {
    const res = await apiClient.get('/seb/installers');
    return res.data.data as {
      windows: {
        platform: 'windows';
        version: string;
        filename: string;
        url: string;
        sizeBytes: number | null;
        directFile: boolean;
      };
      macos: {
        platform: 'macos';
        version: string;
        filename: string;
        url: string;
        sizeBytes: number | null;
        directFile: boolean;
      };
      cachedAt?: string;
    };
  },

  getSebInstallerDownloadUrl: (platform: 'windows' | 'macos') => {
    const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1').replace(/\/+$/, '');
    return `${base}/seb/installers/download/${platform}`;
  },

  exchangeSebToken: async (
    sebToken: string,
    contestId: string,
    proof?: { detected?: boolean; sebConfigKeyHash?: string; sebPageUrl?: string }
  ) => {
    const res = await apiClient.post('/seb/exchange', {
      sebToken,
      contestId,
      sebDetected: proof?.detected,
      sebConfigKeyHash: proof?.sebConfigKeyHash,
      sebPageUrl: proof?.sebPageUrl,
    });
    return res.data.data as { user: any; accessToken: string; refreshToken?: string };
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
      baselineFaceSignature?: any;
      mediaVerified?: boolean;
      sebDetected?: boolean;
      sebConfigKeyHash?: string;
      sebPageUrl?: string;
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

  saveAnswersBatch: async (
    contestId: string,
    answers: {
      questionId: string;
      selectedOptions?: string[];
      textAnswer?: string;
      isMarkedForReview?: boolean;
      draftCode?: string;
      language?: string;
    }[]
  ) => {
    const res = await apiClient.post(`/student/contests/${contestId}/answers/batch`, { answers });
    return res.data.data as { savedCount: number; savedAt: string };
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

  advanceStage: async (contestId: string, reason: string = 'stage_submit') => {
    const res = await apiClient.post(`/student/contests/${contestId}/stages/advance`, {
      reason,
    });
    return res.data.data;
  },

  beginStage: async (contestId: string) => {
    const res = await apiClient.post(`/student/contests/${contestId}/stages/begin`);
    return res.data.data;
  },

  vibeGenerate: async (
    contestId: string,
    payload: { questionId: string; prompt: string; language: string }
  ) => {
    const res = await apiClient.post(`/student/contests/${contestId}/vibe/generate`, payload, {
      timeout: 30000,
    });
    return res.data.data;
  },

  vibeDebug: async (
    contestId: string,
    payload: { questionId: string; language: string; code?: string }
  ) => {
    const res = await apiClient.post(`/student/contests/${contestId}/vibe/debug`, payload, {
      timeout: 30000,
    });
    return res.data.data;
  },

  getFeedbackStatus: async (contestId: string) => {
    const res = await apiClient.get(`/student/contests/${contestId}/feedback`);
    return res.data.data as {
      feedbackEnabled: boolean;
      mode: string;
      submitted: boolean;
      feedback: any | null;
    };
  },

  submitFeedback: async (contestId: string, responses: Record<string, any>) => {
    const res = await apiClient.post(`/student/contests/${contestId}/feedback`, {
      responses,
    });
    return res.data.data as {
      alreadySubmitted: boolean;
      feedback: any;
    };
  },

  submitVivaExplanation: async ({
    contestId,
    questionId,
    blob,
    transcriptFallback,
  }: {
    contestId: string;
    questionId: string;
    blob: Blob;
    transcriptFallback?: string;
  }) => {
    const safeTranscript = (transcriptFallback || '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);
    const res = await apiClient.post(
      `/student/contests/${contestId}/viva/evaluate?questionId=${encodeURIComponent(questionId)}`,
      blob,
      {
        headers: {
          'Content-Type': 'video/webm',
          'X-Question-Id': questionId,
          ...(safeTranscript ? { 'X-Viva-Transcript': safeTranscript } : {}),
        },
        timeout: 60000,
      }
    );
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

    if (params.contentType.startsWith('video/') && params.blob.size > 0 && params.blob.size <= 14.5 * 1024 * 1024) {
      try {
        const cleanType = params.contentType.split(';')[0].trim().toLowerCase() || 'video/webm';
        const query = new URLSearchParams({
          contestId: params.contestId,
          ...(params.attemptId ? { attemptId: params.attemptId } : {}),
          contentType: cleanType,
        });
        const res = await apiClient.post(`/proctor/upload-clip?${query.toString()}`, params.blob, {
          headers: { 'Content-Type': cleanType },
          timeout: 60000,
        });
        if (res.data?.data?.key) {
          return { key: res.data.data.key };
        }
      } catch {
        // Ignore transient clip upload failure
      }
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
