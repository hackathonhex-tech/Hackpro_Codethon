/**
 * Pre-exam 3-pose & profile face verification math helper using MediaPipe FaceLandmarker keypoints.
 */

export const PRE_MEDIAPIPE_WASM_URL = '/mediapipe/wasm';
export const PRE_FACE_MODEL_URL = '/mediapipe/models/face_landmarker.task';
export const CDN_MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
export const CDN_FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export function isSebEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  if ((window as any).SafeExamBrowser) return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /\bSEB\b|SafeExamBrowser/i.test(ua);
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label = 'operation'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

const LOCAL_WASM_TIMEOUT_MS = 25000;
const LOCAL_CPU_MODEL_TIMEOUT_MS = 25000;
const CDN_TIMEOUT_MS = 15000;

async function retryOnceAfterDelay<T>(fn: () => Promise<T>, delayMs = 400): Promise<T> {
  try {
    return await fn();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return fn();
  }
}

export async function createPreExamFaceLandmarker(numFaces = 3) {
  const vision = await import('@mediapipe/tasks-vision');
  const inSeb = isSebEnvironment();

  // Load same-origin WASM first (instant & SEB URL-filter safe), with a silent retry for cold SEB caches
  let fileset: any;
  try {
    fileset = await retryOnceAfterDelay(
      () =>
        withTimeout(
          vision.FilesetResolver.forVisionTasks(PRE_MEDIAPIPE_WASM_URL),
          LOCAL_WASM_TIMEOUT_MS,
          'Local MediaPipe WASM'
        ),
      400
    );
  } catch {
    fileset = await withTimeout(
      vision.FilesetResolver.forVisionTasks(CDN_MEDIAPIPE_WASM_URL),
      CDN_TIMEOUT_MS,
      'CDN MediaPipe WASM'
    );
  }

  const createWith = async (modelAssetPath: string, delegate: 'CPU' | 'GPU', timeoutMs: number) =>
    withTimeout(
      vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath, delegate },
        runningMode: 'IMAGE',
        numFaces,
        minFaceDetectionConfidence: 0.4,
        minFacePresenceConfidence: 0.4,
      }),
      timeoutMs,
      `FaceLandmarker (${delegate})`
    );

  // Inside SEB kiosk desktop, WebGL GPU context often hangs silently — always use CPU directly
  if (inSeb) {
    try {
      return await retryOnceAfterDelay(
        () => createWith(PRE_FACE_MODEL_URL, 'CPU', LOCAL_CPU_MODEL_TIMEOUT_MS),
        400
      );
    } catch {
      return await createWith(CDN_FACE_MODEL_URL, 'CPU', CDN_TIMEOUT_MS);
    }
  }

  try {
    return await createWith(PRE_FACE_MODEL_URL, 'GPU', 4000);
  } catch {
    try {
      return await retryOnceAfterDelay(
        () => createWith(PRE_FACE_MODEL_URL, 'CPU', LOCAL_CPU_MODEL_TIMEOUT_MS),
        400
      );
    } catch {
      return await createWith(CDN_FACE_MODEL_URL, 'CPU', CDN_TIMEOUT_MS);
    }
  }
}

let sharedLandmarkerInstance: any = null;
let sharedLandmarkerPromise: Promise<any> | null = null;
let sharedLandmarkerNumFaces: number | null = null;

/**
 * Starts or reuses an in-flight/cached FaceLandmarker preload so cold SEB sessions
 * finish downloading & compiling WASM while the candidate reads instructions.
 */
export function preloadPreExamFaceLandmarker(
  numFaces = 3,
  loader: (faces: number) => Promise<any> = createPreExamFaceLandmarker
): Promise<any> {
  if (sharedLandmarkerInstance && sharedLandmarkerNumFaces === numFaces) {
    return Promise.resolve(sharedLandmarkerInstance);
  }
  if (sharedLandmarkerPromise && sharedLandmarkerNumFaces === numFaces) {
    return sharedLandmarkerPromise;
  }

  sharedLandmarkerNumFaces = numFaces;
  const pending = loader(numFaces)
    .then((detector) => {
      sharedLandmarkerInstance = detector;
      return detector;
    })
    .catch((err) => {
      if (sharedLandmarkerPromise === pending) {
        sharedLandmarkerPromise = null;
      }
      throw err;
    });

  sharedLandmarkerPromise = pending;
  return pending;
}

/**
 * Returns a ready FaceLandmarker using the shared preload cache, performing one
 * silent retry if the first load fails transiently (e.g. cold SEB startup).
 */
