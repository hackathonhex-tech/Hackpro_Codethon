'use client';
import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contestApi } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Spinner } from '@/components/ui/Spinner';
import { ContestEntrySkeleton } from '@/components/ui/Skeleton';
import { useNavigation } from '@/components/ui/NavigationLoader';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import {
  ArrowLeft,
  Clock,
  Calendar,
  Award,
  ShieldAlert,
  Info,
  CheckCircle,
  Play,
  Camera,
  RotateCcw,
  ShieldCheck,
  X,
  Mic,
  MicOff,
} from 'lucide-react';

function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatCountdown(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export default function ContestEntryPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { startNavigation } = useNavigation();

  const [currentNow, setCurrentNow] = useState<number>(Date.now());
  const [preStartStep, setPreStartStep] = useState<'none' | 'rules' | 'camera'>('none');
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [capturedFace, setCapturedFace] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [ambientNoiseAvg, setAmbientNoiseAvg] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const noiseAudioCtxRef = useRef<AudioContext | null>(null);
  const noiseTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const noiseSamplesRef = useRef<number[]>([]);

  const stopCameraStream = useCallback(() => {
    if (noiseTimerRef.current) {
      clearInterval(noiseTimerRef.current);
      noiseTimerRef.current = null;
    }
    if (noiseAudioCtxRef.current) {
      noiseAudioCtxRef.current.close().catch(() => {});
      noiseAudioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const { data: contestData, isLoading } = useQuery({
    queryKey: ['contest', id],
    queryFn: () => contestApi.getContest(id).catch(() => null),
    retry: false,
  });

  const requiresAudioVerify = Boolean(
    (contestData as any)?.proctorConfig?.enabled &&
      (contestData as any)?.proctorConfig?.enableWebcam !== false &&
      (contestData as any)?.proctorConfig?.enableAudioMonitor !== false
  );

  const startCameraStream = useCallback(async () => {
    setCameraError(null);
    setCameraReady(false);
    setMicReady(false);
    stopCameraStream();
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera and microphone access are not supported in this browser or non-HTTPS context.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: requiresAudioVerify,
      });

      const videoTrack = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0];

      if (!videoTrack || videoTrack.readyState !== 'live') {
        stream.getTracks().forEach((t) => t.stop());
        setCameraError('Camera could not be activated. Please turn on your webcam and retry.');
        return;
      }
      if (requiresAudioVerify && (!audioTrack || audioTrack.readyState !== 'live' || audioTrack.muted)) {
        stream.getTracks().forEach((t) => t.stop());
        setCameraError('Both Camera and Microphone must be turned ON and unmuted before starting this assessment.');
        return;
      }

      if (audioTrack) {
        setMicReady(true);
        audioTrack.onmute = () => {
          setMicReady(false);
          setCameraError('Microphone was muted. Turn on your microphone to continue.');
        };
        audioTrack.onunmute = () => {
          setMicReady(true);
          setCameraError(null);
        };
        audioTrack.onended = () => {
          setMicReady(false);
          setCameraError('Microphone disconnected. Both Camera and Microphone are required.');
        };

        // Measure ambient environment noise average while face capture is active
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
            noiseSamplesRef.current = [];
            const ctx = new AudioCtx();
            noiseAudioCtxRef.current = ctx;
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 512;
            analyser.smoothingTimeConstant = 0.65;
            source.connect(analyser);

            const bins = new Uint8Array(analyser.frequencyBinCount);
            const sampleRate = ctx.sampleRate || 48000;
            const binHz = sampleRate / analyser.fftSize;
            const minBin = Math.max(1, Math.floor(300 / binHz));
            const maxBin = Math.min(bins.length - 1, Math.ceil(3400 / binHz));

            noiseTimerRef.current = setInterval(() => {
              if (!audioTrack.enabled || audioTrack.muted) return;
              analyser.getByteFrequencyData(bins);
              let sum = 0;
              let count = 0;
              for (let i = minBin; i <= maxBin; i++) {
                sum += bins[i];
                count++;
              }
              const avgByte = count > 0 ? sum / count : 0;
              const normalized = Math.min(100, Math.round((avgByte / 160) * 100));
              noiseSamplesRef.current.push(normalized);
              if (noiseSamplesRef.current.length > 40) {
                noiseSamplesRef.current.shift();
              }
              const mean = Math.round(
                noiseSamplesRef.current.reduce((a, b) => a + b, 0) / noiseSamplesRef.current.length
              );
              setAmbientNoiseAvg(mean);
              try {
                const payload = JSON.stringify({ avg: mean, updatedAt: Date.now() });
                sessionStorage.setItem(`hackpro_ambient_noise_${id}`, payload);
                localStorage.setItem(`hackpro_ambient_noise_${id}`, payload);
              } catch {}
            }, 250);
          }
        } catch {}
      } else {
        setMicReady(!requiresAudioVerify);
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
        setCameraReady(true);
      }
    } catch (err: any) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera and/or Microphone permission was denied. Allow BOTH Camera & Microphone in your browser address bar and retry.'
          : 'Unable to access Camera and Microphone. Ensure both devices are connected, unmuted, and not used by another app.'
      );
    }
  }, [requiresAudioVerify, stopCameraStream]);

  useEffect(() => {
    if (preStartStep === 'camera' && !capturedFace) {
      startCameraStream();
    } else if (preStartStep !== 'camera') {
      stopCameraStream();
    }
    return () => {
      if (preStartStep !== 'camera') {
        stopCameraStream();
      }
    };
  }, [preStartStep, capturedFace, startCameraStream, stopCameraStream]);

  useEffect(() => {
    return () => stopCameraStream();
  }, [stopCameraStream]);

  const handleCaptureFacePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const maxW = 400;
    const scale = Math.min(1, maxW / video.videoWidth);
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    if (noiseSamplesRef.current.length > 0) {
      const mean = Math.round(
        noiseSamplesRef.current.reduce((a, b) => a + b, 0) / noiseSamplesRef.current.length
      );
      setAmbientNoiseAvg(mean);
      try {
        const payload = JSON.stringify({ avg: mean, updatedAt: Date.now() });
        sessionStorage.setItem(`hackpro_ambient_noise_${id}`, payload);
        localStorage.setItem(`hackpro_ambient_noise_${id}`, payload);
      } catch {}
    }
    setCapturedFace(dataUrl);
    stopCameraStream();
  };

  // 1-second live ticker for dynamic wall-clock updates
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Real-time WebSocket listener for immediate instant status & duration changes
  useEffect(() => {
    if (!id) return;
    const socket = getSocket();
    if (!socket.connected) socket.connect();
    socket.emit('join:contest', { contestId: id });
    const handleStatusChange = (data: any) => {
      if (!data || !data.contestId || data.contestId === id) {
        queryClient.invalidateQueries({ queryKey: ['contest', id] });
        queryClient.invalidateQueries({ queryKey: ['attempt-check', id] });
      }
    };
    socket.on('contest:status-changed', handleStatusChange);
    socket.on('contest:settings-changed', handleStatusChange);
    socket.on('timer:sync', handleStatusChange);
    return () => {
      socket.off('contest:status-changed', handleStatusChange);
      socket.off('contest:settings-changed', handleStatusChange);
      socket.off('timer:sync', handleStatusChange);
    };
  }, [id, queryClient]);

  const { data: attemptData } = useQuery({
    queryKey: ['attempt-check', id],
    queryFn: () => contestApi.getAttemptState(id).catch(() => null),
    retry: false,
  });

  useEffect(() => {
    const raw = (contestData as any)?.attempt || attemptData;
    const isOff = Boolean((contestData as any)?.isTurnedOff);
    const computedSt = (contestData as any)?.computedStatus || (contestData as any)?.status;
    const isLive = !isOff && computedSt === 'live';

    if (raw) {
      const a = (raw as any)?.attempt || raw;
      if (a?.status === 'submitted' || a?.status === 'graded') {
        startNavigation('Opening results...');
        router.replace(`/contest/${id}/results`);
      } else if (a?.status === 'in_progress' && isLive) {
        startNavigation('Resuming active assessment...');
        router.replace(`/contest/${id}/attempt`);
      }
    }
  }, [contestData, attemptData, id, router, startNavigation]);

  const startMutation = useMutation({
    mutationFn: async () => {
      if (requiresFaceCapture && (!capturedFace || (requiresAudioVerify && !micReady))) {
        throw new Error('Both Camera and Microphone must be turned ON with face captured before starting.');
      }
      stopCameraStream();
      startNavigation('Initializing assessment environment...');
      return contestApi.startAttempt(id, {
        rulesAccepted,
        baselineFaceDataUrl: capturedFace || undefined,
        mediaVerified: requiresFaceCapture ? Boolean(capturedFace && (!requiresAudioVerify || micReady)) : true,
      });
    },
    onSuccess: () => {
      stopCameraStream();
      startNavigation('Launching test interface...');
      router.push(`/contest/${id}/attempt`);
    },
  });

  if (isLoading || !contestData) {
    return <ContestEntrySkeleton />;
  }

  const contest = contestData as {
    title?: string;
    startTime?: string;
    endTime?: string;
    durationMinutes?: number;
    totalMarks?: number;
    description?: string;
    instructions?: string;
    enableMcq?: boolean;
    enableFillBlank?: boolean;
    enableCoding?: boolean;
    mcqQuestionsPerParticipant?: number;
    fillBlankQuestionsPerParticipant?: number;
    questionsPerParticipant?: number;
    activationMode?: 'scheduled' | 'manual';
    isTurnedOff?: boolean;
    computedStatus?: string;
    status?: string;
    proctorConfig?: {
      enabled?: boolean;
      blockTabSwitch?: boolean;
      blockCopyPaste?: boolean;
      enforceFullscreen?: boolean;
      blockRightClick?: boolean;
      enableWebcam?: boolean;
      enableAudioMonitor?: boolean;
      detectMultipleLogin?: boolean;
      maxViolations?: number;
    };
  };

  const requiresFaceCapture = Boolean(contest.proctorConfig?.enabled && contest.proctorConfig?.enableWebcam !== false);

  const isManual = contest.activationMode === 'manual';
  const isTurnedOff = Boolean(contest.isTurnedOff);
  const rawStatus = (contest.computedStatus || contest.status || 'draft').toLowerCase();

  const startMs = contest.startTime ? new Date(contest.startTime).getTime() : 0;
  const endMs = contest.endTime ? new Date(contest.endTime).getTime() : 0;
  const start = startMs ? new Date(startMs) : null;
  const end = endMs ? new Date(endMs) : null;

  let isLive = false;
  let isUpcoming = false;
  let isOver = false;

  if (isTurnedOff) {
    // Explicitly turned off by administrator in either mode
    isOver = true;
  } else if (isManual) {
    // In MANUAL mode: ONLY LIVE when admin turned it ON (status === 'live' or computedStatus === 'live')
    if (rawStatus === 'live') {
      isLive = true;
    } else if (rawStatus === 'ended' || rawStatus === 'archived') {
      isOver = true;
    } else {
      // 'draft', 'scheduled', or not yet activated by admin
      isUpcoming = true;
    }
  } else {
    // In SCHEDULED mode:
    if (rawStatus === 'draft') {
      isUpcoming = true;
    } else if (rawStatus === 'archived' || rawStatus === 'ended') {
      isOver = true;
    } else if (startMs && currentNow < startMs) {
      // Scheduled start time is in the future
      isUpcoming = true;
    } else if (endMs && currentNow > endMs) {
      // Scheduled end time has passed
      isOver = true;
    } else if (startMs && endMs && currentNow >= startMs && currentNow <= endMs) {
      // Current time is strictly inside the live window
      isLive = true;
    } else {
      // Missing or invalid timeline dates
      isUpcoming = true;
    }
  }

  const secondsUntilStart = startMs && currentNow < startMs ? Math.max(0, Math.floor((startMs - currentNow) / 1000)) : 0;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Top Header */}
      <header className="bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-6 py-4 flex items-center justify-between sticky top-0 z-10 shadow-2xs">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/dashboard')}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#3760F8] hover:text-[#254EDB] px-3 py-1.5 rounded-lg bg-[#EEF2FF] hover:bg-[#E0E7FF] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </button>
          <h1 className="text-base font-bold text-slate-900 tracking-tight">{contest?.title || 'Contest Overview'}</h1>
        </div>
        <div className="flex items-center gap-2">
          {isLive && <Badge color="green" dot>Live Session</Badge>}
          {isUpcoming && <Badge color="yellow" dot>Starts Soon</Badge>}
          {isOver && <Badge color="gray">Ended</Badge>}
        </div>
      </header>

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 py-8 sm:py-10 space-y-6">
        {/* Contest Details Card */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-[#3760F8] uppercase tracking-wider">Assessment Specifications</span>
              <h2 className="text-xl font-bold text-slate-900 mt-1 tracking-tight">{contest?.title || 'Contest'}</h2>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
            <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-slate-400 mb-1">
                <Clock className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Duration</span>
              </div>
              <div className="text-base font-bold text-slate-900">
                {contest?.durationMinutes ? formatDuration(contest.durationMinutes) : '—'}
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-slate-400 mb-1">
                <Award className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Total Marks</span>
              </div>
              <div className="text-base font-bold text-[#3760F8]">
                {contest?.totalMarks ?? '—'} pts
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-slate-400 mb-1">
                <Calendar className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Starts</span>
              </div>
              <div className="text-xs font-semibold text-slate-800">
                {isManual ? 'Manual Control' : (start ? start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—')}
              </div>
              <div className="text-[10px] text-slate-600">
                {isManual ? 'Starts when you click Start' : (start ? start.toLocaleDateString() : '')}
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-slate-400 mb-1">
                <Calendar className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Ends</span>
              </div>
              <div className="text-xs font-semibold text-slate-800">
                {isManual ? (contest?.durationMinutes ? `${formatDuration(contest.durationMinutes)} timer` : 'Admin Controlled') : (end ? end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—')}
              </div>
              <div className="text-[10px] text-slate-600">
                {isManual ? 'Auto-submits on expiry' : (end ? end.toLocaleDateString() : '')}
              </div>
            </div>
          </div>

          {contest?.description && (
            <p className="text-slate-600 text-xs sm:text-sm border-t border-slate-100 pt-4 leading-relaxed">
              {contest.description}
            </p>
          )}
        </div>

        {/* Instructions */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-4">
          <div className="flex items-center gap-2 text-slate-900">
            <Info className="w-5 h-5 text-[#3760F8]" />
            <h3 className="text-base font-bold tracking-tight">Instructions &amp; Code of Conduct</h3>
          </div>
          <ul className="grid gap-2.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
            <li className="flex items-start gap-2.5">
              <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>Read all questions carefully. You may navigate freely across all sections and problems.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>Your timer starts immediately once you click <strong>Start Test</strong>. Timer is synchronized server-side.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>All MCQ answers and coding drafts are automatically saved every 30 seconds.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>The test will automatically lock and submit when the timer expires.</span>
            </li>
          </ul>
        </div>

        {/* Proctoring Rules */}
        {contest?.proctorConfig?.enabled && (
          <div className="bg-amber-50/70 border border-amber-200/80 rounded-3xl p-6 sm:p-7 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-amber-900">
              <ShieldAlert className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-bold tracking-tight">Automated Proctoring Rules Active</h3>
            </div>
            <div className="grid sm:grid-cols-2 gap-2 text-xs text-amber-950 font-medium pt-1">
              {contest.proctorConfig.blockTabSwitch && (
                <div className="bg-white/80 border border-amber-200/60 rounded-xl px-3 py-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Tab switching is tracked and logged.</span>
                </div>
              )}
              {contest.proctorConfig.blockCopyPaste && (
                <div className="bg-white/80 border border-amber-200/60 rounded-xl px-3 py-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Clipboard copy and paste is prohibited.</span>
                </div>
              )}
              {contest.proctorConfig.enforceFullscreen && (
                <div className="bg-white/80 border border-amber-200/60 rounded-xl px-3 py-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Full-screen mode is required throughout.</span>
                </div>
              )}
              {contest.proctorConfig.blockRightClick && (
                <div className="bg-white/80 border border-amber-200/60 rounded-xl px-3 py-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Context menu (right-click) is disabled.</span>
                </div>
              )}
              {contest.proctorConfig.enableWebcam !== false && (
                <div className="bg-white/80 border border-amber-200/60 rounded-xl px-3 py-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>AI webcam face &amp; object monitoring active.</span>
                </div>
              )}
              {contest.proctorConfig.enableAudioMonitor !== false && (
                <div className="bg-white/80 border border-amber-200/60 rounded-xl px-3 py-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Background noise &amp; audio monitor active.</span>
                </div>
              )}
            </div>
            {contest.proctorConfig.maxViolations && (
              <p className="text-[11px] text-amber-800 pt-1">
                Note: Exceeding <strong>{contest.proctorConfig.maxViolations} violations</strong> will automatically submit and terminate your test.
              </p>
            )}
          </div>
        )}

        {/* Action Button */}
        <div className="flex flex-col items-center justify-center pt-2">
          {isLive ? (
            <Button
              size="lg"
              onClick={() => {
                setRulesAccepted(false);
                setCapturedFace(null);
                setCameraError(null);
                setPreStartStep('rules');
              }}
              className="px-10 py-3.5 text-sm font-semibold rounded-2xl shadow-md hover:shadow-xl hover:shadow-[#3760F8]/25"
              leftIcon={<Play className="w-4 h-4 fill-white" />}
            >
              Start Assessment Now
            </Button>
          ) : isUpcoming ? (
            <div className="text-center bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-xs max-w-md w-full space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-600">
                <Clock className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {isManual ? 'Assessment is Currently Turned OFF' : 'Assessment Opens Soon'}
                </h4>
                {isManual ? (
                  <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                    This contest is set to Manual Activation mode. Waiting for the administrator to turn the assessment LIVE. This page will update automatically as soon as it is turned on.
                  </p>
                ) : secondsUntilStart > 0 ? (
                  <div className="mt-2.5">
                    <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">Live Countdown</span>
                    <span className="text-3xl font-mono font-black text-[#3760F8] tracking-tight">
                      {formatCountdown(secondsUntilStart)}
                    </span>
                    <p className="text-xs text-slate-500 mt-1">
                      Unlocks at {start ? start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'start time'}. Your test will unlock automatically without refreshing.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 mt-1">
                    {rawStatus === 'draft'
                      ? 'This assessment is currently in draft mode.'
                      : 'Preparing test session. Unlocking in real-time...'}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="text-center bg-white border border-slate-200 rounded-2xl p-6 shadow-xs max-w-sm">
              <p className="text-sm font-semibold text-slate-800">Contest Closed</p>
              <p className="text-xs text-slate-500 mt-1">
                {isTurnedOff
                  ? 'This assessment has been turned off by the administrator.'
                  : 'This test has officially concluded.'}
              </p>
            </div>
          )}

          {startMutation.isError && (
            <div className="flex items-center gap-2 mt-3 px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
              <span>
                {(startMutation.error as any)?.response?.data?.error?.message ||
                  (startMutation.error as any)?.response?.data?.message ||
                  (startMutation.error as any)?.message ||
                  'Failed to start. Please try again.'}
              </span>
            </div>
          )}
        </div>
      </main>

      {/* Pre-Start Gate Modal: Step 1 (Rules & Regulations) -> Step 2 (Face Image Capture) */}
      {preStartStep !== 'none' && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center">
                  {preStartStep === 'rules' ? <ShieldCheck className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#3760F8] block">
                    {preStartStep === 'rules'
                      ? (requiresFaceCapture ? 'Step 1 of 2 • Pre-Exam Agreement' : 'Pre-Exam Agreement')
                      : 'Step 2 of 2 • Identity & Face Verification'}
                  </span>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {preStartStep === 'rules' ? 'Rules & Regulations' : 'Capture Candidate Face Photo'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setPreStartStep('none');
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {preStartStep === 'rules' ? (
                <>
                  <div className="bg-blue-50/70 border border-blue-200/70 rounded-2xl p-4 space-y-2">
                    <p className="text-xs font-bold text-slate-900">Assessment Sections Progression</p>
                    <div className="flex items-center gap-2 flex-wrap text-[11px] font-semibold">
                      {contest.enableMcq && (
                        <span className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-purple-700">
                          1. MCQ ({contest.mcqQuestionsPerParticipant || 'Pool'})
                        </span>
                      )}
                      {contest.enableFillBlank && (
                        <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-800">
                          {contest.enableMcq ? '2' : '1'}. Fill in the Blanks ({contest.fillBlankQuestionsPerParticipant || 'Pool'})
                        </span>
                      )}
                      {contest.enableCoding !== false && (
                        <span className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[#3760F8]">
                          {[contest.enableMcq, contest.enableFillBlank].filter(Boolean).length + 1}. Coding ({contest.questionsPerParticipant ?? 2})
                        </span>
                      )}
                    </div>
                  </div>

                  {contest.instructions && (
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                      <span className="font-bold text-slate-900 block mb-1">Contest Instructions:</span>
                      {contest.instructions}
                    </div>
                  )}

                  <ul className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
                    {requiresFaceCapture && (
                      <li className="flex items-start gap-2.5">
                        <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>Keep your webcam centered on your face and your environment quiet throughout the exam.</span>
                      </li>
                    )}
                    <li className="flex items-start gap-2.5">
                      <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>Do not switch tabs, exit fullscreen mode, copy/paste, or use prohibited secondary devices.</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>
                        {requiresFaceCapture
                          ? 'Your timer begins right after Face Verification and automatically submits your answers when time expires.'
                          : 'Your timer begins right after starting and automatically submits your answers when time expires.'}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>Only one active browser session per candidate is permitted.</span>
                    </li>
                  </ul>

                  <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 cursor-pointer hover:border-[#3760F8]/50 transition-colors">
                    <input
                      type="checkbox"
                      checked={rulesAccepted}
                      onChange={(e) => setRulesAccepted(e.target.checked)}
                      className="w-4 h-4 mt-0.5 accent-[#3760F8] rounded cursor-pointer shrink-0"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      I have read and agree to abide by all Assessment Rules, Proctoring Policies, and Code of Conduct.
                    </span>
                  </label>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Look straight into your camera with good lighting and capture a clear photo of your face. Both <strong>Camera</strong> and <strong>Microphone</strong> must remain ON to start and complete this assessment.
                  </p>

                  {/* Live Camera & Microphone Hardware Requirement Indicators */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                      cameraReady || capturedFace
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}>
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>{cameraReady || capturedFace ? 'Camera: ON' : 'Camera: Required'}</span>
                    </div>
                    <div className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                      !requiresAudioVerify || micReady
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}>
                      {!requiresAudioVerify || micReady ? <Mic className="w-4 h-4 shrink-0" /> : <MicOff className="w-4 h-4 shrink-0" />}
                      <span>
                        {!requiresAudioVerify ? 'Audio: Optional' : micReady ? 'Microphone: ON' : 'Microphone: Required'}
                      </span>
                    </div>
                  </div>

                  {requiresAudioVerify && ambientNoiseAvg !== null && (
                    <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                      <span className="font-semibold text-slate-600">
                        Environment Noise Baseline (Auto-calibrated)
                      </span>
                      <span className="font-extrabold text-[#3760F8]">
                        {ambientNoiseAvg}% avg &bull; Alert above {Math.min(86, Math.max(33, Math.round(ambientNoiseAvg + Math.max(18, ambientNoiseAvg * 0.4))))}%
                      </span>
                    </div>
                  )}

                  {cameraError ? (
                    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 text-center space-y-3">
                      <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
                      <p className="text-xs font-semibold text-rose-800">{cameraError}</p>
                      <Button size="sm" variant="outline" onClick={startCameraStream}>
                        Retry Camera &amp; Mic Access
                      </Button>
                    </div>
                  ) : capturedFace ? (
                    <div className="space-y-3 text-center">
                      <div className="relative rounded-2xl overflow-hidden border-2 border-emerald-400 bg-slate-900 max-w-sm mx-auto aspect-video flex items-center justify-center">
                        <img src={capturedFace} alt="Captured candidate face" className="w-full h-full object-cover" />
                        <span className="absolute bottom-2 right-2 bg-emerald-600 text-white text-[10px] font-bold px-2.5 py-0.5 rounded-full shadow-xs">
                          Face Captured
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setCapturedFace(null)}
                        leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                      >
                        Retake Photo
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3 text-center">
                      <div className="relative rounded-2xl overflow-hidden border-2 border-slate-300 bg-slate-900 max-w-sm mx-auto aspect-video flex items-center justify-center">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover scale-x-[-1]"
                        />
                        {/* Subtle face guide oval */}
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <div className="w-32 h-40 rounded-full border-2 border-dashed border-white/75 shadow-[0_0_0_9999px_rgba(15,23,42,0.28)]" />
                        </div>
                      </div>
                      <Button
                        size="md"
                        onClick={handleCaptureFacePhoto}
                        disabled={!cameraReady || (requiresAudioVerify && !micReady)}
                        leftIcon={<Camera className="w-4 h-4" />}
                      >
                        {cameraReady && (!requiresAudioVerify || micReady) ? 'Capture Face Photo' : 'Allow Camera & Mic First...'}
                      </Button>
                    </div>
                  )}

                  {startMutation.isError && (
                    <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                      <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
                      <span>
                        {(startMutation.error as any)?.response?.data?.error?.message ||
                          (startMutation.error as any)?.response?.data?.message ||
                          (startMutation.error as any)?.message ||
                          'Failed to start assessment.'}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
              {preStartStep === 'rules' ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPreStartStep('none')}
                  >
                    Cancel
                  </Button>
                  {requiresFaceCapture ? (
                    <Button
                      size="sm"
                      disabled={!rulesAccepted}
                      onClick={() => setPreStartStep('camera')}
                    >
                      Proceed to Face Capture &rarr;
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={!rulesAccepted || startMutation.isPending}
                      loading={startMutation.isPending}
                      onClick={() => startMutation.mutate()}
                      leftIcon={<Play className="w-3.5 h-3.5 fill-white" />}
                    >
                      Begin Assessment
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      stopCameraStream();
                      setPreStartStep('rules');
                    }}
                  >
                    &larr; Back to Rules
                  </Button>
                  <Button
                    size="sm"
                    disabled={!capturedFace || (requiresAudioVerify && !micReady) || startMutation.isPending}
                    loading={startMutation.isPending}
                    onClick={() => startMutation.mutate()}
                    leftIcon={<Play className="w-3.5 h-3.5 fill-white" />}
                  >
                    Begin Assessment
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
