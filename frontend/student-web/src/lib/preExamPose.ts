/**
 * Pre-exam 3-pose face verification math helper using MediaPipe FaceLandmarker keypoints.
 */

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
    const padX = (maxX - minX) * 0.08;
    const padY = (maxY - minY) * 0.08;
    fx0 = Math.max(0, Math.floor((minX - padX) * w));
    fx1 = Math.min(w, Math.ceil((maxX + padX) * w));
    fy0 = Math.max(0, Math.floor((minY - padY) * h));
    fy1 = Math.min(h, Math.ceil((maxY + padY) * h));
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

  if (faceMeanLuma < 52 || meanLuma < 45) {
    return {
      status: 'too_dark',
      meanLuma: Math.round(meanLuma),
      faceMeanLuma: Math.round(faceMeanLuma),
      bgMeanLuma: Math.round(bgMeanLuma),
      highlightRatio: Number(highlightRatio.toFixed(3)),
      message: 'Environment is too dark. Move to a brighter place so your face is clearly visible.',
    };
  }

  if (highlightRatio >= 0.18) {
    return {
      status: 'glare',
      meanLuma: Math.round(meanLuma),
      faceMeanLuma: Math.round(faceMeanLuma),
      bgMeanLuma: Math.round(bgMeanLuma),
      highlightRatio: Number(highlightRatio.toFixed(3)),
      message: 'Glare detected on your face. Shift your position or reduce direct light.',
    };
  }

  if (bgMeanLuma >= 185 && bgMeanLuma - faceMeanLuma >= 85) {
    return {
      status: 'backlight',
      meanLuma: Math.round(meanLuma),
      faceMeanLuma: Math.round(faceMeanLuma),
      bgMeanLuma: Math.round(bgMeanLuma),
      highlightRatio: Number(highlightRatio.toFixed(3)),
      message: 'Harsh backlight/glare detected. Shift away from bright lights or windows behind you.',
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
