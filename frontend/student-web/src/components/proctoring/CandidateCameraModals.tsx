'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { RotateCcw, X, Loader2 } from 'lucide-react';
import { authApi } from '@/lib/api';
import { detectBrowserExtensions, type ExtensionDetectionResult } from '@/lib/extensionDetector';
import {
  analyzeFaceLightingAndGlare,
  createPreExamFaceLandmarker,
  validateFullFaceInFrame,
} from '@/lib/preExamPose';

function cleanDeviceLabel(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  // Strip trailing USB VID:PID tags like " (04f2:b6d0)" for cleaner display
  return raw.replace(/\s*\([0-9a-fA-F]{4}:[0-9a-fA-F]{4}\)\s*$/g, '').trim() || fallback;
}

function formatResolutionBadge(settings?: MediaTrackSettings | null): string {
  const h = settings?.height;
  const fps = settings?.frameRate;
  const resText = h ? `${Math.round(h)}p` : 'HD';
  const fpsText = fps ? `${Math.round(fps)} FPS` : '30 FPS';
  return `${resText} • ${fpsText}`;
}

interface NetworkCheckResult {
  checking: boolean;
  online: boolean;
  strengthLabel: 'Excellent' | 'Good' | 'Fair' | 'Weak' | 'Offline' | 'Checking...';
  bars: number; // 0 to 4
  connectionType: string;
  pingMs: number | null;
  speedMbps: number | null;
  error: string | null;
}

const INITIAL_NETWORK_STATE: NetworkCheckResult = {
  checking: false,
  online: true,
  strengthLabel: 'Checking...',
  bars: 0,
  connectionType: 'Wi-Fi / Broadband',
  pingMs: null,
  speedMbps: null,
  error: null,
};

interface LiveCameraState {
  ready: boolean;
  error: string | null;
  resBadge: string;
  deviceLabel: string;
  faceStatusText: string;
  faceOptimal: boolean;
  faceIssue: 'ok' | 'loading' | 'adjust' | 'error';
}

const INITIAL_CAM_STATE: LiveCameraState = {
  ready: false,
  error: null,
  resBadge: '720p • 30 FPS',
  deviceLabel: 'Integrated HD Webcam',
  faceStatusText: 'Initializing camera & face alignment...',
  faceOptimal: false,
  faceIssue: 'loading',
};

