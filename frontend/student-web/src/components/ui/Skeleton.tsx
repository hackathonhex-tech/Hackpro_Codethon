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
      <div className="bg-white/95 border-b border-[#E0E1F5] px-4 sm:px-6 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <Skeleton className="w-28 h-8 rounded-lg" />
          <Skeleton className="w-40 h-5 rounded-md" />
        </div>
        <Skeleton className="w-28 h-6 rounded-full" />
      </div>

      <div className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 flex flex-col gap-5 h-full">
            <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-6 space-y-5 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.06)]">
              <div className="space-y-2">
                <Skeleton className="w-36 h-3 rounded-md" />
                <Skeleton className="w-64 h-7 rounded-md" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg bg-[#F7F8FC] border border-[#E0E1F5]">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="space-y-1.5">
                    <Skeleton className="w-16 h-3 rounded-md" />
                    <Skeleton className="w-20 h-4 rounded-md" />
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Skeleton className="w-24 h-7 rounded-md" />
                <Skeleton className="w-32 h-7 rounded-md" />
                <Skeleton className="w-24 h-7 rounded-md" />
              </div>
            </div>

            <div className="flex-1 bg-white rounded-[10px] border border-[#E0E1F5] p-6 space-y-4 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.06)] flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center gap-2.5">
                  <Skeleton className="w-7 h-7 rounded-md" />
                  <Skeleton className="w-48 h-5 rounded-md" />
                </div>
                <div className="space-y-3">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="flex items-center gap-2.5">
                      <Skeleton className="w-5 h-5 rounded-full shrink-0" />
                      <Skeleton className="w-full h-3.5 rounded-md" />
                    </div>
                  ))}
                </div>
              </div>
              <Skeleton className="w-full h-8 rounded-md" />
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col h-full">
            <div className="flex-1 bg-white rounded-[10px] border border-[#E0E1F5] p-6 space-y-4 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.06)] flex flex-col justify-between">
              <div className="space-y-4">
                <Skeleton className="w-52 h-5 rounded-md" />
                <Skeleton className="w-full h-11 rounded-lg" />
                <div className="grid grid-cols-2 gap-2.5">
                  {[1, 2, 3, 4].map((i) => (
                    <Skeleton key={i} className="w-full h-11 rounded-lg" />
                  ))}
                </div>
                <Skeleton className="w-full h-24 rounded-lg" />
              </div>
              <div className="space-y-3 pt-2">
                <Skeleton className="w-full h-14 rounded-lg" />
                <Skeleton className="w-full h-14 rounded-lg" />
                <Skeleton className="w-full h-11 rounded-lg" />
              </div>
            </div>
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
