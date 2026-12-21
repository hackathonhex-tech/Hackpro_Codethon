/**
 * Pre-exam 3-pose face verification math helper using MediaPipe FaceLandmarker keypoints.
 */

export type FacePoseStep = 'front' | 'left' | 'right';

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
