'use client';
import { useQuery } from '@tanstack/react-query';
import { proctoringApi, resolveMediaUrl } from '@/lib/api';
import { Spinner } from '@/components/ui/Spinner';
import { Badge } from '@/components/ui/Badge';
import { ShieldAlert, AlertTriangle, Eye, RefreshCw, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface ProctorEvent {
  id?: string;
  _id?: string;
  attemptId: string;
  userId: string;
  userName?: string;
  userRoll?: string;
  type: string;
  timestamp?: string;
  createdAt?: string;
  details?: Record<string, any>;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  evidenceUrl?: string | null;
  clipUrl?: string | null;
  resolved?: boolean;
}

const VIOLATION_LABELS: Record<string, string> = {
  tab_switch: 'Tab Switch Detected',
  window_blur: 'Window Lost Focus',
  screen_blur: 'Window Lost Focus',
  fullscreen_exit: 'Exited Fullscreen Examination',
  copy: 'Clipboard Copy Prohibited',
  copy_action: 'Clipboard Copy Prohibited',
  paste: 'Clipboard Paste Prohibited',
  paste_action: 'Clipboard Paste Prohibited',
  context_menu: 'Right-Click Context Menu',
  devtools_open: 'Developer Tools Detected',
  no_face: 'Face Hidden / Not Visible',
  face_covered: 'Face Hidden / Covered',
  looking_away: 'Looking Away / Head Movement',
  multiple_faces: 'Multiple Faces Detected',
  face_mismatch: 'Face Mismatch (Different Person)',
  object_detected: 'Mobile Phone / Prohibited Device',
  camera_blocked: 'Camera Blocked / Covered',
  static_image: 'Static / Frozen Webcam Frame',
  audio_noise: 'Excessive Background Noise / Speech',
  audio_mute: 'Microphone Muted / Disconnected',
  multiple_login: 'Multiple Login Detected',
};

export function ContestProctoringTab({ contestId }: { contestId: string }) {
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['proctor-feed', contestId],
    queryFn: () => proctoringApi.getFeed(contestId),
    refetchInterval: 5000,
  });

  const rawEvents: any = (data as any)?.events || (Array.isArray(data) ? data : []);
  const events: ProctorEvent[] = rawEvents;

  const formatViolationType = (t: string) => {
    return VIOLATION_LABELS[t] || t.replace(/_/g, ' ').toUpperCase();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-[10px] border border-[#E0E1F5] shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Eye className="w-5 h-5 text-[#3760F8]" />
            <span>Real-Time Assessment Security Feed</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitors fullscreen compliance, tab switching, and window blur events in real-time.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Sync Active
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isFetching ? 'animate-spin' : ''}`} />}
          >
            Refresh Feed
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      ) : events.length === 0 ? (
        <div className="bg-white rounded-[10px] border border-[#E0E1F5] p-12 text-center shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <ShieldAlert className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-800">Clean Proctoring Record</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            No integrity flags or fullscreen exits reported for this assessment session.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[10px] border border-[#E0E1F5] bg-white shadow-[0_4px_16px_-2px_rgba(15,23,42,0.06),0_1px_4px_0_rgba(15,23,42,0.04)]">
          <table className="min-w-full divide-y divide-slate-200/80">
            <thead className="bg-[#F7F8FC]/80">
              <tr>
                {['Timestamp', 'Candidate', 'Employee ID', 'Violation Type', 'Severity', 'Evidence', 'Security Log / Reason'].map((h) => (
                  <th key={h} className="px-5 py-3.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {events.map((evt, idx) => {
                const dateStr = evt.createdAt || evt.timestamp;
                const timeFormatted = dateStr ? new Date(dateStr).toLocaleTimeString() : '—';
                const reasonText = evt.details?.reason || (typeof evt.details === 'string' ? evt.details : null);

                return (
                  <tr key={evt.id || evt._id || idx} className="hover:bg-[#F7F8FC]/70 transition-colors">
                    <td className="px-5 py-3.5 text-xs text-slate-500 font-poppins tabular-nums whitespace-nowrap">
                      {timeFormatted}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-slate-900">
                      {evt.userName || evt.userId}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-poppins tabular-nums text-slate-600">
                      {evt.userRoll || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-bold text-slate-900">
                      {formatViolationType(evt.type)}
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <Badge
                        color={
                          evt.severity === 'high' || evt.severity === 'critical'
                            ? 'red'
                            : evt.severity === 'low'
                              ? 'gray'
                              : 'yellow'
                        }
                        dot
                      >
                        {evt.severity || 'medium'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <div className="flex items-center gap-2">
                        {evt.evidenceUrl ? (
                          <a href={resolveMediaUrl(evt.evidenceUrl)} target="_blank" rel="noreferrer" title="View screenshot">
                            <img
                              src={resolveMediaUrl(evt.evidenceUrl)}
                              alt="Evidence"
                              className="w-10 h-7 rounded border border-slate-200 object-cover hover:scale-110 transition-transform"
                            />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                        {evt.clipUrl && (
                          <a
                            href={resolveMediaUrl(evt.clipUrl)}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] font-bold text-[#3760F8] hover:underline whitespace-nowrap"
                          >
                            Clip
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 max-w-xs truncate">
                      {reasonText || (evt.details && Object.keys(evt.details).length > 0 ? JSON.stringify(evt.details) : 'Integrity check violation recorded')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
