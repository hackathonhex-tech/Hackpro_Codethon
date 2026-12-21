'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { studentSettingsApi } from '@/lib/api';
import { UploadCloud, ArrowRight } from 'lucide-react';

export function TempUploadFooter() {
  const { data: settings } = useQuery({
    queryKey: ['student-public-settings'],
    queryFn: studentSettingsApi.getPublic,
    staleTime: 15_000,
    retry: false,
  });

  if (!settings?.tempUploadEnabled) {
    return null;
  }

  return (
    <footer className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8 pt-2">
      <div className="bg-white border border-slate-200/90 rounded-2xl px-5 py-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center shrink-0">
            <UploadCloud className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs sm:text-sm font-bold text-slate-900">
              Temporary File Upload Portal
            </p>
            <p className="text-[11px] sm:text-xs text-slate-500">
              Upload Excel, PDF, ZIP archives, project folders, or any supported documents directly for review.
            </p>
          </div>
        </div>

        <Link
          href="/upload"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#3760F8] hover:bg-[#254EDB] text-white text-xs font-bold shadow-xs transition-all shrink-0"
        >
          <span>Upload Files / Folder</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </footer>
  );
}
