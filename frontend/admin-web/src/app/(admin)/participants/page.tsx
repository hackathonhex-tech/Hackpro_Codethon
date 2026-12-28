'use client';
import { useState, useRef, useEffect, useMemo, Suspense } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, useRouter } from 'next/navigation';
import { participantsApi, contestsApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Table } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Badge } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { Spinner } from '@/components/ui/Spinner';
import * as XLSX from 'xlsx';
import Link from 'next/link';
import {
  Plus,
  UploadCloud,
  Download,
  Trash2,
  AlertCircle,
  AlertTriangle,
  FileSpreadsheet,
  CheckCircle,
  Mail,
  ChevronDown,
  Check,
  RefreshCw,
  Layers,
  ArrowLeft,
} from 'lucide-react';

interface Participant {
  _id: string;
  rollNumber: string;
  name: string;
  email: string;
  department?: string;
  teamName?: string;
  contestIds?: string[];
}

function parseCsvTextToObjects(text: string): Record<string, string>[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const splitLine = (line: string) => {
    const cols: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    return cols;
  };
  const headers = splitLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = splitLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = vals[i] || '';
    });
    return obj;
  });
}

function extractRowFields(row: Record<string, any>) {
  const email = String(
    row.email ||
      row['Email'] ||
      row['EMAIL'] ||
      row['Email Address'] ||
      row['emailAddress'] ||
      row['Email ID'] ||
      row['email id'] ||
      row['Mail ID'] ||
      row['mail id'] ||
      row['MailId'] ||
      row['mailId'] ||
      row['Mail'] ||
      row['mail'] ||
      row['e-mail'] ||
      Object.values(row).find((v) => typeof v === 'string' && v.includes('@')) ||
      ''
  )
    .trim()
    .toLowerCase();

  const name = String(
    row.name ||
      row['Name'] ||
      row['NAME'] ||
      row['Candidate Name'] ||
      row['candidateName'] ||
      row['Student Name'] ||
      row['studentName'] ||
      row.fullName ||
      row['Full Name'] ||
      ''
  ).trim();

  const rollNumber = String(
    row.supersetId ||
      row.superset_id ||
      row['Superset ID'] ||
      row['Superset Id'] ||
      row['superset id'] ||
      row['SUPERSET ID'] ||
      row['Super Set ID'] ||
      row['super set id'] ||
      row['Super Set Id'] ||
      row.employeeId ||
      row['Employee ID'] ||
      row['EmployeeId'] ||
      row.empId ||
      row['Emp ID'] ||
      row.rollNumber ||
      row['Roll Number'] ||
      row.roll_no ||
      row['Roll No'] ||
      row.id ||
      ''
  )
    .trim()
    .toUpperCase();

  return { email, name, rollNumber };
}

