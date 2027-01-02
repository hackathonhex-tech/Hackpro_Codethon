import { create } from 'zustand';

export type ToastPriority = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  message: string;
  priority: ToastPriority;
  createdAt: number;
}

interface ToastState {
  toasts: ToastItem[];
  push: (priority: ToastPriority, message: string, title?: string) => void;
  dismiss: (id: string) => void;
}

const DEFAULT_TITLES: Record<ToastPriority, string> = {
  success: 'Completed',
  error: 'Action Failed',
  warning: 'Attention',
  info: 'Update',
};

const AUTO_DISMISS_MS = 3000;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (priority, message, title) => {
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const item: ToastItem = {
      id,
      title: title || DEFAULT_TITLES[priority],
      message: cleanMsg,
      priority,
      createdAt: Date.now(),
    };
    set((state) => ({ toasts: [...state.toasts.slice(-3), item] }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
      }, AUTO_DISMISS_MS);
    }
  },
  dismiss: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  success: (message: string, title?: string) =>
    useToastStore.getState().push('success', message, title),
  error: (message: string, title?: string) =>
    useToastStore.getState().push('error', message, title),
  warning: (message: string, title?: string) =>
    useToastStore.getState().push('warning', message, title),
  info: (message: string, title?: string) =>
    useToastStore.getState().push('info', message, title),
};