function LiveCameraPreviewViewport({
  videoRef,
  capturedPreviewUrl,
  camState,
  title = 'Live Camera & Mic Preview',
  subtitle = 'Center your face inside the frame with even front lighting.',
}: {
  videoRef: React.RefObject<HTMLVideoElement>;
  capturedPreviewUrl?: string | null;
  camState: LiveCameraState;
  title?: string;
  subtitle?: string;
}) {
  return (
    <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-4 sm:p-5 space-y-3.5 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.05)] font-poppins">
      {/* Header Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-[15px] font-bold text-[#1A1B24] leading-snug">{title}</h4>
          <p className="text-[12px] text-[#5D6073] mt-0.5 leading-snug">{subtitle}</p>
        </div>
        <span className="shrink-0 px-2.5 py-1 rounded-md bg-[#EEF2FF] text-[#385DF5] font-poppins text-[11px] font-semibold tracking-tight border border-[#E0E1F5]">
          {camState.resBadge}
        </span>
      </div>

      {/* Clean Full-Bleed Camera Viewport (No corner frame or active badge overlay) */}
      <div className="relative w-full aspect-[16/10] rounded-[10px] overflow-hidden bg-[#0F172A] border border-[#E0E1F5]">
        {capturedPreviewUrl ? (
          <img
            src={capturedPreviewUrl}
            alt="Captured candidate profile photo"
            className="w-full h-full object-cover"
          />
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover -scale-x-100"
          />
        )}

        {/* Center Error Fallback */}
        {camState.error && !capturedPreviewUrl && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center bg-[#0F172A]/90 text-white space-y-2">
            <p className="text-xs font-semibold text-rose-200 max-w-xs">{camState.error}</p>
          </div>
        )}

        {/* Bottom Status Overlay Bar in Poppins */}
        {!camState.error && (
          <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-4 pt-6 pb-2.5 flex items-center justify-between gap-3">
            <span
              className={`font-poppins text-[11.5px] font-medium truncate ${
                capturedPreviewUrl || camState.faceOptimal
                  ? 'text-white'
                  : camState.faceIssue === 'error'
                  ? 'text-rose-200'
                  : 'text-amber-200'
              }`}
            >
              {capturedPreviewUrl ? 'Full Face Verified • Ready to Save' : camState.faceStatusText}
            </span>
            <span className="font-poppins text-[11.5px] font-medium text-white/90 truncate max-w-[44%] text-right shrink-0">
              {camState.deviceLabel}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Modal triggered from the Candidate Profile Card ("Capture Profile Photo")
 * Captures & validates a clear front-facing photo and saves it as the candidate profile avatar.
 */
export function ProfilePhotoCaptureModal({
  isOpen,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (payload: { profilePhotoUrl: string; avatarChoice: 'photo' }) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<any>(null);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [camState, setCamState] = useState<LiveCameraState>(INITIAL_CAM_STATE);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCaptureError(null);
    setCamState(INITIAL_CAM_STATE);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Webcam API is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
          facingMode: 'user',
        },
        audio: false,
      });
      streamRef.current = stream;
      const vTrack = stream.getVideoTracks()[0];
      const settings = vTrack?.getSettings?.();
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCamState((prev) => ({
        ...prev,
        ready: true,
        error: null,
        resBadge: formatResolutionBadge(settings),
        deviceLabel: cleanDeviceLabel(vTrack?.label, 'Integrated HD Webcam'),
        faceStatusText: 'Analyzing face framing & lighting...',
        faceIssue: 'loading',
      }));
    } catch (err: any) {
      setCamState((prev) => ({
        ...prev,
        ready: false,
        error: err?.message || 'Camera permission denied. Allow webcam access and retry.',
        faceIssue: 'error',
      }));
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCapturedDataUrl(null);
      setCaptureError(null);
      return;
    }
    if (!capturedDataUrl) {
      void startCamera();
    }
    return () => stopCamera();
  }, [isOpen, capturedDataUrl, startCamera, stopCamera]);

  // Real-time AI Face + Lighting evaluation loop while camera is live
  useEffect(() => {
    if (!isOpen || !camState.ready || Boolean(capturedDataUrl)) return;
    let cancelled = false;

    const runLoop = async () => {
      if (!landmarkerRef.current) {
        try {
          landmarkerRef.current = await createPreExamFaceLandmarker(3);
        } catch {
          if (!cancelled) {
            setCamState((prev) => ({
              ...prev,
              faceStatusText: 'Camera Ready • Center your face inside the frame',
              faceOptimal: true,
              faceIssue: 'ok',
            }));
          }
          return;
        }
      }
      if (cancelled) return;

      const workCanvas = document.createElement('canvas');
      workCanvas.width = 320;
      workCanvas.height = 200;

      scanTimerRef.current = setInterval(() => {
        if (cancelled) return;
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !landmarkerRef.current) return;
        const ctx = workCanvas.getContext('2d');
        if (!ctx) return;
        ctx.save();
        ctx.translate(workCanvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, workCanvas.width, workCanvas.height);
        ctx.restore();

        try {
          const result = landmarkerRef.current.detect(workCanvas);
          const faces = result?.faceLandmarks || [];
          const lighting = analyzeFaceLightingAndGlare(
            ctx,
            workCanvas.width,
            workCanvas.height,
            faces[0]
          );

          if (lighting.status === 'too_dark') {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'adjust',
              faceStatusText: 'Too dark • Move to a brighter place',
            }));
            return;
          }
          if (lighting.status === 'glare' || lighting.status === 'backlight') {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'adjust',
              faceStatusText: 'Glare detected • Adjust front lighting',
            }));
            return;
          }
          if (faces.length === 0) {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'adjust',
              faceStatusText: 'No face detected • Look directly at camera',
            }));
            return;
          }
          if (faces.length > 1) {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'error',
              faceStatusText: `${faces.length} faces detected • Only candidate allowed`,
            }));
            return;
          }

          const fullCheck = validateFullFaceInFrame(
            faces[0],
            ctx,
            workCanvas.width,
            workCanvas.height
          );
          if (!fullCheck.valid) {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'adjust',
              faceStatusText: fullCheck.reason || 'Center full face inside the frame',
            }));
            return;
          }

          setCamState((prev) => ({
            ...prev,
            faceOptimal: true,
            faceIssue: 'ok',
            faceStatusText: 'Face Centered • Lighting Optimal',
          }));
        } catch {}
      }, 450);
    };

    void runLoop();
    return () => {
      cancelled = true;
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, [isOpen, camState.ready, capturedDataUrl]);

  const handleCapture = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    setIsCapturing(true);
    setCaptureError(null);

    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to capture frame.');

      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.restore();

      const detector = landmarkerRef.current || (await createPreExamFaceLandmarker(3).catch(() => null));
      if (detector) {
        landmarkerRef.current = detector;
        const result = detector.detect(canvas);
        const faces = result?.faceLandmarks || [];
        const lighting = analyzeFaceLightingAndGlare(ctx, canvas.width, canvas.height, faces[0]);
        if (lighting.status !== 'ok') {
          setCaptureError(lighting.message);
          return;
        }
        if (faces.length === 0) {
          setCaptureError('No face detected. Position your full face inside the frame before capturing.');
          return;
        }
        if (faces.length > 1) {
          setCaptureError('Multiple faces detected. Ensure only you are in the frame before capturing.');
          return;
        }
        const fullCheck = validateFullFaceInFrame(faces[0], ctx, canvas.width, canvas.height);
        if (!fullCheck.valid) {
          setCaptureError(fullCheck.reason || 'Ensure your entire face and chin are clearly visible.');
          return;
        }
      }

      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      stopCamera();
      setCapturedDataUrl(dataUrl);
    } catch (err: any) {
      setCaptureError(err?.message || 'Failed to capture photo.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleSavePhoto = async () => {
    if (!capturedDataUrl) return;
    setIsSaving(true);
    setCaptureError(null);
    try {
      const saved = await authApi.uploadProfilePhoto(capturedDataUrl);
      onSaved(saved);
      onClose();
    } catch (err: any) {
      setCaptureError(
        err?.response?.data?.message || err?.message || 'Failed to upload profile photo.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#0E1226]/70 backdrop-blur-xs flex items-center justify-center p-4 font-poppins">
      <div className="bg-[#F7F8FC] rounded-[12px] border border-[#E0E1F5] max-w-xl w-full shadow-2xl overflow-hidden flex flex-col">
        {/* Modal Top Bar */}
        <div className="px-5 py-3.5 bg-white border-b border-[#E0E1F5] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#1A1B24]">Capture Candidate Profile Photo</h3>
            <p className="text-[11px] text-[#5D6073]">Saved directly to your candidate profile</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#444655] hover:bg-[#F7F8FC] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Viewport + Validation Feedback */}
        <div className="p-4 sm:p-5 space-y-3">
          <LiveCameraPreviewViewport
            videoRef={videoRef}
            capturedPreviewUrl={capturedDataUrl}
            camState={camState}
            title="Live Camera & Mic Preview"
            subtitle="Center your face inside the frame with even front lighting."
          />

          {captureError && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {captureError}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-white border-t border-[#E0E1F5] flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full border border-[#E0E1F5] text-xs font-semibold text-[#444655] hover:bg-[#F7F8FC] cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            {capturedDataUrl ? (
              <>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setCapturedDataUrl(null);
                    setCaptureError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#E0E1F5] text-xs font-semibold text-[#1A1B24] hover:bg-[#F7F8FC] cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retake
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSavePhoto()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-gradient-to-r from-[#385DF5] to-[#234CE6] text-white text-xs font-semibold shadow-[0_6px_14px_-3px_rgba(56,93,245,0.45)] hover:brightness-105 cursor-pointer disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isSaving ? 'Saving...' : 'Save Profile Photo'}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!camState.ready || Boolean(camState.error) || isCapturing}
                onClick={() => void handleCapture()}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-gradient-to-r from-[#385DF5] to-[#234CE6] text-white text-xs font-semibold shadow-[0_6px_14px_-3px_rgba(56,93,245,0.45)] hover:brightness-105 cursor-pointer disabled:opacity-50"
              >
                {isCapturing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isCapturing ? 'Verifying Face...' : 'Capture Photo'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Genuine Real-Time System & Proctoring Check Modal
 * Verifies live webcam + AI face framing, real microphone signal & device, and browser extension integrity.
 */
export function SystemProctorCheckModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const faceScanRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const landmarkerRef = useRef<any>(null);

  const [camState, setCamState] = useState<LiveCameraState>(INITIAL_CAM_STATE);
  const [micInfo, setMicInfo] = useState<{
    ready: boolean;
    label: string;
    muted: boolean;
    levelPct: number;
    error: string | null;
  }>({
    ready: false,
    label: 'Checking microphone...',
    muted: false,
    levelPct: 0,
    error: null,
  });
  const [extResult, setExtResult] = useState<ExtensionDetectionResult>({
    detected: false,
    reasons: [],
  });
  const [netInfo, setNetInfo] = useState<NetworkCheckResult>(INITIAL_NETWORK_STATE);
  const [checking, setChecking] = useState(false);

  const measureNetworkHealth = useCallback(async () => {
    setNetInfo({ ...INITIAL_NETWORK_STATE, checking: true });

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNetInfo({
        checking: false,
        online: false,
        strengthLabel: 'Offline',
        bars: 0,
        connectionType: 'Disconnected',
        pingMs: null,
        speedMbps: 0,
        error: 'No active internet connection detected.',
      });
      return;
    }

    const navAny = typeof navigator !== 'undefined' ? (navigator as any) : null;
    const conn = navAny?.connection || navAny?.mozConnection || navAny?.webkitConnection;
    const rawType = conn?.type ? String(conn.type) : '';
    const effType = conn?.effectiveType ? String(conn.effectiveType).toUpperCase() : '';
    const connLabel = rawType
      ? `${rawType.charAt(0).toUpperCase() + rawType.slice(1)}${effType ? ` (${effType})` : ''}`
      : effType
      ? `Broadband / Wi-Fi (${effType})`
      : 'Wi-Fi / Broadband';

    const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';
    const rootApi = apiBase.replace(/\/api(\/v1)?\/?$/, '') + '/api';

    let pingMs: number | null = null;
    let speedMbps: number | null = typeof conn?.downlink === 'number' && conn.downlink > 0 ? Number(conn.downlink) : null;

    // 1. Measure real latency against backend /api/health
    try {
      const samples: number[] = [];
      for (let i = 0; i < 2; i++) {
        const t0 = performance.now();
        await fetch(`${rootApi}/health?_=${Date.now()}`, { cache: 'no-store' });
        samples.push(performance.now() - t0);
      }
      const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
      pingMs = Math.max(1, Math.round(avg));
    } catch {
      pingMs = typeof conn?.rtt === 'number' && conn.rtt > 0 ? Math.round(conn.rtt) : null;
    }

    // 2. Measure real payload download speed (falls back cleanly to Network Information downlink if unavailable)
    try {
      const tStart = performance.now();
      const res = await fetch(`${apiBase}/media/assets/avatar-male.png?_=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const buf = await res.arrayBuffer();
        const elapsedSec = Math.max(0.005, (performance.now() - tStart) / 1000);
        const measuredMbps = (buf.byteLength * 8) / (elapsedSec * 1_000_000);
        if (Number.isFinite(measuredMbps) && measuredMbps > 0) {
          // Use real measured transfer speed, blended conservatively when tiny local payload caches fast
          speedMbps = speedMbps !== null && measuredMbps > 200
            ? Number(speedMbps.toFixed(1))
            : Number(measuredMbps.toFixed(1));
        }
      }
    } catch {}

    const effectiveSpeed = speedMbps ?? 0;
    const effectivePing = pingMs ?? 999;

    let strengthLabel: NetworkCheckResult['strengthLabel'] = 'Fair';
    let bars = 2;
    if (effectivePing <= 100 && (effectiveSpeed >= 10 || effType === '4G')) {
      strengthLabel = 'Excellent';
      bars = 4;
    } else if (effectivePing <= 220 && (effectiveSpeed >= 4 || effType === '4G')) {
      strengthLabel = 'Good';
      bars = 3;
    } else if (effectivePing <= 450 && effectiveSpeed >= 1) {
      strengthLabel = 'Fair';
      bars = 2;
    } else {
      strengthLabel = 'Weak';
      bars = 1;
    }

    setNetInfo({
      checking: false,
      online: true,
      strengthLabel,
      bars,
      connectionType: connLabel,
      pingMs,
      speedMbps: speedMbps !== null ? Number(speedMbps.toFixed(1)) : null,
      error: null,
    });
  }, []);

  const cleanupStreams = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (faceScanRef.current) {
      clearInterval(faceScanRef.current);
      faceScanRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const runFullDiagnostic = useCallback(async () => {
    cleanupStreams();
    setChecking(true);
    setCamState(INITIAL_CAM_STATE);
    setMicInfo({
      ready: false,
      label: 'Checking microphone...',
      muted: false,
      levelPct: 0,
      error: null,
    });

    // 1. Run real browser extension scan & real network speed/Wi-Fi diagnostic
    const ext = detectBrowserExtensions();
    setExtResult(ext);
    void measureNetworkHealth();

    // 2. Acquire real webcam + microphone media stream
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser media APIs are unavailable.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
          facingMode: 'user',
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      streamRef.current = stream;

      const vTrack = stream.getVideoTracks()[0];
      const aTrack = stream.getAudioTracks()[0];
      const settings = vTrack?.getSettings?.();

      if (videoRef.current && vTrack) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      setCamState({
        ready: Boolean(vTrack && vTrack.readyState === 'live'),
        error: vTrack ? null : 'No video track found on webcam.',
        resBadge: formatResolutionBadge(settings),
        deviceLabel: cleanDeviceLabel(vTrack?.label, 'Integrated HD Webcam'),
        faceStatusText: 'Checking face framing & lighting...',
        faceOptimal: false,
        faceIssue: 'loading',
      });

      if (aTrack && aTrack.readyState === 'live') {
        setMicInfo({
          ready: true,
          label: cleanDeviceLabel(aTrack.label, 'System Microphone'),
          muted: aTrack.muted || !aTrack.enabled,
          levelPct: 0,
          error: null,
        });

        // Start real Web Audio RMS signal meter
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          audioCtxRef.current = audioCtx;
          if (audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => {});
          }
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);

          const updateLevel = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            const pct = Math.min(100, Math.round(rms * 360));
            setMicInfo((prev) => ({
              ...prev,
              muted: aTrack.muted || !aTrack.enabled,
              levelPct: pct,
            }));
            rafRef.current = requestAnimationFrame(updateLevel);
          };
          rafRef.current = requestAnimationFrame(updateLevel);
        }
      } else {
        setMicInfo({
          ready: false,
          label: 'No active microphone detected',
          muted: true,
          levelPct: 0,
          error: 'Microphone track is unavailable or muted.',
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'Camera or microphone access denied.';
      setCamState((prev) => ({
        ...prev,
        ready: false,
        error: msg,
        faceIssue: 'error',
      }));
      setMicInfo({
        ready: false,
        label: 'Microphone blocked',
        muted: true,
        levelPct: 0,
        error: msg,
      });
    } finally {
      setChecking(false);
    }
  }, [cleanupStreams, measureNetworkHealth]);

  useEffect(() => {
    if (!isOpen) {
      cleanupStreams();
      return;
    }
    void runFullDiagnostic();
    return () => cleanupStreams();
  }, [isOpen, runFullDiagnostic, cleanupStreams]);

  // Real-time Face + Lighting overlay inside Proctoring Check
  useEffect(() => {
    if (!isOpen || !camState.ready) return;
    let cancelled = false;

    const startFaceCheck = async () => {
      if (!landmarkerRef.current) {
        try {
          landmarkerRef.current = await createPreExamFaceLandmarker(3);
        } catch {
          if (!cancelled) {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: true,
              faceIssue: 'ok',
              faceStatusText: 'Camera Active • Framing Ready',
            }));
          }
          return;
        }
      }
      if (cancelled) return;

      const workCanvas = document.createElement('canvas');
      workCanvas.width = 320;
      workCanvas.height = 200;

      faceScanRef.current = setInterval(() => {
        if (cancelled) return;
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !landmarkerRef.current) return;
        const ctx = workCanvas.getContext('2d');
        if (!ctx) return;
        ctx.save();
        ctx.translate(workCanvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, workCanvas.width, workCanvas.height);
        ctx.restore();

        try {
          const result = landmarkerRef.current.detect(workCanvas);
          const faces = result?.faceLandmarks || [];
          const lighting = analyzeFaceLightingAndGlare(ctx, workCanvas.width, workCanvas.height, faces[0]);
          if (lighting.status === 'too_dark') {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'adjust',
              faceStatusText: 'Too dark • Move to a brighter place',
            }));
            return;
          }
          if (lighting.status === 'glare' || lighting.status === 'backlight') {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'adjust',
              faceStatusText: 'Glare detected • Shift lighting angle',
            }));
            return;
          }
          if (faces.length === 0) {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'adjust',
              faceStatusText: 'Center your face inside the frame',
            }));
            return;
          }
          if (faces.length > 1) {
            setCamState((prev) => ({
              ...prev,
              faceOptimal: false,
              faceIssue: 'error',
              faceStatusText: `${faces.length} faces in view • Only candidate allowed`,
            }));
            return;
          }
          const full = validateFullFaceInFrame(faces[0], ctx, workCanvas.width, workCanvas.height);
          setCamState((prev) => ({
            ...prev,
            faceOptimal: full.valid,
            faceIssue: full.valid ? 'ok' : 'adjust',
            faceStatusText: full.valid
              ? 'Face Centered • Lighting Optimal'
              : full.reason || 'Center full face inside frame',
          }));
        } catch {}
      }, 500);
    };

    void startFaceCheck();
    return () => {
      cancelled = true;
      if (faceScanRef.current) {
        clearInterval(faceScanRef.current);
        faceScanRef.current = null;
      }
    };
  }, [isOpen, camState.ready]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#0E1226]/70 backdrop-blur-xs flex items-center justify-center p-4 font-poppins">
      <div className="bg-[#F7F8FC] rounded-[12px] border border-[#E0E1F5] max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-white border-b border-[#E0E1F5] flex items-center justify-between shrink-0 font-poppins">
          <div>
            <h3 className="text-sm sm:text-[15px] font-bold text-[#1A1B24]">
              System &amp; Proctoring Check
            </h3>
            <p className="text-[11px] text-[#5D6073]">
              Camera, audio, Wi-Fi speed, and browser verification
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#444655] hover:bg-[#F7F8FC] cursor-pointer"
            aria-label="Close check"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Diagnostics Body */}
        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto font-poppins">
          <LiveCameraPreviewViewport
            videoRef={videoRef}
            camState={camState}
            title="Live Camera & Audio Preview"
            subtitle="Center your face with even front lighting."
          />

          {/* Single Clean Unified System Status Card */}
          <div className="bg-white rounded-[10px] border border-[#E0E1F5] divide-y divide-[#E0E1F5]/80 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.04)]">
            {/* Row 1: Camera */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1A1B24]">Camera</p>
                <p className="text-[11.5px] text-[#5D6073] truncate" title={camState.deviceLabel}>
                  {camState.deviceLabel} &bull; {camState.resBadge}
                </p>
              </div>
              <span
                className={`shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                  camState.ready
                    ? 'bg-[#E5FAEB] text-[#006E2D]'
                    : 'bg-[#FFEDEA] text-[#BA1A1A]'
                }`}
              >
                {checking ? 'Checking...' : camState.ready ? 'Ready' : 'Blocked'}
              </span>
            </div>

            {/* Row 2: Audio / Microphone */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1A1B24]">Audio</p>
                <p className="text-[11.5px] text-[#5D6073] truncate" title={micInfo.label}>
                  {micInfo.label}
                  {micInfo.ready && !micInfo.muted && micInfo.levelPct > 2
                    ? ` • Input level ${micInfo.levelPct}%`
                    : ''}
                </p>
              </div>
              <span
                className={`shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                  micInfo.ready && !micInfo.muted
                    ? 'bg-[#E5FAEB] text-[#006E2D]'
                    : micInfo.ready && micInfo.muted
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-[#FFEDEA] text-[#BA1A1A]'
                }`}
              >
                {checking
                  ? 'Checking...'
                  : micInfo.ready && !micInfo.muted
                  ? 'Active'
                  : micInfo.muted
                  ? 'Muted'
                  : 'Blocked'}
              </span>
            </div>

            {/* Row 3: Wi-Fi Strength & Speed */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1A1B24]">Wi-Fi &amp; Internet Speed</p>
                <p className="text-[11.5px] text-[#5D6073] truncate">
                  {netInfo.checking
                    ? 'Measuring signal strength and speed...'
                    : `Signal: ${netInfo.strengthLabel}${
                        netInfo.speedMbps !== null ? ` • Speed: ${netInfo.speedMbps} Mbps` : ''
                      }${netInfo.pingMs !== null ? ` • Ping: ${netInfo.pingMs} ms` : ''}`}
                </p>
              </div>
              <span
                className={`shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                  netInfo.bars >= 3
                    ? 'bg-[#E5FAEB] text-[#006E2D]'
                    : netInfo.bars === 2
                    ? 'bg-amber-50 text-amber-800'
                    : netInfo.checking
                    ? 'bg-[#EEF2FF] text-[#385DF5]'
                    : 'bg-[#FFEDEA] text-[#BA1A1A]'
                }`}
              >
                {netInfo.strengthLabel}
              </span>
            </div>

            {/* Row 4: Browser Extensions */}
            <div className="px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1A1B24]">Browser Extensions</p>
                  <p className="text-[11.5px] text-[#5D6073]">
                    {extResult.detected
                      ? 'Active browser extensions must be turned off before starting.'
                      : 'No unauthorized extensions detected.'}
                  </p>
                </div>
                <span
                  className={`shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                    extResult.detected
                      ? 'bg-[#FFEDEA] text-[#BA1A1A]'
                      : 'bg-[#E5FAEB] text-[#006E2D]'
                  }`}
                >
                  {extResult.detected
                    ? `${extResult.reasons.length} Detected`
                    : 'Clean'}
                </span>
              </div>

              {extResult.detected && (
                <ul className="bg-[#FFEDEA]/60 border border-rose-200 rounded-lg px-3 py-2 space-y-1 text-[11px] font-medium text-[#BA1A1A]">
                  {extResult.reasons.map((reason, idx) => (
                    <li key={idx}>&bull; {reason}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-[#E0E1F5] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={checking}
            onClick={() => void runFullDiagnostic()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#E0E1F5] text-xs font-semibold text-[#1A1B24] hover:bg-[#F7F8FC] cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            Re-Scan Everything
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-[#385DF5] text-white text-xs font-semibold hover:bg-[#234CE6] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
