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
      'Superset ID': s.rollNumber && s.rollNumber !== 'null' ? s.rollNumber : s.userRoll || '—',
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

export function exportAttendanceExcel({
  contestTitle = 'Assessment Contest',
  batchCode = '—',
  records = [],
}: {
  contestTitle?: string;
  batchCode?: string;
  records: any[];
}) {
  const rows = records.map((r, index) => {
    const formatT = (t?: string | null) => {
      if (!t) return '—';
      try {
        const d = new Date(t);
        return isNaN(d.getTime()) ? '—' : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
      } catch {
        return '—';
      }
    };

    return {
      'S.No': index + 1,
      'Superset ID': (r.rollNumber && r.rollNumber !== 'null' ? r.rollNumber : '—').replace(/^EMP/i, ''),
      'Candidate Name': r.name || r.participantName || r.userName || 'Candidate',
      'Email Address': r.email || '—',
      'Department': r.department || '—',
      'Team Allocation': r.teamName || 'Individual',
      'Contest Title': contestTitle,
      'Batch Code': batchCode,
      'Attendance Status':
        r.status === 'completed' || r.status === 'present' ? 'Present' : 'Absent',
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 24 },
    { wch: 28 },
    { wch: 20 },
    { wch: 20 },
    { wch: 28 },
    { wch: 14 },
    { wch: 18 },
  ];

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

export function exportCandidateReports({
  contestTitle = 'Assessment Report',
  batchCode = '—',
  reports = [],
  format = 'xlsx',
}: {
  contestTitle?: string;
  batchCode?: string;
  reports: any[];
  format?: 'xlsx' | 'csv';
}) {
  const rows = reports.map((r, index) => {
    const v = r.violationCountsByType || {};
    return {
      'Rank': index + 1,
      'Candidate Name': r.name || 'Candidate',
      'Roll / Superset ID': r.rollNumber || '—',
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

  const worksheet = XLSX.utils.json_to_sheet(rows);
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
