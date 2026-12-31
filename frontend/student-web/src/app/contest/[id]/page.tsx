'use client';
import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contestApi } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/authStore';
import { detectBrowserExtensions, type ExtensionDetectionResult } from '@/lib/extensionDetector';
import { buildSebLaunchUrls, getSebSecurityProof, type SebProof } from '@/lib/seb';
import {
  preloadPreExamFaceLandmarker,
  getSharedPreExamFaceLandmarker,
  resetSharedPreExamFaceLandmarkerCache,
  detectPreExamHeadPose,
  analyzeFaceLightingAndGlare,
  validateFullFaceInFrame,
  type FacePoseStep,
  type LightingGlareStatus,
} from '@/lib/preExamPose';
import {
  extractFaceIdentitySignature,
  saveStoredFaceSignature,
  type FaceIdentitySignature,
} from '@/lib/faceIdentity';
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
  Lock,
  Download,
  Monitor,
  Laptop,
  BookOpen,
  ChevronRight,
  ChevronDown,
  Code2,
  Layers,
  FileEdit,
  ClipboardX,
  Maximize2,
  MousePointerClick,
  Database,
  FileCheck2,
  MonitorCheck,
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
  const { startNavigation, stopNavigation } = useNavigation();

  const [currentNow, setCurrentNow] = useState<number>(Date.now());
  const [preStartStep, setPreStartStep] = useState<'none' | 'camera'>('none');
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [legalDocTab, setLegalDocTab] = useState<'privacy' | 'terms'>('privacy');
  const [openPrivacySection, setOpenPrivacySection] = useState<'none' | 'purpose' | 'storage'>('none');
  const [consentExpanded, setConsentExpanded] = useState(true);
  const [capturedPoses, setCapturedPoses] = useState<{
    front: string | null;
    left: string | null;
    right: string | null;
  }>({ front: null, left: null, right: null });
  const [poseAiReady, setPoseAiReady] = useState(false);
  const [poseAiUnavailable, setPoseAiUnavailable] = useState(false);
  const [poseAiRetryKey, setPoseAiRetryKey] = useState(0);
  const [poseHint, setPoseHint] = useState<string>('Initializing face verification...');
  const [poseMatched, setPoseMatched] = useState(false);
  const [fullFaceOk, setFullFaceOk] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [preExamFaceCount, setPreExamFaceCount] = useState(0);
  const [lightingStatus, setLightingStatus] = useState<LightingGlareStatus>('ok');
  const [lightingMessage, setLightingMessage] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [ambientNoiseAvg, setAmbientNoiseAvg] = useState<number | null>(null);
  const [extensionCheck, setExtensionCheck] = useState<ExtensionDetectionResult>({ detected: false, reasons: [] });
  const [sebProof, setSebProof] = useState<SebProof>({ detected: false });
  const [checkingSeb, setCheckingSeb] = useState(false);
  const [sebLaunching, setSebLaunching] = useState<'launch' | 'download' | null>(null);
  const [sebLaunchError, setSebLaunchError] = useState<string | null>(null);
  const [sebExchanging, setSebExchanging] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).has('sebToken');
    }
    return false;
  });

  const refreshSebCheck = useCallback(async () => {
    setCheckingSeb(true);
    try {
      const res = await getSebSecurityProof();
      setSebProof(res);
      return res;
    } finally {
      setCheckingSeb(false);
    }
  }, []);

  useEffect(() => {
    void refreshSebCheck();
  }, [refreshSebCheck]);

  // Exchange SEB launch handoff token on arrival inside Safe Exam Browser so candidate stays signed in
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const sebToken = params.get('sebToken');
    if (!sebToken) {
      setSebExchanging(false);
      return;
    }
    let cancelled = false;
    setSebExchanging(true);
    setSebLaunchError(null);
    getSebSecurityProof()
      .then((proof) => contestApi.exchangeSebToken(sebToken, id, proof))
      .then((res) => {
        if (cancelled) return;
        useAuthStore.getState().setAuth(res.user, res.accessToken, res.refreshToken);
        const cleanUrl = window.location.pathname;
        window.history.replaceState(null, '', cleanUrl);
        queryClient.invalidateQueries({ queryKey: ['contest', id] });
        queryClient.invalidateQueries({ queryKey: ['attempt-check', id] });
        void refreshSebCheck();
      })
      .catch((err: any) => {
        if (cancelled) return;
        setSebLaunchError(
          err?.response?.data?.error?.message ||
            err?.response?.data?.message ||
            'SEB session token expired. Please log in or relaunch from Chrome.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setSebExchanging(false);
          stopNavigation();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, queryClient, refreshSebCheck, stopNavigation]);

  const handleSebAction = async (mode: 'launch' | 'download') => {
    setSebLaunching(mode);
    setSebLaunchError(null);
    stopNavigation();
    try {
      const data = await contestApi.createSebLaunch(id);
      const targetUrl = mode === 'launch' ? data.deepLinkUrl : data.downloadUrl;
      const a = document.createElement('a');
      a.href = targetUrl;
      if (mode === 'download') {
        a.setAttribute('download', '');
      }
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      const fallbackUrl = mode === 'launch' ? sebUrls.deepLinkUrl : sebUrls.downloadUrl;
      window.location.href = fallbackUrl;
    } finally {
      setTimeout(() => {
        setSebLaunching(null);
        stopNavigation();
      }, 300);
    }
  };

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const noiseAudioCtxRef = useRef<AudioContext | null>(null);
  const noiseTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const noiseSamplesRef = useRef<number[]>([]);
  const faceDetectorRef = useRef<any>(null);
  const poseCheckTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const poseMatchStreakRef = useRef(0);
  const autoStartedRef = useRef(false);
  const frontSignatureRef = useRef<FaceIdentitySignature | null>(null);

  const stopCameraStream = useCallback(() => {
    if (poseCheckTimerRef.current) {
      clearInterval(poseCheckTimerRef.current);
      poseCheckTimerRef.current = null;
    }
    faceDetectorRef.current = null;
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
    setPoseAiReady(false);
    setPoseMatched(false);
    setFullFaceOk(false);
    setPreExamFaceCount(0);
    setLightingStatus('ok');
    setLightingMessage(null);
    poseMatchStreakRef.current = 0;
  }, []);

  const {
    data: contestData,
    isLoading,
    error: contestLoadError,
  } = useQuery({
    queryKey: ['contest', id],
    queryFn: () => contestApi.getContest(id),
    enabled: !sebExchanging,
    retry: false,
  });

  const { data: sebInstallers } = useQuery({
    queryKey: ['seb-installers'],
    queryFn: () => contestApi.getSebInstallers(),
    enabled: Boolean((contestData as any)?.sebConfig?.enabled && !sebProof.detected),
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  const handleDownloadSebInstaller = (platform: 'windows' | 'macos') => {
    const info = sebInstallers?.[platform];
    const targetUrl =
      info?.directFile && info.url ? info.url : contestApi.getSebInstallerDownloadUrl(platform);
    const a = document.createElement('a');
    a.href = targetUrl;
    if (info?.filename) {
      a.setAttribute('download', info.filename);
    }
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const requiresAudioVerify = Boolean(
    (contestData as any)?.proctorConfig?.enabled &&
      (contestData as any)?.proctorConfig?.enableWebcam !== false &&
      (contestData as any)?.proctorConfig?.enableAudioMonitor !== false
  );
  const requiresProctorCheck = Boolean((contestData as any)?.proctorConfig?.enabled);

  const runExtensionCheck = useCallback(() => {
    if (!requiresProctorCheck) {
      setExtensionCheck({ detected: false, reasons: [] });
      return { detected: false, reasons: [] };
    }
    const res = detectBrowserExtensions();
    setExtensionCheck(res);
    return res;
  }, [requiresProctorCheck]);

  useEffect(() => {
    if (!requiresProctorCheck) return;
    runExtensionCheck();
    const timer = setInterval(runExtensionCheck, 2000);
    return () => clearInterval(timer);
  }, [requiresProctorCheck, runExtensionCheck]);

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
        audio: requiresAudioVerify
          ? { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
          : false,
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

            const timeBins = new Uint8Array(analyser.fftSize);

            noiseTimerRef.current = setInterval(() => {
              if (!audioTrack.enabled || audioTrack.muted) return;
              analyser.getByteTimeDomainData(timeBins);
              let sumSq = 0;
              for (let i = 0; i < timeBins.length; i++) {
                const sample = (timeBins[i] - 128) / 128;
                sumSq += sample * sample;
              }
              const rms = Math.sqrt(sumSq / timeBins.length);
              const normalized = Math.min(100, Math.round(rms * 420));
              noiseSamplesRef.current.push(normalized);
              if (noiseSamplesRef.current.length > 40) {
                noiseSamplesRef.current.shift();
              }
              const mean = Math.round(
                noiseSamplesRef.current.reduce((a, b) => a + b, 0) / noiseSamplesRef.current.length
              );
              setAmbientNoiseAvg(mean);
              try {
                const payload = JSON.stringify({ avg: mean, mode: 'rms_v2', updatedAt: Date.now() });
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

  const allPosesCaptured = Boolean(capturedPoses.front && capturedPoses.left && capturedPoses.right);
  const activePoseStep: FacePoseStep | 'done' = !capturedPoses.front
    ? 'front'
    : !capturedPoses.left
      ? 'left'
      : !capturedPoses.right
        ? 'right'
        : 'done';
  const activePoseStepRef = useRef<FacePoseStep | 'done'>(activePoseStep);
  useEffect(() => {
    activePoseStepRef.current = activePoseStep;
  }, [activePoseStep]);

  const captureCurrentPoseFrame = useCallback(
    (step: FacePoseStep) => {
      const video = videoRef.current;
      const detector = faceDetectorRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return;
      if (!detector) {
        setCaptureError('Face detection AI is not ready yet. Wait a moment and try again.');
        return;
      }

      const maxW = 480;
      const scale = Math.min(1, maxW / video.videoWidth);
      const w = Math.round(video.videoWidth * scale);
      const h = Math.round(video.videoHeight * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, w, h);

      // Re-verify the exact captured frame before accepting it (no blind/unclear captures)
      try {
        const res = detector.detect(canvas);
        const count = res?.faceLandmarks?.length || 0;
        if (count === 0) {
          setCaptureError('No face detected in the captured image. Retake with your full face clearly visible.');
          return;
        }
        if (count > 1) {
          setCaptureError(`Multiple faces (${count}) detected in captured image. Ensure only you are in frame and retake.`);
          return;
        }

        const landmarks = res.faceLandmarks[0];
        const light = analyzeFaceLightingAndGlare(ctx, w, h, landmarks);
        if (light.status !== 'ok') {
          setCaptureError(`${light.message} Please retake.`);
          return;
        }

        const fullFace = validateFullFaceInFrame(landmarks, ctx, w, h);
        if (!fullFace.valid) {
          setCaptureError(`${fullFace.reason || 'Full face not clearly visible.'} Please retake.`);
          return;
        }

        const detected = detectPreExamHeadPose(landmarks);
        if (!detected || detected.pose !== step) {
          const angleLabel = step === 'front' ? 'looking straight' : step === 'left' ? 'turned left' : 'turned right';
          setCaptureError(`Captured image did not match ${step.toUpperCase()} angle (${angleLabel}). Please adjust and retake.`);
          return;
        }
      } catch {
        setCaptureError('Unable to verify captured face image. Please retake.');
        return;
      }

      setCaptureError(null);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      if (step === 'front') {
        try {
          const frontRes = detector.detect(canvas);
          const frontLandmarks = frontRes?.faceLandmarks?.[0];
          if (frontLandmarks) {
            const sig = extractFaceIdentitySignature(frontLandmarks, ctx, w, h);
            if (sig) {
              frontSignatureRef.current = sig;
              saveStoredFaceSignature(id, sig);
            }
          }
        } catch {}
      }

      if (noiseSamplesRef.current.length > 0) {
        const mean = Math.round(
          noiseSamplesRef.current.reduce((a, b) => a + b, 0) / noiseSamplesRef.current.length
        );
        setAmbientNoiseAvg(mean);
        try {
          const payload = JSON.stringify({ avg: mean, mode: 'rms_v2', updatedAt: Date.now() });
          sessionStorage.setItem(`hackpro_ambient_noise_${id}`, payload);
          localStorage.setItem(`hackpro_ambient_noise_${id}`, payload);
        } catch {}
      }

      poseMatchStreakRef.current = 0;
      setPoseMatched(false);
      setFullFaceOk(false);
      setCapturedPoses((prev) => {
        const next = { ...prev, [step]: dataUrl };
        if (next.front && next.left && next.right) {
          stopCameraStream();
        }
        return next;
      });
    },
    [id, stopCameraStream]
  );

  useEffect(() => {
    if (preStartStep === 'camera' && !allPosesCaptured) {
      startCameraStream();
    } else if (preStartStep !== 'camera' || allPosesCaptured) {
      stopCameraStream();
    }
    return () => {
      if (preStartStep !== 'camera') {
        stopCameraStream();
      }
    };
  }, [preStartStep, allPosesCaptured, startCameraStream, stopCameraStream]);

  useEffect(() => {
    return () => {
      stopCameraStream();
      resetSharedPreExamFaceLandmarkerCache();
    };
  }, [stopCameraStream]);

  const requiresWebcamVerify = Boolean(
    (contestData as any)?.proctorConfig?.enabled &&
      (contestData as any)?.proctorConfig?.enableWebcam !== false
  );

  // Eagerly warm MediaPipe WASM & face model while candidate reads guidelines/checks inside SEB
  useEffect(() => {
    if (!requiresWebcamVerify || allPosesCaptured) return;
    void preloadPreExamFaceLandmarker(3).catch(() => {});
  }, [requiresWebcamVerify, allPosesCaptured]);

  // Real-time 3-Pose AI Face Verification (Front -> Left -> Right)
  useEffect(() => {
    if (preStartStep !== 'camera' || !cameraReady || allPosesCaptured) return;

    let cancelled = false;
    setPoseAiUnavailable(false);
    setPoseHint('Loading AI face verification...');

    const runVerification = async () => {
      let detector = faceDetectorRef.current;
      if (!detector) {
        try {
          detector = await getSharedPreExamFaceLandmarker(3);
          if (cancelled) {
            return;
          }
          faceDetectorRef.current = detector;
          setPoseAiReady(true);
        } catch {
          if (!cancelled) {
            setPoseAiUnavailable(true);
            setPoseAiReady(false);
            setPoseMatched(false);
            setPreExamFaceCount(0);
            setPoseHint(
              'AI face detection model could not load. Check your network and click "Retry Face Detection" before continuing.'
            );
          }
          return;
        }
      } else {
        setPoseAiReady(true);
      }

      const workCanvas = document.createElement('canvas');
      workCanvas.width = 320;
      workCanvas.height = 240;

      poseCheckTimerRef.current = setInterval(() => {
        const currentStep = activePoseStepRef.current;
        if (cancelled || currentStep === 'done') return;
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
        const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, 320, 240);

        try {
          const res = detector.detect(workCanvas);
          const count = res?.faceLandmarks?.length || 0;
          setPreExamFaceCount(count);

          const light = analyzeFaceLightingAndGlare(
            ctx,
            320,
            240,
            count >= 1 ? res.faceLandmarks[0] : undefined
          );
          setLightingStatus(light.status);
          setLightingMessage(light.status === 'ok' ? null : light.message);

          if (count === 0) {
            poseMatchStreakRef.current = 0;
            setPoseMatched(false);
            setFullFaceOk(false);
            if (light.status === 'too_dark') {
              setPoseHint('Room is too dark — move to a brighter place so your face can be detected.');
            } else if (light.status === 'glare' || light.status === 'backlight') {
              setPoseHint(light.message);
            } else {
              setPoseHint('No face detected. Face verification is required — center your face inside the oval.');
            }
            return;
          }
          if (count > 1) {
            poseMatchStreakRef.current = 0;
            setPoseMatched(false);
            setFullFaceOk(false);
            setPoseHint(
              `Multiple faces/heads (${count}) detected! Individual candidate verification only — ensure others step out of frame.`
            );
            return;
          }

          if (light.status !== 'ok') {
            poseMatchStreakRef.current = 0;
            setPoseMatched(false);
            setFullFaceOk(false);
            setPoseHint(light.message);
            return;
          }

          const fullFace = validateFullFaceInFrame(res.faceLandmarks[0], ctx, 320, 240);
          if (!fullFace.valid) {
            poseMatchStreakRef.current = 0;
            setPoseMatched(false);
            setFullFaceOk(false);
            setPoseHint(fullFace.reason || 'Center your full face clearly inside the oval.');
            return;
          }
          setFullFaceOk(true);

          const detected = detectPreExamHeadPose(res.faceLandmarks[0]);
          if (!detected) return;

          if (detected.pose === currentStep) {
            poseMatchStreakRef.current += 1;
            setPoseMatched(true);
            const poseLabel =
              currentStep === 'front'
                ? 'Front full face verified! Click "Capture Front Photo" below.'
                : currentStep === 'left'
                  ? 'Left angle verified! Click "Capture Left Photo" below.'
                  : 'Right angle verified! Click "Capture Right Photo" below.';
            setPoseHint(poseLabel);
          } else {
            poseMatchStreakRef.current = 0;
            setPoseMatched(false);
            if (currentStep === 'front') {
              setPoseHint('Look STRAIGHT into the camera.');
            } else if (currentStep === 'left') {
              setPoseHint('Slowly turn your head to your LEFT.');
            } else {
              setPoseHint('Slowly turn your head to your RIGHT.');
            }
          }
        } catch {
          // Ignore single frame errors
        }
      }, 350);
    };

    runVerification();
    return () => {
      cancelled = true;
      if (poseCheckTimerRef.current) {
        clearInterval(poseCheckTimerRef.current);
        poseCheckTimerRef.current = null;
      }
    };
  }, [preStartStep, cameraReady, allPosesCaptured, poseAiRetryKey]);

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
    enabled: !sebExchanging,
    retry: false,
  });

  useEffect(() => {
    const raw = (contestData as any)?.attempt || attemptData;
    const isOff = Boolean((contestData as any)?.isTurnedOff);
    const computedSt = (contestData as any)?.computedStatus || (contestData as any)?.status;
    const isLive = !isOff && computedSt === 'live';

    const sebRequired = Boolean((contestData as any)?.sebConfig?.enabled);
    if (raw) {
      const a = (raw as any)?.attempt || raw;
      if (a?.status === 'submitted' || a?.status === 'graded') {
        startNavigation('Opening results...');
        router.replace(`/contest/${id}/results`);
      } else if (a?.status === 'in_progress' && isLive && (!sebRequired || sebProof.detected)) {
        startNavigation('Resuming active assessment...');
        router.replace(`/contest/${id}/attempt`);
      }
    }
  }, [contestData, attemptData, sebProof.detected, id, router, startNavigation]);

  const startMutation = useMutation({
    mutationFn: async () => {
      const sebRequired = Boolean(contestData?.sebConfig?.enabled);
      const latestSeb = await refreshSebCheck();
      if (sebRequired && !latestSeb.detected) {
        throw new Error('This assessment must be opened inside Safe Exam Browser (SEB).');
      }
      if (requiresProctorCheck && !latestSeb.detected) {
        const extRes = runExtensionCheck();
        if (extRes.detected) {
          throw new Error('Active Chrome/Edge browser extensions detected. Disable all extensions (or use Incognito/InPrivate) and refresh to start.');
        }
      }
      if (requiresFaceCapture && (!capturedPoses.front || !capturedPoses.left || !capturedPoses.right || (requiresAudioVerify && !micReady))) {
        throw new Error('Front, Left & Right face verification and Microphone access are required before starting.');
      }
      stopCameraStream();
      startNavigation('Initializing assessment environment...');
      return contestApi.startAttempt(id, {
        rulesAccepted,
        privacyAccepted: contestData?.proctorConfig?.enabled ? privacyAccepted : true,
        baselineFaceDataUrl: capturedPoses.front || undefined,
        baselineFaceLeftDataUrl: capturedPoses.left || undefined,
        baselineFaceRightDataUrl: capturedPoses.right || undefined,
        baselineFaceSignature: frontSignatureRef.current || undefined,
        mediaVerified: requiresFaceCapture
          ? Boolean(capturedPoses.front && capturedPoses.left && capturedPoses.right && (!requiresAudioVerify || micReady))
          : true,
        sebDetected: latestSeb.detected,
        ...(latestSeb.sebConfigKeyHash ? { sebConfigKeyHash: latestSeb.sebConfigKeyHash } : {}),
        ...(latestSeb.sebPageUrl ? { sebPageUrl: latestSeb.sebPageUrl } : {}),
      });
    },
    onSuccess: () => {
      stopCameraStream();
      startNavigation('Launching test interface...');
      router.push(`/contest/${id}/attempt`);
    },
  });

  const retakePose = useCallback((pose: FacePoseStep) => {
    autoStartedRef.current = false;
    poseMatchStreakRef.current = 0;
    if (pose === 'front') {
      frontSignatureRef.current = null;
    }
    setPoseMatched(false);
    setFullFaceOk(false);
    setCaptureError(null);
    setCapturedPoses((prev) => ({ ...prev, [pose]: null }));
  }, []);

  if (sebExchanging || isLoading) {
    return <ContestEntrySkeleton />;
  }

  if (contestLoadError || !contestData) {
    const accessErrMsg =
      (contestLoadError as any)?.response?.data?.error?.message ||
      (contestLoadError as any)?.response?.data?.message ||
      'You are not enrolled in this assessment or your access has been removed.';
    return (
      <main className="min-h-screen bg-[#F7F8FC] flex items-center justify-center p-6 font-poppins">
        <div className="w-full max-w-md bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_6px_24px_-4px_rgba(15,23,42,0.08)] p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6 text-rose-600" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-[#1A1B24]">Assessment Access Unavailable</h1>
            <p className="text-xs text-[#6B6E82] leading-relaxed">{accessErrMsg}</p>
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-2">
            <Button size="sm" variant="outline" onClick={() => router.replace('/dashboard')}>
              Back to Dashboard
            </Button>
            <Button size="sm" onClick={() => router.replace('/login')}>
              Candidate Login
            </Button>
          </div>
        </div>
      </main>
    );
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
      autoSubmitOnLimit?: boolean;
      headerWarningOnly?: boolean;
    };
    sebConfig?: {
      enabled?: boolean;
      strictKeyValidation?: boolean;
      allowQuitAfterSubmit?: boolean;
    };
  };

  const sebRequired = Boolean(contest.sebConfig?.enabled);
  const sebUrls = buildSebLaunchUrls(id);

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

  const proctorEnabled = Boolean(contest.proctorConfig?.enabled);
  const canProceedConsent = rulesAccepted && (!proctorEnabled || privacyAccepted);

  const conductRules: Array<{ title: string; body: string }> = [
    {
      title: '1. Webcam & Face Verification:',
      body: 'Keep your face clearly visible and centered in the webcam throughout the assessment. Complete the face verification process before starting.',
    },
    {
      title: '2. Quiet Environment:',
      body: 'Sit in a well-lit, quiet environment. Ensure that no other person is present or assisting you during the assessment.',
    },
    {
      title: '3. Stay in Fullscreen Mode:',
      body: 'Do not exit fullscreen mode, switch browser tabs, navigate away from the assessment window or open unauthorised applications.',
    },
    {
      title: '4. No Unauthorised Assistance:',
      body: 'Do not use mobile phones, secondary devices, external assistance, unauthorised websites, AI tools or prohibited reference materials.',
    },
    {
      title: '5. Copy & Paste Restrictions:',
      body: 'Copying, pasting, or using restricted keyboard shortcuts is prohibited unless explicitly permitted for your assessment.',
    },
    {
      title: '6. Single Active Session:',
      body: 'Only one active browser session is permitted per candidate. Do not open the assessment in multiple tabs, browsers or devices.',
    },
    {
      title: '7. Assessment Timer:',
      body: 'Your assessment timer starts immediately after successful face verification. Manage your time carefully.',
    },
    {
      title: '8. Automatic Submission:',
      body: 'Your answers will be automatically submitted when the assessment timer expires. Ensure you complete your responses within the allotted time.',
    },
    {
      title: '9. Internet Connectivity:',
      body: 'Maintain a stable internet connection throughout the assessment. Avoid refreshing or closing the assessment window.',
    },
    {
      title: '10. Proctoring & Monitoring:',
      body: 'Your assessment activity may be monitored through webcam, microphone, screen and browser monitoring, depending on the assessment configuration.',
    },
    {
      title: '11. Technical Issues:',
      body: 'If you encounter any technical difficulties, contact the Hackpro support team or your assessment coordinator immediately.',
    },
  ];

  const dataCollectionItems: Array<{ label: string; desc: string }> = [
    { label: 'Webcam:', desc: 'Identity photographs, face verification snapshots and video recordings, where enabled.' },
    { label: 'Microphone:', desc: 'Audio clips or microphone activity information, where enabled.' },
    { label: 'Screen Monitoring:', desc: 'Screenshots, screen recordings and browser activity, where enabled.' },
    { label: 'Device Information:', desc: 'IP address, browser details, device information and session logs.' },
    { label: 'Assessment Activity:', desc: 'Responses, submissions and suspicious activity alerts.' },
  ];

  const proctorFeatureTiles = [
    contest.proctorConfig?.blockCopyPaste
      ? { label: 'Clipboard Disabled', icon: ClipboardX }
      : null,
    contest.proctorConfig?.enforceFullscreen
      ? { label: 'Fullscreen Required', icon: Maximize2 }
      : null,
    contest.proctorConfig?.blockRightClick
      ? { label: 'Right-Click Blocked', icon: MousePointerClick }
      : null,
    contest.proctorConfig?.enableWebcam !== false || contest.proctorConfig?.enableAudioMonitor !== false
      ? {
          label:
            contest.proctorConfig?.enableWebcam !== false && contest.proctorConfig?.enableAudioMonitor !== false
              ? 'AI Webcam & Audio Monitor'
              : contest.proctorConfig?.enableWebcam !== false
              ? 'AI Webcam Monitor'
              : 'Audio Monitor Active',
          icon: Camera,
        }
      : null,
    contest.proctorConfig?.blockTabSwitch
      ? { label: 'Tab Switch Tracked', icon: MonitorCheck }
      : null,
  ].filter(Boolean) as Array<{ label: string; icon: any }>;

  return (
    <div className="min-h-screen bg-[#F7F8FC] flex flex-col font-poppins text-[#1A1B24]">
      {/* Top Portal Bar */}
      <header className="bg-white border-b border-[#E0E1F5] px-4 sm:px-8 py-2.5 flex items-center justify-between sticky top-0 z-10 shadow-[0_1px_4px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-3 min-w-0">
          <img src="/logo.png" alt="HACKPRO" className="h-8 w-auto object-contain shrink-0" />
          <div className="h-5 w-px bg-[#E0E1F5] shrink-0" />
          <span className="text-xs font-medium text-[#5D6073] whitespace-nowrap">
            Assessment Portal
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {sebRequired && (
            <Badge color={sebProof.detected ? 'green' : 'blue'}>
              {sebProof.detected ? 'SEB Verified' : 'SEB Required'}
            </Badge>
          )}
          {isLive && <Badge color="green" dot>Live Session</Badge>}
          {isUpcoming && <Badge color="yellow" dot>Starts Soon</Badge>}
          {isOver && <Badge color="gray">Ended</Badge>}
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 py-4 sm:py-5">
        {/* Sub-Breadcrumb Strip */}
        <div className="flex items-center gap-2.5 text-xs mb-4">
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="inline-flex items-center gap-1.5 font-semibold text-[#444655] hover:text-[#385DF5] px-3 py-1.5 rounded-full bg-white border border-[#E0E1F5] hover:border-[#385DF5]/40 shadow-2xs transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </button>
          <span className="text-[#9A9DB0]">/</span>
          <span className="font-bold text-[#385DF5] truncate">{contest?.title || 'Assessment'}</span>
        </div>

        {/* Row 1: Full-width Assessment Specifications Banner */}
        <div
          className="mb-5 rounded-lg bg-gradient-to-br from-[#385DF5] via-[#2B52EB] to-[#1E40C8] text-white px-5 py-4 sm:px-6 sm:py-5 shadow-[0_10px_24px_-6px_rgba(35,76,230,0.38)] space-y-3 animate-stagger-item"
          style={{ animationDelay: '40ms' }}
        >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Left: Title */}
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-white/75 uppercase tracking-wider block">
                    Assessment Specifications
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white mt-0.5 tracking-tight truncate">
                    {contest?.title || 'Assessment'}
                  </h2>
                </div>

                {/* Right: Stages + Duration aligned cleanly on one horizontal baseline */}
                <div className="flex flex-wrap items-center gap-4 lg:gap-6 shrink-0">
                  {(contest as any).assessmentMode === 'chained' &&
                  Array.isArray((contest as any).stageSummaries) &&
                  (contest as any).stageSummaries.length > 0 ? (
                    <div className="space-y-1 lg:text-right">
                      <span className="text-[11px] font-semibold text-white/80 block">
                        Chained Multi-Stage Progression (Per-Stage Timer)
                      </span>
                      <div className="flex items-center lg:justify-end gap-2 flex-wrap text-xs font-semibold font-poppins tabular-nums">
                        {(contest as any).stageSummaries.map((st: any) => (
                          <span
                            key={st.stageOrder}
                            className="px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white whitespace-nowrap"
                          >
                            {st.stageOrder}. {st.title} ({st.durationMinutes}m &bull; Pass &ge;{' '}
                            {st.passingCriteria?.minPassValue ?? 0}
                            {st.passingCriteria?.metric === 'correct_count'
                              ? ' correct'
                              : st.passingCriteria?.metric === 'percentage'
                              ? '%'
                              : ' pts'}
                            )
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    (contest.enableMcq || contest.enableFillBlank || contest.enableCoding !== false) && (
                      <div className="space-y-1 lg:text-right">
                        <span className="text-[11px] font-semibold text-white/80 block">
                          Assessment Sections Progression
                        </span>
                        <div className="flex items-center lg:justify-end gap-2 flex-wrap text-xs font-semibold">
                          {contest.enableMcq && (
                            <span className="px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white whitespace-nowrap">
                              1. MCQ ({contest.mcqQuestionsPerParticipant || 'Pool'})
                            </span>
                          )}
                          {contest.enableFillBlank && (
                            <span className="px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white whitespace-nowrap">
                              {contest.enableMcq ? '2' : '1'}. Fill in the Blanks ({contest.fillBlankQuestionsPerParticipant || 'Pool'})
                            </span>
                          )}
                          {contest.enableCoding !== false && (
                            <span className="px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white whitespace-nowrap">
                              {[contest.enableMcq, contest.enableFillBlank].filter(Boolean).length + 1}. Coding ({contest.questionsPerParticipant ?? 2})
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  )}

                  <div className="pl-4 border-l border-white/25 shrink-0">
                    <span className="text-[11px] font-medium text-white/75 block leading-tight">Duration</span>
                    <div className="text-base font-extrabold text-white tabular-nums leading-tight mt-0.5 whitespace-nowrap">
                      {contest?.durationMinutes ? formatDuration(contest.durationMinutes) : '—'}
                    </div>
                  </div>
                </div>
              </div>

              {contest?.description && (
                <p className="text-white/90 text-xs border-t border-white/20 pt-2.5 leading-relaxed">
                  {contest.description}
                </p>
              )}
        </div>

        {/* Row 2: Equal-Height Split Assessment Instructions (Zero Gap!) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Left Card: Assessment Instructions (Part 1) */}
          <div
            className="flex flex-col bg-white rounded-lg border border-[#E0E1F5] p-5 sm:p-6 shadow-[0_3px_14px_-4px_rgba(15,23,42,0.06)] gap-3 animate-stagger-item"
            style={{ animationDelay: '90ms' }}
          >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E0E1F5]/70">
                  <div>
                    <h3 className="text-base font-bold text-[#1A1B24] tracking-tight">
                      HACKPRO &ndash; Assessment Instructions
                    </h3>
                    <p className="text-xs text-[#5D6073] mt-0.5">
                      Please read the following instructions carefully before starting your assessment.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#385DF5] bg-[#EEF2FF] border border-[#E0E1F5] rounded-md px-3 py-1 shrink-0">
                    {conductRules.length} Guidelines
                  </span>
                </div>

                {contest?.instructions && contest.instructions.trim().length > 0 && (
                  <div className="p-3 rounded-md bg-[#F7F8FC] border border-[#E0E1F5] text-xs text-[#444655] leading-relaxed whitespace-pre-line">
                    {contest.instructions}
                  </div>
                )}

                <ul className="divide-y divide-[#E0E1F5]/65">
                  {conductRules.slice(0, Math.ceil(conductRules.length / 2)).map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 py-2.5 first:pt-1 last:pb-1 text-xs text-[#444655] leading-relaxed animate-stagger-item"
                      style={{ animationDelay: `${130 + idx * 50}ms` }}
                    >
                      <span
                        className="w-6 h-6 rounded-full bg-[#E5FAEB] border border-emerald-200 text-[#006E2D] flex items-center justify-center shrink-0 mt-0.5 animate-tick-pop"
                        style={{ animationDelay: `${155 + idx * 50}ms` }}
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                      </span>
                      <span className="pt-0.5">
                        <strong className="text-[#1A1B24] font-semibold">
                          {item.title.replace(/^\d+\.\s*/, '')}
                        </strong>{' '}
                        {item.body}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
          </div>

          {/* Right Card: Assessment Instructions Continued (Part 2 + Important Reminder) */}
          <div
            className="flex flex-col justify-between bg-white rounded-lg border border-[#E0E1F5] p-5 sm:p-6 shadow-[0_3px_14px_-4px_rgba(15,23,42,0.06)] gap-3 animate-stagger-item"
            style={{ animationDelay: '110ms' }}
          >
              <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E0E1F5]/70">
                <h3 className="text-sm font-bold text-[#1A1B24] tracking-tight">
                  Assessment Instructions (Continued)
                </h3>
                <span className="text-[11px] font-semibold text-[#5D6073] bg-[#F4F6FF] border border-[#E0E1F5] rounded-md px-2.5 py-0.5 shrink-0">
                  {Math.ceil(conductRules.length / 2) + 1}&ndash;{conductRules.length} of {conductRules.length}
                </span>
              </div>

              <ul className="divide-y divide-[#E0E1F5]/65">
                {conductRules.slice(Math.ceil(conductRules.length / 2)).map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 py-2.5 first:pt-1 last:pb-1 text-xs text-[#444655] leading-relaxed animate-stagger-item"
                    style={{ animationDelay: `${150 + idx * 50}ms` }}
                  >
                    <span
                      className="w-6 h-6 rounded-full bg-[#E5FAEB] border border-emerald-200 text-[#006E2D] flex items-center justify-center shrink-0 mt-0.5 animate-tick-pop"
                      style={{ animationDelay: `${175 + idx * 50}ms` }}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                    </span>
                    <span className="pt-0.5">
                      <strong className="text-[#1A1B24] font-semibold">
                        {item.title.replace(/^\d+\.\s*/, '')}
                      </strong>{' '}
                      {item.body}
                    </span>
                  </li>
                ))}
              </ul>
              </div>

              {/* Important Reminder */}
              <div className="rounded-md bg-[#F4F6FF] border border-[#E0E1F5] px-4 py-2.5 mt-1">
                <p className="text-[11.5px] text-[#444655] leading-relaxed">
                  <strong className="text-[#1A1B24]">Important Reminder:</strong> Any violation of assessment instructions may be flagged for review by the assessment administrator and may result in further action under the assessment rules.
                </p>
              </div>
          </div>
        </div>

        {/* Row 3: Full-Width Assessment Privacy & Proctoring Card (Zero Gap When Expanding Accordions) */}
        <div className="mt-5">
            <div
              className="flex flex-col bg-white rounded-lg border border-[#E0E1F5] p-5 sm:p-6 shadow-[0_3px_14px_-4px_rgba(15,23,42,0.06)] gap-5 animate-stagger-item"
              style={{ animationDelay: '130ms' }}
            >
              <div className="space-y-4">
                {/* Card Title + Status Pill */}
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-bold text-[#1A1B24] leading-snug">
                    Assessment Privacy &amp; Proctoring
                  </h3>
                  <span
                    className={`text-[11px] font-semibold rounded-full px-3 py-1 shrink-0 border ${
                      proctorEnabled
                        ? 'bg-[#E5FAEB] text-[#006E2D] border-emerald-200'
                        : 'bg-[#EEF2FF] text-[#385DF5] border-[#E0E1F5]'
                    }`}
                  >
                    {proctorEnabled ? 'Proctoring Enabled' : 'Standard Mode'}
                  </span>
                </div>

                {/* 2x2 Proctoring Tiles */}
                {proctorEnabled && proctorFeatureTiles.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {proctorFeatureTiles.map((tile, idx) => (
                      <div
                        key={tile.label}
                        className={`bg-[#F4F6FF] border border-[#E0E1F5] rounded-lg px-3.5 py-2.5 flex items-center text-xs font-semibold text-[#1A1B24] animate-stagger-item ${
                          proctorFeatureTiles.length % 2 === 1 && idx === proctorFeatureTiles.length - 1
                            ? 'sm:col-span-2'
                            : ''
                        }`}
                        style={{ animationDelay: `${170 + idx * 55}ms` }}
                      >
                        <span className="leading-snug">{tile.label}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Violation Limit Callout Box */}
                {proctorEnabled && (
                  contest.proctorConfig?.headerWarningOnly || contest.proctorConfig?.autoSubmitOnLimit === false ? (
                    <div className="rounded-lg bg-[#F4F6FF] border border-[#E0E1F5] px-3.5 py-2.5 text-xs text-[#444655]">
                      Security warnings are logged and shown in the top bar without auto-terminating your exam.
                    </div>
                  ) : contest.proctorConfig?.maxViolations ? (
                    <div className="rounded-lg bg-[#F4F6FF] border border-[#E0E1F5] px-3.5 py-2.5 text-xs text-[#444655]">
                      Exceeding <strong className="text-[#385DF5]">{contest.proctorConfig.maxViolations} violations</strong> will automatically submit and end your exam.
                    </div>
                  ) : null
                )}

                {/* 3 Structured Accordion Rows Matching Reference Design */}
                <div className="space-y-2.5 pt-1">
                  {/* 1. Purpose of Collection */}
                  <div className="rounded-lg border border-[#E0E1F5] bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenPrivacySection((prev) => (prev === 'purpose' ? 'none' : 'purpose'))
                      }
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F7F8FC] transition-colors cursor-pointer"
                    >
                      <span className="text-xs font-bold text-[#1A1B24]">
                        Purpose of Collection
                      </span>
                      {openPrivacySection === 'purpose' ? (
                        <ChevronDown className="w-4 h-4 text-[#5D6073]" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#5D6073]" />
                      )}
                    </button>
                    {openPrivacySection === 'purpose' && (
                      <div className="px-3.5 pb-3.5 pt-1 border-t border-[#E0E1F5]/70 bg-[#F7F8FC]/60 text-[11.5px] text-[#444655] space-y-2 leading-relaxed">
                        <p>
                          To maintain assessment integrity and verify your identity, Hackpro may collect and process:
                        </p>
                        <ul className="space-y-1">
                          {dataCollectionItems.map((item) => (
                            <li key={item.label} className="flex items-start gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#385DF5] shrink-0 mt-1.5" />
                              <span>
                                <strong className="text-[#1A1B24]">{item.label}</strong> {item.desc}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p>
                          This information is used to verify candidate identity, monitor examination activities, prevent unauthorised assistance and maintain assessment integrity.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* 2. Data Storage & Privacy */}
                  <div className="rounded-lg border border-[#E0E1F5] bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenPrivacySection((prev) => (prev === 'storage' ? 'none' : 'storage'))
                      }
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F7F8FC] transition-colors cursor-pointer"
                    >
                      <span className="text-xs font-bold text-[#1A1B24]">
                        Data Storage &amp; Privacy
                      </span>
                      {openPrivacySection === 'storage' ? (
                        <ChevronDown className="w-4 h-4 text-[#5D6073]" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#5D6073]" />
                      )}
                    </button>
                    {openPrivacySection === 'storage' && (
                      <div className="px-3.5 pb-3.5 pt-1 border-t border-[#E0E1F5]/70 bg-[#F7F8FC]/60 text-[11.5px] text-[#444655] space-y-2 leading-relaxed">
                        <p>
                          Your proctoring data is stored securely with restricted access and may be shared with the authorised organisation conducting your assessment. Data is retained and deleted in accordance with applicable retention requirements.
                        </p>
                        <p>
                          <strong className="text-[#1A1B24]">Your Privacy Rights:</strong> You may request access, correction or erasure of your personal data under the Digital Personal Data Protection Act, 2023.
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setLegalDocTab('privacy');
                              setShowPrivacyModal(true);
                            }}
                            className="text-[11px] font-semibold text-[#385DF5] hover:underline cursor-pointer"
                          >
                            Assessment Proctoring &amp; Privacy Policy
                          </button>
                          <span className="text-[#CBD5E1]">&bull;</span>
                          <button
                            type="button"
                            onClick={() => {
                              setLegalDocTab('terms');
                              setShowPrivacyModal(true);
                            }}
                            className="text-[11px] font-semibold text-[#385DF5] hover:underline cursor-pointer"
                          >
                            Assessment Terms &amp; Conditions
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 3. Your Consent Accordion (Open by Default with Modern Checkboxes) */}
                  {isLive && (
                    <div className="rounded-lg border border-[#E0E1F5] bg-white overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setConsentExpanded((prev) => !prev)}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F7F8FC] transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-bold text-[#1A1B24]">
                          Your Consent
                        </span>
                        {consentExpanded ? (
                          <ChevronDown className="w-4 h-4 text-[#5D6073]" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-[#5D6073]" />
                        )}
                      </button>
                      {consentExpanded && (
                        <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E0E1F5]/70 space-y-2">
                          <label
                            className={`group flex items-start gap-2.5 p-2.5 rounded-md border cursor-pointer transition-all duration-200 select-none ${
                              rulesAccepted
                                ? 'border-[#385DF5] bg-[#EEF2FF]/65'
                                : 'border-[#E0E1F5] bg-[#F7F8FC] hover:border-[#385DF5]/45 hover:bg-white'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={rulesAccepted}
                              onChange={(e) => setRulesAccepted(e.target.checked)}
                              className="sr-only"
                            />
                            <span
                              className={`w-4.5 h-4.5 mt-0.5 rounded-[5px] border flex items-center justify-center shrink-0 transition-all duration-200 ${
                                rulesAccepted
                                  ? 'bg-[#385DF5] border-[#385DF5] text-white'
                                  : 'bg-white border-slate-300 group-hover:border-[#385DF5]'
                              }`}
                              style={{ width: 18, height: 18 }}
                            >
                              {rulesAccepted && (
                                <svg viewBox="0 0 12 10" fill="none" className="w-2.5 h-2.5 animate-tick-pop">
                                  <path
                                    d="M1.5 5.2L4.5 8.2L10.5 1.8"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              )}
                            </span>
                            <span className="text-[11px] font-medium text-[#1A1B24] leading-snug">
                              I have read and understood the Proctoring Privacy Policy and the monitoring activities applicable to this assessment.
                            </span>
                          </label>

                          <label
                            className={`group flex items-start gap-2.5 p-2.5 rounded-md border cursor-pointer transition-all duration-200 select-none ${
                              privacyAccepted
                                ? 'border-[#385DF5] bg-[#EEF2FF]/65'
                                : 'border-[#E0E1F5] bg-[#F7F8FC] hover:border-[#385DF5]/45 hover:bg-white'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={privacyAccepted}
                              onChange={(e) => setPrivacyAccepted(e.target.checked)}
                              className="sr-only"
                            />
                            <span
                              className={`w-4.5 h-4.5 mt-0.5 rounded-[5px] border flex items-center justify-center shrink-0 transition-all duration-200 ${
                                privacyAccepted
                                  ? 'bg-[#385DF5] border-[#385DF5] text-white'
                                  : 'bg-white border-slate-300 group-hover:border-[#385DF5]'
                              }`}
                              style={{ width: 18, height: 18 }}
                            >
                              {privacyAccepted && (
                                <svg viewBox="0 0 12 10" fill="none" className="w-2.5 h-2.5 animate-tick-pop">
                                  <path
                                    d="M1.5 5.2L4.5 8.2L10.5 1.8"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              )}
                            </span>
                            <span className="text-[11px] font-medium text-[#1A1B24] leading-snug">
                              I consent to the processing of my personal data for the disclosed proctoring purposes, where consent is the applicable legal basis.
                            </span>
                          </label>

                          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10.5px]">
                            <button
                              type="button"
                              onClick={() => {
                                setLegalDocTab('privacy');
                                setShowPrivacyModal(true);
                              }}
                              className="font-semibold text-[#385DF5] hover:underline cursor-pointer"
                            >
                              Read Privacy Policy
                            </button>
                            <span className="text-[#CBD5E1]">&bull;</span>
                            <button
                              type="button"
                              onClick={() => {
                                setLegalDocTab('terms');
                                setShowPrivacyModal(true);
                              }}
                              className="font-semibold text-[#385DF5] hover:underline cursor-pointer"
                            >
                              Terms &amp; Conditions
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Action & Environment Gates */}
              <div className="pt-1">
                {isLive ? (
                  sebRequired && !sebProof.detected ? (
                    <div className="w-full bg-[#EEF2FF]/70 border border-[#385DF5]/30 rounded-lg p-4 space-y-3 text-left">
                      <div className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-[#385DF5] text-white flex items-center justify-center shrink-0">
                          <Lock className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-xs font-bold text-[#1A1B24]">
                            Safe Exam Browser (SEB) Required to Start
                          </h4>
                          <p className="text-[11px] text-[#444655] mt-0.5 leading-relaxed">
                            This assessment enforces OS-level lockdown using <strong>Safe Exam Browser</strong>. You cannot take it in Chrome or Edge.
                          </p>
                        </div>
                      </div>

                      <div className="bg-white border border-[#E0E1F5] rounded-lg p-3 space-y-2 text-[11px] text-[#444655]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-bold text-[#1A1B24]">1. Install SEB (if needed):</p>
                          <button
                            type="button"
                            onClick={() => router.push(`/seb-setup?contestId=${encodeURIComponent(id)}`)}
                            className="font-semibold text-[#385DF5] hover:underline cursor-pointer"
                          >
                            Setup Guide &rarr;
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDownloadSebInstaller('windows')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#385DF5] font-semibold border border-indigo-200 transition-colors cursor-pointer"
                          >
                            <Monitor className="w-3 h-3" />
                            <span>Windows (.exe){sebInstallers?.windows?.version ? ` v${sebInstallers.windows.version}` : ''}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSebInstaller('macos')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold border border-slate-200 transition-colors cursor-pointer"
                          >
                            <Laptop className="w-3 h-3" />
                            <span>macOS (.dmg){sebInstallers?.macos?.version ? ` v${sebInstallers.macos.version}` : ''}</span>
                          </button>
                        </div>
                        <p>
                          <strong>2. Launch Locked Down:</strong> Open in Safe Exam Browser below or double-click the downloaded <code>.seb</code> file.
                        </p>
                      </div>

                      {sebLaunchError && (
                        <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                          {sebLaunchError}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          loading={sebLaunching === 'launch'}
                          disabled={sebLaunching !== null}
                          onClick={() => void handleSebAction('launch')}
                          leftIcon={<Lock className="w-3.5 h-3.5" />}
                        >
                          Open in Safe Exam Browser
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          loading={sebLaunching === 'download'}
                          disabled={sebLaunching !== null}
                          onClick={() => void handleSebAction('download')}
                          leftIcon={<Download className="w-3.5 h-3.5 text-[#385DF5]" />}
                        >
                          Download Config (.seb)
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={checkingSeb}
                          onClick={() => void refreshSebCheck()}
                          leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                        >
                          Re-check SEB
                        </Button>
                      </div>
                    </div>
                  ) : contest?.proctorConfig?.enabled && !sebProof.detected && extensionCheck.detected ? (
                    <div className="w-full bg-rose-50 border border-rose-300 rounded-lg p-4 space-y-2.5 text-left">
                      <div className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                          <ShieldAlert className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-xs font-bold text-rose-900">
                            Browser Extension Detected — Cannot Start
                          </h4>
                          <p className="text-[11px] text-rose-800 mt-0.5 leading-relaxed">
                            Turn OFF all browser extensions or open an Incognito/InPrivate window before starting a proctored exam.
                          </p>
                        </div>
                      </div>
                      {extensionCheck.reasons.length > 0 && (
                        <ul className="bg-white/90 border border-rose-200 rounded-lg p-2.5 space-y-1 text-[11px] font-semibold text-rose-800">
                          {extensionCheck.reasons.map((r, idx) => (
                            <li key={idx}>&bull; {r}</li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => runExtensionCheck()}
                          leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                        >
                          Re-Scan Browser
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => window.location.reload()}
                        >
                          Reload Page
                        </Button>
                      </div>
                    </div>
                  ) : requiresFaceCapture ? (
                    <Button
                      size="lg"
                      disabled={!canProceedConsent}
                      onClick={() => {
                        const extRes = runExtensionCheck();
                        if (extRes.detected) return;
                        setCapturedPoses({ front: null, left: null, right: null });
                        autoStartedRef.current = false;
                        setCameraError(null);
                        setPreStartStep('camera');
                      }}
                      className="w-full py-3 text-xs sm:text-sm font-semibold rounded-lg shadow-[0_3px_10px_-2px_rgba(56,93,245,0.45)] hover:shadow-[0_6px_16px_-4px_rgba(56,93,245,0.5)]"
                    >
                      Proceed to 3-Pose Face Capture &rarr;
                    </Button>
                  ) : (
                    <Button
                      size="lg"
                      disabled={!canProceedConsent || startMutation.isPending}
                      loading={startMutation.isPending}
                      onClick={() => {
                        const extRes = runExtensionCheck();
                        if (extRes.detected) return;
                        startMutation.mutate();
                      }}
                      className="w-full py-3 text-xs sm:text-sm font-semibold rounded-lg shadow-[0_3px_10px_-2px_rgba(56,93,245,0.45)] hover:shadow-[0_6px_16px_-4px_rgba(56,93,245,0.5)]"
                      leftIcon={<Play className="w-4 h-4 fill-white" />}
                    >
                      Begin Assessment
                    </Button>
                  )
                ) : isUpcoming ? (
                  <div className="text-center bg-[#F7F8FC] border border-[#E0E1F5] rounded-lg p-5 w-full space-y-2.5">
                    <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-600">
                      <Clock className="w-4 h-4 animate-pulse" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[#1A1B24]">
                        {isManual ? 'Assessment is Currently Turned OFF' : 'Assessment Opens Soon'}
                      </h4>
                      {isManual ? (
                        <p className="text-[11px] text-[#5D6073] mt-1 leading-relaxed">
                          Waiting for the administrator to turn the assessment LIVE. This page will unlock automatically.
                        </p>
                      ) : secondsUntilStart > 0 ? (
                        <div className="mt-2">
                          <span className="text-[10px] font-semibold text-[#7D8094] uppercase tracking-wider block">
                            Live Countdown
                          </span>
                          <span className="text-2xl font-poppins tabular-nums font-bold text-[#385DF5] tracking-tight">
                            {formatCountdown(secondsUntilStart)}
                          </span>
                          <p className="text-[11px] text-[#5D6073] mt-1">
                            Unlocks at {start ? start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'start time'} automatically.
                          </p>
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#5D6073] mt-1">
                          {rawStatus === 'draft'
                            ? 'This assessment is currently in draft mode.'
                            : 'Preparing test session. Unlocking in real-time...'}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center bg-[#F7F8FC] border border-[#E0E1F5] rounded-lg p-5 w-full">
                    <p className="text-sm font-bold text-[#1A1B24]">Contest Closed</p>
                    <p className="text-xs text-[#5D6073] mt-1">
                      {isTurnedOff
                        ? 'This assessment has been turned off by the administrator.'
                        : 'This test has officially concluded.'}
                    </p>
                  </div>
                )}

                {startMutation.isError && (
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
                    <span>
                      {(startMutation.error as any)?.response?.data?.error?.message ||
                        (startMutation.error as any)?.response?.data?.message ||
                        (startMutation.error as any)?.message ||
                        'Failed to start. Please try again.'}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  className="w-full text-center text-xs font-semibold text-[#444655] hover:text-[#1A1B24] py-1.5 rounded-lg hover:bg-[#F7F8FC] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
        </div>
      </main>

      {/* Pre-Start Gate Modal: 3-Pose Face Verification */}
      {preStartStep === 'camera' && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 font-poppins">
          <div className="bg-[#FAFBFD] rounded-lg border border-[#E0E1F5] max-w-3xl w-full shadow-[0_24px_60px_-15px_rgba(15,23,42,0.28),0_4px_20px_-4px_rgba(56,93,245,0.1)] overflow-hidden flex flex-col max-h-[94vh]">
            {/* Clean Simple Header */}
            <div className="px-5 py-3 border-b border-[#E0E1F5]/80 bg-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-[#1A1B24] tracking-tight">
                  Face Verification
                </h3>
                <p className="text-[11.5px] text-[#5D6073]">
                  Capture Front, Left, and Right poses to begin your assessment
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setPreStartStep('none');
                }}
                className="p-1.5 rounded-md text-[#5D6073] hover:text-[#1A1B24] hover:bg-[#F7F8FC] transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto scrollbar-thin space-y-3">
              {/* Unified Hardware & Noise Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-md bg-white border border-[#E0E1F5] text-xs shadow-[0_2px_10px_-3px_rgba(15,23,42,0.06)]">
                <div className="flex flex-wrap items-center gap-3 font-medium text-[#1A1B24]">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        cameraReady || allPosesCaptured ? 'bg-[#006E2D]' : 'bg-[#BA1A1A]'
                      }`}
                    />
                    Camera: {cameraReady || allPosesCaptured ? 'Ready' : 'Required'}
                  </span>
                  <span className="text-[#CBD5E1]">|</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        !requiresAudioVerify || micReady ? 'bg-[#006E2D]' : 'bg-[#BA1A1A]'
                      }`}
                    />
                    Microphone: {!requiresAudioVerify ? 'Optional' : micReady ? 'Ready' : 'Required'}
                  </span>
                </div>

                {requiresAudioVerify && ambientNoiseAvg !== null && (
                  <span className="text-[11.5px] font-medium text-[#5D6073]">
                    Noise: <strong className="text-[#385DF5]">{ambientNoiseAvg}%</strong> (Limit{' '}
                    {Math.min(85, Math.max(24, Math.round(ambientNoiseAvg + Math.max(15, ambientNoiseAvg * 0.45))))}%)
                  </span>
                )}
              </div>

              {cameraError ? (
                <div className="bg-white border border-rose-200 rounded-md p-5 text-center space-y-3 shadow-[0_4px_14px_-4px_rgba(225,29,72,0.1)]">
                  <p className="text-xs font-semibold text-rose-800">{cameraError}</p>
                  <Button size="sm" variant="outline" onClick={startCameraStream} className="rounded-md">
                    Retry Camera &amp; Mic Access
                  </Button>
                </div>
              ) : allPosesCaptured ? (
                <div className="space-y-3.5 text-center pt-1">
                  <div className="grid grid-cols-3 gap-3">
                    {(['front', 'left', 'right'] as const).map((poseKey) => (
                      <div
                        key={poseKey}
                        className="bg-white rounded-lg p-2 border border-[#E0E1F5] shadow-[0_6px_18px_-6px_rgba(15,23,42,0.12),0_2px_6px_-1px_rgba(15,23,42,0.05)] space-y-2 transition-shadow hover:shadow-[0_10px_24px_-6px_rgba(15,23,42,0.16)]"
                      >
                        <div className="relative rounded-md overflow-hidden border border-emerald-300/80 bg-slate-900 aspect-[16/10]">
                          <img
                            src={capturedPoses[poseKey]!}
                            alt={`${poseKey} pose`}
                            className="w-full h-full object-cover scale-x-[-1]"
                          />
                          <span className="absolute bottom-1.5 right-1.5 bg-[#006E2D]/95 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded-sm capitalize shadow-xs">
                            {poseKey} ✓
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => retakePose(poseKey)}
                          className="w-full py-1.5 px-2 rounded-md border border-[#E0E1F5] bg-[#F7F8FC] hover:bg-[#EEF2FF] hover:border-[#385DF5]/40 text-[11px] font-semibold text-[#1A1B24] cursor-pointer transition-all capitalize"
                        >
                          Retake {poseKey}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
                    <p className="text-xs font-semibold text-[#006E2D]">
                      All 3 poses verified. Click Begin Assessment to continue.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        autoStartedRef.current = false;
                        setCapturedPoses({ front: null, left: null, right: null });
                      }}
                      className="text-xs font-semibold text-[#385DF5] hover:underline cursor-pointer"
                    >
                      Retake All
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                  {/* Left Fixed Column: Live Camera Feed + Fixed Capture CTA (Zero Layout Jump) */}
                  <div className="md:col-span-7 flex flex-col justify-between gap-3">
                    <div className="bg-white p-2 rounded-lg border border-[#E0E1F5] shadow-[0_8px_24px_-6px_rgba(15,23,42,0.14)]">
                      <div className="relative rounded-md overflow-hidden bg-slate-900 w-full aspect-[16/10] flex items-center justify-center">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover scale-x-[-1]"
                        />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <div
                            className={`w-28 h-36 rounded-full border-2 border-dashed shadow-[0_0_0_9999px_rgba(15,23,42,0.2)] transition-colors ${
                              preExamFaceCount > 1 || (poseAiReady && (preExamFaceCount === 0 || !fullFaceOk))
                                ? 'border-rose-400'
                                : lightingStatus !== 'ok'
                                  ? 'border-amber-400'
                                  : poseMatched && fullFaceOk
                                    ? 'border-emerald-400'
                                    : 'border-white/75'
                            }`}
                          />
                        </div>
                        <div className="absolute bottom-2 inset-x-2 px-3 py-1.5 rounded-md bg-slate-950/80 backdrop-blur-xs text-white text-[11px] font-medium leading-snug text-center">
                          {lightingMessage || poseHint}
                        </div>
                      </div>
                    </div>

                    {poseAiReady && preExamFaceCount > 1 && (
                      <div className="px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                        Only 1 face allowed ({preExamFaceCount} detected). Ask anyone else to step out of view.
                      </div>
                    )}

                    {poseAiUnavailable && (
                      <div className="space-y-2 px-3.5 py-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium text-center">
                        <p>Face verification AI failed to initialize.</p>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            resetSharedPreExamFaceLandmarkerCache();
                            setPoseAiRetryKey((k) => k + 1);
                          }}
                          className="rounded-md"
                        >
                          Retry Face Detection
                        </Button>
                      </div>
                    )}

                    {captureError && (
                      <div className="px-3 py-2 rounded-md bg-rose-50 border border-rose-300 text-rose-800 text-xs font-medium">
                        {captureError}
                      </div>
                    )}

                    <Button
                      size="md"
                      className="w-full rounded-md py-2.5 shadow-[0_6px_16px_-4px_rgba(56,93,245,0.45)]"
                      onClick={() => activePoseStep !== 'done' && captureCurrentPoseFrame(activePoseStep)}
                      disabled={
                        !cameraReady ||
                        (requiresAudioVerify && !micReady) ||
                        !poseAiReady ||
                        preExamFaceCount !== 1 ||
                        lightingStatus !== 'ok' ||
                        !fullFaceOk ||
                        !poseMatched
                      }
                    >
                      {!cameraReady || (requiresAudioVerify && !micReady)
                        ? 'Allow Camera & Mic First...'
                        : poseAiUnavailable
                          ? 'Face Verification Required'
                          : !poseAiReady
                            ? 'Loading Face Detection...'
                            : preExamFaceCount === 0
                              ? 'Waiting for Face Detection...'
                              : preExamFaceCount > 1
                                ? 'Multiple Faces — Only 1 Allowed'
                                : lightingStatus === 'too_dark'
                                  ? 'Too Dark — Move to Brighter Place'
                                  : lightingStatus === 'glare' || lightingStatus === 'backlight'
                                    ? 'Glare Detected — Shift Position'
                                    : !fullFaceOk
                                      ? 'Show Full Face Inside Frame'
                                      : activePoseStep === 'front'
                                        ? 'Capture Front Photo'
                                        : activePoseStep === 'left'
                                          ? 'Capture Left Photo'
                                          : 'Capture Right Photo'}
                    </Button>
                  </div>

                  {/* Right Static Column: 3 Fixed-Height Pose Cards (No Vertical Jump) */}
                  <div className="md:col-span-5 flex flex-col justify-between gap-2.5">
                    {(
                      [
                        { key: 'front', title: '1. Front Pose', hint: 'Look directly at camera' },
                        { key: 'left', title: '2. Left Turn', hint: 'Turn head slightly left' },
                        { key: 'right', title: '3. Right Turn', hint: 'Turn head slightly right' },
                      ] as const
                    ).map((step) => {
                      const photo = capturedPoses[step.key];
                      const active = activePoseStep === step.key;
                      return (
                        <div
                          key={step.key}
                          className={`flex-1 bg-white rounded-lg p-2.5 border flex items-center gap-3 transition-all shadow-[0_3px_12px_-3px_rgba(15,23,42,0.08)] ${
                            photo
                              ? 'border-emerald-200 bg-[#F8FEFA]'
                              : active
                                ? 'border-[#385DF5] ring-2 ring-[#385DF5]/10'
                                : 'border-[#E0E1F5]'
                          }`}
                        >
                          <div className="w-24 aspect-[16/10] rounded-md overflow-hidden shrink-0 bg-[#F7F8FC] border border-[#E0E1F5] flex items-center justify-center">
                            {photo ? (
                              <img
                                src={photo}
                                alt={`${step.key} captured`}
                                className="w-full h-full object-cover scale-x-[-1]"
                              />
                            ) : (
                              <span
                                className={`text-[10.5px] font-semibold ${
                                  active ? 'text-[#385DF5]' : 'text-[#9A9DB0]'
                                }`}
                              >
                                {active ? 'Active' : 'Pending'}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <p className="text-xs font-bold text-[#1A1B24] truncate">{step.title}</p>
                              {photo && (
                                <span className="text-[10px] font-semibold text-[#006E2D] bg-[#E5FAEB] px-1.5 py-0.5 rounded-sm shrink-0">
                                  ✓ Done
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#5D6073] truncate">{step.hint}</p>
                            {photo && (
                              <button
                                type="button"
                                onClick={() => retakePose(step.key)}
                                className="text-[11px] font-semibold text-[#385DF5] hover:underline cursor-pointer"
                              >
                                Retake
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {startMutation.isError && (
                <div className="px-4 py-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {(startMutation.error as any)?.response?.data?.error?.message ||
                    (startMutation.error as any)?.response?.data?.message ||
                    (startMutation.error as any)?.message ||
                    'Failed to start assessment.'}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-[#E0E1F5]/80 bg-white flex items-center justify-between gap-3 shrink-0">
              <Button
                variant="outline"
                size="sm"
                className="rounded-md shadow-[0_1px_3px_rgba(15,23,42,0.06)]"
                onClick={() => {
                  stopCameraStream();
                  setPreStartStep('none');
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                className="rounded-md shadow-[0_6px_16px_-4px_rgba(56,93,245,0.45)]"
                disabled={!allPosesCaptured || (requiresAudioVerify && !micReady) || startMutation.isPending}
                loading={startMutation.isPending}
                onClick={() => startMutation.mutate()}
                leftIcon={<Play className="w-3.5 h-3.5 fill-white" />}
              >
                Begin Assessment
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Privacy Policy & Terms Details Modal */}
      {showPrivacyModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] border border-[#E0E1F5] max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-slate-100 bg-[#F7F8FC] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#385DF5]" />
                <h3 className="text-sm font-bold text-[#1A1B24]">
                  {legalDocTab === 'privacy'
                    ? 'Assessment Proctoring & Privacy Policy'
                    : 'Assessment Terms & Conditions'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Document Tabs */}
            <div className="px-6 pt-3 pb-2 border-b border-[#E0E1F5] bg-white flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLegalDocTab('privacy')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  legalDocTab === 'privacy'
                    ? 'bg-[#385DF5] text-white'
                    : 'bg-[#F7F8FC] text-[#444655] hover:text-[#1A1B24]'
                }`}
              >
                Proctoring &amp; Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setLegalDocTab('terms')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  legalDocTab === 'terms'
                    ? 'bg-[#385DF5] text-white'
                    : 'bg-[#F7F8FC] text-[#444655] hover:text-[#1A1B24]'
                }`}
              >
                Terms &amp; Conditions
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-3 text-xs text-[#444655] leading-relaxed">
              {legalDocTab === 'privacy' ? (
                <>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">1. Information Collected During Proctored Assessments</h4>
                    <p className="mt-1">
                      When proctoring is enabled, Hackpro may collect webcam identity verification photographs (Front, Left, and Right poses), periodic snapshots and recordings, microphone audio monitoring signals, screen monitoring and browser telemetry, device details (IP address, browser, session logs), and assessment activity records.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">2. Purpose of Collection</h4>
                    <p className="mt-1">
                      This information is used strictly to verify candidate identity, monitor examination activities, prevent unauthorised assistance, and maintain assessment integrity on behalf of the authorised conducting organisation.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">3. Data Storage &amp; Security</h4>
                    <p className="mt-1">
                      Your proctoring data is stored securely with restricted access and time-limited signed links, and may be shared only with the authorised organisation conducting your assessment. Data is retained and deleted in accordance with applicable retention requirements.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">4. Your Privacy Rights (DPDP Act, 2023)</h4>
                    <p className="mt-1">
                      You may request access, correction, or erasure of your personal data and exercise other applicable rights under the Digital Personal Data Protection Act, 2023 by contacting the assessment administrator or Hackpro support team.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">1. Candidate Integrity &amp; Fair Play</h4>
                    <p className="mt-1">
                      You confirm that you are taking the assessment independently without secondary devices, mobile phones, AI tools, unauthorised websites, or external assistance.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">2. Lockdown &amp; Session Rules</h4>
                    <p className="mt-1">
                      Only one active session per candidate is permitted. Switching browser tabs, exiting fullscreen mode, copying/pasting restricted content, or opening external applications may be logged and flagged to the administrator.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">3. Timer, Auto-Save &amp; Submission</h4>
                    <p className="mt-1">
                      Your server-synchronized timer starts immediately after completing face verification (or upon beginning the assessment) and automatically submits saved responses upon expiry.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-[#1A1B24]">4. Administrative Review</h4>
                    <p className="mt-1">
                      Any flagged violation of these instructions or proctoring rules is subject to review by the authorised assessment administrator and may result in disqualification or further action under assessment policies.
                    </p>
                  </div>
                </>
              )}
            </div>
            <div className="px-6 py-3.5 border-t border-slate-100 bg-[#F7F8FC] flex justify-end gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setRulesAccepted(true);
                  setPrivacyAccepted(true);
                  setShowPrivacyModal(false);
                }}
              >
                Accept &amp; Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
