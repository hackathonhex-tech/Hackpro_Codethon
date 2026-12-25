'use client';

import Link from 'next/link';
import { CheckCircle2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export default function SebExitPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-sans">
      <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-sm space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#3760F8] bg-[#EEF2FF] px-3 py-1 rounded-full">
            <Lock className="w-3 h-3" />
            <span>Safe Exam Browser Session Ended</span>
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 pt-1">Assessment Submitted</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your responses have been saved securely. Safe Exam Browser should close automatically. If it stays open, use the SEB Quit action or return to your dashboard.
          </p>
        </div>
        <div className="pt-2">
          <Link href="/dashboard">
            <Button size="sm" variant="outline">
              Return to Dashboard
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