export async function getSharedPreExamFaceLandmarker(
  numFaces = 3,
  loader: (faces: number) => Promise<any> = createPreExamFaceLandmarker,
  retryDelayMs = 600
): Promise<any> {
  try {
    return await preloadPreExamFaceLandmarker(numFaces, loader);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    return preloadPreExamFaceLandmarker(numFaces, loader);
  }
}

export function resetSharedPreExamFaceLandmarkerCache(): void {
  sharedLandmarkerPromise = null;
  sharedLandmarkerNumFaces = null;
  if (sharedLandmarkerInstance) {
    try {
      sharedLandmarkerInstance.close?.();
    } catch {}
    sharedLandmarkerInstance = null;
  }
}

export type FacePoseStep = 'front' | 'left' | 'right';
export type LightingGlareStatus = 'ok' | 'too_dark' | 'glare' | 'backlight';

export interface FaceLightingAnalysis {
  status: LightingGlareStatus;
  meanLuma: number;
  faceMeanLuma: number;
  bgMeanLuma: number;
  highlightRatio: number;
  message: string;
}

/**
 * Evaluates frame brightness, facial specular glare, and harsh backlighting
 * using either FaceLandmarker bounding coordinates or a centered face ROI.
 */
export function analyzeFaceLightingAndGlare(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  landmarks?: Array<{ x: number; y: number; z?: number }>
): FaceLightingAnalysis {
  const { data } = ctx.getImageData(0, 0, w, h);

  let fx0 = Math.floor(w * 0.28);
  let fx1 = Math.ceil(w * 0.72);
  let fy0 = Math.floor(h * 0.18);
  let fy1 = Math.ceil(h * 0.78);

  if (landmarks && landmarks.length > 0) {
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const pt of landmarks) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    fx0 = Math.max(0, Math.floor(minX * w));
    fx1 = Math.min(w, Math.ceil(maxX * w));
    fy0 = Math.max(0, Math.floor(minY * h));
    fy1 = Math.min(h, Math.ceil(maxY * h));
  }

  let totalSum = 0;
  let totalCount = 0;
  let faceSum = 0;
  let faceCount = 0;
  let highlightCount = 0;
  let bgSum = 0;
  let bgCount = 0;

  // Sample every 2nd pixel on X and Y for fast real-time evaluation (~20k checks -> ~5k ops)
  for (let y = 0; y < h; y += 2) {
    const inY = y >= fy0 && y < fy1;
    for (let x = 0; x < w; x += 2) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      totalSum += luma;
      totalCount += 1;

      if (inY && x >= fx0 && x < fx1) {
        faceSum += luma;
        faceCount += 1;
        if (luma >= 238 || (r >= 242 && g >= 242 && b >= 242)) {
          highlightCount += 1;
        }
      } else {
        bgSum += luma;
        bgCount += 1;
      }
    }
  }

  const meanLuma = totalCount > 0 ? totalSum / totalCount : 0;
  const faceMeanLuma = faceCount > 0 ? faceSum / faceCount : meanLuma;
  const bgMeanLuma = bgCount > 0 ? bgSum / bgCount : meanLuma;
  const highlightRatio = faceCount > 0 ? highlightCount / faceCount : 0;

  if (faceMeanLuma < 44 || meanLuma < 38) {
    return {
      status: 'too_dark',
      meanLuma: Math.round(meanLuma),
      faceMeanLuma: Math.round(faceMeanLuma),
      bgMeanLuma: Math.round(bgMeanLuma),
      highlightRatio: Number(highlightRatio.toFixed(3)),
      message: 'Environment is too dark. Move to a brighter place so your face is clearly visible.',
    };
  }

  if (highlightRatio >= 0.3) {
    return {
      status: 'glare',
      meanLuma: Math.round(meanLuma),
      faceMeanLuma: Math.round(faceMeanLuma),
      bgMeanLuma: Math.round(bgMeanLuma),
      highlightRatio: Number(highlightRatio.toFixed(3)),
      message: 'Glare detected on your face. Shift your position or reduce direct light.',
    };
  }

  if (bgMeanLuma >= 218 && faceMeanLuma < 82 && bgMeanLuma - faceMeanLuma >= 125) {
    return {
      status: 'backlight',
      meanLuma: Math.round(meanLuma),
      faceMeanLuma: Math.round(faceMeanLuma),
      bgMeanLuma: Math.round(bgMeanLuma),
      highlightRatio: Number(highlightRatio.toFixed(3)),
      message: 'Harsh backlight detected. Shift away from bright lights or windows behind you.',
    };
  }

  return {
    status: 'ok',
    meanLuma: Math.round(meanLuma),
    faceMeanLuma: Math.round(faceMeanLuma),
    bgMeanLuma: Math.round(bgMeanLuma),
    highlightRatio: Number(highlightRatio.toFixed(3)),
    message: 'Lighting is clear.',
  };
}

