'use client';

import React from 'react';

export function Skeleton({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={`skeleton-shimmer rounded-xl ${className}`}
      style={style}
    />
  );
}

export function DashboardSkeleton() {
  return (
    <div className="min-h-screen bg-[#F7F8FC] flex flex-col font-poppins">
      {/* Top Navigation Bar Skeleton (Matches live Dashboard — no left sidebar) */}
      <nav className="w-full bg-white/95 border-b border-[#E0E1F5] sticky top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-[72px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Skeleton className="w-32 h-9 rounded-lg" />
            <Skeleton className="hidden sm:block w-28 h-4 rounded-md" />
          </div>
          <div className="flex items-center gap-3">
            <Skeleton className="w-24 h-9 rounded-full" />
            <Skeleton className="w-10 h-10 rounded-full" />
          </div>
        </div>
      </nav>

      {/* Main Centered Content Skeleton */}
      <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5">
        {/* Welcome Header Card Skeleton */}
        <div className="rounded-[12px] bg-white border border-[#E0E1F5] px-5 sm:px-7 py-4 sm:py-5 flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="w-56 h-7" />
            <Skeleton className="w-72 h-4" />
          </div>
          <Skeleton className="w-40 h-10 rounded-full shrink-0" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 rounded-[10px] bg-[#385DF5]/80 p-6 h-72 space-y-4">
            <Skeleton className="w-36 h-6 rounded-full bg-white/25" />
            <Skeleton className="w-56 h-8 bg-white/25" />
            <Skeleton className="w-40 h-10 rounded-full bg-white/25" />
          </div>
          <Skeleton className="lg:col-span-3 h-72 rounded-[10px]" />
          <Skeleton className="lg:col-span-4 h-72 rounded-[10px]" />
        </div>

        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="w-48 h-6" />
            <Skeleton className="w-72 h-9 rounded-full" />
          </div>
          {[1, 2].map((i) => (
            <Skeleton key={i} className="w-full h-24 rounded-lg" />
          ))}
        </div>
      </main>
    </div>
  );
}

export function ContestEntrySkeleton() {
  return (
    <div className="min-h-screen bg-[#F7F8FC] flex flex-col font-poppins">
      {/* Top Bar (matches live header) */}
      <div className="bg-white/95 border-b border-[#E0E1F5] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <Skeleton className="w-28 h-8 rounded-lg" />
          <div className="h-5 w-px bg-[#E0E1F5] hidden sm:block" />
          <Skeleton className="hidden sm:block w-32 h-4 rounded-md" />
        </div>
        <Skeleton className="w-28 h-7 rounded-full" />
      </div>

      {/* Main Content Container (matches live breadcrumb + full-width banner + equal 2-col cards) */}
      <div className="flex-1 max-w-[1360px] mx-auto w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2.5">
          <Skeleton className="w-28 h-8 rounded-full" />
          <Skeleton className="w-3 h-4 rounded-sm" />
          <Skeleton className="w-20 h-4 rounded-md" />
        </div>

        {/* Full-Width Blue Assessment Specifications Banner */}
        <div className="rounded-[14px] bg-gradient-to-r from-[#2D52F0] to-[#3B62F8] px-6 sm:px-8 py-5 sm:py-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-[0_10px_28px_-8px_rgba(45,82,240,0.4)]">
          <div className="space-y-2">
            <Skeleton className="w-40 h-3 rounded-md bg-white/25" />
            <Skeleton className="w-48 h-7 rounded-md bg-white/30" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-col items-start md:items-end gap-2">
              <Skeleton className="w-52 h-3 rounded-md bg-white/25" />
              <div className="flex items-center gap-2">
                <Skeleton className="w-44 h-8 rounded-full bg-white/25" />
                <Skeleton className="w-44 h-8 rounded-full bg-white/25" />
              </div>
            </div>
            <div className="h-9 w-px bg-white/20 hidden sm:block" />
            <div className="space-y-1.5">
              <Skeleton className="w-16 h-3 rounded-md bg-white/25" />
              <Skeleton className="w-16 h-6 rounded-md bg-white/30" />
            </div>
          </div>
        </div>

        {/* Equal 2-Column Assessment Instructions Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Left Card (Guidelines 1–6) */}
          <div className="bg-white rounded-[14px] border border-[#E0E1F5] p-6 space-y-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.05)]">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="space-y-2 flex-1">
                <Skeleton className="w-64 h-5 rounded-md" />
                <Skeleton className="w-72 h-3.5 rounded-md" />
              </div>
              <Skeleton className="w-24 h-7 rounded-full shrink-0" />
            </div>
            <div className="space-y-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="flex items-start gap-3 pb-4 border-b border-slate-100 last:border-b-0 last:pb-0">
                  <Skeleton className="w-5 h-5 rounded-full shrink-0 mt-0.5" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="w-full h-3.5 rounded-md" />
                    <Skeleton className="w-5/6 h-3.5 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Card (Guidelines 7–11 + Important Reminder) */}
          <div className="bg-white rounded-[14px] border border-[#E0E1F5] p-6 flex flex-col justify-between gap-5 shadow-[0_4px_16px_-2px_rgba(15,23,42,0.05)]">
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <Skeleton className="w-60 h-5 rounded-md" />
                <Skeleton className="w-20 h-7 rounded-full shrink-0" />
              </div>
              <div className="space-y-4">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex items-start gap-3 pb-4 border-b border-slate-100 last:border-b-0 last:pb-0">
                    <Skeleton className="w-5 h-5 rounded-full shrink-0 mt-0.5" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="w-full h-3.5 rounded-md" />
                      <Skeleton className="w-4/5 h-3.5 rounded-md" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <Skeleton className="w-full h-14 rounded-[10px]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AttemptSkeleton() {
  return (
    <div className="h-screen w-screen flex flex-col bg-[#0D1117] font-sans overflow-hidden">
      {/* Top Header */}
      <div className="h-14 bg-[#161B22] border-b border-slate-800 px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <Skeleton className="w-24 h-6 bg-slate-800" />
          <Skeleton className="w-40 h-4 bg-slate-800" />
        </div>
        <div className="flex items-center gap-3">
          <Skeleton className="w-28 h-8 rounded-full bg-slate-800" />
          <Skeleton className="w-20 h-8 rounded-xl bg-slate-800" />
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Question Pane */}
        <div className="w-full lg:w-1/2 h-full bg-white border-r border-slate-200 p-6 space-y-4 overflow-y-auto">
          <div className="flex items-center justify-between">
            <Skeleton className="w-24 h-6 rounded-full" />
            <Skeleton className="w-16 h-5 rounded-md" />
          </div>
          <Skeleton className="w-64 h-6" />
          <div className="space-y-2 pt-2">
            <Skeleton className="w-full h-4" />
            <Skeleton className="w-full h-4" />
            <Skeleton className="w-3/4 h-4" />
          </div>
          <div className="pt-4 space-y-3">
            <Skeleton className="w-32 h-4" />
            <Skeleton className="w-full h-20 rounded-xl" />
          </div>
        </div>

        {/* Right Editor Pane */}
        <div className="hidden lg:flex flex-1 flex-col bg-[#0D1117] overflow-hidden">
          <div className="h-10 bg-[#161B22] border-b border-slate-800 px-4 flex items-center justify-between">
            <Skeleton className="w-32 h-5 bg-slate-800" />
            <Skeleton className="w-28 h-6 rounded-md bg-slate-800" />
          </div>
          <div className="flex-1 p-4 space-y-2">
            <Skeleton className="w-48 h-4 bg-slate-800/80" />
            <Skeleton className="w-64 h-4 bg-slate-800/80" />
            <Skeleton className="w-80 h-4 bg-slate-800/80" />
            <Skeleton className="w-56 h-4 bg-slate-800/80" />
          </div>
          <div className="h-12 bg-[#161B22] border-t border-slate-800 px-4 flex items-center justify-between">
            <Skeleton className="w-24 h-4 bg-slate-800" />
            <div className="flex gap-2">
              <Skeleton className="w-20 h-7 rounded-lg bg-slate-800" />
              <Skeleton className="w-20 h-7 rounded-lg bg-slate-800" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ResultsSkeleton() {
  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8 flex flex-col items-center justify-center font-sans">
      <div className="max-w-2xl w-full space-y-6">
        <div className="bg-white rounded-3xl border border-slate-200/90 p-8 shadow-sm space-y-6 text-center">
          <div className="flex justify-center">
            <Skeleton className="w-16 h-16 rounded-full" />
          </div>
          <div className="space-y-2 flex flex-col items-center">
            <Skeleton className="w-64 h-7" />
            <Skeleton className="w-48 h-4" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-1.5 flex flex-col items-center">
                <Skeleton className="w-16 h-3" />
                <Skeleton className="w-12 h-6" />
              </div>
            ))}
          </div>
          <div className="flex justify-center pt-2">
            <Skeleton className="w-40 h-10 rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
