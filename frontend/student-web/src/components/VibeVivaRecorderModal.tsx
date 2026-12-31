'use client';

import { useEffect, useRef, useState } from 'react';
import { Mic, Square, CheckCircle2, AlertTriangle, Loader2, ArrowRight, SendHorizontal, Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface VibeVivaRecorderModalProps {
  open: boolean;
  contestId: string;
  contestTitle?: string;
  questionId: string;
  questionTitle: string;
  prompt: string;
  maxDurationSeconds?: number;
  vivaWeightPercent?: number;
  codeWeightPercent?: number;
  hasNextQuestion?: boolean;
  submitLabel?: string;
  onSubmitClip: (payload: {
    contestId: string;
    questionId: string;
    blob: Blob;
    transcriptFallback: string;
  }) => Promise<any>;
  onComplete: (result: any) => void;
  onNextQuestion?: () => void;
  onFinalSubmit?: () => void;
}

export function VibeVivaRecorderModal({
  open,
  contestId,
  contestTitle = 'Assessment Portal',
  questionId,
  questionTitle,
  prompt,
  maxDurationSeconds = 90,
  vivaWeightPercent = 30,
  codeWeightPercent = 70,
  hasNextQuestion = false,
  submitLabel = 'Submit Assessment',
  onSubmitClip,
  onComplete,
  onNextQuestion,
  onFinalSubmit,
}: VibeVivaRecorderModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef<string>('');
  const submittedRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveRafRef = useRef<number | null>(null);
  const waveBarsRef = useRef<number[]>([]);

  const [phase, setPhase] = useState<'ready' | 'recording' | 'uploading' | 'done' | 'error'>('ready');
  const [remaining, setRemaining] = useState<number>(maxDurationSeconds);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState<boolean>(false);

  const stopWaveform = () => {
    if (waveRafRef.current !== null) {
      cancelAnimationFrame(waveRafRef.current);
      waveRafRef.current = null;
    }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
  };

  const stopTracks = () => {
    stopWaveform();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  // Live Web Audio scrolling voice waveform timeline
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const BAR_COUNT = 68;
    if (waveBarsRef.current.length !== BAR_COUNT) {
      waveBarsRef.current = new Array(BAR_COUNT).fill(0.06);
    }

    const drawBars = (active: boolean) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const gap = 3;
      const barW = Math.max(2, (rect.width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      const midY = rect.height / 2;
      const maxH = rect.height * 0.82;

      for (let i = 0; i < BAR_COUNT; i++) {
        const amp = waveBarsRef.current[i] ?? 0.06;
        const h = Math.max(4, amp * maxH);
        const x = i * (barW + gap);
        const y = midY - h / 2;
        if (!active) {
          ctx.fillStyle = '#D7DCF2';
        } else if (amp > 0.55) {
          ctx.fillStyle = '#10B981';
        } else if (amp > 0.14) {
          ctx.fillStyle = '#385DF5';
        } else {
          ctx.fillStyle = '#B8C4F5';
        }
        ctx.beginPath();
        if (typeof (ctx as any).roundRect === 'function') {
          (ctx as any).roundRect(x, y, barW, h, barW / 2);
        } else {
          ctx.rect(x, y, barW, h);
        }
        ctx.fill();
      }
    };

    if (phase !== 'recording' || !streamRef.current) {
      drawBars(false);
      return;
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || (window as any).webkitAudioContext
        : null;
    if (!AudioCtx) {
      drawBars(false);
      return;
    }

    let dataArray = new Uint8Array(256);
    try {
      const audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(streamRef.current);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      dataArray = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      drawBars(false);
      return;
    }

    let lastPush = 0;
    const tick = (now: number) => {
      if (analyserRef.current && now - lastPush >= 55) {
        lastPush = now;
        analyserRef.current.getByteTimeDomainData(dataArray);
        let sumSq = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const norm = (dataArray[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / dataArray.length);
        const scaled = Math.min(1, Math.max(0.06, rms * 3.8));
        waveBarsRef.current.shift();
        waveBarsRef.current.push(scaled);
      }
      drawBars(true);
      waveRafRef.current = requestAnimationFrame(tick);
    };
    waveRafRef.current = requestAnimationFrame(tick);

    return () => {
      stopWaveform();
    };
  }, [phase]);

  useEffect(() => {
    if (!open) return;
    submittedRef.current = false;
    transcriptRef.current = '';
    setPhase('ready');
    setRemaining(maxDurationSeconds);
    setErrorMsg(null);
    setCameraReady(false);

    let cancelled = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: true, audio: true })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setCameraReady(true);
      })
      .catch(() => {
        setErrorMsg('Please allow camera and microphone access to record your explanation.');
      });

    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [open, maxDurationSeconds]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const id = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          stopAndUpload();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [phase]);

  const startRecording = () => {
    if (!streamRef.current || phase !== 'ready' || submittedRef.current) return;
    setErrorMsg(null);
    chunksRef.current = [];
    transcriptRef.current = '';

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = false;
        rec.lang = 'en-IN';
        rec.onresult = (event: any) => {
          let text = '';
          for (let i = 0; i < event.results.length; i++) {
            text += `${event.results[i][0]?.transcript || ''} `;
          }
          transcriptRef.current = text.trim();
        };
        rec.start();
        recognitionRef.current = rec;
      } catch {}
    }

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : 'video/webm';

    const recorder = new MediaRecorder(streamRef.current, { mimeType });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = async () => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setPhase('uploading');
      const blob = new Blob(chunksRef.current, { type: 'video/webm' });
      const fallback = transcriptRef.current;
      stopTracks();
      try {
        const res = await onSubmitClip({
          contestId,
          questionId,
          blob,
          transcriptFallback: fallback,
        });
        setPhase('done');
        onComplete(res);
      } catch (err: any) {
        setPhase('error');
        setErrorMsg(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Could not upload your explanation. Please check your connection and contact your coordinator.'
        );
      }
    };

    recorderRef.current = recorder;
    recorder.start(500);
    setPhase('recording');
  };

  const stopAndUpload = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  if (!open) return null;

  const elapsed = Math.max(0, maxDurationSeconds - remaining);
  const elMins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const elSecs = String(elapsed % 60).padStart(2, '0');
  const maxMins = String(Math.floor(maxDurationSeconds / 60)).padStart(2, '0');
  const maxSecs = String(maxDurationSeconds % 60).padStart(2, '0');
  const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
  const secs = String(remaining % 60).padStart(2, '0');
  const isCompleted = phase === 'done';

  return (
    <div className="fixed inset-0 z-[80] bg-[#F4F6FB] flex flex-col font-poppins overflow-y-auto animate-[fadeIn_220ms_ease-out]">
      {/* Sticky Top Header matching HACKPRO UI everywhere */}
      <header className="h-14 sm:h-16 bg-white border-b border-[#E0E1F5] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <img src="/logo.png" alt="HACKPRO" className="h-7 sm:h-8 w-auto object-contain shrink-0" />
          <span className="h-5 w-px bg-[#E0E1F5] hidden sm:block" />
          <span className="text-xs sm:text-sm font-semibold text-[#1A1B24] truncate hidden sm:block">
            {contestTitle}
          </span>
        </div>
        <span className="px-3 py-1 rounded-[8px] bg-[#EEF2FF] border border-[#D7E0FF] text-[#385DF5] text-[11px] font-semibold shrink-0">
          Self-Explanation &middot; {codeWeightPercent}% Code + {vivaWeightPercent}% Viva
        </span>
      </header>

      {/* Main Full-Page Content */}
      <main className="flex-1 flex flex-col p-4 sm:p-5 lg:p-6 min-h-0">
        <div className="w-full max-w-[1440px] mx-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-h-0">
          {/* Left Column: Status, Prompt & Post-Completion Actions */}
          <section className="lg:col-span-4 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_6px_24px_rgba(15,23,42,0.05)] p-6 flex flex-col justify-between gap-6 transition-all">
            <div className="space-y-5">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Vibe Coding Evaluation
                </span>
                <h1 className="text-lg sm:text-xl font-semibold text-[#1A1B24] tracking-tight mt-1">
                  {questionTitle}
                </h1>
              </div>

              {/* Clean Progress Checklist */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[8px] bg-emerald-50/70 border border-emerald-200/80 transition-all">
                  <span className="text-xs font-medium text-[#1A1B24]">Vibe Coding</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Completed
                  </span>
                </div>

                <div
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-[8px] border transition-all duration-300 ${
                    isCompleted
                      ? 'bg-emerald-50/70 border-emerald-200/80'
                      : phase === 'recording'
                      ? 'bg-rose-50/70 border-rose-200/80'
                      : 'bg-[#F7F8FC] border-[#E0E1F5]'
                  }`}
                >
                  <span className="text-xs font-medium text-[#1A1B24]">Self-Explanation Recording</span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      isCompleted
                        ? 'text-emerald-700'
                        : phase === 'recording'
                        ? 'text-rose-600'
                        : 'text-slate-500'
                    }`}
                  >
                    {isCompleted ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Completed
                      </>
                    ) : phase === 'recording' ? (
                      'Recording...'
                    ) : phase === 'uploading' ? (
                      'Saving...'
                    ) : (
                      'Pending'
                    )}
                  </span>
                </div>
              </div>

              {/* Prompt Card */}
              <div className="p-4 rounded-[8px] bg-[#F7F8FC] border border-[#E0E1F5] space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#385DF5] block">
                  Question to Explain
                </span>
                <p className="text-xs sm:text-sm text-[#1A1B24] leading-relaxed">{prompt}</p>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            {/* Bottom Actions: Always crisp on the left */}
            <div className="pt-4 border-t border-[#EEF0FA] space-y-3">
              {isCompleted ? (
                <div className="flex flex-col sm:flex-row gap-2.5">
                  {hasNextQuestion && onNextQuestion && (
                    <Button
                      onClick={onNextQuestion}
                      className="flex-1 bg-[#385DF5] hover:bg-[#2B4CE0] rounded-[8px] gap-1.5"
                    >
                      <span>Next Question</span>
                      <ArrowRight className="w-4 h-4" />
                    </Button>
                  )}
                  {onFinalSubmit && (
                    <Button
                      variant={hasNextQuestion ? 'outline' : 'primary'}
                      onClick={onFinalSubmit}
                      className={`flex-1 rounded-[8px] gap-1.5 ${
                        !hasNextQuestion ? 'bg-emerald-600 hover:bg-emerald-700' : ''
                      }`}
                    >
                      <SendHorizontal className="w-4 h-4" />
                      <span>{submitLabel}</span>
                    </Button>
                  )}
                </div>
              ) : (
                <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Start when ready &mdash; only one recording take is allowed.</span>
                </p>
              )}
            </div>
          </section>

          {/* Right Column: Webcam Recording Panel + Voice Waveform Timeline */}
          <section className="lg:col-span-8 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_6px_24px_rgba(15,23,42,0.05)] p-5 sm:p-6 flex flex-col gap-4 justify-between min-h-0">
            <div className="relative flex-1 min-h-[340px] lg:min-h-[420px] w-full rounded-[8px] bg-slate-900 overflow-hidden border border-[#E0E1F5] flex items-center justify-center">
              {!isCompleted && (
                <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
              )}
              {phase === 'recording' && (
                <div className="absolute top-3 left-3 inline-flex items-center gap-2 px-3 py-1 rounded-[6px] bg-rose-600 text-white text-xs font-semibold shadow">
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  <span className="tabular-nums">REC &middot; {mins}:{secs}</span>
                </div>
              )}
              {phase === 'uploading' && (
                <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2.5 text-white">
                  <Loader2 className="w-7 h-7 animate-spin" />
                  <span className="text-xs font-medium">Saving &amp; analyzing your explanation...</span>
                </div>
              )}
              {isCompleted && (
                <div className="absolute inset-0 bg-[#F7F8FC] flex flex-col items-center justify-center gap-2.5 text-center p-6">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-semibold text-[#1A1B24]">
                    Recording Saved Successfully
                  </h2>
                  <p className="text-xs text-[#5A5E72] max-w-sm leading-relaxed">
                    Your Vibe Coding solution and self-explanation have both been recorded. Use the buttons on the left to continue.
                  </p>
                </div>
              )}
            </div>

            {/* Live Voice Waveform Timeline */}
            {!isCompleted && (
              <div className="w-full rounded-[8px] bg-[#F7F8FC] border border-[#E0E1F5] px-3.5 py-2.5 flex items-center gap-3">
                <span className="text-[11px] font-semibold tabular-nums text-[#385DF5] whitespace-nowrap shrink-0">
                  {elMins}:{elSecs} / {maxMins}:{maxSecs}
                </span>
                <canvas
                  ref={waveCanvasRef}
                  className="flex-1 h-10 block min-w-0"
                  aria-label="Live voice waveform timeline"
                />
                <span
                  className={`text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 px-2 py-0.5 rounded-[6px] border ${
                    phase === 'recording'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-white border-[#E0E1F5] text-slate-500'
                  }`}
                >
                  {phase === 'recording' ? 'Listening' : phase === 'uploading' ? 'Saving' : 'Mic Ready'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500 tabular-nums">
                {phase === 'ready'
                  ? `Max duration: ${maxMins}:${maxSecs}`
                  : phase === 'recording'
                  ? `Time remaining: ${mins}:${secs}`
                  : phase === 'uploading'
                  ? 'Please stay on this page...'
                  : phase === 'done'
                  ? 'Recording completed.'
                  : 'Please check your connection.'}
              </span>

              {phase === 'ready' && (
                <Button
                  onClick={startRecording}
                  disabled={!cameraReady}
                  className="bg-[#385DF5] hover:bg-[#2B4CE0] rounded-[8px] gap-1.5"
                >
                  <Mic className="w-4 h-4" />
                  <span>Start Recording</span>
                </Button>
              )}
              {phase === 'recording' && (
                <Button
                  onClick={stopAndUpload}
                  className="bg-rose-600 hover:bg-rose-700 rounded-[8px] gap-1.5"
                >
                  <Square className="w-3.5 h-3.5 fill-white" />
                  <span>Stop &amp; Save Recording</span>
                </Button>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
