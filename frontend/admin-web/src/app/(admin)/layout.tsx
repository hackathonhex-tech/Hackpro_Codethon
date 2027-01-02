'use client';
import { useEffect, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAdminAuthStore } from '@/store/adminAuthStore';
import { adminAuthApi, settingsApi } from '@/lib/api';
import { Spinner } from '@/components/ui/Spinner';
import { ToastContainer } from '@/components/ui/ToastContainer';
import { useNavigation } from '@/components/ui/NavigationLoader';
import {
  LayoutDashboard,
  Trophy,
  Users,
  Network,
  ClipboardCheck,
  SendHorizontal,
  UserCog,
  ShieldCheck,
  ScrollText,
  LogOut,
  Code2,
  Eye,
  UserCheck,
  Mail,
  Award,
  BarChart3,
  ShieldAlert,
  ArrowRight,
  FileQuestion,
  UploadCloud,
  Settings,
  MessageSquareText,
  Building2,
} from 'lucide-react';

interface NavItem {
  href: string;
  label: string;
  icon: any;
  permission?: string;
  superAdminOnly?: boolean;
  requiresTempUploadFeature?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard.view' },
  { href: '/contests', label: 'Contests', icon: Trophy, permission: 'contests.view' },
  { href: '/assessment-drives', label: 'Assessment Drive', icon: Code2, permission: 'assessment_drives.view' },
  { href: '/questions', label: 'Question Bank', icon: FileQuestion, permission: 'sections_questions.view' },
  { href: '/attendance', label: 'Attendance', icon: UserCheck, permission: 'attendance.view' },
  { href: '/invitations', label: 'Invitations', icon: Mail, permission: 'contests.view' },
  { href: '/participants', label: 'Participants', icon: Users, permission: 'participants.view' },
  { href: '/leaderboard', label: 'Leaderboard', icon: Award, permission: 'leaderboard.view' },
  { href: '/submissions', label: 'Submissions', icon: SendHorizontal, permission: 'submissions.view' },
  { href: '/rubrics', label: 'Rubrics', icon: ClipboardCheck, permission: 'rubrics.view' },
  { href: '/reports', label: 'Reports & Analytics', icon: BarChart3, permission: 'reports.view' },
  { href: '/feedback', label: 'Feedback', icon: MessageSquareText, permission: 'contests.view' },
  { href: '/companies', label: 'Companies', icon: Building2, superAdminOnly: true },
  { href: '/users', label: 'Staff Users', icon: UserCog, superAdminOnly: true },
  { href: '/roles', label: 'Access Roles', icon: ShieldCheck, superAdminOnly: true },
  { href: '/temp-uploads', label: 'Temp File Hub', icon: UploadCloud, permission: 'temp_uploads.view', requiresTempUploadFeature: true },
  { href: '/settings', label: 'Settings', icon: Settings, permission: 'settings.view' },
];

