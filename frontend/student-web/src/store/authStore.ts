import { create } from 'zustand';
import type { UserSession } from '@codeathon/shared';

interface AuthState {
  user: UserSession | null;
  accessToken: string | null;
  refreshToken: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  initAuth: () => void;
  setAuth: (user: UserSession, accessToken: string, refreshToken?: string | null) => void;
  clearAuth: () => void;
  setLoading: (loading: boolean) => void;
  hasPermission: (permission: string) => boolean;
}

const getStoredAuth = () => {
  if (typeof window !== 'undefined') {
    const token = sessionStorage.getItem('access_token');
    const refreshToken = sessionStorage.getItem('refresh_token');
    const storedUser = sessionStorage.getItem('user');
    if (token) {
      try {
        const user = storedUser ? JSON.parse(storedUser) : null;
        return { accessToken: token, refreshToken, user, isAuthenticated: true };
      } catch (e) {}
    }
  }
  return { accessToken: null, refreshToken: null, user: null, isAuthenticated: false };
};

export const useAuthStore = create<AuthState>((set, get) => ({
  // Deterministic initial state matching SSR to prevent React hydration mismatches
  user: null,
  accessToken: null,
  refreshToken: null,
  isLoading: true,
  isAuthenticated: false,

  initAuth: () => {
    const auth = getStoredAuth();
    set({
      user: auth.user,
      accessToken: auth.accessToken,
      refreshToken: auth.refreshToken,
      isAuthenticated: auth.isAuthenticated,
      isLoading: false,
    });
  },

  setAuth: (user, accessToken, refreshToken) => {
    let resolvedRefresh = refreshToken ?? null;
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('access_token', accessToken);
      sessionStorage.setItem('user', JSON.stringify(user));
      if (refreshToken) {
        sessionStorage.setItem('refresh_token', refreshToken);
      } else if (refreshToken === null) {
        sessionStorage.removeItem('refresh_token');
      } else {
        resolvedRefresh = sessionStorage.getItem('refresh_token');
      }
    }
    set({ user, accessToken, refreshToken: resolvedRefresh, isAuthenticated: true, isLoading: false });
  },

  clearAuth: () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('access_token');
      sessionStorage.removeItem('refresh_token');
      sessionStorage.removeItem('user');
    }
    set({ user: null, accessToken: null, refreshToken: null, isAuthenticated: false, isLoading: false });
  },

  setLoading: (loading) => set({ isLoading: loading }),

  hasPermission: (permission) => {
    const { user } = get();
    if (!user) return false;
    if (user.isSuperAdmin) return true;
    return (user.permissions ?? []).includes(permission as any);
  },
}));