function ParticipantsContent() {
  const qc = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialContestId = searchParams.get('contestId') || 'all';
  const returnToParam = searchParams.get('returnTo') || '';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const contestDropdownRef = useRef<HTMLDivElement>(null);

  const [selectedContestId, setSelectedContestId] = useState<string>(initialContestId);
  const [modalContestId, setModalContestId] = useState<string>(initialContestId);
  const [lastActionContestId, setLastActionContestId] = useState<string>(
    initialContestId !== 'all' ? initialContestId : ''
  );
  const [isContestDropdownOpen, setIsContestDropdownOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [showDeleteAllConfirm, setShowDeleteAllConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateAlert, setDuplicateAlert] = useState<{
    message: string;
    ids: string[];
    emails: string[];
    rolls: string[];
  } | null>(null);
  const [importBanner, setImportBanner] = useState<{
    message: string;
    contestId?: string;
  } | null>(null);
  const [form, setForm] = useState({ rollNumber: '', name: '', email: '', department: '', password: '' });

  // Sync URL query param if navigated from a contest page
  useEffect(() => {
    const qContest = searchParams.get('contestId');
    if (qContest) {
      setSelectedContestId(qContest);
      setPage(1);
    }
  }, [searchParams]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contestDropdownRef.current && !contestDropdownRef.current.contains(e.target as Node)) {
        setIsContestDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch contests list for dropdown
  const { data: contestsRaw } = useQuery({
    queryKey: ['admin-contests-list'],
    queryFn: () => contestsApi.list(),
  });
  const contests: any[] = Array.isArray(contestsRaw)
    ? contestsRaw
    : (contestsRaw as any)?.data || [];

  const activeContest = contests.find((c: any) => String(c.id || c._id) === String(selectedContestId)) || null;
  const modalTargetContest = contests.find((c: any) => String(c.id || c._id) === String(modalContestId)) || null;

  const backTarget = useMemo(() => {
    const effectiveContestId =
      lastActionContestId || (selectedContestId && selectedContestId !== 'all' ? selectedContestId : '');
    const effectiveContest = contests.find(
      (c: any) => String(c.id || c._id) === String(effectiveContestId)
    );

    if (
      returnToParam &&
      returnToParam.startsWith('/') &&
      (!effectiveContestId || effectiveContestId === initialContestId)
    ) {
      return {
        href: returnToParam,
        label: effectiveContest ? `Back to ${effectiveContest.title}` : 'Back to Assessment',
      };
    }

    if (effectiveContestId) {
      const href =
        effectiveContest?.mode === 'assessment_drive'
          ? `/assessment-drives/${effectiveContestId}?tab=assignments`
          : effectiveContest
          ? `/contests/${effectiveContestId}?tab=assignments`
          : `/assessment-drives/${effectiveContestId}?tab=assignments`;
      return {
        href,
        label: effectiveContest ? `Back to ${effectiveContest.title}` : 'Back to Assessment',
      };
    }

    return null;
  }, [returnToParam, lastActionContestId, selectedContestId, initialContestId, contests]);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['participants', selectedContestId, search, page, limit],
    queryFn: () =>
      participantsApi.list({
        search,
        page,
        limit,
        ...(selectedContestId && selectedContestId !== 'all' ? { contestId: selectedContestId } : {}),
      }),
  });
  const participants: Participant[] = (data as { data?: Participant[] })?.data || [];
  const pagination = (data as any)?.pagination;

  // Full candidate pool for duplicate validation (across all pages + Superset ID ownership)
  const { data: allParticipantsRaw } = useQuery({
    queryKey: ['participants-dup-check'],
    queryFn: () => participantsApi.list({ limit: 5000 }),
    enabled: showCreate || showImport,
  });
  const globalParticipants: Participant[] = (allParticipantsRaw as { data?: Participant[] })?.data || [];

  const createDuplicateConflict = useMemo(() => {
    if (!showCreate) return null;
    const emailInput = form.email.trim().toLowerCase();
    const rollInput = form.rollNumber.trim().toUpperCase();
    const targetCId = modalContestId && modalContestId !== 'all' ? modalContestId : null;
    const pool = globalParticipants.length > 0 ? globalParticipants : participants;

    if (rollInput) {
      const rollMatch = pool.find(
        (p) => String(p.rollNumber || '').toUpperCase() === rollInput &&
          (!emailInput || String(p.email || '').toLowerCase() !== emailInput)
      );
      if (rollMatch) {
        return {
          participant: rollMatch,
          reason: `Duplicate Superset ID "${rollInput}" is already assigned to ${rollMatch.name} (${rollMatch.email}).`,
        };
      }
    }

    if (emailInput) {
      const emailMatch = pool.find((p) => String(p.email || '').toLowerCase() === emailInput);
      if (emailMatch) {
        const cIds = Array.isArray(emailMatch.contestIds) ? emailMatch.contestIds.map(String) : [];
        const alreadyInScope = targetCId ? cIds.includes(targetCId) : true;
        if (alreadyInScope) {
          return {
            participant: emailMatch,
            reason: targetCId
              ? `${emailMatch.name} (${emailMatch.email}) is already added to this contest.`
              : `${emailMatch.name} (${emailMatch.email}) already exists in the global roster.`,
          };
        }
      }
    }

    return null;
  }, [showCreate, form.email, form.rollNumber, modalContestId, globalParticipants, participants]);

  const csvAnalysis = useMemo(() => {
    if (!csvText.trim()) {
      return { rows: [], duplicateCount: 0, validCount: 0 };
    }
    const rawRows = parseCsvTextToObjects(csvText);
    const pool = globalParticipants.length > 0 ? globalParticipants : participants;
    const targetCId = modalContestId && modalContestId !== 'all' ? modalContestId : null;

    const byEmail = new Map<string, Participant>();
    const byRoll = new Map<string, Participant>();
    for (const p of pool) {
      if (p.email) byEmail.set(p.email.toLowerCase().trim(), p);
      if (p.rollNumber) byRoll.set(p.rollNumber.toUpperCase().trim(), p);
    }

    const seenEmails = new Set<string>();
    const seenRolls = new Set<string>();
    let duplicateCount = 0;
    let validCount = 0;

    const analyzedRows = rawRows.map((raw, idx) => {
      const { email, name, rollNumber } = extractRowFields(raw);
      let duplicateReason: string | null = null;

      if (!email) {
        duplicateReason = 'Missing email';
      } else if (seenEmails.has(email)) {
        duplicateReason = 'Duplicate email in CSV';
      } else if (rollNumber && seenRolls.has(rollNumber)) {
        duplicateReason = `Duplicate Superset ID (${rollNumber}) in CSV`;
      } else {
        const rollMatch = rollNumber ? byRoll.get(rollNumber) : undefined;
        const emailMatch = byEmail.get(email);
        if (rollMatch && (!emailMatch || String(rollMatch._id) !== String(emailMatch._id))) {
          duplicateReason = `Superset ID ${rollNumber} used by ${rollMatch.email}`;
        } else if (emailMatch) {
          const cIds = Array.isArray(emailMatch.contestIds) ? emailMatch.contestIds.map(String) : [];
          const inScope = targetCId ? cIds.includes(targetCId) : true;
          if (inScope) {
            duplicateReason = targetCId ? 'Already in this contest' : 'Already in global roster';
          }
        }
      }

      if (email) seenEmails.add(email);
      if (rollNumber) seenRolls.add(rollNumber);

      if (duplicateReason) duplicateCount++;
      else validCount++;

      return {
        rowNumber: idx + 2,
        name: name || (email ? email.split('@')[0] : '—'),
        email: email || '—',
        rollNumber: rollNumber || '—',
        isDuplicate: Boolean(duplicateReason),
        duplicateReason,
      };
    });

    return { rows: analyzedRows, duplicateCount, validCount };
  }, [csvText, modalContestId, globalParticipants, participants]);

  const createMutation = useMutation({
    mutationFn: async () => {
      setErrorMsg(null);
      if (createDuplicateConflict) {
        const dup = createDuplicateConflict.participant;
        setDuplicateAlert({
          message: createDuplicateConflict.reason,
          ids: [String(dup._id || '')].filter(Boolean),
          emails: [String(dup.email || '').toLowerCase()].filter(Boolean),
          rolls: [String(dup.rollNumber || '').toUpperCase()].filter(Boolean),
        });
        throw new Error(createDuplicateConflict.reason);
      }
      const trimmedPassword = form.password.trim();
      if (trimmedPassword && trimmedPassword.length < 6) {
        throw new Error('Password must be at least 6 characters (or leave blank to auto-assign)');
      }
      const targetCId = modalContestId && modalContestId !== 'all' ? modalContestId : undefined;
      return participantsApi.create({
        rollNumber: form.rollNumber.trim(),
        name: form.name.trim(),
        email: form.email.trim(),
        department: form.department.trim() || 'Computer Science',
        ...(trimmedPassword ? { password: trimmedPassword } : {}),
        ...(targetCId ? { contestId: targetCId } : {}),
      });
    },
    onSuccess: (created: any) => {
      const targetCId = modalContestId && modalContestId !== 'all' ? modalContestId : '';
      if (targetCId) {
        setSelectedContestId(targetCId);
        setLastActionContestId(targetCId);
      }
      qc.invalidateQueries({ queryKey: ['participants'] });
      qc.invalidateQueries({ queryKey: ['participants-contest'] });
      qc.invalidateQueries({ queryKey: ['participants-all'] });
      qc.invalidateQueries({ queryKey: ['participants-dup-check'] });
      qc.invalidateQueries({ queryKey: ['assignments'] });
      setDuplicateAlert(null);
      setImportBanner({
        message: `Added candidate "${created?.name || form.email}"${targetCId ? ' to this contest.' : '.'}`,
        contestId: targetCId || undefined,
      });
      setShowCreate(false);
      setForm({ rollNumber: '', name: '', email: '', department: '', password: '' });
    },
    onError: (err: any) => {
      const msg = getErrorMessage(err, 'Failed to register candidate');
      const dup = err?.response?.data?.error?.details?.duplicate;
      if (err?.response?.status === 409 || dup) {
        setDuplicateAlert({
          message: msg,
          ids: dup?.id || dup?._id ? [String(dup.id || dup._id)] : [],
          emails: dup?.email ? [String(dup.email).toLowerCase()] : [form.email.trim().toLowerCase()].filter(Boolean),
          rolls: dup?.rollNumber ? [String(dup.rollNumber).toUpperCase()] : [form.rollNumber.trim().toUpperCase()].filter(Boolean),
        });
      }
      setErrorMsg(msg);
    },
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      setErrorMsg(null);
      const targetCId = modalContestId && modalContestId !== 'all' ? modalContestId : undefined;
      return participantsApi.importCsv(csvText, targetCId);
    },
    onSuccess: (res: any) => {
      const targetCId = modalContestId && modalContestId !== 'all' ? modalContestId : '';
      if (targetCId) {
        setSelectedContestId(targetCId);
        setLastActionContestId(targetCId);
      }
      qc.invalidateQueries({ queryKey: ['participants'] });
      qc.invalidateQueries({ queryKey: ['participants-contest'] });
      qc.invalidateQueries({ queryKey: ['participants-all'] });
      qc.invalidateQueries({ queryKey: ['participants-dup-check'] });
      qc.invalidateQueries({ queryKey: ['assignments'] });

      const dups = Array.isArray(res?.duplicates) ? res.duplicates : [];
      if (dups.length > 0) {
        setDuplicateAlert({
          message: `Skipped ${dups.length} duplicate candidate(s): ${dups
            .slice(0, 5)
            .map((d: any) => `${d.email || d.rollNumber} (${d.reason})`)
            .join(', ')}${dups.length > 5 ? ` +${dups.length - 5} more` : ''}`,
          ids: dups.map((d: any) => String(d.id || '')).filter(Boolean),
          emails: dups.map((d: any) => String(d.email || '').toLowerCase()).filter(Boolean),
          rolls: dups.map((d: any) => String(d.rollNumber || '').toUpperCase()).filter(Boolean),
        });
      } else {
        setDuplicateAlert(null);
      }

      setImportBanner({
        message: `Imported ${res?.imported ?? 0} candidate(s)${
          dups.length > 0 ? ` (${dups.length} duplicate row(s) blocked)` : ''
        }.`,
        contestId: targetCId || undefined,
      });

      setShowImport(false);
      setCsvText('');
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'CSV Import failed'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      participantsApi.delete(id, selectedContestId !== 'all' ? selectedContestId : undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['participants'] });
      qc.invalidateQueries({ queryKey: ['participants-contest'] });
      qc.invalidateQueries({ queryKey: ['participants-all'] });
      qc.invalidateQueries({ queryKey: ['participants-dup-check'] });
      qc.invalidateQueries({ queryKey: ['assignments'] });
      setDeleteId(null);
    },
  });

  const deleteAllMutation = useMutation({
    mutationFn: () =>
      participantsApi.deleteAll(selectedContestId !== 'all' ? selectedContestId : undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['participants'] });
      qc.invalidateQueries({ queryKey: ['participants-contest'] });
      qc.invalidateQueries({ queryKey: ['participants-all'] });
      qc.invalidateQueries({ queryKey: ['participants-dup-check'] });
      qc.invalidateQueries({ queryKey: ['assignments'] });
      setShowDeleteAllConfirm(false);
      setPage(1);
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to delete candidates'));
      setShowDeleteAllConfirm(false);
    },
  });

  const handleExport = async () => {
    try {
      const blob = await participantsApi.exportCsv(selectedContestId !== 'all' ? selectedContestId : undefined);
      const url = URL.createObjectURL(blob as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = activeContest
        ? `participants-${activeContest.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
        : 'participants.csv';
      a.click();
    } catch {}
  };

  const openCreate = () => {
    setErrorMsg(null);
    setModalContestId(selectedContestId);
    setForm({ rollNumber: '', name: '', email: '', department: '', password: '' });
    setShowCreate(true);
  };

  const openImport = () => {
    setErrorMsg(null);
    setModalContestId(selectedContestId);
    setCsvText('');
    setUploadedFileName(null);
    setShowImport(true);
  };

  const downloadSampleTemplate = () => {
    const templateContent = 'Name,Mail ID,Superset ID\nJohn Doe,john.doe@example.com,SUP2026101\nJane Smith,jane.smith@example.com,SUP2026102\n';
    const blob = new Blob([templateContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'hackpro_candidate_import_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedFileName(file.name);
    setErrorMsg(null);

    const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');

    const reader = new FileReader();
    if (isExcel) {
      reader.onload = (evt) => {
        try {
          const buffer = evt.target?.result as ArrayBuffer;
          const workbook = XLSX.read(buffer, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          const csv = XLSX.utils.sheet_to_csv(worksheet);
          setCsvText(csv);
        } catch (err: any) {
          setErrorMsg('Failed to parse Excel file. Please ensure valid .xlsx or .xls format.');
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = (evt) => {
        try {
          const text = evt.target?.result as string;
          setCsvText(text);
        } catch (err) {
          setErrorMsg('Failed to read CSV file.');
        }
      };
      reader.readAsText(file);
    }
  };

  const isRowDuplicateHighlighted = (p: Participant) => {
    if (!duplicateAlert) return false;
    const pid = String(p._id || '');
    const email = String(p.email || '').toLowerCase().trim();
    const roll = String(p.rollNumber || '').toUpperCase().trim();
    return (
      (pid && duplicateAlert.ids.includes(pid)) ||
      (email && duplicateAlert.emails.includes(email)) ||
      (roll && duplicateAlert.rolls.includes(roll))
    );
  };

  const columns = [
    {
      key: 'rollNumber',
      header: 'Superset ID',
      render: (p: Participant) => {
        const isDup = isRowDuplicateHighlighted(p);
        return (
          <span
            className={`font-poppins tabular-nums font-bold text-xs px-2.5 py-1 rounded-md border ${
              isDup
                ? 'bg-orange-100 text-orange-900 border-orange-300'
                : 'text-slate-800 bg-slate-100 border-slate-200'
            }`}
          >
            {p.rollNumber}
          </span>
        );
      },
    },
    {
      key: 'name',
      header: 'Candidate Name',
      render: (p: Participant) => {
        const isDup = isRowDuplicateHighlighted(p);
        return (
          <div className="flex items-center gap-2">
            <div
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                isDup ? 'bg-orange-200 text-orange-900' : 'bg-[#3760F8]/10 text-[#3760F8]'
              }`}
            >
              {p.name ? p.name.charAt(0).toUpperCase() : 'C'}
            </div>
            <span className={`font-semibold tracking-tight text-xs ${isDup ? 'text-orange-950' : 'text-slate-900'}`}>
              {p.name}
            </span>
            {isDup && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-800 border border-orange-300">
                Duplicate
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'email',
      header: 'Email Address',
      render: (p: Participant) => {
        const isDup = isRowDuplicateHighlighted(p);
        return (
          <span className={`text-xs font-poppins tabular-nums font-medium ${isDup ? 'text-orange-800 font-semibold' : 'text-slate-600'}`}>
            {p.email || '—'}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (p: Participant) => (
        <Button
          variant="ghost"
          size="sm"
          className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
          onClick={() => setDeleteId(p._id)}
          leftIcon={<Trash2 className="w-3.5 h-3.5" />}
        >
          {selectedContestId !== 'all' ? 'Unlink' : 'Remove'}
        </Button>
      ),
    },
  ];

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {backTarget && (
            <button
              type="button"
              onClick={() => router.push(backTarget.href)}
              className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3760F8] hover:text-[#254EDB] px-3 py-2 rounded-[8px] bg-[#EEF2FF] hover:bg-[#E0E7FF] border border-[#C7D2FE] transition-colors shrink-0 cursor-pointer"
              title={backTarget.label}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backTarget.label}</span>
            </button>
          )}
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Candidate Roster</h1>
              {activeContest ? (
                <Badge color="primary">{activeContest.title}</Badge>
              ) : (
                <Badge color="gray">All Contests (Global Pool)</Badge>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {activeContest
                ? `Viewing and importing candidates specifically for ${activeContest.title}`
                : 'Manage student identities across all contests, single registration, and bulk CSV ingestion'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link href={selectedContestId !== 'all' ? `/invitations?contestId=${selectedContestId}` : '/invitations'}>
            <Button variant="outline" size="sm" leftIcon={<Mail className="w-3.5 h-3.5 text-[#3760F8]" />}>
              Send Invitations
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={handleExport} leftIcon={<Download className="w-3.5 h-3.5" />}>
            Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={openImport} leftIcon={<UploadCloud className="w-3.5 h-3.5" />}>
            Bulk CSV
          </Button>
          <Button size="sm" onClick={openCreate} leftIcon={<Plus className="w-3.5 h-3.5" />}>
            Add Candidate
          </Button>
          {participants.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="text-rose-600 border-rose-200 hover:bg-rose-50 hover:border-rose-300"
              onClick={() => setShowDeleteAllConfirm(true)}
              leftIcon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
            >
              {selectedContestId !== 'all' ? 'Clear Contest' : 'Delete All'}
            </Button>
          )}
        </div>
      </div>

      {/* Filter & Contest Selector Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
        <div className="w-full sm:max-w-md">
          <Input
            placeholder="Filter by Superset ID, name, or email..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {/* Sleek Contest Selector Dropdown (matches Invitations page) */}
        <div className="flex items-center gap-2 self-end sm:self-auto" ref={contestDropdownRef}>
          <label className="text-xs font-semibold text-slate-500 whitespace-nowrap">Contest:</label>
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsContestDropdownOpen((prev) => !prev)}
              className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-full text-xs font-semibold bg-white hover:bg-[#F7F8FC] border border-slate-200/90 text-slate-800 shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-[#3760F8]/30 transition-all min-w-[230px] max-w-[340px] cursor-pointer"
            >
              <div className="flex items-center gap-2 truncate">
                <span className="truncate">
                  {activeContest ? activeContest.title : 'All Contests (Global Pool)'}
                </span>
                {activeContest?.batchCode && (
                  <span className="text-[10px] font-poppins tabular-nums font-bold bg-[#EEF2FF] text-[#3760F8] px-1.5 py-0.5 rounded-md shrink-0">
                    {activeContest.batchCode}
                  </span>
                )}
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                  isContestDropdownOpen ? 'rotate-180 text-[#3760F8]' : ''
                }`}
              />
            </button>

            {isContestDropdownOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-80 bg-white rounded-[10px] border border-slate-200 shadow-xl overflow-hidden py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-1.5 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Filter &amp; Scope By Contest
                </div>
                <div className="max-h-64 overflow-y-auto py-1 divide-y divide-slate-50">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedContestId('all');
                      setPage(1);
                      setIsContestDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 hover:bg-[#F7F8FC] transition-colors cursor-pointer ${
                      selectedContestId === 'all'
                        ? 'bg-[#EEF2FF]/80 text-[#3760F8] font-bold'
                        : 'text-slate-700 font-medium'
                    }`}
                  >
                    <div className="flex flex-col truncate pr-2">
                      <span className="truncate">All Contests (Global Pool)</span>
                      <span className="text-[10px] font-poppins tabular-nums text-slate-400">
                        Includes legacy &amp; multi-contest candidates
                      </span>
                    </div>
                    {selectedContestId === 'all' && (
                      <div className="w-5 h-5 rounded-full bg-[#3760F8] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </div>
                    )}
                  </button>

                  {contests.map((c: any) => {
                    const cid = String(c.id || c._id);
                    const isSelected = cid === String(selectedContestId);
                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => {
                          setSelectedContestId(cid);
                          setPage(1);
                          setIsContestDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 hover:bg-[#F7F8FC] transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#EEF2FF]/80 text-[#3760F8] font-bold'
                            : 'text-slate-700 font-medium'
                        }`}
                      >
                        <div className="flex flex-col truncate pr-2">
                          <span className="truncate">{c.title}</span>
                          <span className="text-[10px] font-poppins tabular-nums text-slate-400">
                            Batch: <strong className="text-slate-600">{c.batchCode || 'N/A'}</strong>
                          </span>
                        </div>
                        {isSelected && (
                          <div className="w-5 h-5 rounded-full bg-[#3760F8] text-white flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
            title="Refresh roster"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {importBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-[10px] bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{importBanner.message}</span>
          </div>
          <div className="flex items-center gap-2.5">
            {backTarget && (
              <button
                type="button"
                onClick={() => router.push(backTarget.href)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>{backTarget.label}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setImportBanner(null)}
              className="text-emerald-700 underline text-[11px] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {duplicateAlert && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-[10px] bg-orange-50 border border-orange-300 text-orange-900 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
            <span>{duplicateAlert.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setDuplicateAlert(null)}
            className="text-orange-700 underline text-[11px] shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <Table
        columns={columns}
        data={participants}
        loading={isLoading}
        rowKey={(p) => p._id}
        rowClassName={(p) =>
          isRowDuplicateHighlighted(p)
            ? 'bg-orange-50/90 hover:bg-orange-100/80 ring-1 ring-inset ring-orange-300'
            : 'hover:bg-[#F7F8FC]/70'
        }
        emptyMessage={
          activeContest
            ? `No candidates added for "${activeContest.title}" yet. Click 'Bulk CSV' or 'Add Candidate' to enroll students for this contest.`
            : "No candidates registered yet. Click 'Add Candidate' or 'Bulk CSV'."
        }
      />

      {pagination && (
        <Pagination
          page={page}
          totalPages={pagination.totalPages || 1}
          total={pagination.total || 0}
          limit={limit}
          onPageChange={(p) => setPage(p)}
          onLimitChange={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}

      {/* Create Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Register Single Candidate">
        <div className="space-y-4">
          {(errorMsg || createDuplicateConflict) && (
            <div
              className={`flex items-center gap-2.5 p-3 rounded-[8px] border text-xs font-medium ${
                createDuplicateConflict
                  ? 'bg-orange-50 border-orange-300 text-orange-900'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {createDuplicateConflict ? (
                <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{createDuplicateConflict ? createDuplicateConflict.reason : errorMsg}</span>
            </div>
          )}

          {/* Target Contest Selector inside Modal */}
          <div className="space-y-1.5">
            <Select
              label="Target Contest"
              selectSize="sm"
              value={modalContestId}
              onChange={(e) => setModalContestId(e.target.value)}
            >
              <option value="all">Global Pool Only (No specific contest)</option>
              {contests.map((c: any) => {
                const cid = String(c.id || c._id);
                return (
                  <option key={cid} value={cid}>
                    {c.title} {c.batchCode ? `(${c.batchCode})` : ''}
                  </option>
                );
              })}
            </Select>
            <p className="text-[11px] text-slate-400">
              {modalTargetContest
                ? `This candidate will appear in "${modalTargetContest.title}" when assigning participants.`
                : 'Select a contest so this candidate appears specifically inside that contest.'}
            </p>
          </div>

          <Input
            label="Email Address *"
            type="email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            placeholder="student@university.edu"
            required
            helperText="Only email ID is mandatory. Student attends test by entering their email and the contest batch code."
          />
          <Input
            label="Candidate Name (Optional)"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. John Doe (auto-derived from email if empty)"
          />
          <Input
            label="Superset ID (Optional)"
            value={form.rollNumber}
            onChange={(e) => setForm((f) => ({ ...f, rollNumber: e.target.value }))}
            placeholder="e.g. SUP2026001 (auto-generated if empty)"
          />
          <Input
            label="Default Password (Optional)"
            type="password"
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            placeholder="Default: Hackpro@2026"
            helperText="Default: 'Hackpro@2026'. Candidates can also log in directly with their email and contest batch code."
          />
          <div className="flex gap-2.5 justify-end pt-2">
            <Button variant="outline" size="sm" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => createMutation.mutate()}
              loading={createMutation.isPending}
              disabled={!form.email.trim() || !form.email.includes('@') || Boolean(createDuplicateConflict)}
            >
              Add Candidate
            </Button>
          </div>
        </div>
      </Modal>

      {/* Bulk Import Modal */}
      <Modal open={showImport} onClose={() => setShowImport(false)} title="Bulk Import Candidates (Excel / CSV)" size="lg">
        <div className="space-y-4">
          {(errorMsg || createDuplicateConflict) && (
            <div
              className={`flex items-center gap-2.5 p-3 rounded-[8px] border text-xs font-medium ${
                createDuplicateConflict
                  ? 'bg-orange-50 border-orange-300 text-orange-900'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {createDuplicateConflict ? (
                <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{createDuplicateConflict ? createDuplicateConflict.reason : errorMsg}</span>
            </div>
          )}

          {/* Target Contest Banner / Selector */}
          <div className="p-3.5 rounded-[10px] bg-[#EEF2FF]/70 border border-[#C7D2FE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <Layers className="w-4 h-4 text-[#3760F8] shrink-0" />
              <span>
                <strong>Import Into Contest:</strong>
              </span>
            </div>
            <Select
              selectSize="sm"
              wrapperClassName="w-full sm:w-auto sm:min-w-[260px]"
              value={modalContestId}
              onChange={(e) => setModalContestId(e.target.value)}
            >
              <option value="all">Global Pool Only (Not linked to a specific contest)</option>
              {contests.map((c: any) => {
                const cid = String(c.id || c._id);
                return (
                  <option key={cid} value={cid}>
                    {c.title} {c.batchCode ? `(${c.batchCode})` : ''}
                  </option>
                );
              })}
            </Select>
          </div>

          {/* Action Header & Sample Template Download */}
          <div className="flex items-center justify-between p-3.5 bg-[#F7F8FC] border border-slate-200/80 rounded-[10px]">
            <div className="text-xs text-slate-600">
              <span className="font-bold text-slate-800">Supported Formats:</span> .xlsx, .xls, .csv
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={downloadSampleTemplate}
              leftIcon={<Download className="w-3.5 h-3.5 text-slate-500" />}
            >
              Download Sample Template (.csv)
            </Button>
          </div>

          {/* File Picker Drag & Drop Box */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".xlsx,.xls,.csv"
            className="hidden"
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-200 hover:border-[#3760F8] rounded-[10px] p-6 text-center cursor-pointer bg-[#F7F8FC]/50 hover:bg-[#EEF2FF]/30 transition-all group"
          >
            <div className="w-12 h-12 rounded-[10px] bg-[#EEF2FF] text-[#3760F8] group-hover:bg-[#3760F8] group-hover:text-white flex items-center justify-center mx-auto mb-3 transition-colors shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-900 group-hover:text-[#3760F8] transition-colors">
              {uploadedFileName ? uploadedFileName : 'Click to Upload Excel (.xlsx) or CSV File'}
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              {uploadedFileName
                ? modalTargetContest
                  ? `Ready to import into "${modalTargetContest.title}"`
                  : 'File ready for verification and batch enrollment'
                : 'Or drag and drop your spreadsheet here'}
            </p>
          </div>

          {/* Preview of Parsed Rows with Duplicate Detection */}
          {csvAnalysis.rows.length > 0 && (
            <div className="space-y-2.5 border border-slate-200 rounded-[10px] p-3 bg-white">
              {csvAnalysis.duplicateCount > 0 && (
                <div className="flex items-center gap-2 p-2.5 rounded-[8px] bg-orange-50 border border-orange-300 text-orange-900 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
                  <span>
                    {csvAnalysis.duplicateCount} duplicate row(s) detected and highlighted in orange — duplicates cannot be imported and will be skipped.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span className="flex items-center gap-1.5 text-emerald-700">
                  <CheckCircle className="w-4 h-4 text-emerald-600" />
                  Spreadsheet Preview ({csvAnalysis.validCount} ready, {csvAnalysis.duplicateCount} duplicate)
                </span>
                <span className="text-slate-400 font-poppins tabular-nums font-normal">
                  Total rows: {csvAnalysis.rows.length}
                </span>
              </div>
              <div className="overflow-x-auto max-h-48">
                <table className="min-w-full divide-y divide-slate-100 text-[11px]">
                  <thead>
                    <tr className="bg-[#F7F8FC] text-slate-500 font-semibold">
                      <th className="px-2.5 py-1.5 text-left">Superset ID</th>
                      <th className="px-2.5 py-1.5 text-left">Candidate Name</th>
                      <th className="px-2.5 py-1.5 text-left">Mail ID</th>
                      <th className="px-2.5 py-1.5 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {csvAnalysis.rows.slice(0, 50).map((row, i) => (
                      <tr
                        key={i}
                        className={
                          row.isDuplicate
                            ? 'bg-orange-50 text-orange-900 border-l-4 border-l-orange-500'
                            : 'hover:bg-[#F7F8FC]/50'
                        }
                      >
                        <td className="px-2.5 py-1.5 font-poppins tabular-nums font-bold">
                          {row.rollNumber}
                        </td>
                        <td className="px-2.5 py-1.5 font-semibold">
                          {row.name}
                        </td>
                        <td className="px-2.5 py-1.5 font-poppins tabular-nums">
                          {row.email}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {row.isDuplicate ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-800 border border-orange-300">
                              {row.duplicateReason}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Ready
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Collapsible / Optional CSV Raw Edit Area */}
          <details className="text-xs">
            <summary className="text-slate-500 hover:text-slate-800 cursor-pointer font-medium select-none">
              View / Edit Raw CSV Data
            </summary>
            <textarea
              className="mt-2 w-full border border-slate-200 rounded-[8px] px-3 py-2 text-xs font-poppins tabular-nums focus:ring-1 focus:ring-[#3760F8] focus:outline-none h-32 bg-[#F7F8FC]/50"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Name,Mail ID,Superset ID"
            />
          </details>

          <div className="flex gap-2.5 justify-end pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" onClick={() => setShowImport(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => importMutation.mutate()}
              loading={importMutation.isPending}
              disabled={!csvText.trim() || csvAnalysis.validCount === 0}
            >
              {importMutation.isPending
                ? 'Importing Batch...'
                : csvAnalysis.validCount === 0 && csvAnalysis.duplicateCount > 0
                ? 'All Rows Are Duplicates'
                : `Confirm & Import (${csvAnalysis.validCount})`}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
        loading={deleteMutation.isPending}
        title={activeContest ? `Unlink Candidate from ${activeContest.title}` : 'Delete Candidate Record'}
        message={
          activeContest
            ? `Are you sure you want to remove this candidate from "${activeContest.title}"? If they belong to other contests, those records will be kept.`
            : 'Are you sure you want to remove this student? All attendance records, submissions, and contest attempts will be erased.'
        }
        confirmLabel={activeContest ? 'Remove from Contest' : 'Delete Candidate'}
        danger
      />

      {/* Delete All Confirmation */}
      <ConfirmDialog
        open={showDeleteAllConfirm}
        onClose={() => setShowDeleteAllConfirm(false)}
        onConfirm={() => deleteAllMutation.mutate()}
        loading={deleteAllMutation.isPending}
        title={activeContest ? `Clear Roster for ${activeContest.title}` : 'Delete All Candidates'}
        message={
          activeContest
            ? `Are you sure you want to clear all candidates from "${activeContest.title}"? Candidates belonging to other contests will NOT be affected.`
            : 'Are you sure you want to delete ALL candidates from the global roster? This will erase all student accounts, registrations, and attendance records.'
        }
        confirmLabel={activeContest ? 'Clear Contest Roster' : 'Yes, Delete All'}
        danger
      />
    </div>
  );
}

export default function ParticipantsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      }
    >
      <ParticipantsContent />
    </Suspense>
  );
}
