'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { proctorApi } from './api';
import {
  analyzeFaceLightingAndGlare,
  isSebEnvironment,
  validateFullFaceInFrame,
  withTimeout,
  CDN_MEDIAPIPE_WASM_URL,
  CDN_FACE_MODEL_URL,
} from './preExamPose';
import {
  computeFaceIdentityMatch,
  extractFaceIdentitySignature,
  extractSignatureFromImageUrl,
  isForwardFacingForIdentity,
  loadStoredFaceSignature,
  sanitizeSignaturePayload,
  type FaceIdentitySignature,
} from './faceIdentity';
import { classifyObjectDetections, getFacePixelBox, type PixelBox } from './proctorObjectClassifier';

export interface ProctorMonitorConfig {
  enabled?: boolean;
  enableWebcam?: boolean;
  enableAudioMonitor?: boolean;
  recordVideoClips?: boolean;
  noiseThreshold?: number; // 0..100 normalized RMS threshold, default 26
}

export interface ProctorMonitorStatus {
  cameraState: 'idle' | 'initializing' | 'active' | 'denied' | 'unsupported';
  micState: 'idle' | 'active' | 'muted' | 'denied';
  aiReady: boolean;
  audioLevel: number; // 0..100 live meter
  audioWarning: string | null;
  visionWarning: string | null;
  faceCount: number;
  lastCapturedAt: string | null;
  cleanCapturesCount: number;
}

interface UseProctorMonitorParams {
  contestId: string;
  attemptId: string;
  config?: ProctorMonitorConfig;
  isActiveAttempt: boolean;
  baselineFaceSignature?: FaceIdentitySignature | null;
  baselineFaceUrl?: string | null;
  onWarningShown?: (payload: {
    type: string;
    severity: 'low' | 'medium' | 'high';
    reason: string;
  }) => void;
  onViolationLogged?: (payload: {
    type: string;
    severity: 'low' | 'medium' | 'high';
    reason: string;
    violationCount?: number;
    maxViolations?: number;
    autoSubmitted?: boolean;
  }) => void;
}

interface PreRecorderSlot {
  recorder: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  stopped: boolean;
}

interface PostCaptureState {
  active: boolean;
  eventIds: string[];
  clipBeforeKey?: string;
  clipBeforeUrl?: string;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  timer: ReturnType<typeof setTimeout> | null;
  finalizePromise: Promise<void> | null;
  finalizeFn: (() => Promise<void>) | null;
}

const MEDIAPIPE_WASM_URL = '/mediapipe/wasm';
const FACE_MODEL_URL = '/mediapipe/models/face_landmarker.task';
const OBJECT_MODEL_URL = '/mediapipe/models/efficientdet_lite0.tflite';
const CDN_OBJECT_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

const PROHIBITED_LABELS = new Set([
  'cell phone',
  'mobile phone',
  'smartphone',
  'laptop',
  'book',
  'tablet',
  'ipad',
  'tv',
  'monitor',
]);

const MAX_CLEAN_SNAPSHOTS = 30;
const PRE_ROTATE_INTERVAL_MS = 20000;
const POST_CLIP_DURATION_MS = 30000;
const MAX_CLIP_BYTES = 12 * 1024 * 1024;

function pickSupportedWebmMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) {
    return 'video/webm;codecs=vp8,opus';
  }
  if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8')) {
    return 'video/webm;codecs=vp8';
  }
  if (MediaRecorder.isTypeSupported('video/webm')) {
    return 'video/webm';
  }
  return '';
}

function stopRecorderForBlob(slot: PreRecorderSlot, mimeType: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (!slot || !slot.recorder) {
      resolve(null);
      return;
    }
    const build = () => {
      if (!slot.chunks.length) {
        resolve(null);
        return;
      }
      const blob = new Blob(slot.chunks, { type: mimeType || 'video/webm' });
      resolve(blob.size > 0 && blob.size <= MAX_CLIP_BYTES ? blob : null);
    };
    if (slot.stopped || slot.recorder.state === 'inactive') {
      build();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      slot.stopped = true;
      build();
    };
    const timeout = setTimeout(done, 1500);
    slot.recorder.addEventListener(
      'stop',
      () => {
        clearTimeout(timeout);
        done();
      },
      { once: true }
    );
    try {
      slot.recorder.stop();
    } catch {
      clearTimeout(timeout);
      done();
    }
  });
}

function computeCanvasStats(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  prevLuma: Float32Array | null
): { mean: number; stdDev: number; motionDelta: number; lumaSample: Float32Array } {
  const img = ctx.getImageData(0, 0, w, h).data;
  const step = 4;
  const sampleCount = Math.floor((w * h) / step);
  const lumaSample = new Float32Array(sampleCount);

  let sum = 0;
  let sumSq = 0;
  let deltaSum = 0;
  let idx = 0;

  for (let p = 0; p < img.length && idx < sampleCount; p += 4 * step) {
    const luma = 0.299 * img[p] + 0.587 * img[p + 1] + 0.114 * img[p + 2];
    lumaSample[idx] = luma;
    sum += luma;
    sumSq += luma * luma;
    if (prevLuma && idx < prevLuma.length) {
      deltaSum += Math.abs(luma - prevLuma[idx]);
    }
    idx++;
  }

  const n = Math.max(1, idx);
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const stdDev = Math.sqrt(variance);
  const motionDelta = prevLuma ? deltaSum / n : 999;

  return { mean, stdDev, motionDelta, lumaSample };
}

function detectHeadDirectionFromLandmarks(landmarks: Array<{ x: number; y: number; z?: number }>): string | null {
  if (!landmarks || landmarks.length < 460) return null;
  const nose = landmarks[1];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  const forehead = landmarks[10];
  const chin = landmarks[152];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];

  if (!nose || !leftCheek || !rightCheek || !forehead || !chin) return null;

  const faceWidth = Math.max(0.05, Math.abs(rightCheek.x - leftCheek.x));
  const midX = (leftCheek.x + rightCheek.x) / 2;
  const horizRatio = (nose.x - midX) / faceWidth;

  const faceHeight = Math.max(0.05, Math.abs(chin.y - forehead.y));
  const eyeCenterY = leftEye && rightEye ? (leftEye.y + rightEye.y) / 2 : (forehead.y + chin.y) * 0.42;
  const expectedNoseY = eyeCenterY + faceHeight * 0.22;
  const vertRatio = (nose.y - expectedNoseY) / faceHeight;

  // ~75% relaxed head-direction bounds (25% more forgiving on slight posture/gaze shifts while still catching real head turns)
  if (horizRatio > 0.24) return 'Left';
  if (horizRatio < -0.24) return 'Right';
  if (vertRatio < -0.21) return 'Top';
  if (vertRatio > 0.24) return 'Bottom';
  return null;
}

