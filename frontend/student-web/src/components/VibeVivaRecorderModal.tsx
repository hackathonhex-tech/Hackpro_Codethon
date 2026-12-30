'use client';

import { useEffect, useRef, useState } from 'react';
import { Mic, Video, Square, CheckCircle2, AlertTriangle, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface VibeVivaRecorderModalProps {
  open: boolean;
  contestId: string;
  questionId: string;
  questionTitle: string;
  prompt: string;
  maxDurationSeconds?: number;
  vivaWeightPercent?: number;
  codeWeightPercent?: number;
  onSubmitClip: (payload: {
    contestId: string;
    questionId: string;
    blob: Blob;
    transcriptFallback: string;
  }) => Promise<any>;
  onComplete: (result: any) => void;
  onClose?: () => void;
}

export function VibeVivaRecorderModal({
  open,
  contestId,
  questionId,
  questionTitle,
  prompt,
  maxDurationSeconds = 90,
  vivaWeightPercent = 30,
  codeWeightPercent = 70,
  onSubmitClip,
  onComplete,
}: VibeVivaRecorderModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef<string>('');
  const submittedRef = useRef<boolean>(false);

  const [phase, setPhase] = useState<'ready' | 'recording' | 'uploading' | 'done' | 'error'>('ready');
  const [remaining, setRemaining] = useState<number>(maxDurationSeconds);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState<boolean>(false);

  const stopTracks = () => {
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

    // Optional browser Web Speech API fallback transcript (free, zero backend cost)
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
        setTimeout(() => onComplete(res), 800);
      } catch (err: any) {
        setPhase('error');
        setErrorMsg(
          err?.response?.data?.error?.message ||
            err?.message ||
            'Could not upload explanation. Please notify your coordinator.'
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

  const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
  const secs = String(remaining % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 font-poppins">
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#E0E1F5] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-[#385DF5] to-[#254EDB] text-white flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/80">
              <Video className="w-3.5 h-3.5" />
              Single-Take Self-Explanation
            </span>
            <h2 className="text-base font-bold mt-0.5">{questionTitle}</h2>
          </div>
          <span className="px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-semibold shrink-0">
            {codeWeightPercent}% Code + {vivaWeightPercent}% Explanation
          </span>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-3.5 rounded-xl bg-[#EEF2FF] border border-[#C7D4FC] text-xs text-[#1A1B24] leading-relaxed">
            <strong className="text-[#385DF5] block mb-0.5">Prompt to Explain:</strong>
            {prompt}
          </div>

          <div className="relative aspect-video rounded-xl bg-slate-900 overflow-hidden border border-slate-200 flex items-center justify-center">
            <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
            {phase === 'recording' && (
              <div className="absolute top-3 left-3 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-600 text-white text-xs font-bold shadow">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span>REC &bull; {mins}:{secs}</span>
              </div>
            )}
            {phase === 'uploading' && (
              <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center gap-2 text-white">
                <Loader2 className="w-7 h-7 animate-spin" />
                <span className="text-xs font-semibold">Uploading &amp; saving your explanation...</span>
              </div>
            )}
            {phase === 'done' && (
              <div className="absolute inset-0 bg-emerald-950/80 flex flex-col items-center justify-center gap-2 text-white">
                <CheckCircle2 className="w-9 h-9 text-emerald-400" />
                <span className="text-sm font-bold">Explanation Submitted!</span>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              Start when ready &mdash; <strong className="text-slate-700">only one recording take</strong> is allowed.
            </span>

            {phase === 'ready' && (
              <Button
                onClick={startRecording}
                disabled={!cameraReady}
                className="bg-[#385DF5] hover:bg-[#2B4CE0] gap-1.5"
              >
                <Mic className="w-4 h-4" />
                <span>Start Recording ({mins}:{secs})</span>
              </Button>
            )}
            {phase === 'recording' && (
              <Button
                onClick={stopAndUpload}
                className="bg-rose-600 hover:bg-rose-700 gap-1.5"
              >
                <Square className="w-4 h-4 fill-white" />
                <span>Stop &amp; Submit</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
