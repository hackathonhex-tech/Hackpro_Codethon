/**
 * Pure proctoring risk analytics, severity classification, clean-frame sampling,
 * and candidate identity resolution helpers.
 */

export const SEVERITY_BY_TYPE = {
  multiple_faces: 'high',
  face_mismatch: 'high',
  object_detected: 'high',
  multiple_login: 'high',
  camera_blocked: 'high',
  static_image: 'high',
  extension_detected: 'high',
  looking_away: 'medium',
  no_face: 'medium',
  face_covered: 'medium',
  poor_lighting: 'medium',
  face_glare: 'medium',
  audio_noise: 'medium',
  audio_mute: 'medium',
  tab_switch: 'medium',
  fullscreen_exit: 'medium',
  devtools_open: 'medium',
  side_panel: 'medium',
  window_blur: 'medium',
  copy: 'low',
  paste: 'low',
  cut: 'low',
  context_menu: 'low',
  text_selection: 'low',
  print_screen: 'medium',
  periodic_check: 'clean',
};

export const EXT_BY_MIME = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'video/webm': 'webm',
};

// Clean checks and non-strike audio/lighting/selection nudges are recorded without triggering strike-limit auto-submit
export const NON_STRIKE_TYPES = new Set([
  'periodic_check',
  'audio_noise',
  'audio_mute',
  'text_selection',
  'poor_lighting',
  'face_glare',
]);

export function isCleanEvent(ev) {
  return Boolean(ev && (ev.type === 'periodic_check' || ev.severity === 'clean'));
}

export function sampleRandomItems(arr, limit = 30) {
  if (!Array.isArray(arr) || arr.length <= limit) return arr || [];
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, limit);
}

export const REPORT_PARAMETER_DEFS = [
  {
    key: 'window_switch',
    label: 'Window Switch',
    types: ['tab_switch', 'window_blur', 'fullscreen_exit', 'devtools_open', 'side_panel', 'extension_detected'],
  },
  { key: 'multiple_face', label: 'Multiple Face Detection', types: ['multiple_faces'] },
  { key: 'multiple_login', label: 'Multiple Login', types: ['multiple_login'] },
  { key: 'device', label: 'Device / Phone', types: ['object_detected'] },
  { key: 'audio_activity', label: 'Audio / Noise', types: ['audio_noise', 'audio_mute'] },
  { key: 'camera_integrity', label: 'Camera Tamper', types: ['camera_blocked', 'static_image', 'poor_lighting', 'face_glare'] },
  { key: 'face_gaze', label: 'Face Recognition', types: ['no_face', 'looking_away', 'face_covered', 'face_mismatch'] },
];

export const EVENT_FRIENDLY_LABELS = {
  tab_switch: 'Window / Tab Switch',
  window_blur: 'Window Focus Lost',
  side_panel: 'Side Panel / AI Sidebar Detected',
  fullscreen_exit: 'Fullscreen Exited',
  copy: 'Copy Attempted',
  paste: 'Paste Attempted',
  cut: 'Cut Attempted',
  context_menu: 'Right Click',
  devtools_open: 'DevTools Opened',
  print_screen: 'Print Screen',
  text_selection: 'Text Selection',
  no_face: 'Face Hidden / Not Visible',
  face_covered: 'Face Hidden / Covered',
  looking_away: 'Looking Away',
  multiple_faces: 'Multiple Faces',
  face_mismatch: 'Face Mismatch (Different Person)',
  poor_lighting: 'Low Light / Dark Environment',
  face_glare: 'Facial Glare / Backlight',
  object_detected: 'Mobile Phone / Prohibited Device',
  camera_blocked: 'Camera Blocked',
  static_image: 'Static Frame Suspected',
  audio_noise: 'Background Noise / Speech',
  audio_mute: 'Audio Mute / Disconnected',
  multiple_login: 'Multiple Login',
  extension_detected: 'Browser Extension / Script Injection',
  periodic_check: 'Verified Clean Frame',
};

export function getPerformanceBand(pct) {
  if (pct >= 85) return 'Outstanding';
  if (pct >= 70) return 'Good';
  if (pct >= 55) return 'Average';
  if (pct >= 40) return 'Marginal';
  return 'Low';
}