export function useProctorMonitor({
  contestId,
  attemptId,
  config,
  isActiveAttempt,
  baselineFaceSignature,
  baselineFaceUrl,
  onWarningShown,
  onViolationLogged,
}: UseProctorMonitorParams) {
  const isEnabled = Boolean(config?.enabled && isActiveAttempt && contestId);
  const webcamEnabled = config?.enableWebcam !== false;
  const audioEnabled = config?.enableAudioMonitor !== false;
  const recordClips = config?.recordVideoClips !== false;

  const [status, setStatus] = useState<ProctorMonitorStatus>({
    cameraState: 'idle',
    micState: 'idle',
    aiReady: false,
    audioLevel: 0,
    audioWarning: null,
    visionWarning: null,
    faceCount: 1,
    lastCapturedAt: null,
    cleanCapturesCount: 0,
  });

  const statusRef = useRef(status);
  statusRef.current = status;

  const [mediaAttemptKey, setMediaAttemptKey] = useState(0);

  const retryMedia = useCallback(() => {
    setStatus((s) => ({ ...s, cameraState: 'initializing', audioWarning: null, visionWarning: null }));
    setMediaAttemptKey((k) => k + 1);
  }, []);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const faceLandmarkerRef = useRef<any>(null);
  const objectDetectorRef = useRef<any>(null);
  const mimeTypeRef = useRef<string>('');
  const preSlotsRef = useRef<{ primary: PreRecorderSlot | null; backup: PreRecorderSlot | null }>({
    primary: null,
    backup: null,
  });
  const postCaptureRef = useRef<PostCaptureState>({
    active: false,
    eventIds: [],
    recorder: null,
    chunks: [],
    timer: null,
    finalizePromise: null,
    finalizeFn: null,
  });
  const cleanCountRef = useRef(0);
  const prevLumaRef = useRef<Float32Array | null>(null);
  const cooldownsRef = useRef<Record<string, number>>({});
  const streaksRef = useRef({
    noFace: 0,
    multiFace: 0,
    lookingAway: 0,
    faceMismatch: 0,
    faceCovered: 0,
    cameraBlocked: 0,
    staticImage: 0,
    audioLoud: 0,
    poorLighting: 0,
    faceGlare: 0,
    prohibitedObject: 0,
  });
  const baselineSigRef = useRef<FaceIdentitySignature | null>(null);
  const baselineFetchTriedRef = useRef(false);

  useEffect(() => {
    const incoming = sanitizeSignaturePayload(baselineFaceSignature);
    if (incoming) {
      baselineSigRef.current = incoming;
      return;
    }
    if (!baselineSigRef.current && contestId) {
      const stored = loadStoredFaceSignature(contestId);
      if (stored) {
        baselineSigRef.current = stored;
      }
    }
  }, [baselineFaceSignature, contestId]);
  const onWarningShownRef = useRef(onWarningShown);
  onWarningShownRef.current = onWarningShown;
  const onViolationRef = useRef(onViolationLogged);
  onViolationRef.current = onViolationLogged;
  const stopAllMediaRef = useRef<() => void>(() => {});

  const stopMedia = useCallback(() => {
    stopAllMediaRef.current();
  }, []);

  const clearAudioWarning = useCallback(() => {
    setStatus((s) => ({ ...s, audioWarning: null }));
  }, []);

  const clearVisionWarning = useCallback(() => {
    setStatus((s) => ({ ...s, visionWarning: null }));
  }, []);

  const createPreSlot = useCallback((stream: MediaStream, mimeType: string): PreRecorderSlot | null => {
    if (!mimeType || typeof MediaRecorder === 'undefined') return null;
    try {
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 160000,
        audioBitsPerSecond: 32000,
      });
      const slot: PreRecorderSlot = {
        recorder,
        chunks: [],
        startedAt: Date.now(),
        stopped: false,
      };
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          slot.chunks.push(ev.data);
        }
      };
      recorder.onstop = () => {
        slot.stopped = true;
      };
      recorder.start(4000);
      return slot;
    } catch {
      return null;
    }
  }, []);

  const harvestBeforeClipBlob = useCallback(async (): Promise<Blob | null> => {
    const stream = streamRef.current;
    const mimeType = mimeTypeRef.current;
    if (!stream || !mimeType) return null;

    const { primary, backup } = preSlotsRef.current;
    // Choose whichever active slot has been running longest (covers up to ~35-40s BEFORE)
    let chosen: PreRecorderSlot | null = null;
    let remainingSlot: PreRecorderSlot | null = null;

    if (primary && backup) {
      if (primary.startedAt <= backup.startedAt) {
        chosen = primary;
        remainingSlot = backup;
      } else {
        chosen = backup;
        remainingSlot = primary;
      }
    } else {
      chosen = primary || backup;
      remainingSlot = null;
    }

    preSlotsRef.current = {
      primary: remainingSlot || createPreSlot(stream, mimeType),
      backup: remainingSlot ? createPreSlot(stream, mimeType) : null,
    };

    if (!chosen) return null;
    return stopRecorderForBlob(chosen, mimeType);
  }, [createPreSlot]);

  const triggerClipWindowForEvent = useCallback(
    async (eventId: string, label = 'violation') => {
      if (!eventId || !webcamEnabled || !recordClips) return;
      const stream = streamRef.current;
      const mimeType = mimeTypeRef.current;
      if (!stream || !mimeType || typeof MediaRecorder === 'undefined') return;

      const pc = postCaptureRef.current;
      if (pc.active) {
        if (!pc.eventIds.includes(eventId)) {
          pc.eventIds.push(eventId);
        }
        if (pc.clipBeforeKey || pc.clipBeforeUrl) {
          proctorApi
            .attachClip({
              eventIds: [eventId],
              clipBeforeKey: pc.clipBeforeKey,
              clipBeforeUrl: pc.clipBeforeUrl,
            })
            .catch(() => {});
        }
        return;
      }

      pc.active = true;
      pc.eventIds = [eventId];
      pc.clipBeforeKey = undefined;
      pc.clipBeforeUrl = undefined;
      pc.chunks = [];

      const stamp = Date.now();
      const safeLabel = String(label || 'violation').replace(/[^a-zA-Z0-9_-]/g, '');

      // 1. Immediately capture & upload the BEFORE (~30s) rolling buffer
      harvestBeforeClipBlob()
        .then(async (beforeBlob) => {
          if (!beforeBlob || beforeBlob.size === 0) return;
          const upBefore = await proctorApi.uploadMediaBlob({
            contestId,
            attemptId,
            kind: 'video_clip',
            blob: beforeBlob,
            contentType: mimeType.split(';')[0] || 'video/webm',
            filename: `${safeLabel}-${stamp}-before.webm`,
          });
          if (upBefore.key || upBefore.url) {
            pc.clipBeforeKey = upBefore.key;
            pc.clipBeforeUrl = upBefore.url;
            await proctorApi.attachClip({
              eventIds: [...pc.eventIds],
              clipBeforeKey: upBefore.key,
              clipBeforeUrl: upBefore.url,
            });
          }
        })
        .catch(() => {});

      // 2. Record the AFTER (30 seconds) video clip cleanly from byte 0
      try {
        const postRec = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: 160000,
          audioBitsPerSecond: 32000,
        });
        pc.recorder = postRec;
        postRec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            pc.chunks.push(ev.data);
          }
        };

        const finalize = async () => {
          if (!pc.active) return;
          pc.active = false;
          if (pc.timer) {
            clearTimeout(pc.timer);
            pc.timer = null;
          }
          const targetEventIds = Array.from(new Set(pc.eventIds));
          const beforeKey = pc.clipBeforeKey;
          const beforeUrl = pc.clipBeforeUrl;
          const chunks = pc.chunks;
          const rec = pc.recorder;
          pc.recorder = null;
          pc.finalizeFn = null;

          const afterBlob = await stopRecorderForBlob(
            {
              recorder: rec as MediaRecorder,
              chunks,
              startedAt: stamp,
              stopped: !rec || rec.state === 'inactive',
            },
            mimeType
          );

          if (afterBlob && afterBlob.size > 0 && targetEventIds.length > 0) {
            try {
              const upAfter = await proctorApi.uploadMediaBlob({
                contestId,
                attemptId,
                kind: 'video_clip',
                blob: afterBlob,
                contentType: mimeType.split(';')[0] || 'video/webm',
                filename: `${safeLabel}-${stamp}-after.webm`,
              });
              if (upAfter.key || upAfter.url) {
                await proctorApi.attachClip({
                  eventIds: targetEventIds,
                  clipBeforeKey: beforeKey,
                  clipBeforeUrl: beforeUrl,
                  clipAfterKey: upAfter.key,
                  clipAfterUrl: upAfter.url,
                });
              }
            } catch {
              // Ignore transient upload errors
            }
          }
        };

        pc.finalizeFn = finalize;
        postRec.start(4000);
        pc.timer = setTimeout(() => {
          pc.finalizePromise = finalize();
        }, POST_CLIP_DURATION_MS);
      } catch {
        pc.active = false;
      }
    },
    [attemptId, contestId, harvestBeforeClipBlob, recordClips, webcamEnabled]
  );

  const flushPendingClips = useCallback(async () => {
    const pc = postCaptureRef.current;
    if (pc.finalizeFn) {
      await pc.finalizeFn().catch(() => {});
    } else if (pc.finalizePromise) {
      await pc.finalizePromise.catch(() => {});
    }
  }, []);

  const captureSnapshotBlob = useCallback(async (): Promise<Blob | null> => {
    const video = previewVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const canvas = canvasRef.current;
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, 320, 240);

    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            canvas.toBlob((jpgBlob) => resolve(jpgBlob), 'image/jpeg', 0.72);
          }
        },
        'image/webp',
        0.72
      );
    });
  }, []);

  const captureSnapshotNow = useCallback(
    async (prefix = 'snapshot'): Promise<{ evidenceKey?: string; evidenceUrl?: string }> => {
      if (!webcamEnabled) return {};
      try {
        const snapBlob = await captureSnapshotBlob();
        if (!snapBlob) return {};
        const uploaded = await proctorApi.uploadMediaBlob({
          contestId,
          attemptId,
          kind: 'snapshot',
          blob: snapBlob,
          contentType: snapBlob.type || 'image/webp',
          filename: `${prefix}-${Date.now()}.webp`,
        });
        setStatus((s) => ({ ...s, lastCapturedAt: new Date().toISOString() }));
        return { evidenceKey: uploaded.key, evidenceUrl: uploaded.url };
      } catch {
        return {};
      }
    },
    [attemptId, captureSnapshotBlob, contestId, webcamEnabled]
  );

  const emitEvidenceEvent = useCallback(
    async (
      type: string,
      severity: 'low' | 'medium' | 'high',
      reason: string,
      details: Record<string, any> = {},
      options: { captureSnapshot?: boolean; captureClip?: boolean; cooldownMs?: number } = {}
    ) => {
      const now = Date.now();
      const cooldownMs = options.cooldownMs ?? 15000;
      const lastSent = cooldownsRef.current[type] || 0;
      if (now - lastSent < cooldownMs) return;
      cooldownsRef.current[type] = now;

      onWarningShownRef.current?.({ type, severity, reason });

      let evidenceKey: string | undefined;
      let evidenceUrl: string | undefined;

      try {
        if (options.captureSnapshot !== false) {
          const snap = await captureSnapshotNow(type);
          evidenceKey = snap.evidenceKey;
          evidenceUrl = snap.evidenceUrl;
        }
      } catch {
        // Non-blocking
      }

      try {
        const res = await proctorApi.logEvent({
          contestId,
          attemptId,
          type,
          severity,
          evidenceKey,
          evidenceUrl,
          details: { ...details, reason },
        });
        if (options.captureClip !== false && res?.eventId) {
          triggerClipWindowForEvent(res.eventId, type);
        }
        onViolationRef.current?.({
          type,
          severity,
          reason,
          violationCount: res?.violationCount,
          maxViolations: res?.maxViolations,
          autoSubmitted: res?.autoSubmitted,
        });
      } catch {
        // Ignore transient network errors
      }
    },
    [attemptId, captureSnapshotNow, contestId, triggerClipWindowForEvent]
  );

  useEffect(() => {
    if (!isEnabled || (!webcamEnabled && !audioEnabled)) {
      setStatus((s) => ({ ...s, cameraState: 'idle', micState: 'idle' }));
      return;
    }

    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let audioTimer: ReturnType<typeof setInterval> | null = null;
    let visionTimer: ReturnType<typeof setInterval> | null = null;
    let preRotateTimer: ReturnType<typeof setInterval> | null = null;
    let cleanTimer: ReturnType<typeof setTimeout> | null = null;
    let inferenceBusy = false;

    const cleanup = () => {
      cancelled = true;
      if (audioTimer) clearInterval(audioTimer);
      if (visionTimer) clearInterval(visionTimer);
      if (preRotateTimer) clearInterval(preRotateTimer);
      if (cleanTimer) clearTimeout(cleanTimer);

      // Flush active 30s post-violation clip if any
      const pc = postCaptureRef.current;
      if (pc.finalizeFn) {
        pc.finalizeFn().catch(() => {});
      }

      // Stop rolling pre-slots
      const stopRaw = (slot: PreRecorderSlot | null) => {
        if (slot && slot.recorder && slot.recorder.state !== 'inactive') {
          try {
            slot.recorder.stop();
          } catch {}
        }
      };
      stopRaw(preSlotsRef.current.primary);
      stopRaw(preSlotsRef.current.backup);
      preSlotsRef.current = { primary: null, backup: null };

      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = null;
      }
      try {
        faceLandmarkerRef.current?.close?.();
        objectDetectorRef.current?.close?.();
      } catch {}
      faceLandmarkerRef.current = null;
      objectDetectorRef.current = null;
    };

    const forceStopAndReset = () => {
      cleanup();
      setStatus((s) => ({
        ...s,
        cameraState: 'idle',
        micState: 'idle',
        aiReady: false,
        audioLevel: 0,
        audioWarning: null,
        visionWarning: null,
      }));
    };
    stopAllMediaRef.current = forceStopAndReset;

    const handlePageHide = () => cleanup();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('beforeunload', handlePageHide);
    }

    const startProctoring = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus((s) => ({ ...s, cameraState: 'unsupported', micState: 'denied' }));
        return;
      }

      setStatus((s) => ({ ...s, cameraState: webcamEnabled ? 'initializing' : 'idle' }));

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: webcamEnabled
            ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }
            : false,
          audio: audioEnabled ? { echoCancellation: true, noiseSuppression: true, autoGainControl: false } : false,
        });
      } catch {
        if (!webcamEnabled) {
          if (!cancelled) {
            setStatus((s) => ({ ...s, cameraState: 'idle', micState: 'denied' }));
          }
          return;
        }
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
        } catch {
          if (!cancelled) {
            setStatus((s) => ({ ...s, cameraState: 'denied', micState: 'denied' }));
          }
          return;
        }
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (webcamEnabled && previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
        await previewVideoRef.current.play().catch(() => {});
      }

      const hasAudioTrack = stream.getAudioTracks().some((t) => t.readyState === 'live');
      const hasVideoTrack = stream.getVideoTracks().some((t) => t.readyState === 'live');
      setStatus((s) => ({
        ...s,
        cameraState: hasVideoTrack ? 'active' : webcamEnabled ? 'denied' : 'idle',
        micState: hasAudioTrack ? 'active' : audioEnabled ? 'denied' : 'idle',
      }));

      if (webcamEnabled && hasVideoTrack) {
        const videoTrack = stream.getVideoTracks()[0];
        videoTrack.onended = () => {
          setStatus((s) => ({ ...s, cameraState: 'denied', visionWarning: 'Camera was turned off or disconnected during the exam!' }));
          emitEvidenceEvent('camera_blocked', 'high', 'Webcam was turned off or disconnected during assessment.', {}, { captureSnapshot: false, captureClip: true, cooldownMs: 8000 });
        };
        videoTrack.onmute = () => {
          setStatus((s) => ({ ...s, cameraState: 'denied', visionWarning: 'Camera feed was disabled or blocked!' }));
        };
        videoTrack.onunmute = () => {
          setStatus((s) => ({ ...s, cameraState: 'active', visionWarning: null }));
        };
      }

      // 1. Setup Dual-Staggered Rolling Pre-Recorders (~20-40s playable BEFORE buffer with intact WebM header)
      if (webcamEnabled && hasVideoTrack && recordClips && typeof MediaRecorder !== 'undefined') {
        const mimeType = pickSupportedWebmMime();
        mimeTypeRef.current = mimeType;
        if (mimeType) {
          preSlotsRef.current.primary = createPreSlot(stream, mimeType);
          preRotateTimer = setInterval(() => {
            if (cancelled || !streamRef.current) return;
            const current = preSlotsRef.current;
            const newSlot = createPreSlot(streamRef.current, mimeType);
            if (!newSlot) return;

            // Retire oldest slot once we have two running so one always covers ~20-40s
            if (current.primary && current.backup) {
              const oldest = current.primary.startedAt <= current.backup.startedAt ? current.primary : current.backup;
              const keeper = oldest === current.primary ? current.backup : current.primary;
              try {
                if (oldest.recorder.state !== 'inactive') oldest.recorder.stop();
              } catch {}
              preSlotsRef.current = { primary: keeper, backup: newSlot };
            } else if (current.primary) {
              preSlotsRef.current = { primary: current.primary, backup: newSlot };
            } else {
              preSlotsRef.current = { primary: newSlot, backup: null };
            }
          }, PRE_ROTATE_INTERVAL_MS);
        }
      }

      // 1b. Randomized Clean Periodic Snapshot Capture (up to 30 Green Compliant Frames)
      if (webcamEnabled && hasVideoTrack) {
        const scheduleNextCleanCheck = (initial = false) => {
          if (cancelled || cleanCountRef.current >= MAX_CLEAN_SNAPSHOTS) return;
          const delayMs = initial
            ? 5000 + Math.floor(Math.random() * 4000)
            : 12000 + Math.floor(Math.random() * 14000);
          cleanTimer = setTimeout(async () => {
            if (cancelled || cleanCountRef.current >= MAX_CLEAN_SNAPSHOTS) return;
            const cur = statusRef.current;
            if (cur.cameraState === 'active' && !cur.visionWarning && cur.faceCount === 1) {
              try {
                const snap = await captureSnapshotNow('clean');
                if (snap.evidenceKey || snap.evidenceUrl) {
                  await proctorApi.logEvent({
                    contestId,
                    attemptId,
                    type: 'periodic_check',
                    severity: 'clean',
                    evidenceKey: snap.evidenceKey,
                    evidenceUrl: snap.evidenceUrl,
                    details: {
                      status: 'compliant',
                      faceCount: cur.faceCount,
                      reason: 'Periodic identity & gaze check passed (No violations)',
                    },
                  });
                  cleanCountRef.current += 1;
                  setStatus((s) => ({ ...s, cleanCapturesCount: cleanCountRef.current }));
                }
              } catch {
                // Non-blocking
              }
            }
            scheduleNextCleanCheck(false);
          }, delayMs);
        };
        scheduleNextCleanCheck(true);
      }

      // 2. Setup Web Audio API speech/noise monitor
      if (audioEnabled && hasAudioTrack) {
        const audioTrack = stream.getAudioTracks()[0];
        audioTrack.onmute = () => {
          setStatus((s) => ({ ...s, micState: 'muted', audioWarning: 'Microphone was muted during the exam.' }));
          emitEvidenceEvent('audio_mute', 'medium', 'Candidate microphone muted during assessment.', {}, { captureSnapshot: true, captureClip: true, cooldownMs: 25000 });
        };
        audioTrack.onunmute = () => {
          setStatus((s) => ({ ...s, micState: 'active', audioWarning: null }));
        };
        audioTrack.onended = () => {
          setStatus((s) => ({ ...s, micState: 'denied', audioWarning: 'Microphone disconnected during the exam.' }));
          emitEvidenceEvent('audio_mute', 'medium', 'Microphone disconnected during assessment.', {}, { captureSnapshot: true, captureClip: true, cooldownMs: 25000 });
        };

        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
            audioCtx = new AudioCtx();
            const source = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 512;
            analyser.smoothingTimeConstant = 0.65;
            source.connect(analyser);

            const timeBins = new Uint8Array(analyser.fftSize);

            // Read calibrated RMS environment noise baseline captured during face check
            let calibratedBaseline: number | null = null;
            try {
              const raw =
                sessionStorage.getItem(`hackpro_ambient_noise_${contestId}`) ||
                localStorage.getItem(`hackpro_ambient_noise_${contestId}`);
              if (raw) {
                const parsed = JSON.parse(raw);
                if (
                  parsed?.mode === 'rms_v2' &&
                  typeof parsed?.avg === 'number' &&
                  Date.now() - (parsed.updatedAt || 0) < 12 * 3600 * 1000
                ) {
                  calibratedBaseline = parsed.avg;
                }
              }
            } catch {}

            const fallbackSamples: number[] = [];
            const computeDynamicThreshold = (avgAmbient: number | null) => {
              if (typeof config?.noiseThreshold === 'number' && config.noiseThreshold > 0) {
                return Math.min(85, Math.max(24, Math.round(config.noiseThreshold)));
              }
              if (avgAmbient === null) return 28;
              return Math.min(85, Math.max(24, Math.round(avgAmbient + Math.max(15, avgAmbient * 0.45))));
            };

            let dynamicThreshold = computeDynamicThreshold(calibratedBaseline);
            let lastWarningMs = 0;

            audioTimer = setInterval(() => {
              if (cancelled || !audioTrack.enabled || audioTrack.muted) return;
              analyser.getByteTimeDomainData(timeBins);
              let sumSq = 0;
              for (let i = 0; i < timeBins.length; i++) {
                const sample = (timeBins[i] - 128) / 128;
                sumSq += sample * sample;
              }
              const rms = Math.sqrt(sumSq / timeBins.length);
              const normalizedLevel = Math.min(100, Math.round(rms * 420));

              // If user resumed directly without face capture step, auto-calibrate from initial 3s room audio
              if (calibratedBaseline === null && fallbackSamples.length < 12) {
                fallbackSamples.push(normalizedLevel);
                if (fallbackSamples.length === 12) {
                  const mean = Math.round(fallbackSamples.reduce((a, b) => a + b, 0) / fallbackSamples.length);
                  calibratedBaseline = mean;
                  dynamicThreshold = computeDynamicThreshold(mean);
                }
              } else if (calibratedBaseline !== null && normalizedLevel < dynamicThreshold - 8) {
                // Slowly adapt ambient baseline only during quiet intervals
                calibratedBaseline = Math.round(calibratedBaseline * 0.96 + normalizedLevel * 0.04);
                dynamicThreshold = computeDynamicThreshold(calibratedBaseline);
              }

              setStatus((s) => (s.audioLevel === normalizedLevel ? s : { ...s, audioLevel: normalizedLevel }));

              if (normalizedLevel >= dynamicThreshold) {
                streaksRef.current.audioLoud += 1;
                if (streaksRef.current.audioLoud >= 5) {
                  // ~1.25s sustained loud noise/speech significantly above calibrated room baseline
                  streaksRef.current.audioLoud = 0;
                  lastWarningMs = Date.now();
                  setStatus((s) => ({
                    ...s,
                    audioWarning: 'Too much noise or talking detected! Keep your environment strictly silent.',
                  }));
                  emitEvidenceEvent(
                    'audio_noise',
                    'medium',
                    `Background noise / speech rose above room baseline (${normalizedLevel}% vs threshold ${dynamicThreshold}%).`,
                    { audioLevel: normalizedLevel, baseline: calibratedBaseline, threshold: dynamicThreshold },
                    { captureSnapshot: true, captureClip: true, cooldownMs: 15000 }
                  );
                }
              } else {
                streaksRef.current.audioLoud = Math.max(0, streaksRef.current.audioLoud - 1);
                if (statusRef.current.audioWarning && Date.now() - lastWarningMs > 5000) {
                  setStatus((s) => (s.audioWarning ? { ...s, audioWarning: null } : s));
                }
              }
            }, 250);
          }
        } catch {
          // Ignore Web Audio errors
        }
      }

      if (!webcamEnabled) return;

      // 3. Load MediaPipe FaceLandmarker + ObjectDetector lazily (same-origin first + CPU in SEB)
      try {
        const vision = await import('@mediapipe/tasks-vision');
        if (cancelled) return;
        const inSeb = isSebEnvironment();

        let fileset: any;
        try {
          fileset = await withTimeout(
            vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL),
            8000,
            'Local Proctor WASM'
          );
        } catch {
          fileset = await withTimeout(
            vision.FilesetResolver.forVisionTasks(CDN_MEDIAPIPE_WASM_URL),
            8000,
            'CDN Proctor WASM'
          );
        }
        if (cancelled) return;

        const createFace = (modelPath: string, delegate: 'CPU' | 'GPU', timeoutMs: number) =>
          withTimeout(
            vision.FaceLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: modelPath, delegate },
              runningMode: 'IMAGE',
              numFaces: 4,
              minFaceDetectionConfidence: 0.42,
              minFacePresenceConfidence: 0.42,
            }),
            timeoutMs,
            `Proctor FaceLandmarker (${delegate})`
          );

        const createObject = (modelPath: string, delegate: 'CPU' | 'GPU', timeoutMs: number) =>
          withTimeout(
            vision.ObjectDetector.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: modelPath, delegate },
              runningMode: 'IMAGE',
              maxResults: 10,
              scoreThreshold: 0.25,
            }),
            timeoutMs,
            `Proctor ObjectDetector (${delegate})`
          );

        const loadFace = async () => {
          if (inSeb) {
            return createFace(FACE_MODEL_URL, 'CPU', 8000).catch(() =>
              createFace(CDN_FACE_MODEL_URL, 'CPU', 8000)
            );
          }
          return createFace(FACE_MODEL_URL, 'GPU', 4000)
            .catch(() => createFace(FACE_MODEL_URL, 'CPU', 8000))
            .catch(() => createFace(CDN_FACE_MODEL_URL, 'CPU', 8000));
        };

        const loadObject = async () => {
          if (inSeb) {
            return createObject(OBJECT_MODEL_URL, 'CPU', 8000).catch(() =>
              createObject(CDN_OBJECT_MODEL_URL, 'CPU', 8000)
            );
          }
          return createObject(OBJECT_MODEL_URL, 'GPU', 4000)
            .catch(() => createObject(OBJECT_MODEL_URL, 'CPU', 8000))
            .catch(() => createObject(CDN_OBJECT_MODEL_URL, 'CPU', 8000));
        };

        const [faceLandmarker, objectDetector] = await Promise.all([
          loadFace().catch(() => null),
          loadObject().catch(() => null),
        ]);

        if (!cancelled) {
          faceLandmarkerRef.current = faceLandmarker;
          objectDetectorRef.current = objectDetector;
          setStatus((s) => ({ ...s, aiReady: Boolean(faceLandmarker || objectDetector) }));

          if (faceLandmarker && !baselineSigRef.current && baselineFaceUrl && !baselineFetchTriedRef.current) {
            baselineFetchTriedRef.current = true;
            extractSignatureFromImageUrl(baselineFaceUrl, faceLandmarker)
              .then((sig) => {
                if (!cancelled && sig && !baselineSigRef.current) {
                  baselineSigRef.current = sig;
                }
              })
              .catch(() => {});
          }
        } else {
          faceLandmarker?.close?.();
          objectDetector?.close?.();
        }
      } catch {
        // AI WASM unavailable: camera tamper & audio checks still run
      }

      // 4. Balanced 900ms AI Vision & Camera Integrity Loop (~25% relaxed thresholds + debounce)
      visionTimer = setInterval(async () => {
        if (cancelled || inferenceBusy) return;
        const video = previewVideoRef.current;
        if (!video) return;

        // Self-heal: if React remounted <video> (e.g. after StageTransitionGate or Viva),
        // immediately re-attach the live MediaStream so the preview & face checks never stay black.
        if (webcamEnabled && streamRef.current) {
          const liveVideoTracks = streamRef.current.getVideoTracks().filter((t) => t.readyState === 'live');
          if (liveVideoTracks.length > 0 && video.srcObject !== streamRef.current) {
            video.srcObject = streamRef.current;
            video.play().catch(() => {});
          } else if (video.paused && video.srcObject) {
            video.play().catch(() => {});
          }
        }

        if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

        inferenceBusy = true;
        try {
          if (!canvasRef.current) {
            canvasRef.current = document.createElement('canvas');
          }
          const canvas = canvasRef.current;
          canvas.width = 448;
          canvas.height = 336;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, 448, 336);

          // A. Brightness / Camera Blocked / Static Freeze Checks
          const stats = computeCanvasStats(ctx, 448, 336, prevLumaRef.current);
          prevLumaRef.current = stats.lumaSample;

          if (stats.mean < 9 || stats.stdDev < 4) {
            streaksRef.current.cameraBlocked += 1;
            if (streaksRef.current.cameraBlocked >= 2) {
              streaksRef.current.cameraBlocked = 0;
              setStatus((s) => ({ ...s, visionWarning: 'CRITICAL: Camera appears covered or blocked! Uncover webcam immediately.' }));
              await emitEvidenceEvent(
                'camera_blocked',
                'high',
                'Webcam lens blocked or dark frame detected.',
                { meanLuma: Math.round(stats.mean), stdDev: Math.round(stats.stdDev) },
                { captureSnapshot: true, captureClip: true, cooldownMs: 10000 }
              );
            }
            return;
          }
          streaksRef.current.cameraBlocked = 0;

          if (stats.motionDelta < 0.55) {
            streaksRef.current.staticImage += 1;
            if (streaksRef.current.staticImage >= 13) {
              streaksRef.current.staticImage = 0;
              setStatus((s) => ({ ...s, visionWarning: 'WARNING: Static or frozen webcam feed suspected.' }));
              await emitEvidenceEvent(
                'static_image',
                'high',
                'Webcam feed remained frozen / static photo suspected.',
                { motionDelta: Number(stats.motionDelta.toFixed(2)) },
                { captureSnapshot: true, captureClip: true, cooldownMs: 15000 }
              );
            }
          } else {
            streaksRef.current.staticImage = 0;
          }

          let frameHasWarning = false;
          let detectedFaceCount = 0;
          let detectedFaceBox: PixelBox | null = null;

          // B. FaceLandmarker: Individual Face Enforcement, Low Light, Glare & Gaze Checks
          if (faceLandmarkerRef.current) {
            const faceRes = faceLandmarkerRef.current.detect(canvas);
            const faceCount = faceRes?.faceLandmarks?.length || 0;
            detectedFaceCount = faceCount;
            if (faceCount >= 1) {
              detectedFaceBox = getFacePixelBox(faceRes.faceLandmarks[0], 448, 336);
            }
            setStatus((s) => (s.faceCount === faceCount ? s : { ...s, faceCount }));

            const lighting = analyzeFaceLightingAndGlare(
              ctx,
              448,
              336,
              faceCount >= 1 ? faceRes.faceLandmarks[0] : undefined
            );

            if (faceCount === 0) {
              streaksRef.current.lookingAway = 0;
              streaksRef.current.multiFace = 0;
              streaksRef.current.faceMismatch = 0;
              streaksRef.current.faceGlare = 0;
              if (lighting.status === 'too_dark') {
                streaksRef.current.noFace = 0;
                streaksRef.current.poorLighting += 1;
                frameHasWarning = true;
                if (streaksRef.current.poorLighting >= 2) {
                  streaksRef.current.poorLighting = 0;
                  setStatus((s) => ({
                    ...s,
                    visionWarning: 'LIGHTING WARNING: Environment is too dark! Move to a brighter place so your face stays visible.',
                  }));
                  await emitEvidenceEvent(
                    'poor_lighting',
                    'medium',
                    'Room lighting too dark to reliably verify candidate face.',
                    { meanLuma: lighting.meanLuma, faceMeanLuma: lighting.faceMeanLuma },
                    { captureSnapshot: true, captureClip: false, cooldownMs: 15000 }
                  );
                }
              } else {
                streaksRef.current.poorLighting = 0;
                streaksRef.current.noFace += 1;
                frameHasWarning = true;
                if (streaksRef.current.noFace >= 2) {
                  streaksRef.current.noFace = 0;
                  setStatus((s) => ({
                    ...s,
                    visionWarning:
                      'WARNING: Your face is hidden or not visible! Keep your full face uncovered in front of your webcam.',
                  }));
                  await emitEvidenceEvent(
                    'no_face',
                    'medium',
                    'Candidate face was hidden or not clearly visible in front of the webcam.',
                    {},
                    { captureSnapshot: true, captureClip: true, cooldownMs: 8000 }
                  );
                }
              }
            } else if (faceCount >= 2) {
              streaksRef.current.noFace = 0;
              streaksRef.current.lookingAway = 0;
              streaksRef.current.faceMismatch = 0;
              streaksRef.current.poorLighting = 0;
              streaksRef.current.faceGlare = 0;
              streaksRef.current.multiFace += 1;
              frameHasWarning = true;
              if (streaksRef.current.multiFace >= 2) {
                streaksRef.current.multiFace = 0;
                setStatus((s) => ({
                  ...s,
                  visionWarning: `CRITICAL: Multiple faces/heads (${faceCount}) detected! Individual candidate exam only — ask others to leave.`,
                }));
                await emitEvidenceEvent(
                  'multiple_faces',
                  'high',
                  `Multiple faces (${faceCount}) detected in camera frame — individual candidate enforcement triggered.`,
                  { faceCount },
                  { captureSnapshot: true, captureClip: true, cooldownMs: 8000 }
                );
              }
            } else {
              streaksRef.current.noFace = 0;
              streaksRef.current.multiFace = 0;

              const direction = detectHeadDirectionFromLandmarks(faceRes.faceLandmarks[0]);
              if (direction) {
                streaksRef.current.lookingAway += 1;
                frameHasWarning = true;
                if (streaksRef.current.lookingAway >= 3) {
                  streaksRef.current.lookingAway = 0;
                  setStatus((s) => ({ ...s, visionWarning: `PROCTOR WARNING: Head turned ${direction}! Look straight at the screen.` }));
                  await emitEvidenceEvent(
                    'looking_away',
                    'medium',
                    `Candidate turned head / looked away (${direction}).`,
                    { direction },
                    { captureSnapshot: true, captureClip: true, cooldownMs: 12000 }
                  );
                }
              } else {
                streaksRef.current.lookingAway = Math.max(0, streaksRef.current.lookingAway - 1);
              }

              // Identity Check: Verify live forward-facing candidate matches initial baseline photo
              const baselineSig = baselineSigRef.current;
              const liveLandmarks = faceRes.faceLandmarks[0];
              if (
                baselineSig &&
                !direction &&
                lighting.status === 'ok' &&
                isForwardFacingForIdentity(liveLandmarks)
              ) {
                const fullCheck = validateFullFaceInFrame(liveLandmarks, ctx, 448, 336);
                if (fullCheck.valid) {
                  const liveSig = extractFaceIdentitySignature(liveLandmarks, ctx, 448, 336);
                  if (liveSig) {
                    const match = computeFaceIdentityMatch(baselineSig, liveSig);
                    if (!match.matched) {
                      streaksRef.current.faceMismatch += 1;
                      frameHasWarning = true;
                      if (streaksRef.current.faceMismatch >= 5) {
                        streaksRef.current.faceMismatch = 0;
                        setStatus((s) => ({
                          ...s,
                          visionWarning:
                            'You have moved away from the center of the camera. Please sit straight, center your face in the frame, and keep good lighting.',
                        }));
                        await emitEvidenceEvent(
                          'face_mismatch',
                          'high',
                          'You have moved away from the center of the camera. Please sit straight, face the webcam directly, and ensure good lighting.',
                          {
                            similarity: match.similarity,
                            patchCosine: match.patchCosine,
                            geomDistance: match.geomDistance,
                          },
                          { captureSnapshot: true, captureClip: true, cooldownMs: 20000 }
                        );
                      }
                    } else {
                      streaksRef.current.faceMismatch = Math.max(0, streaksRef.current.faceMismatch - 1);
                    }
                  }
                }
              }

              if (lighting.status === 'too_dark') {
                streaksRef.current.faceGlare = 0;
                streaksRef.current.poorLighting += 1;
                frameHasWarning = true;
                if (streaksRef.current.poorLighting >= 3) {
                  streaksRef.current.poorLighting = 0;
                  setStatus((s) => ({
                    ...s,
                    visionWarning: 'LIGHTING WARNING: Room is too dark. Move to a brighter place for clear face proctoring.',
                  }));
                  await emitEvidenceEvent(
                    'poor_lighting',
                    'medium',
                    'Low light / dark environment detected around candidate face.',
                    { meanLuma: lighting.meanLuma, faceMeanLuma: lighting.faceMeanLuma },
                    { captureSnapshot: true, captureClip: false, cooldownMs: 15000 }
                  );
                }
              } else if (lighting.status === 'glare' || lighting.status === 'backlight') {
                streaksRef.current.poorLighting = 0;
                streaksRef.current.faceGlare += 1;
                frameHasWarning = true;
                if (streaksRef.current.faceGlare >= 3) {
                  streaksRef.current.faceGlare = 0;
                  setStatus((s) => ({
                    ...s,
                    visionWarning:
                      lighting.status === 'backlight'
                        ? 'GLARE WARNING: Strong backlight behind you! Shift away from bright lights or windows.'
                        : 'GLARE WARNING: Direct glare detected on your face! Shift your position or adjust lighting.',
                  }));
                  await emitEvidenceEvent(
                    'face_glare',
                    'medium',
                    lighting.message,
                    {
                      glareMode: lighting.status,
                      highlightRatio: lighting.highlightRatio,
                      bgMeanLuma: lighting.bgMeanLuma,
                      faceMeanLuma: lighting.faceMeanLuma,
                    },
                    { captureSnapshot: true, captureClip: false, cooldownMs: 15000 }
                  );
                }
              } else {
                streaksRef.current.poorLighting = 0;
                streaksRef.current.faceGlare = 0;
              }
            }
          }

          // C. ObjectDetector: Mobile Phones vs Hand-Covering-Face & Multi-Person Head Enforcement
          if (objectDetectorRef.current) {
            const objRes = objectDetectorRef.current.detect(canvas);
            const detections = objRes?.detections || [];
            const personCount = detections.filter(
              (d: any) =>
                String(d.categories?.[0]?.categoryName || '').toLowerCase() === 'person' &&
                Number(d.categories?.[0]?.score || 0) >= 0.42
            ).length;

            const classified = classifyObjectDetections(
              detections,
              ctx,
              448,
              336,
              detectedFaceBox
            );

            if (classified.kind === 'device') {
              streaksRef.current.faceCovered = 0;
              streaksRef.current.prohibitedObject += 1;
              frameHasWarning = true;
              if (classified.isHighConf || streaksRef.current.prohibitedObject >= 2) {
                streaksRef.current.prohibitedObject = 0;
                const label = classified.label;
                const confidence = Number(classified.score.toFixed(2));
                setStatus((s) => ({
                  ...s,
                  visionWarning:
                    label === 'mobile phone'
                      ? 'CRITICAL: Mobile phone detected in webcam view! Put your phone away immediately.'
                      : `CRITICAL: Prohibited device (${label}) detected in webcam view! Remove it immediately.`,
                }));
                await emitEvidenceEvent(
                  'object_detected',
                  'high',
                  label === 'mobile phone'
                    ? `Mobile phone detected (${Math.round(confidence * 100)}%).`
                    : `Prohibited device/object detected: ${label} (${Math.round(confidence * 100)}%).`,
                  { objectLabel: label, confidence },
                  { captureSnapshot: true, captureClip: true, cooldownMs: 5000 }
                );
              }
            } else if (classified.kind === 'face_covered') {
              streaksRef.current.prohibitedObject = 0;
              streaksRef.current.faceCovered += 1;
              frameHasWarning = true;
              if (streaksRef.current.faceCovered >= 2) {
                streaksRef.current.faceCovered = 0;
                setStatus((s) => ({
                  ...s,
                  visionWarning:
                    'WARNING: Your face appears hidden or covered by something! Keep your full face clearly visible.',
                }));
                await emitEvidenceEvent(
                  'face_covered',
                  'medium',
                  'Your face is getting hidden or covered (e.g., by a hand or object).',
                  { skinRatio: classified.skinRatio },
                  { captureSnapshot: true, captureClip: false, cooldownMs: 10000 }
                );
              }
            } else {
              streaksRef.current.prohibitedObject = 0;
              streaksRef.current.faceCovered = 0;
            }

            // Catch second person/head even if FaceLandmarker only detects 1 frontal face
            if (personCount >= 2 && detectedFaceCount < 2) {
              streaksRef.current.multiFace += 1;
              frameHasWarning = true;
              if (streaksRef.current.multiFace >= 2) {
                streaksRef.current.multiFace = 0;
                setStatus((s) => ({
                  ...s,
                  visionWarning: `CRITICAL: Multiple people/heads (${personCount}) detected! Individual candidate exam only — ask others to leave.`,
                }));
                await emitEvidenceEvent(
                  'multiple_faces',
                  'high',
                  `Multiple people/heads (${personCount}) detected in webcam view — individual candidate enforcement triggered.`,
                  { personCount },
                  { captureSnapshot: true, captureClip: true, cooldownMs: 8000 }
                );
              }
            }
          }

          if (!frameHasWarning) {
            setStatus((s) => (s.visionWarning ? { ...s, visionWarning: null } : s));
          }
        } catch {
          // Never interrupt exam on individual vision frame error
        } finally {
          inferenceBusy = false;
        }
      }, 800);
    };

    startProctoring();
    return () => {
      stopAllMediaRef.current = () => {};
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('beforeunload', handlePageHide);
      }
      cleanup();
    };
  }, [
    attemptId,
    audioEnabled,
    baselineFaceUrl,
    captureSnapshotNow,
    config?.noiseThreshold,
    contestId,
    createPreSlot,
    emitEvidenceEvent,
    isEnabled,
    mediaAttemptKey,
    recordClips,
    webcamEnabled,
  ]);

  return {
    status,
    previewVideoRef,
    clearAudioWarning,
    clearVisionWarning,
    retryMedia,
    stopMedia,
    captureSnapshotNow,
    triggerClipWindowForEvent,
    flushPendingClips,
  };
}
