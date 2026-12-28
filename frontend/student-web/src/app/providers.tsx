'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { authApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { NavigationProvider } from '@/components/ui/NavigationLoader';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

function AuthBootstrap({ children }: { children: React.ReactNode }) {
  const { setAuth, clearAuth, setLoading } = useAuthStore();

  useEffect(() => {
    const bootstrap = async () => {
      setLoading(true);
      try {
        const user = await authApi.me();
        const token = sessionStorage.getItem('access_token') ?? '';
        const refreshToken = sessionStorage.getItem('refresh_token') ?? undefined;
        setAuth(user, token, refreshToken);
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 401 || status === 403 || !sessionStorage.getItem('access_token')) {
          clearAuth();
        } else {
          setLoading(false);
        }
      }
    };
    bootstrap();
  }, []);

  return <>{children}</>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => queryClient);
  return (
    <QueryClientProvider client={client}>
      <NavigationProvider>
        <AuthBootstrap>{children}</AuthBootstrap>
      </NavigationProvider>
    </QueryClientProvider>
  );
}
