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
  detectPreExamHeadPose,
  analyzeFaceLightingAndGlare,
  validateFullFaceInFrame,
  type FacePoseStep,
  type LightingGlareStatus,
} from '@/lib/preExamPose';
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
} from 'lucide-react';

const PRE_MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const PRE_FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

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
  const [preStartStep, setPreStartStep] = useState<'none' | 'rules' | 'camera'>('none');
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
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
        useAuthStore.getState().setAuth(res.user, res.accessToken);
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

  const stopCameraStream = useCallback(() => {
    if (poseCheckTimerRef.current) {
      clearInterval(poseCheckTimerRef.current);
      poseCheckTimerRef.current = null;
    }
    if (faceDetectorRef.current) {
      try {
        faceDetectorRef.current.close?.();
      } catch {}
      faceDetectorRef.current = null;
    }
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

  const { data: contestData, isLoading } = useQuery({
    queryKey: ['contest', id],
    queryFn: () => contestApi.getContest(id).catch(() => null),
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
    return () => stopCameraStream();
  }, [stopCameraStream]);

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
          const vision = await import('@mediapipe/tasks-vision');
          if (cancelled) return;
          const fileset = await vision.FilesetResolver.forVisionTasks(PRE_MEDIAPIPE_WASM_URL);
          if (cancelled) return;
          detector = await vision.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: PRE_FACE_MODEL_URL, delegate: 'GPU' },
            runningMode: 'IMAGE',
            numFaces: 3,
            minFaceDetectionConfidence: 0.5,
            minFacePresenceConfidence: 0.5,
          }).catch(() =>
            vision.FaceLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: PRE_FACE_MODEL_URL, delegate: 'CPU' },
              runningMode: 'IMAGE',
              numFaces: 3,
              minFaceDetectionConfidence: 0.5,
            })
          );
          if (cancelled) {
            detector?.close?.();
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
        if (cancelled || activePoseStep === 'done') return;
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

          if (detected.pose === activePoseStep) {
            poseMatchStreakRef.current += 1;
            setPoseMatched(true);
            const poseLabel =
              activePoseStep === 'front'
                ? 'Front full face verified! Click "Capture Front Photo" below.'
                : activePoseStep === 'left'
                  ? 'Left angle verified! Click "Capture Left Photo" below.'
                  : 'Right angle verified! Click "Capture Right Photo" below.';
            setPoseHint(poseLabel);
          } else {
            poseMatchStreakRef.current = 0;
            setPoseMatched(false);
            if (activePoseStep === 'front') {
              setPoseHint('Look STRAIGHT into the camera.');
            } else if (activePoseStep === 'left') {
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
  }, [preStartStep, cameraReady, allPosesCaptured, activePoseStep, captureCurrentPoseFrame, poseAiRetryKey]);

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
    setPoseMatched(false);
    setFullFaceOk(false);
    setCaptureError(null);
    setCapturedPoses((prev) => ({ ...prev, [pose]: null }));
  }, []);

  if (sebExchanging || isLoading || !contestData) {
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

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-poppins">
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

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 py-8 sm:py-10 space-y-6">
        {/* Contest Details Card */}
        <div className="bg-white rounded-[10px] border border-slate-200/90 p-6 sm:p-8 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-[#3760F8] uppercase tracking-wider">Assessment Specifications</span>
              <h2 className="text-xl font-bold text-slate-900 mt-1 tracking-tight">{contest?.title || 'Contest'}</h2>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
            <div className="bg-slate-50/90 border border-slate-200/80 rounded-lg p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <div className="flex items-center gap-1.5 text-slate-400 mb-1">
                <Clock className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Duration</span>
              </div>
              <div className="text-base font-bold text-slate-900">
                {contest?.durationMinutes ? formatDuration(contest.durationMinutes) : '—'}
              </div>
            </div>

            <div className="bg-slate-50/90 border border-slate-200/80 rounded-lg p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <div className="flex items-center gap-1.5 text-slate-400 mb-1">
                <Award className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Total Marks</span>
              </div>
              <div className="text-base font-bold text-[#3760F8]">
                {contest?.totalMarks ?? '—'} pts
              </div>
            </div>

            <div className="bg-slate-50/90 border border-slate-200/80 rounded-lg p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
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

            <div className="bg-slate-50/90 border border-slate-200/80 rounded-lg p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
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
        <div className="bg-white rounded-[10px] border border-slate-200/90 p-6 sm:p-8 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex items-center gap-2 text-slate-900">
            <Info className="w-5 h-5 text-[#3760F8]" />
            <h3 className="text-base font-bold tracking-tight">Instructions &amp; Code of Conduct</h3>
          </div>
          {contest?.instructions && contest.instructions.trim().length > 0 && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {contest.instructions}
            </div>
          )}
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
          <div className="bg-amber-50/70 border border-amber-200/80 rounded-[10px] p-6 sm:p-7 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.03)] space-y-3">
            <div className="flex items-center gap-2 text-amber-900">
              <ShieldAlert className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-bold tracking-tight">Automated Proctoring Rules Active</h3>
            </div>
            <div className="grid sm:grid-cols-2 gap-2 text-xs text-amber-950 font-medium pt-1">
              {contest.proctorConfig.blockTabSwitch && (
                <div className="bg-white/90 border border-amber-200/70 rounded-lg px-3 py-2 flex items-center gap-2 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Tab switching is tracked and logged.</span>
                </div>
              )}
              {contest.proctorConfig.blockCopyPaste && (
                <div className="bg-white/90 border border-amber-200/70 rounded-lg px-3 py-2 flex items-center gap-2 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Clipboard copy and paste is prohibited.</span>
                </div>
              )}
              {contest.proctorConfig.enforceFullscreen && (
                <div className="bg-white/90 border border-amber-200/70 rounded-lg px-3 py-2 flex items-center gap-2 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Full-screen mode is required throughout.</span>
                </div>
              )}
              {contest.proctorConfig.blockRightClick && (
                <div className="bg-white/90 border border-amber-200/70 rounded-lg px-3 py-2 flex items-center gap-2 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Context menu (right-click) is disabled.</span>
                </div>
              )}
              {contest.proctorConfig.enableWebcam !== false && (
                <div className="bg-white/90 border border-amber-200/70 rounded-lg px-3 py-2 flex items-center gap-2 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>AI webcam face &amp; object monitoring active.</span>
                </div>
              )}
              {contest.proctorConfig.enableAudioMonitor !== false && (
                <div className="bg-white/90 border border-amber-200/70 rounded-lg px-3 py-2 flex items-center gap-2 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Background noise &amp; audio monitor active.</span>
                </div>
              )}
            </div>
            {contest.proctorConfig.headerWarningOnly || contest.proctorConfig.autoSubmitOnLimit === false ? (
              <p className="text-[11px] text-amber-800 pt-1">
                Note: Security warnings are logged and displayed in the top header without auto-terminating your exam.
              </p>
            ) : contest.proctorConfig.maxViolations ? (
              <p className="text-[11px] text-amber-800 pt-1">
                Note: Exceeding <strong>{contest.proctorConfig.maxViolations} violations</strong> will automatically submit and terminate your test.
              </p>
            ) : null}
          </div>
        )}

        {/* Action Button */}
        <div className="flex flex-col items-center justify-center pt-2">
          {isLive ? (
            sebRequired && !sebProof.detected ? (
              <div className="w-full bg-[#EEF2FF]/70 border-2 border-[#3760F8]/30 rounded-[10px] p-6 shadow-[0_3px_12px_-2px_rgba(55,96,248,0.1)] space-y-4 text-left">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#3760F8] text-white flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-extrabold text-slate-900">
                      Safe Exam Browser (SEB) Required to Start
                    </h4>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      This assessment enforces OS-level lockdown using <strong>Safe Exam Browser</strong> (free &amp; open-source). You cannot take it in Chrome or Edge.
                    </p>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs text-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-slate-900">Follow these 2 quick steps:</p>
                    <button
                      type="button"
                      onClick={() => router.push(`/seb-setup?contestId=${encodeURIComponent(id)}`)}
                      className="text-[11px] font-bold text-[#3760F8] hover:underline cursor-pointer"
                    >
                      Open HACKPRO SEB Setup &amp; Install Guide &rarr;
                    </button>
                  </div>
                  <div className="space-y-2">
                    <p>
                      <strong>1. Download &amp; Install Safe Exam Browser (if not installed):</strong>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadSebInstaller('windows')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#3760F8] font-bold border border-indigo-200 transition-colors cursor-pointer"
                      >
                        <Monitor className="w-3.5 h-3.5" />
                        <span>
                          Download for Windows (.exe)
                          {sebInstallers?.windows?.version ? ` v${sebInstallers.windows.version}` : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSebInstaller('macos')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold border border-slate-200 transition-colors cursor-pointer"
                      >
                        <Laptop className="w-3.5 h-3.5" />
                        <span>
                          Download for macOS (.dmg)
                          {sebInstallers?.macos?.version ? ` v${sebInstallers.macos.version}` : ''}
                        </span>
                      </button>
                    </div>
                  </div>
                  <p>
                    <strong>2. Launch Exam Locked Down:</strong> Click <strong>Open in Safe Exam Browser</strong> below (or download the <code>.seb</code> file and double-click it). You cannot start the assessment outside SEB.
                  </p>
                </div>

                {sebLaunchError && (
                  <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {sebLaunchError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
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
                    leftIcon={<Download className="w-3.5 h-3.5 text-[#3760F8]" />}
                  >
                    Download Exam Config (.seb)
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
              <div className="w-full bg-rose-50 border-2 border-rose-300 rounded-[10px] p-6 shadow-[0_3px_12px_-2px_rgba(225,29,72,0.1)] space-y-3 text-left">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-extrabold text-rose-900">
                      Browser Extension Detected — Cannot Start Assessment
                    </h4>
                    <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                      Active Chrome/Edge extensions or page-script tampering were detected. Extensions must be turned OFF before starting a proctored exam.
                    </p>
                  </div>
                </div>
                {extensionCheck.reasons.length > 0 && (
                  <ul className="bg-white/90 border border-rose-200 rounded-xl p-3 space-y-1 text-[11px] font-semibold text-rose-800">
                    {extensionCheck.reasons.map((r, idx) => (
                      <li key={idx}>&bull; {r}</li>
                    ))}
                  </ul>
                )}
                <div className="bg-white/80 border border-rose-200/80 rounded-xl p-3 text-[11px] text-slate-700 space-y-1 leading-relaxed">
                  <p className="font-bold text-slate-900">How to fix in 10 seconds:</p>
                  <p>1. Open <strong>chrome://extensions</strong> (or <strong>edge://extensions</strong>) and switch OFF all extensions, then click <strong>Reload Page</strong>.</p>
                  <p>2. Or press <strong>Ctrl + Shift + N</strong> to open an <strong>Incognito / InPrivate</strong> window (with extensions disabled) and log in there.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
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
            ) : (
              <Button
                size="lg"
                onClick={() => {
                  const extRes = runExtensionCheck();
                  if (extRes.detected) return;
                  setRulesAccepted(false);
                  setPrivacyAccepted(false);
                  setCapturedPoses({ front: null, left: null, right: null });
                  autoStartedRef.current = false;
                  setCameraError(null);
                  setPreStartStep('rules');
                }}
                className="px-10 py-3.5 text-sm font-semibold rounded-lg shadow-[0_2px_8px_-1px_rgba(55,96,248,0.45)] hover:shadow-[0_6px_16px_-4px_rgba(55,96,248,0.5)]"
                leftIcon={<Play className="w-4 h-4 fill-white" />}
              >
                Start Assessment Now
              </Button>
            )
          ) : isUpcoming ? (
            <div className="text-center bg-white border border-slate-200/90 rounded-[10px] p-6 sm:p-8 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] max-w-md w-full space-y-3">
              <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-600">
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
            <div className="text-center bg-white border border-slate-200/90 rounded-[10px] p-6 shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] max-w-sm">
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
          <div className="bg-white rounded-[10px] border border-slate-200/90 max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center">
                  {preStartStep === 'rules' ? <ShieldCheck className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#3760F8] block">
                    {preStartStep === 'rules'
                      ? (requiresFaceCapture ? 'Step 1 of 2 • Pre-Exam Agreement' : 'Pre-Exam Agreement')
                      : 'Step 2 of 2 • Identity & Face Verification'}
                  </span>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {preStartStep === 'rules' ? 'Rules, Proctoring & Privacy Consent' : '3-Pose Face Verification (Front • Left • Right)'}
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

                  {contest.proctorConfig?.enabled && (
                    <div className="rounded-2xl border border-blue-200/80 bg-blue-50/40 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <Lock className="w-3.5 h-3.5 text-[#3760F8]" />
                          Proctoring &amp; Privacy Notice
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowPrivacyModal(true)}
                          className="text-[11px] font-bold text-[#3760F8] hover:underline cursor-pointer"
                        >
                          View Full Privacy Policy
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {requiresFaceCapture
                          ? 'This assessment captures Front, Left & Right face verification photos, webcam integrity snapshots/clips on flagged events, and room noise levels solely for exam invigilation by authorized administrators.'
                          : 'This assessment monitors browser focus, tab switches, fullscreen exit, and clipboard actions solely for exam integrity verification.'}
                      </p>
                      <label className="flex items-start gap-2.5 cursor-pointer pt-0.5">
                        <input
                          type="checkbox"
                          checked={privacyAccepted}
                          onChange={(e) => setPrivacyAccepted(e.target.checked)}
                          className="w-4 h-4 mt-0.5 accent-[#3760F8] rounded cursor-pointer shrink-0"
                        />
                        <span className="text-xs font-semibold text-slate-800">
                          I consent to the collection and processing of proctoring media &amp; telemetry under the Privacy Policy.
                        </span>
                      </label>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Manually capture 3 clear <strong>full-face</strong> photos (<strong>1. Front</strong> &rarr; <strong>2. Left</strong> &rarr; <strong>3. Right</strong>). Position your entire face &amp; chin clearly inside the frame and click the Capture button for each angle. You can retake any angle individually before starting.
                  </p>

                  {/* 3-Step Pose Progress Pills */}
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-bold">
                    {(
                      [
                        { key: 'front', label: '1. Front' },
                        { key: 'left', label: '2. Left Turn' },
                        { key: 'right', label: '3. Right Turn' },
                      ] as const
                    ).map((step) => {
                      const done = Boolean(capturedPoses[step.key]);
                      const active = activePoseStep === step.key;
                      return (
                        <div
                          key={step.key}
                          className={`px-2.5 py-2 rounded-xl border text-center transition-colors ${
                            done
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : active
                                ? 'bg-[#EEF2FF] border-[#3760F8] text-[#3760F8]'
                                : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          {done ? `✓ ${step.label}` : step.label}
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Camera & Microphone Hardware Requirement Indicators */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                      cameraReady || allPosesCaptured
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}>
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>{cameraReady || allPosesCaptured ? 'Camera: ON' : 'Camera: Required'}</span>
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
                        {ambientNoiseAvg}% avg &bull; Alert above {Math.min(85, Math.max(24, Math.round(ambientNoiseAvg + Math.max(15, ambientNoiseAvg * 0.45))))}%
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
                  ) : allPosesCaptured ? (
                    <div className="space-y-3 text-center">
                      <div className="grid grid-cols-3 gap-2.5">
                        {(['front', 'left', 'right'] as const).map((poseKey) => (
                          <div key={poseKey} className="space-y-1.5">
                            <div className="relative rounded-xl overflow-hidden border-2 border-emerald-400 bg-slate-900 aspect-video">
                              <img src={capturedPoses[poseKey]!} alt={`${poseKey} pose`} className="w-full h-full object-cover scale-x-[-1]" />
                              <span className="absolute bottom-1.5 right-1.5 bg-emerald-600 text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase">
                                {poseKey} ✓
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => retakePose(poseKey)}
                              className="w-full inline-flex items-center justify-center gap-1 py-1 px-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span className="capitalize">Retake {poseKey}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs font-bold text-emerald-700">
                        All 3 poses verified! Review or retake Left / Right / Front above, then click <strong>Begin Assessment</strong>.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          autoStartedRef.current = false;
                          setCapturedPoses({ front: null, left: null, right: null });
                        }}
                        leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                      >
                        Retake All 3 Poses
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3 text-center">
                      {(capturedPoses.front || capturedPoses.left || capturedPoses.right) && (
                        <div className="grid grid-cols-3 gap-2">
                          {(['front', 'left', 'right'] as const).map((poseKey) =>
                            capturedPoses[poseKey] ? (
                              <div key={poseKey} className="space-y-1">
                                <div className="relative rounded-lg overflow-hidden border border-emerald-400 bg-slate-900 aspect-video">
                                  <img src={capturedPoses[poseKey]!} alt={`${poseKey} captured`} className="w-full h-full object-cover scale-x-[-1]" />
                                  <span className="absolute bottom-1 right-1 bg-emerald-600 text-white text-[8px] font-bold px-1.5 py-0.5 rounded uppercase">
                                    {poseKey} ✓
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => retakePose(poseKey)}
                                  className="w-full inline-flex items-center justify-center gap-1 py-0.5 px-1.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  <span className="capitalize">Retake {poseKey}</span>
                                </button>
                              </div>
                            ) : (
                              <div key={poseKey} className="rounded-lg border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center aspect-video text-[10px] font-semibold text-slate-400 capitalize">
                                {poseKey} pending
                              </div>
                            )
                          )}
                        </div>
                      )}
                      <div className="relative rounded-2xl overflow-hidden border-2 border-slate-300 bg-slate-900 max-w-sm mx-auto aspect-video flex items-center justify-center">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover scale-x-[-1]"
                        />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <div
                            className={`w-32 h-40 rounded-full border-2 border-dashed shadow-[0_0_0_9999px_rgba(15,23,42,0.28)] transition-colors ${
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
                        <div className="absolute bottom-2 inset-x-2 px-2.5 py-1 rounded-lg bg-slate-950/80 text-white text-[11px] font-bold">
                          {poseHint}
                        </div>
                      </div>

                      {lightingMessage && (
                        <div className="max-w-sm mx-auto flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold text-left">
                          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600" />
                          <span>{lightingMessage}</span>
                        </div>
                      )}

                      {poseAiReady && preExamFaceCount > 1 && (
                        <div className="max-w-sm mx-auto flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold text-left">
                          <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
                          <span>
                            Individual candidate verification only ({preExamFaceCount} faces detected). Ask anyone else to step out of camera view.
                          </span>
                        </div>
                      )}

                      {poseAiUnavailable && (
                        <div className="max-w-sm mx-auto space-y-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                          <p>Face verification AI failed to initialize. Face detection is mandatory before entering this assessment.</p>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPoseAiRetryKey((k) => k + 1)}
                            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                          >
                            Retry Face Detection
                          </Button>
                        </div>
                      )}

                      {captureError && (
                        <div className="max-w-sm mx-auto flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-semibold text-left">
                          <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
                          <span>{captureError}</span>
                        </div>
                      )}

                      <Button
                        size="md"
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
                        leftIcon={<Camera className="w-4 h-4" />}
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
                      disabled={!rulesAccepted || (Boolean(contest.proctorConfig?.enabled) && !privacyAccepted)}
                      onClick={() => {
                        autoStartedRef.current = false;
                        setCapturedPoses({ front: null, left: null, right: null });
                        setPreStartStep('camera');
                      }}
                    >
                      Proceed to 3-Pose Face Capture &rarr;
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={!rulesAccepted || (Boolean(contest.proctorConfig?.enabled) && !privacyAccepted) || startMutation.isPending}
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
                    disabled={!allPosesCaptured || (requiresAudioVerify && !micReady) || startMutation.isPending}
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

      {/* Privacy Policy Details Modal */}
      {showPrivacyModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] border border-slate-200/90 max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#3760F8]" />
                <h3 className="text-sm font-extrabold text-slate-900">Assessment Proctoring &amp; Privacy Policy</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3 text-xs text-slate-700 leading-relaxed">
              <div>
                <h4 className="font-bold text-slate-900">1. Information Collected During Proctored Exams</h4>
                <p className="mt-1">
                  When AI proctoring is enabled, HACKPRO captures pre-exam identity photos (Front, Left, and Right face poses), periodic verification snapshots, short audio/video clips triggered by anomaly detection, ambient microphone volume levels, and browser integrity events (tab switches, window focus changes, side-panel detection, and restricted shortcuts).
                </p>
              </div>
              <div>
                <h4 className="font-bold text-slate-900">2. Purpose of Processing</h4>
                <p className="mt-1">
                  All media and telemetry are processed exclusively to verify candidate identity, prevent unauthorized assistance, and provide audit evidence to authorized contest administrators and evaluators.
                </p>
              </div>
              <div>
                <h4 className="font-bold text-slate-900">3. Storage, Security &amp; Access</h4>
                <p className="mt-1">
                  Captured images and clips are stored in private encrypted object storage accessible only via time-limited signed links inside the Admin Console. Your biometric/webcam media is never sold, shared with third-party advertisers, or used for commercial profiling.
                </p>
              </div>
              <div>
                <h4 className="font-bold text-slate-900">4. Deletion &amp; Retention</h4>
                <p className="mt-1">
                  Administrators may permanently delete candidate proctoring reports and associated media at any time, or retain records strictly for the institutional assessment evaluation period.
                </p>
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
              <Button
                size="sm"
                onClick={() => {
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