export function summarizeProctoringEvents(signedEvents = []) {
  const violationEvents = signedEvents.filter((ev) => !isCleanEvent(ev));
  const cleanCount = signedEvents.length - violationEvents.length;
  const countsByType = {};
  for (const key of Object.keys(SEVERITY_BY_TYPE)) {
    if (key !== 'periodic_check') countsByType[key] = 0;
  }
  const counts = { high: 0, medium: 0, low: 0, clean: cleanCount, total: violationEvents.length };
  for (const ev of violationEvents) {
    if (ev.severity === 'high') counts.high += 1;
    else if (ev.severity === 'low') counts.low += 1;
    else counts.medium += 1;
    if (ev.type) {
      countsByType[ev.type] = (countsByType[ev.type] || 0) + 1;
    }
  }

  const parameters = REPORT_PARAMETER_DEFS.map((def) => {
    const matched = violationEvents.filter((e) => def.types.includes(e.type));
    let score = 0;
    let highCount = 0;
    let mediumCount = 0;
    let lowCount = 0;
    for (const m of matched) {
      if (m.severity === 'high') {
        score += 1.25;
        highCount += 1;
      } else if (m.severity === 'low') {
        score += 0.15;
        lowCount += 1;
      } else {
        score += 0.45;
        mediumCount += 1;
      }
    }
    return {
      key: def.key,
      label: def.label,
      score: Number(Math.min(5, score).toFixed(2)),
      count: matched.length,
      highCount,
      mediumCount,
      lowCount,
    };
  });

  const rawScale = counts.high * 1.0 + counts.medium * 0.35 + counts.low * 0.1;
  const violationScale = Number(Math.min(5, rawScale).toFixed(2));
  const integrityPercentage = Math.max(0, Math.min(100, Math.round(((5 - violationScale) / 5) * 100)));
  const violationRating = violationScale > 3 ? 'High' : violationScale > 1 ? 'Medium' : 'Low';
  const violationRatingRange =
    violationRating === 'Low' ? 'Low (0 - 1)' : violationRating === 'Medium' ? 'Medium (1 - 3)' : 'High (3 - 5)';
  const violationRatingDescription =
    violationRating === 'Low'
      ? 'A low violation rating indicates the candidate attempted the assessment fairly with minimal or no malpractice indicators across window switching, multiple faces, devices, or audio/gaze telemetry.'
      : violationRating === 'Medium'
        ? 'A medium violation rating indicates moderate integrity anomalies (such as repeated gaze shifts, window switches, or sustained audio noise). Manual review of captured frames is recommended.'
        : 'A high violation rating indicates critical integrity risks (such as prohibited devices, multiple faces, camera tampering, or multiple concurrent logins) requiring strict review.';

  const alerts = [];
  const noFaceOrAway = violationEvents.filter(
    (e) => e.type === 'no_face' || e.type === 'looking_away' || e.type === 'face_covered'
  );
  const audioNoise = violationEvents.filter((e) => e.type === 'audio_noise');
  const audioMute = violationEvents.filter((e) => e.type === 'audio_mute');
  const multiFace = violationEvents.filter((e) => e.type === 'multiple_faces');
  const devices = violationEvents.filter((e) => e.type === 'object_detected');
  const multiLogin = violationEvents.filter((e) => e.type === 'multiple_login');

  if (noFaceOrAway.length > 0) {
    alerts.push(`Candidate's face was not in direct line of sight of the webcam during ${noFaceOrAway.length} captured check(s).`);
  }
  if (audioNoise.length > 0) {
    alerts.push(`Background noise or talking was detected around the candidate during the test (${audioNoise.length} warning(s)).`);
  }
  if (audioMute.length > 0) {
    alerts.push(`Candidate microphone was muted or disconnected during the assessment (${audioMute.length} event(s)).`);
  }
  if (multiFace.length > 0) {
    alerts.push(`Multiple faces were detected in the webcam frame (${multiFace.length} instance(s)).`);
  }
  if (devices.length > 0) {
    alerts.push(`Prohibited device or unauthorized object detected in view (${devices.length} instance(s)).`);
  }
  if (multiLogin.length > 0) {
    alerts.push(`Multiple active browser sessions / logins detected for this candidate (${multiLogin.length} event(s)).`);
  }

  return {
    severityCounts: counts,
    violationScale,
    integrityPercentage,
    violationRating,
    violationRatingRange,
    violationRatingDescription,
    violationWindowCount: violationEvents.length,
    flaggedMinutes: Number((violationEvents.length * 0.5).toFixed(1)),
    cleanSnapshotCount: cleanCount,
    violationEventCount: violationEvents.length,
    violationCountsByType: countsByType,
    strikeCount: violationEvents.filter((ev) => !NON_STRIKE_TYPES.has(ev.type)).length,
    parameters,
    alerts,
  };
}

export function resolveCandidateIdentity(att, usersMap, participantsMap) {
  const u = usersMap.get(String(att.userId));
  const p = participantsMap.get(String(att.userId)) || (u?.email ? participantsMap.get(u.email.toLowerCase()) : null);
  const name = u?.name || p?.name || p?.fullName || att.userName || 'Candidate';
  const email = u?.email || p?.email || '';
  const rawRoll = u?.rollNumber || p?.rollNumber || att.userRoll || att.rollNumber || '';
  const rollNumber = rawRoll ? String(rawRoll).trim().replace(/^EMP/i, '') : '—';
  return { name, email, rollNumber };
}