const ROUTE_RULES: { prefix: string; permission?: string; superAdminOnly?: boolean }[] = [
  { prefix: '/companies', superAdminOnly: true },
  { prefix: '/users', superAdminOnly: true },
  { prefix: '/roles', superAdminOnly: true },
  { prefix: '/temp-uploads', permission: 'temp_uploads.view' },
  { prefix: '/settings', permission: 'settings.view' },
  { prefix: '/contests', permission: 'contests.view' },
  { prefix: '/assessment-drives', permission: 'assessment_drives.view' },
  { prefix: '/questions', permission: 'sections_questions.view' },
  { prefix: '/assignments', permission: 'team_access.view' },
  { prefix: '/attendance', permission: 'attendance.view' },
  { prefix: '/invitations', permission: 'contests.view' },
  { prefix: '/participants', permission: 'participants.view' },
  { prefix: '/leaderboard', permission: 'leaderboard.view' },
  { prefix: '/submissions', permission: 'submissions.view' },
  { prefix: '/rubrics', permission: 'rubrics.view' },
  { prefix: '/reports', permission: 'reports.view' },
  { prefix: '/feedback', permission: 'contests.view' },
  { prefix: '/dashboard', permission: 'dashboard.view' },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, isLoading, user, clearAuth, isSuperAdmin, initAuth } = useAdminAuthStore();
  const { startNavigation } = useNavigation();

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      startNavigation('Redirecting to login...');
      router.replace('/login');
    }
  }, [isLoading, isAuthenticated, router, startNavigation]);

  const logoutMutation = useMutation({
    mutationFn: () => {
      startNavigation('Signing out...');
      return adminAuthApi.logout();
    },
    onSettled: () => {
      clearAuth();
      router.push('/login');
    },
  });

  const { data: publicSettings } = useQuery({
    queryKey: ['public-settings'],
    queryFn: settingsApi.getPublic,
    enabled: isAuthenticated,
    staleTime: 15_000,
    retry: false,
  });
  const tempUploadEnabled = Boolean(publicSettings?.tempUploadEnabled);

  const superAdmin = isSuperAdmin();
  const isAdmin = user?.role === 'admin';
  const userRoleId = String((user as any)?.roleId || user?.role || '');
  const allowedTempRoleViaSettings =
    tempUploadEnabled &&
    (publicSettings?.tempUploadAllowAllCreatedRoles !== false ||
      (publicSettings?.tempUploadAllowedRoleIds || []).includes(userRoleId));

  // Strict role-based navigation filtering
  const visibleNavItems = useMemo(() => {
    const userPermissions = (user?.permissions as string[]) || [];
    return NAV_ITEMS.filter((item) => {
      if (item.requiresTempUploadFeature && !tempUploadEnabled) return false;
      if (superAdmin) return true;
      if (item.superAdminOnly) return false;
      if (isAdmin) return true;
      if (item.href === '/temp-uploads' && allowedTempRoleViaSettings) return true;
      if (!item.permission) return true;
      return userPermissions.includes(item.permission);
    });
  }, [superAdmin, isAdmin, user, tempUploadEnabled, allowedTempRoleViaSettings]);

  const canViewTempUploads = useMemo(() => {
    if (!tempUploadEnabled) return false;
    if (superAdmin || isAdmin || allowedTempRoleViaSettings) return true;
    const perms = (user?.permissions as string[]) || [];
    return perms.includes('temp_uploads.view') || perms.includes('temp_uploads.upload');
  }, [tempUploadEnabled, superAdmin, isAdmin, allowedTempRoleViaSettings, user]);

  // Route authorization check
  const isRouteAuthorized = useMemo(() => {
    if (superAdmin) return true;

    const matchedRule = ROUTE_RULES.find((rule) => pathname.startsWith(rule.prefix));
    if (!matchedRule) return true; // Allowed by default if no restrictive rule exists

    if (matchedRule.superAdminOnly) return false;
    if (isAdmin) return true;
    if (matchedRule.prefix === '/temp-uploads' && allowedTempRoleViaSettings) return true;

    if (matchedRule.permission) {
      const userPermissions = (user?.permissions as string[]) || [];
      return userPermissions.includes(matchedRule.permission);
    }
    return true;
  }, [superAdmin, isAdmin, user, pathname, allowedTempRoleViaSettings]);

  // Auto-redirect from /dashboard if the sub-role does not have dashboard.view
  useEffect(() => {
    if (!isLoading && isAuthenticated && pathname === '/dashboard') {
      const canViewDashboard = superAdmin || isAdmin || (user?.permissions as string[] || []).includes('dashboard.view');
      if (!canViewDashboard && visibleNavItems.length > 0) {
        router.replace(visibleNavItems[0].href);
      }
    }
  }, [isLoading, isAuthenticated, pathname, superAdmin, isAdmin, user, visibleNavItems, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC]">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-[#F7F8FC] font-poppins text-[#1A1B24] print:h-auto print:overflow-visible print:bg-white">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-[#E0E1F5] flex flex-col flex-shrink-0 shadow-[2px_0_14px_rgba(15,23,42,0.04)] print:hidden">
        {/* Brand Header */}
        <div className="px-5 py-4 border-b border-[#E0E1F5]/70 flex items-center justify-between">
          <div className="flex flex-col items-start gap-1">
            <img src="/logo.png" alt="HACKPRO" className="h-11 w-auto max-w-[195px] object-contain" />
            <div className="flex items-center gap-1.5 pl-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#3760F8]" />
              <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Admin Console
              </p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto sidebar-scroll py-4 px-3 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href + '/'));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-[8px] text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-[#EEF2FF] text-[#3760F8] font-semibold shadow-[0_2px_8px_rgba(55,96,248,0.1)] border border-[#C7D2FE]/60'
                    : 'text-slate-600 hover:bg-[#F7F8FC] hover:text-[#1A1B24] border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 transition-colors ${
                    isActive ? 'text-[#3760F8]' : 'text-slate-500 group-hover:text-slate-700'
                  }`}
                />
                <span className="tracking-tight">{item.label}</span>
                {isActive && (
                  <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#3760F8]" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* User Card */}
        <div className="border-t border-[#E0E1F5]/70 p-3 bg-[#F7F8FC]/70">
          <div className="flex items-center gap-3 px-3 py-2.5 rounded-[10px] bg-white border border-[#E0E1F5] shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
            <div className="w-8 h-8 rounded-[8px] bg-[#3760F8] flex items-center justify-center text-white font-semibold text-xs shadow-[0_2px_6px_rgba(55,96,248,0.25)] shrink-0">
              {user?.name?.[0]?.toUpperCase() || 'A'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-[#1A1B24] truncate tracking-tight">{user?.name || 'Administrator'}</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold bg-[#EEF2FF] text-[#3760F8] border border-[#C7D2FE]/70 truncate">
                  {user?.roleName || (user?.isSuperAdmin ? 'Super Admin' : (user?.role === 'admin' ? 'Admin' : 'Staff'))}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 truncate mt-0.5">{user?.email || 'admin@hackpro.dev'}</p>
            </div>
          </div>
          <button
            onClick={() => logoutMutation.mutate()}
            className="w-full mt-2 flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50/80 rounded-[8px] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto bg-[#F7F8FC] print:bg-white print:overflow-visible">
        {!isRouteAuthorized ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 min-h-[80vh]">
            <div className="w-16 h-16 rounded-[10px] bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-4 shadow-[0_4px_14px_rgba(245,158,11,0.12)]">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-[#1A1B24] tracking-tight mb-2">
              Access Restricted
            </h2>
            <p className="text-sm text-slate-500 max-w-md text-center mb-6">
              Your assigned role <span className="font-semibold text-slate-700">({user?.roleName || user?.role || 'Staff'})</span> does not have authorization to view this section ({pathname}).
            </p>
            {visibleNavItems.length > 0 && (
              <Link
                href={visibleNavItems[0].href}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] bg-[#3760F8] hover:bg-[#284cd1] text-white font-medium text-sm transition-all shadow-[0_4px_12px_rgba(55,96,248,0.24)]"
              >
                <span>Go to {visibleNavItems[0].label}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        ) : (
          <div className="min-h-full flex flex-col">
            <div className="flex-1">{children}</div>
            {canViewTempUploads && pathname !== '/temp-uploads' && (
              <footer className="mt-8 border-t border-slate-200/80 bg-white/80 px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 print:hidden">
                <div className="flex items-center gap-2">
                  <UploadCloud className="w-4 h-4 text-[#3760F8]" />
                  <span>
                    <strong className="text-slate-700">Temporary File Upload Hub</strong> is enabled — upload or download staff &amp; admin files.
                  </span>
                </div>
                <Link
                  href="/temp-uploads"
                  className="inline-flex items-center gap-1.5 font-semibold text-[#3760F8] hover:text-[#254EDB]"
                >
                  <span>Open Temp File Hub</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </footer>
            )}
          </div>
        )}
      </main>
      <ToastContainer />
    </div>
  );
}