export function detectPreExamHeadPose(
  landmarks: Array<{ x: number; y: number; z?: number }>
): { pose: FacePoseStep | 'up_down'; horizRatio: number } | null {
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

  if (horizRatio >= 0.09) return { pose: 'left', horizRatio };
  if (horizRatio <= -0.09) return { pose: 'right', horizRatio };
  if (vertRatio < -0.18 || vertRatio > 0.2) return { pose: 'up_down', horizRatio };
  return { pose: 'front', horizRatio };
}

export interface FullFaceValidationResult {
  valid: boolean;
  code?: 'no_face' | 'half_face' | 'too_far' | 'too_close' | 'blurry';
  reason?: string;
}

/**
 * Verifies the entire face (forehead, both eyes, nose, mouth, both cheeks, and chin)
 * is inside the frame with sufficient size and sharpness (blocks half-face, chin-only, and blurry images).
 */
export function validateFullFaceInFrame(
  landmarks: Array<{ x: number; y: number; z?: number }> | undefined,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): FullFaceValidationResult {
  if (!landmarks || landmarks.length < 460) {
    return {
      valid: false,
      code: 'no_face',
      reason: 'Face not recognized clearly. Ensure your full face is visible in the frame.',
    };
  }

  const forehead = landmarks[10];
  const chin = landmarks[152];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const nose = landmarks[1];
  const upperLip = landmarks[13];
  const lowerLip = landmarks[14];

  const required = [forehead, chin, leftCheek, rightCheek, leftEye, rightEye, nose, upperLip, lowerLip];
  if (required.some((pt) => !pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y))) {
    return {
      valid: false,
      code: 'no_face',
      reason: 'Full face features could not be detected. Position your entire face inside the oval.',
    };
  }

  if (forehead.y < 0.03) {
    return {
      valid: false,
      code: 'half_face',
      reason: 'Top of your face is cut off — move slightly back so your full face fits inside the frame.',
    };
  }
  if (chin.y > 0.96 || lowerLip.y > 0.94) {
    return {
      valid: false,
      code: 'half_face',
      reason: 'Chin/lower face is cut off — adjust your camera so your full face and chin are visible.',
    };
  }
  if (
    leftCheek.x < 0.04 ||
    rightCheek.x > 0.96 ||
    leftEye.x < 0.05 ||
    rightEye.x > 0.95
  ) {
    return {
      valid: false,
      code: 'half_face',
      reason: 'Half face detected — center your entire face inside the oval.',
    };
  }

  const faceHeight = Math.abs(chin.y - forehead.y);
  const faceWidth = Math.abs(rightCheek.x - leftCheek.x);
  if (faceHeight < 0.13 || faceWidth < 0.085) {
    return {
      valid: false,
      code: 'too_far',
      reason: 'Face is too small or unclear — move closer so your full face is clearly visible.',
    };
  }
  if (faceHeight > 0.88) {
    return {
      valid: false,
      code: 'too_close',
      reason: 'Too close to camera — move back slightly so your full face and chin fit inside the frame.',
    };
  }

  // Evaluate edge sharpness inside facial bounding box to reject blurry / occluded captures
  const fx0 = Math.max(0, Math.floor(Math.min(leftCheek.x, rightCheek.x) * w));
  const fx1 = Math.min(w - 3, Math.ceil(Math.max(leftCheek.x, rightCheek.x) * w));
  const fy0 = Math.max(0, Math.floor(forehead.y * h));
  const fy1 = Math.min(h - 3, Math.ceil(chin.y * h));

  if (fx1 > fx0 + 12 && fy1 > fy0 + 12) {
    const { data } = ctx.getImageData(0, 0, w, h);
    let gradSum = 0;
    let gradCount = 0;
    for (let y = fy0; y < fy1; y += 2) {
      for (let x = fx0; x < fx1; x += 2) {
        const idx = (y * w + x) * 4;
        const idxRight = (y * w + (x + 2)) * 4;
        const idxDown = ((y + 2) * w + x) * 4;
        const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        const lumaR = 0.299 * data[idxRight] + 0.587 * data[idxRight + 1] + 0.114 * data[idxRight + 2];
        const lumaD = 0.299 * data[idxDown] + 0.587 * data[idxDown + 1] + 0.114 * data[idxDown + 2];
        gradSum += Math.abs(luma - lumaR) + Math.abs(luma - lumaD);
        gradCount += 1;
      }
    }
    const meanGradient = gradCount > 0 ? gradSum / gradCount : 0;
    if (meanGradient < 4.5) {
      return {
        valid: false,
        code: 'blurry',
        reason: 'Face image is not clear or is blurred — clean camera lens and hold steady.',
      };
    }
  }

  return { valid: true };
}
