/**
 * Pose-, distance-, mirror-, and brightness-invariant Candidate Face Identity Signature
 * using MediaPipe FaceLandmarker 3D keypoints + affine-aligned facial texture descriptor.
 *
 * Designed to verify during live exam proctoring that the candidate writing the exam
 * matches the baseline photo captured before starting the assessment.
 */

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface FaceIdentitySignature {
  version: 1;
  /** 18 normalized craniofacial bone/cartilage structural proportions */
  geom: number[];
  /** 12x12 (144-dim) Z-normalized aligned internal face luma patch */
  patch: number[];
  /** 6x6x2 (72-dim) normalized aligned internal face chrominance descriptor (Cr, Cb) */
  chroma: number[];
  createdAt: string;
}

export interface FaceMatchEvaluation {
  matched: boolean;
  /** Overall similarity score in [0, 1] */
  similarity: number;
  /** Aligned face luma cosine similarity in [-1, 1] */
  patchCosine: number;
  /** Mean L1 structural proportion distance */
  geomDistance: number;
  /** Mean chrominance L1 difference */
  chromaDistance: number;
  reason: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist2d(a: LandmarkPoint, b: LandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: LandmarkPoint, b: LandmarkPoint): LandmarkPoint {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: ((a.z ?? 0) + (b.z ?? 0)) * 0.5,
  };
}

function lerpPoint(a: LandmarkPoint, b: LandmarkPoint, t: number): LandmarkPoint {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: (a.z ?? 0) + ((b.z ?? 0) - (a.z ?? 0)) * t,
  };
}

function roundVec(values: number[], precision = 4): number[] {
  const factor = Math.pow(10, precision);
  return values.map((v) => (Number.isFinite(v) ? Math.round(v * factor) / factor : 0));
}

/**
 * Checks whether landmarks represent a forward-facing pose suitable for identity comparison
 * so natural head turns trigger `looking_away` rather than false `face_mismatch`.
 */
export function isForwardFacingForIdentity(landmarks: LandmarkPoint[] | undefined): boolean {
  if (!landmarks || landmarks.length < 460) return false;
  const nose = landmarks[1];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  const forehead = landmarks[10];
  const chin = landmarks[152];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  if (!nose || !leftCheek || !rightCheek || !forehead || !chin) return false;

  const faceWidth = Math.max(0.05, Math.abs(rightCheek.x - leftCheek.x));
  const midX = (leftCheek.x + rightCheek.x) * 0.5;
  const horizRatio = (nose.x - midX) / faceWidth;

  const faceHeight = Math.max(0.05, Math.abs(chin.y - forehead.y));
  const eyeCenterY =
    leftEye && rightEye ? (leftEye.y + rightEye.y) * 0.5 : (forehead.y + chin.y) * 0.42;
  const expectedNoseY = eyeCenterY + faceHeight * 0.22;
  const vertRatio = (nose.y - expectedNoseY) / faceHeight;

  return Math.abs(horizRatio) <= 0.14 && Math.abs(vertRatio) <= 0.15;
}

/**
 * Computes rigid craniofacial geometric ratios normalized by inter-ocular distance (IOD)
 * using structural landmarks (avoiding blinking eyelids and vertical lip opening).
 */
