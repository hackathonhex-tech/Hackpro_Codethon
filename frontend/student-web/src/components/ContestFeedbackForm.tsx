'use client';

import React, { useState } from 'react';
import {
  CONTEST_FEEDBACK_SECTIONS,
  CONTEST_FEEDBACK_THANK_YOU_MESSAGE,
  type FeedbackQuestionDef,
} from '@codeathon/shared';
import { contestApi } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { CheckCircle2, MessageSquareText, AlertCircle } from 'lucide-react';

interface ContestFeedbackFormProps {
  contestId: string;
  contestTitle?: string;
  onSubmitted: () => void;
}

const INITIAL_RESPONSES: Record<string, any> = {
  q1: '',
  q2: '',
  q3: '',
  q4: '',
  q5: '',
  q6: '',
  q7: '',
  q8: '',
  q9: '',
  q10: [] as string[],
  q10Other: '',
  q11: '',
  q12: '',
  q13: '',
  q14: [] as string[],
  q14Other: '',
  q15: '',
  q16: '',
  q17: '',
  q18: '',
  q19: '',
  q20: '',
};

export function ContestFeedbackForm({
  contestId,
  contestTitle,
  onSubmitted,
}: ContestFeedbackFormProps) {
  const [responses, setResponses] = useState<Record<string, any>>(INITIAL_RESPONSES);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setSingle = (id: string, value: string) => {
    setResponses((prev) => ({ ...prev, [id]: value }));
    if (error) setError(null);
  };

  const toggleMulti = (id: string, option: string) => {
    setResponses((prev) => {
      const current: string[] = Array.isArray(prev[id]) ? prev[id] : [];
      const exists = current.includes(option);
      const next = exists ? current.filter((item) => item !== option) : [...current, option];
      return { ...prev, [id]: next };
    });
    if (error) setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    for (const section of CONTEST_FEEDBACK_SECTIONS) {
      for (const q of section.questions) {
        if (!q.required) continue;
        const val = responses[q.id];
        if (q.type === 'multi') {
          if (!Array.isArray(val) || val.length === 0) {
            setError(`Please select at least one option for Question ${q.number}.`);
            document.getElementById(`feedback-${q.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
          }
        } else if (!String(val || '').trim()) {
          setError(`Please answer Question ${q.number} before submitting.`);
          document.getElementById(`feedback-${q.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      await contestApi.submitFeedback(contestId, responses);
      onSubmitted();
    } catch (err: any) {
      const msg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'Failed to save feedback. Please try again.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const renderQuestion = (q: FeedbackQuestionDef) => {
    const otherKey = `${q.id}Other`;
    const selectedMulti: string[] = Array.isArray(responses[q.id]) ? responses[q.id] : [];

    return (
      <div
        key={q.id}
        id={`feedback-${q.id}`}
        className="rounded-[10px] bg-[#F7F8FC] border border-[#E0E1F5] p-4 sm:p-5 space-y-3"
      >
        <p className="text-xs sm:text-sm font-medium text-[#1A1B24] leading-relaxed">
          <span className="font-semibold text-[#385DF5] mr-1.5">{q.number}.</span>
          {q.text}
          {q.required ? (
            <span className="text-rose-500 ml-1">*</span>
          ) : (
            <span className="text-[11px] text-slate-400 font-normal ml-1.5">(Optional)</span>
          )}
        </p>

        {q.type === 'single' && q.options && (
          <div className="space-y-2">
            {q.options.map((opt) => {
              const checked = responses[q.id] === opt;
              return (
                <label
                  key={opt}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-[8px] border text-xs sm:text-[13px] cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#EEF2FF] border-[#385DF5] text-[#1A1B24] font-medium'
                      : 'bg-white border-[#E0E1F5] text-slate-700 hover:bg-[#EEF2FF]/40'
                  }`}
                >
                  <input
                    type="radio"
                    name={q.id}
                    value={opt}
                    checked={checked}
                    onChange={() => setSingle(q.id, opt)}
                    className="w-4 h-4 accent-[#385DF5] shrink-0"
                  />
                  <span>{opt}</span>
                </label>
              );
            })}
          </div>
        )}

        {q.type === 'multi' && q.options && (
          <div className="space-y-2">
            {q.options.map((opt) => {
              const checked = selectedMulti.includes(opt);
              return (
                <label
                  key={opt}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-[8px] border text-xs sm:text-[13px] cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#EEF2FF] border-[#385DF5] text-[#1A1B24] font-medium'
                      : 'bg-white border-[#E0E1F5] text-slate-700 hover:bg-[#EEF2FF]/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleMulti(q.id, opt)}
                    className="w-4 h-4 accent-[#385DF5] rounded shrink-0"
                  />
                  <span>{opt}</span>
                </label>
              );
            })}
            {q.allowOther && selectedMulti.includes('Other') && (
              <input
                type="text"
                placeholder="Please specify..."
                value={responses[otherKey] || ''}
                onChange={(e) => setSingle(otherKey, e.target.value)}
                maxLength={1000}
                className="w-full mt-1 px-3.5 py-2.5 rounded-[8px] bg-white border border-[#C7D4FC] text-xs sm:text-sm text-[#1A1B24] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#385DF5]/20 focus:border-[#385DF5]"
              />
            )}
          </div>
        )}

        {q.type === 'text' && (
          <textarea
            rows={3}
            placeholder="Share your thoughts here..."
            value={responses[q.id] || ''}
            onChange={(e) => setSingle(q.id, e.target.value)}
            maxLength={3000}
            className="w-full px-3.5 py-2.5 rounded-[8px] bg-white border border-[#E0E1F5] text-xs sm:text-sm text-[#1A1B24] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#385DF5]/20 focus:border-[#385DF5] resize-y"
          />
        )}
      </div>
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 font-poppins">
      {/* Submission Saved + Thank You Banner */}
      <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-6 sm:p-8 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-1 rounded-full text-xs font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Assessment Submitted &amp; Score Saved</span>
          </div>
          {contestTitle && (
            <span className="text-xs font-semibold text-[#385DF5] bg-[#EEF2FF] border border-[#C7D4FC]/70 px-2.5 py-1 rounded-full uppercase tracking-wide">
              {contestTitle}
            </span>
          )}
        </div>

        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-[#EEF2FF] border border-[#C7D4FC] text-[#385DF5] flex items-center justify-center shrink-0 mt-0.5">
            <MessageSquareText className="w-5 h-5" />
          </div>
          <div className="space-y-2 min-w-0">
            <h2 className="text-lg sm:text-xl font-semibold text-[#1A1B24] tracking-tight leading-snug">
              {CONTEST_FEEDBACK_THANK_YOU_MESSAGE[0]}
            </h2>
            <p className="text-xs sm:text-sm text-[#444655] leading-relaxed">
              {CONTEST_FEEDBACK_THANK_YOU_MESSAGE[1]}
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              {CONTEST_FEEDBACK_THANK_YOU_MESSAGE[2]}
            </p>
          </div>
        </div>
      </div>

      {/* All 5 Sections on a Single Page */}
      {CONTEST_FEEDBACK_SECTIONS.map((section) => (
        <div
          key={section.id}
          className="bg-white rounded-[12px] border border-[#E0E1F5] p-5 sm:p-7 shadow-[0_4px_18px_rgba(15,23,42,0.04)] space-y-4"
        >
          <div className="pb-2.5 border-b border-[#E0E1F5]">
            <h3 className="text-sm sm:text-base font-semibold text-[#1A1B24] tracking-tight">
              {section.title}
            </h3>
          </div>
          <div className="space-y-4">
            {section.questions.map(renderQuestion)}
          </div>
        </div>
      ))}

      {error && (
        <div className="flex items-start gap-2.5 rounded-[10px] bg-rose-50 border border-rose-200 px-4 py-3 text-xs sm:text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white rounded-[12px] border border-[#E0E1F5] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
        <p className="text-xs text-slate-500">
          Fields marked with <span className="text-rose-500 font-semibold">*</span> are required. Your assessment score is already safely saved.
        </p>
        <Button type="submit" disabled={submitting} className="sm:min-w-[180px] shrink-0">
          {submitting ? 'Submitting Feedback...' : 'Submit Feedback'}
        </Button>
      </div>
    </form>
  );
}
