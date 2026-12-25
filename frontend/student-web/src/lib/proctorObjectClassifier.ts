/**
 * Separates genuine mobile phone / prohibited device detections from bare-hand
 * face occlusions using confidence thresholds, face-region overlap, and YCbCr skin ratio.
 */

export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const PHONE_LABELS = new Set(['cell phone', 'mobile phone', 'smartphone']);
const OTHER_DEVICE_LABELS = new Set(['laptop', 'tablet', 'ipad', 'book']);
const SCREEN_LABELS = new Set(['tv', 'monitor']);

export function getFacePixelBox(
  landmarks: Array<{ x: number; y: number }> | undefined,
  w: number,
  h: number
): PixelBox | null {
  if (!landmarks || landmarks.length === 0) return null;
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
  const padX = (maxX - minX) * 0.16;
  const padY = (maxY - minY) * 0.16;
  return {
    x0: Math.max(0, Math.floor((minX - padX) * w)),
    y0: Math.max(0, Math.floor((minY - padY) * h)),
    x1: Math.min(w, Math.ceil((maxX + padX) * w)),
    y1: Math.min(h, Math.ceil((maxY + padY) * h)),
  };
}

export function boxesOverlap(a: PixelBox | null, b: PixelBox | null): boolean {
  if (!a || !b) return false;
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

/** Measures fraction of skin-toned pixels inside a detection box (YCbCr inclusive range). */
export function computeBoxSkinRatio(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  box: PixelBox
): number {
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const bw = Math.min(w - x0, Math.max(1, Math.ceil(box.x1 - x0)));
  const bh = Math.min(h - y0, Math.max(1, Math.ceil(box.y1 - y0)));
  if (bw <= 2 || bh <= 2) return 0;

  const { data } = ctx.getImageData(x0, y0, bw, bh);
  let skinCount = 0;
  let totalCount = 0;

  for (let y = 0; y < bh; y += 2) {
    for (let x = 0; x < bw; x += 2) {
      const idx = (y * bw + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin =
        r > 45 &&
        g > 30 &&
        b > 15 &&
        r >= g &&
        r > b &&
        maxC - minC >= 12 &&
        cr >= 133 &&
        cr <= 178 &&
        cb >= 77 &&
        cb <= 129;
      if (isSkin) skinCount += 1;
      totalCount += 1;
    }
  }

  return totalCount > 0 ? skinCount / totalCount : 0;
}

export type ClassifiedObjectResult =
  | {
      kind: 'device';
      label: string;
      score: number;
      isHighConf: boolean;
    }
  | {
      kind: 'face_covered';
      score: number;
      skinRatio: number;
    }
  | {
      kind: 'none';
    };

export function classifyObjectDetections(
  detections: any[],
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  faceBox: PixelBox | null
): ClassifiedObjectResult {
  let sawFaceOcclusion: { score: number; skinRatio: number } | null = null;
  let bestDevice: { label: string; score: number; isHighConf: boolean } | null = null;

  for (const d of detections) {
    const rawLabel = String(d?.categories?.[0]?.categoryName || '').toLowerCase();
    const score = Number(d?.categories?.[0]?.score || 0);
    if (!rawLabel || score < 0.25) continue;

    const isPhone = PHONE_LABELS.has(rawLabel);
    const isRemote = rawLabel === 'remote';
    const isOther = OTHER_DEVICE_LABELS.has(rawLabel);
    const isScreen = SCREEN_LABELS.has(rawLabel);
    if (!isPhone && !isRemote && !isOther && !isScreen) continue;

    const bb = d?.boundingBox;
    const detBox: PixelBox | null =
      bb && Number.isFinite(bb.originX) && Number.isFinite(bb.width)
        ? {
            x0: bb.originX,
            y0: bb.originY,
            x1: bb.originX + bb.width,
            y1: bb.originY + bb.height,
          }
        : null;

    const overlapsFace = boxesOverlap(detBox, faceBox);
    const skinRatio = detBox ? computeBoxSkinRatio(ctx, w, h, detBox) : 0;

    // Bare hands covering the mouth/nose/face frequently trigger low/medium 'remote' or 'cell phone' boxes
    const looksLikeHandCoveringFace =
      overlapsFace &&
      (skinRatio >= 0.35 ||
        (isRemote && score < 0.58) ||
        (isPhone && score < 0.46 && skinRatio >= 0.26));

    if (looksLikeHandCoveringFace) {
      if (!sawFaceOcclusion || score > sawFaceOcclusion.score) {
        sawFaceOcclusion = { score, skinRatio: Number(skinRatio.toFixed(2)) };
      }
      continue;
    }

    // Strict thresholds so genuine mobile phones & devices are still reliably caught
    if (isPhone && score >= 0.36) {
      if (!bestDevice || score > bestDevice.score) {
        bestDevice = {
          label: 'mobile phone',
          score,
          isHighConf: score >= 0.48,
        };
      }
    } else if (isRemote && score >= 0.58 && skinRatio < 0.25) {
      if (!bestDevice || score > bestDevice.score) {
        bestDevice = {
          label: 'mobile phone',
          score,
          isHighConf: score >= 0.65,
        };
      }
    } else if (isOther && score >= 0.42) {
      if (!bestDevice || score > bestDevice.score) {
        bestDevice = {
          label: rawLabel,
          score,
          isHighConf: score >= 0.55,
        };
      }
    } else if (isScreen && score >= 0.48) {
      if (!bestDevice || score > bestDevice.score) {
        bestDevice = {
          label: rawLabel,
          score,
          isHighConf: score >= 0.58,
        };
      }
    }
  }

  if (bestDevice) {
    return { kind: 'device', ...bestDevice };
  }
  if (sawFaceOcclusion) {
    return { kind: 'face_covered', ...sawFaceOcclusion };
  }
  return { kind: 'none' };
}