export function extractGeometricDescriptor(landmarks: LandmarkPoint[]): number[] | null {
  if (!landmarks || landmarks.length < 460) return null;

  const leOuter = landmarks[33];
  const leInner = landmarks[133];
  const reInner = landmarks[362];
  const reOuter = landmarks[263];
  const glabella = landmarks[168];
  const noseTip = landmarks[1];
  const subnasale = landmarks[2];
  const alarL = landmarks[129];
  const alarR = landmarks[358];
  const browL = landmarks[105];
  const browR = landmarks[334];
  const cheekL = landmarks[234];
  const cheekR = landmarks[454];
  const templeL = landmarks[127];
  const templeR = landmarks[356];
  const jawL = landmarks[172];
  const jawR = landmarks[397];
  const gonialL = landmarks[58];
  const gonialR = landmarks[288];
  const mouthL = landmarks[61];
  const mouthR = landmarks[291];
  const chin = landmarks[152];

  const required = [
    leOuter,
    leInner,
    reInner,
    reOuter,
    glabella,
    noseTip,
    subnasale,
    alarL,
    alarR,
    browL,
    browR,
    cheekL,
    cheekR,
    templeL,
    templeR,
    jawL,
    jawR,
    gonialL,
    gonialR,
    mouthL,
    mouthR,
    chin,
  ];
  if (required.some((pt) => !pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y))) {
    return null;
  }

  const leCenter = midpoint(leOuter, leInner);
  const reCenter = midpoint(reInner, reOuter);
  const iod = dist2d(leCenter, reCenter);
  if (!Number.isFinite(iod) || iod < 0.035) return null;

  const eyeMid = midpoint(leCenter, reCenter);
  const eyeDx = (reCenter.x - leCenter.x) / iod;
  const eyeDy = (reCenter.y - leCenter.y) / iod;
  // Perpendicular downward basis aligned to head roll
  const downUx = -eyeDy;
  const downUy = eyeDx;

  const projDown = (pt: LandmarkPoint) =>
    Math.abs(((pt.x - eyeMid.x) / iod) * downUx + ((pt.y - eyeMid.y) / iod) * downUy);

  const noseHeight = dist2d(glabella, noseTip) / iod;
  const midFaceLen = dist2d(glabella, subnasale) / iod;
  const lowerFaceLen = dist2d(subnasale, chin) / iod;
  const totalFaceLen = dist2d(glabella, chin) / iod;
  const zygomaW = dist2d(cheekL, cheekR) / iod;
  const alarW = dist2d(alarL, alarR) / iod;

  return roundVec([
    dist2d(leInner, reInner) / iod,
    dist2d(leOuter, leInner) / iod,
    dist2d(reInner, reOuter) / iod,
    zygomaW,
    dist2d(templeL, templeR) / iod,
    dist2d(jawL, jawR) / iod,
    dist2d(gonialL, gonialR) / iod,
    alarW,
    noseHeight,
    midFaceLen,
    lowerFaceLen,
    totalFaceLen,
    projDown(browL),
    projDown(browR),
    alarW / Math.max(0.15, noseHeight),
    totalFaceLen / Math.max(0.3, zygomaW),
    dist2d(mouthL, mouthR) / iod,
    midFaceLen / Math.max(0.2, lowerFaceLen),
  ]);
}

