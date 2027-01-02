'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { contestsApi } from '@/lib/api';
import { Table } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { BarChart3, Search, FileSpreadsheet } from 'lucide-react';

interface Contest {
  _id: string;
  id?: string;
  title: string;
  status: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export default function ReportsHubPage() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [selectedEventId, setSelectedEventId] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['reports-contests', search],
    queryFn: () => contestsApi.list({ search, limit: 50 }),
  });

  const { data: allContestsData } = useQuery({
    queryKey: ['reports-all-contests'],
    queryFn: () => contestsApi.list({ limit: 100 }),
  });

  const contests: Contest[] = (data as { data?: Contest[] })?.data || (Array.isArray(data) ? data : []);
  const allContests: Contest[] =
    (allContestsData as { data?: Contest[] })?.data || (Array.isArray(allContestsData) ? allContestsData : []);

  const columns = [
    {
      key: 'title',
      header: 'Contest',
      render: (c: Contest) => (
        <div>
          <span className="font-bold text-slate-900 text-xs tracking-tight block">{c.title}</span>
          <span className="text-[11px] font-poppins tabular-nums text-slate-400">ID: {(c._id || c.id || '').slice(-6)}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (c: Contest) => (
        <Badge color={c.status === 'live' ? 'green' : c.status === 'scheduled' ? 'blue' : 'gray'}>
          {c.status.toUpperCase()}
        </Badge>
      ),
    },
    {
      key: 'timing',
      header: 'Window',
      render: (c: Contest) => (
        <div className="text-xs text-slate-600 space-y-0.5">
          <p>Duration: {c.durationMinutes} mins</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Reports Action',
      render: (c: Contest) => {
        const targetId = c._id || c.id;
        return (
          <Link href={`/reports/${targetId}`}>
            <Button size="sm" variant="outline" leftIcon={<BarChart3 className="w-3.5 h-3.5 text-[#3760F8]" />}>
              Open Analytics Report
            </Button>
          </Link>
        );
      },
    },
  ];

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Analytics &amp; Scorecard Reports</h1>
          <p className="text-xs text-slate-500 mt-1">
            Access cohort percentile charts, section score distributions, and export official executive evaluation summaries
          </p>
        </div>
      </div>

      {/* Event Selector Dropdown + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="w-full sm:w-80">
          <Select
            aria-label="Select event for report"
            selectSize="sm"
            value={selectedEventId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedEventId(id);
              if (id) router.push(`/reports/${id}`);
            }}
          >
            <option value="">Select an event to open report...</option>
            {allContests.map((c) => {
              const id = c._id || c.id || '';
              return (
                <option key={id} value={id}>
                  {c.title}
                </option>
              );
            })}
          </Select>
        </div>
        <div className="w-full sm:max-w-md flex-1">
          <Input
            placeholder="Filter contests..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Main Table */}
      <Table
        columns={columns}
        data={contests}
        loading={isLoading}
        rowKey={(c) => c._id || c.id || ''}
        emptyMessage="No contests available for reporting."
      />
    </div>
  );
}
