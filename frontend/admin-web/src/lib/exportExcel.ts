import * as XLSX from 'xlsx';

function sanitize(str: string): string {
  return (str || 'assessment').replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function exportSubmissionsExcel({
  contestTitle = 'Assessment Contest',
  batchCode = '—',
  submissions = [],
}: {
  contestTitle?: string;
  batchCode?: string;
  submissions: any[];
}) {
  const rows = submissions.map((s, index) => {
    let dateStr = '—';
    if (s.submittedAt || s.updatedAt) {
      try {
        const d = new Date(s.submittedAt || s.updatedAt);
        dateStr = isNaN(d.getTime()) ? '—' : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
      } catch {
        dateStr = '—';
      }
    }

    return {
      'S.No': index + 1,
      'Unique ID': s.rollNumber && s.rollNumber !== 'null' ? s.rollNumber : s.userRoll || '—',
      'Candidate Name': s.participantName || s.userName || s.name || 'Candidate',
      'Email Address': s.email || s.userEmail || '—',
      'Contest Title': s.contestTitle || contestTitle,
      'Batch Code': batchCode,
      'Submission Status': (s.status || 'submitted').toUpperCase(),
      'MCQ Score': typeof s.mcqScore === 'number' ? s.mcqScore : 0,
      'Coding Score': typeof s.codingScore === 'number' ? s.codingScore : 0,
      'Final Total Score': typeof (s.finalScore ?? s.totalScore) === 'number' ? (s.finalScore ?? s.totalScore) : 0,
      'Submission Timestamp': dateStr,
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);

  // Set nice column widths
  worksheet['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 24 },
    { wch: 28 },
    { wch: 28 },
    { wch: 14 },
    { wch: 18 },
    { wch: 12 },
    { wch: 14 },
    { wch: 16 },
    { wch: 22 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Submissions');

  XLSX.writeFile(workbook, `Submissions_${sanitize(contestTitle)}_${Date.now()}.xlsx`);
}

export const ATTENDANCE_EXPORT_COLUMNS = [
  { key: 'S.No', label: 'S.No', group: 'Basic' },
  { key: 'Unique ID', label: 'Unique ID', group: 'Basic' },
  { key: 'Candidate Name', label: 'Candidate Name', group: 'Basic' },
  { key: 'Email Address', label: 'Email Address', group: 'Basic' },
  { key: 'Department', label: 'Department', group: 'Organization' },
  { key: 'Team Allocation', label: 'Team Allocation', group: 'Organization' },
  { key: 'Contest Title', label: 'Contest Title', group: 'Assessment' },
  { key: 'Batch Code', label: 'Batch Code', group: 'Assessment' },
  { key: 'Attendance Status', label: 'Attendance Status', group: 'Status & Time' },
  { key: 'Login Check-in', label: 'Login Check-in', group: 'Status & Time' },
  { key: 'Final Turn-in', label: 'Final Turn-in', group: 'Status & Time' },
];

export function exportAttendanceExcel({
  contestTitle = 'Assessment Contest',
  batchCode = '—',
  records = [],
  format = 'xlsx',
  selectedColumns,
}: {
  contestTitle?: string;
  batchCode?: string;
  records: any[];
  format?: 'csv' | 'xlsx';
  selectedColumns?: string[];
}) {
  const formatT = (t?: string | null) => {
    if (!t) return '—';
    try {
      const d = new Date(t);
      return isNaN(d.getTime()) ? '—' : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
    } catch {
      return '—';
    }
  };

  const fullRows = records.map((r, index) => ({
    'S.No': index + 1,
    'Unique ID': (r.rollNumber && r.rollNumber !== 'null' ? r.rollNumber : '—').replace(/^EMP/i, ''),
    'Candidate Name': r.name || r.participantName || r.userName || 'Candidate',
    'Email Address': r.email || '—',
    'Department': r.department || '—',
    'Team Allocation': r.teamName || 'Individual',
    'Contest Title': contestTitle,
    'Batch Code': batchCode,
    'Attendance Status':
      r.status === 'completed'
        ? 'Submitted'
        : r.status === 'present'
          ? 'Present'
          : 'Absent',
    'Login Check-in': formatT(r.startedAt || r.testStartTimestamp || r.loginTimestamp),
    'Final Turn-in': formatT(r.submittedAt || r.submitTimestamp),
  }));

  const defaultKeys = ATTENDANCE_EXPORT_COLUMNS.map((c) => c.key);
  const activeKeys =
    Array.isArray(selectedColumns) && selectedColumns.length > 0
      ? defaultKeys.filter((k) => selectedColumns.includes(k))
      : defaultKeys;

  const rows = fullRows.map((full) => {
    const out: Record<string, any> = {};
    for (const k of activeKeys) {
      out[k] = (full as Record<string, any>)[k];
    }
    return out;
  });

  if (format === 'csv') {
    const escapeCell = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      activeKeys.map(escapeCell).join(','),
      ...rows.map((row) => activeKeys.map((k) => escapeCell(row[k])).join(',')),
    ].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Attendance_${sanitize(contestTitle)}_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return;
  }

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: activeKeys });
  worksheet['!cols'] = activeKeys.map((k) => ({
    wch: k === 'Email Address' || k === 'Contest Title' ? 28 : k === 'Candidate Name' ? 24 : k === 'S.No' ? 6 : 18,
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Attendance');

  XLSX.writeFile(workbook, `Attendance_${sanitize(contestTitle)}_${Date.now()}.xlsx`);
}

function formatSecondsDuration(seconds?: number): string {
  const s = Number(seconds || 0);
  if (!Number.isFinite(s) || s <= 0) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = Math.floor(s % 60);
  if (h > 0) return `${h}h ${m}m ${rem}s`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export const CANDIDATE_REPORT_EXPORT_COLUMNS: { key: string; label: string; group: string }[] = [
  { key: 'Rank', label: 'Rank', group: 'Basic' },
  { key: 'Candidate Name', label: 'Candidate Name', group: 'Basic' },
  { key: 'Roll / Unique ID', label: 'Roll / Unique ID', group: 'Basic' },
  { key: 'Email Address', label: 'Email Address', group: 'Basic' },
  { key: 'Batch Code', label: 'Batch Code', group: 'Basic' },
  { key: 'Attempt Status', label: 'Attempt Status', group: 'Basic' },
  { key: 'Time Taken', label: 'Time Taken', group: 'Basic' },
  { key: 'Submitted At', label: 'Submitted At', group: 'Basic' },
  { key: 'MCQ Score', label: 'MCQ Score', group: 'Scores' },
  { key: 'Fill-in Score', label: 'Fill-in Score', group: 'Scores' },
  { key: 'Coding Score', label: 'Coding Score', group: 'Scores' },
  { key: 'Total Score', label: 'Total Score', group: 'Scores' },
  { key: 'Max Score', label: 'Max Score', group: 'Scores' },
  { key: 'Overall %', label: 'Overall %', group: 'Scores' },
  { key: 'Performance Band', label: 'Performance Band', group: 'Scores' },
  { key: 'Plagiarism / Integrity Rating', label: 'Integrity Rating', group: 'Proctoring' },
  { key: 'Integrity %', label: 'Integrity %', group: 'Proctoring' },
  { key: 'Violation Risk (0-5)', label: 'Violation Risk (0-5)', group: 'Proctoring' },
  { key: 'Total Violations', label: 'Total Violations', group: 'Proctoring' },
  { key: 'Strike Violations', label: 'Strike Violations', group: 'Proctoring' },
  { key: 'Tab Switch', label: 'Tab Switch', group: 'Proctoring' },
  { key: 'Window Blur', label: 'Window Blur', group: 'Proctoring' },
  { key: 'Fullscreen Exit', label: 'Fullscreen Exit', group: 'Proctoring' },
  { key: 'Head Turn / Looking Away', label: 'Head Turn / Looking Away', group: 'Proctoring' },
  { key: 'No Face Detected', label: 'No Face Detected', group: 'Proctoring' },
  { key: 'Multiple Faces', label: 'Multiple Faces', group: 'Proctoring' },
  { key: 'Face Mismatch', label: 'Face Mismatch', group: 'Proctoring' },
  { key: 'Prohibited Device / Phone', label: 'Prohibited Device / Phone', group: 'Proctoring' },
  { key: 'Camera Blocked', label: 'Camera Blocked', group: 'Proctoring' },
  { key: 'Static Frame', label: 'Static Frame', group: 'Proctoring' },
  { key: 'Low Light / Dark', label: 'Low Light / Dark', group: 'Proctoring' },
  { key: 'Facial Glare', label: 'Facial Glare', group: 'Proctoring' },
  { key: 'Background Noise', label: 'Background Noise', group: 'Proctoring' },
  { key: 'Audio Mute', label: 'Audio Mute', group: 'Proctoring' },
  { key: 'Copy Attempt', label: 'Copy Attempt', group: 'Security' },
  { key: 'Paste Attempt', label: 'Paste Attempt', group: 'Security' },
  { key: 'Cut Attempt', label: 'Cut Attempt', group: 'Security' },
  { key: 'Right Click', label: 'Right Click', group: 'Security' },
  { key: 'Print Screen', label: 'Print Screen', group: 'Security' },
  { key: 'DevTools Opened', label: 'DevTools Opened', group: 'Security' },
  { key: 'Side Panel / AI', label: 'Side Panel / AI', group: 'Security' },
  { key: 'Browser Extension', label: 'Browser Extension', group: 'Security' },
  { key: 'Multiple Login', label: 'Multiple Login', group: 'Security' },
];

export function exportCandidateReports({
  contestTitle = 'Assessment Report',
  batchCode = '—',
  reports = [],
  format = 'xlsx',
  selectedColumns,
}: {
  contestTitle?: string;
  batchCode?: string;
  reports: any[];
  format?: 'xlsx' | 'csv';
  selectedColumns?: string[];
}) {
  const fullRows: Record<string, any>[] = reports.map((r, index) => {
    const v = r.violationCountsByType || {};
    return {
      'Rank': index + 1,
      'Candidate Name': r.name || 'Candidate',
      'Roll / Unique ID': r.rollNumber || '—',
      'Email Address': r.email || '—',
      'Batch Code': batchCode,
      'Attempt Status': String(r.status || 'in_progress').toUpperCase(),
      'Time Taken': formatSecondsDuration(r.completionTimeSeconds),
      'MCQ Score': Number(r.mcqScore ?? 0),
      'Fill-in Score': Number(r.fillBlankScore ?? 0),
      'Coding Score': Number(r.codingScore ?? 0),
      'Total Score': Number(r.totalScore ?? 0),
      'Max Score': Number(r.maxScore ?? 100),
      'Overall %': Number(r.overallPct ?? 0),
      'Performance Band': r.overallBand || '—',
      'Plagiarism / Integrity Rating': r.plagiarismStatus || r.violationRating || 'Clean',
      'Integrity %': r.integrityPercentage ?? 100,
      'Violation Risk (0-5)': r.violationScale ?? 0,
      'Total Violations': r.violationEventCount ?? 0,
      'Strike Violations': r.strikeCount ?? 0,
      'Tab Switch': v.tab_switch ?? 0,
      'Window Blur': v.window_blur ?? 0,
      'Fullscreen Exit': v.fullscreen_exit ?? 0,
      'Head Turn / Looking Away': v.looking_away ?? 0,
      'No Face Detected': v.no_face ?? 0,
      'Multiple Faces': v.multiple_faces ?? 0,
      'Face Mismatch': v.face_mismatch ?? 0,
      'Prohibited Device / Phone': v.object_detected ?? 0,
      'Camera Blocked': v.camera_blocked ?? 0,
      'Static Frame': v.static_image ?? 0,
      'Low Light / Dark': v.poor_lighting ?? 0,
      'Facial Glare': v.face_glare ?? 0,
      'Background Noise': v.audio_noise ?? 0,
      'Audio Mute': v.audio_mute ?? 0,
      'Copy Attempt': v.copy ?? 0,
      'Paste Attempt': v.paste ?? 0,
      'Cut Attempt': v.cut ?? 0,
      'Right Click': v.context_menu ?? 0,
      'Print Screen': v.print_screen ?? 0,
      'DevTools Opened': v.devtools_open ?? 0,
      'Side Panel / AI': v.side_panel ?? 0,
      'Browser Extension': v.extension_detected ?? 0,
      'Multiple Login': v.multiple_login ?? 0,
      'Submitted At': r.submittedAt
        ? new Date(r.submittedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
        : '—',
    };
  });

  const activeKeys =
    Array.isArray(selectedColumns) && selectedColumns.length > 0
      ? selectedColumns
      : CANDIDATE_REPORT_EXPORT_COLUMNS.map((c) => c.key);

  const rows = fullRows.map((row) => {
    const filteredRow: Record<string, any> = {};
    for (const key of activeKeys) {
      if (key in row) filteredRow[key] = row[key];
    }
    return filteredRow;
  });

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: activeKeys });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Candidate Reports');

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Candidate_Reports_${sanitize(contestTitle)}_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return;
  }

  XLSX.writeFile(workbook, `Candidate_Reports_${sanitize(contestTitle)}_${Date.now()}.xlsx`);
}
