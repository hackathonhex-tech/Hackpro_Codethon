import axios from 'axios';
import { getCachedSebHeaders } from './seb';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1';

export const apiClient = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

export function getExamSessionId(): string {
  if (typeof window === 'undefined') return '';
  let sid = sessionStorage.getItem('hackpro_exam_session_id');
  if (!sid) {
    sid = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem('hackpro_exam_session_id', sid);
  }
  return sid;
}

let isRefreshing = false;
let pendingQueue: { resolve: (val: any) => void; reject: (err: any) => void }[] = [];
let activeRefreshPromise: Promise<string | null> | null = null;

function decodeTokenExp(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    const parsed = JSON.parse(json);
    return typeof parsed?.exp === 'number' ? parsed.exp : null;
  } catch {
    return null;
  }
}

async function performTokenRefresh(): Promise<string | null> {
  if (activeRefreshPromise) return activeRefreshPromise;
  activeRefreshPromise = (async () => {
    const storedRefresh =
      typeof window !== 'undefined' ? sessionStorage.getItem('refresh_token') : null;
    const refreshRes = await axios.post(
      `${API_URL}/auth/refresh`,
      storedRefresh ? { refreshToken: storedRefresh } : {},
      { withCredentials: true, timeout: 15000 }
    );
    const newToken = refreshRes.data?.data?.accessToken || null;
    const newRefreshToken = refreshRes.data?.data?.refreshToken || null;
    if (typeof window !== 'undefined') {
      if (newToken) {
        sessionStorage.setItem('access_token', newToken);
      }
      if (newRefreshToken) {
        sessionStorage.setItem('refresh_token', newRefreshToken);
      }
    }
    return newToken;
  })().finally(() => {
    activeRefreshPromise = null;
  });
  return activeRefreshPromise;
}

const processQueue = (error: any, token: string | null = null) => {
  pendingQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  pendingQueue = [];
};

apiClient.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = sessionStorage.getItem('access_token');
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
      const url = String(config.url || '');
      if (!url.includes('/auth/')) {
        const exp = decodeTokenExp(token);
        const secsLeft = exp ? exp - Math.floor(Date.now() / 1000) : null;
        if (secsLeft !== null && secsLeft > 0 && secsLeft < 300) {
          performTokenRefresh().catch(() => {});
        }
      }
    }
    const url = String(config.url || '');
    if (url.includes('/student/') || url.includes('/proctor/')) {
      const sid = getExamSessionId();
      if (sid) {
        config.headers['x-exam-session-id'] = sid;
      }
      const sebHeaders = getCachedSebHeaders();
      Object.entries(sebHeaders).forEach(([k, v]) => {
        if (v) config.headers[k] = v;
      });
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Do NOT intercept if the request was to auth endpoints (login, refresh) or if already retried
    if (!originalRequest || originalRequest._retry || originalRequest.url?.includes('/auth/')) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers['Authorization'] = `Bearer ${token}`;
            return apiClient(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const newToken = await performTokenRefresh();
        processQueue(null, newToken);
        if (newToken) {
          originalRequest.headers['Authorization'] = `Bearer ${newToken}`;
        }
        return apiClient(originalRequest);
      } catch (refreshErr: any) {
        processQueue(refreshErr, null);
        const refreshStatus = Number(refreshErr?.response?.status || 0);
        const isExplicitAuthRejection = refreshStatus === 401 || refreshStatus === 403;
        if (typeof window !== 'undefined' && isExplicitAuthRejection) {
          const hasSebHandoff = new URLSearchParams(window.location.search).has('sebToken');
          if (!hasSebHandoff) {
            sessionStorage.removeItem('access_token');
            sessionStorage.removeItem('refresh_token');
            sessionStorage.removeItem('user');
            if (window.location.pathname !== '/login') {
              window.location.href = '/login';
            }
          }
        }
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