function sampleRgbaBilinear(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  fx: number,
  fy: number
): [number, number, number] {
  const x = clamp(fx, 0, w - 1);
  const y = clamp(fy, 0, h - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const r = data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11;
  const g = data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11;
  const b = data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11;
  return [r, g, b];
}

function sampleCanonicalGrid(
  imgData: ImageData,
  w: number,
  h: number,
  landmarks: LandmarkPoint[],
  gridSize: number
): { lumas: number[]; crVals: number[]; cbVals: number[] } | null {
  const leCenter = midpoint(landmarks[33], landmarks[133]);
  const reCenter = midpoint(landmarks[362], landmarks[263]);
  const origin = midpoint(leCenter, reCenter);
  const chinAnchor = lerpPoint(landmarks[2], landmarks[152], 0.92);

  // Basis aligned anatomically so mirrored vs un-mirrored images sample identically
  const halfEyeVecX = (reCenter.x - origin.x) * w;
  const halfEyeVecY = (reCenter.y - origin.y) * h;
  const downVecX = (chinAnchor.x - origin.x) * w;
  const downVecY = (chinAnchor.y - origin.y) * h;

  if (Math.hypot(halfEyeVecX, halfEyeVecY) < 6 || Math.hypot(downVecX, downVecY) < 10) {
    return null;
  }

  const { data } = imgData;
  const lumas: number[] = [];
  const crVals: number[] = [];
  const cbVals: number[] = [];

  for (let row = 0; row < gridSize; row++) {
    // v in [-0.32, +0.92] spans brow ridge down through nose/cheeks/lip-mustache to chin
    const v = -0.32 + (row / Math.max(1, gridSize - 1)) * 1.24;
    for (let col = 0; col < gridSize; col++) {
      // u in [-1.22, +1.22] covers both eye sockets & cheekbones without background pixels
      const u = -1.22 + (col / Math.max(1, gridSize - 1)) * 2.44;
      const px = origin.x * w + u * halfEyeVecX + v * downVecX;
      const py = origin.y * h + u * halfEyeVecY + v * downVecY;
      const [r, g, b] = sampleRgbaBilinear(data, w, h, px, py);
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      lumas.push(luma);
      crVals.push((r - luma) / 128);
      cbVals.push((b - luma) / 128);
    }
  }

  return { lumas, crVals, cbVals };
}

function zNormalize(arr: number[], floorStd = 8): number[] {
  if (arr.length === 0) return [];
  let sum = 0;
  for (const v of arr) sum += v;
  const mean = sum / arr.length;
  let varSum = 0;
  for (const v of arr) {
    const d = v - mean;
    varSum += d * d;
  }
  const std = Math.max(floorStd, Math.sqrt(varSum / arr.length));
  return roundVec(arr.map((v) => clamp((v - mean) / std, -4, 4)));
}

/**
 * Extracts a compact, lighting- & pose-invariant FaceIdentitySignature from a verified frame.
 */
export function extractFaceIdentitySignature(
  landmarks: LandmarkPoint[],
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): FaceIdentitySignature | null {
  const geom = extractGeometricDescriptor(landmarks);
  if (!geom || w <= 0 || h <= 0) return null;

  const imgData = ctx.getImageData(0, 0, w, h);
  const fine = sampleCanonicalGrid(imgData, w, h, landmarks, 12);
  const coarse = sampleCanonicalGrid(imgData, w, h, landmarks, 6);
  if (!fine || !coarse) return null;

  const patch = zNormalize(fine.lumas, 8);
  const chroma = [
    ...roundVec(coarse.crVals.map((v) => clamp(v, -1, 1)), 3),
    ...roundVec(coarse.cbVals.map((v) => clamp(v, -1, 1)), 3),
  ];

  return {
    version: 1,
    geom,
    patch,
    chroma,
    createdAt: new Date().toISOString(),
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-6 ? clamp(dot / denom, -1, 1) : 0;
}

function meanAbsDiff(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 1;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

/**
 * Compares the baseline pre-exam face signature with the current live webcam frame's face signature.
 */
export function computeFaceIdentityMatch(
  baseline: FaceIdentitySignature,
  live: FaceIdentitySignature
): FaceMatchEvaluation {
  const patchCosine = cosineSimilarity(baseline.patch || [], live.patch || []);
  const geomDistance = meanAbsDiff(baseline.geom || [], live.geom || []);
  const chromaDistance = meanAbsDiff(baseline.chroma || [], live.chroma || []);

  const patchSim = clamp((patchCosine + 0.15) / 1.15, 0, 1);
  const geomSim = clamp(1 - geomDistance / 0.18, 0, 1);
  const chromaSim = clamp(1 - chromaDistance / 0.18, 0, 1);

  const similarity = Number((0.56 * patchSim + 0.28 * geomSim + 0.16 * chromaSim).toFixed(3));

  const appearanceMismatch = patchCosine < 0.44;
  const geometryMismatch = geomDistance > 0.105 && patchCosine < 0.68;
  const combinedMismatch = similarity < 0.56;
  const matched = !(appearanceMismatch || geometryMismatch || combinedMismatch);

  return {
    matched,
    similarity,
    patchCosine: Number(patchCosine.toFixed(3)),
    geomDistance: Number(geomDistance.toFixed(4)),
    chromaDistance: Number(chromaDistance.toFixed(4)),
    reason: matched
      ? 'Candidate face matches verified baseline photo.'
      : 'Person on camera does not match the initial verified candidate photo.',
  };
}

export function sanitizeSignaturePayload(raw: any): FaceIdentitySignature | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.geom) || !Array.isArray(raw.patch) || !Array.isArray(raw.chroma)) {
    return null;
  }
  if (raw.geom.length < 10 || raw.patch.length < 64 || raw.chroma.length < 24) {
    return null;
  }
  return {
    version: 1,
    geom: raw.geom.slice(0, 24).map((n: any) => Number(n) || 0),
    patch: raw.patch.slice(0, 256).map((n: any) => Number(n) || 0),
    chroma: raw.chroma.slice(0, 128).map((n: any) => Number(n) || 0),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

const STORAGE_TTL_MS = 12 * 3600 * 1000;

export function saveStoredFaceSignature(contestId: string, sig: FaceIdentitySignature): void {
  if (typeof window === 'undefined' || !contestId || !sig) return;
  try {
    const raw = JSON.stringify({ sig, updatedAt: Date.now() });
    window.sessionStorage?.setItem(`hackpro_face_sig_${contestId}`, raw);
    window.localStorage?.setItem(`hackpro_face_sig_${contestId}`, raw);
  } catch {
    // Non-blocking storage quota errors
  }
}

export function loadStoredFaceSignature(contestId: string): FaceIdentitySignature | null {
  if (typeof window === 'undefined' || !contestId) return null;
  try {
    const raw =
      window.sessionStorage?.getItem(`hackpro_face_sig_${contestId}`) ||
      window.localStorage?.getItem(`hackpro_face_sig_${contestId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.updatedAt && Date.now() - parsed.updatedAt > STORAGE_TTL_MS) {
      return null;
    }
    return sanitizeSignaturePayload(parsed?.sig || parsed);
  } catch {
    return null;
  }
}

/**
 * Fallback helper: loads a persisted baseline image URL into an offscreen canvas
 * and extracts a FaceIdentitySignature once FaceLandmarker is ready.
 */
export async function extractSignatureFromImageUrl(
  imageUrl: string,
  faceLandmarker: any
): Promise<FaceIdentitySignature | null> {
  if (!imageUrl || !faceLandmarker || typeof document === 'undefined') return null;

  const loadBitmapOrImg = async (): Promise<CanvasImageSource | null> => {
    try {
      const resp = await fetch(imageUrl, { mode: 'cors' });
      if (resp.ok) {
        const blob = await resp.blob();
        if (typeof createImageBitmap === 'function') {
          return await createImageBitmap(blob);
        }
      }
    } catch {
      // Fallback to <img> element (handles same-origin URLs without CORS preflight)
    }

    return new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      if (!imageUrl.startsWith('data:') && !imageUrl.startsWith('/')) {
        img.crossOrigin = 'anonymous';
      }
      const timer = setTimeout(() => resolve(null), 6000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = imageUrl;
    });
  };

  try {
    const src = await loadBitmapOrImg();
    if (!src) return null;

    const rawW = (src as any).width || (src as any).naturalWidth || 448;
    const rawH = (src as any).height || (src as any).naturalHeight || 336;
    if (!rawW || !rawH) return null;

    const maxW = 480;
    const scale = Math.min(1, maxW / rawW);
    const w = Math.max(64, Math.round(rawW * scale));
    const h = Math.max(64, Math.round(rawH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);

    if (typeof (src as any).close === 'function') {
      try {
        (src as any).close();
      } catch {}
    }

    const res = faceLandmarker.detect(canvas);
    const landmarks = res?.faceLandmarks?.[0];
    if (!landmarks) return null;

    return extractFaceIdentitySignature(landmarks, ctx, w, h);
  } catch {
    return null;
  }
}
