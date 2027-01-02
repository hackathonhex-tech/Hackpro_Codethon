'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { companiesApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/apiClient';
import { Table } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAdminAuthStore } from '@/store/adminAuthStore';
import { Building2, Plus, Edit2, Trash2, AlertCircle, CheckCircle2 } from 'lucide-react';

interface Company {
  _id?: string;
  id?: string;
  name: string;
  slug?: string;
  description?: string;
  isActive?: boolean;
  createdAt?: string;
}

export default function CompaniesPage() {
  const qc = useQueryClient();
  const { isSuperAdmin } = useAdminAuthStore();

  const [showCreate, setShowCreate] = useState(false);
  const [editCompany, setEditCompany] = useState<Company | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const { data: companiesData, isLoading } = useQuery({
    queryKey: ['companies'],
    queryFn: companiesApi.list,
  });

  const companies: Company[] = Array.isArray(companiesData)
    ? companiesData
    : (companiesData as any)?.data || [];

  const createMutation = useMutation({
    mutationFn: () =>
      companiesApi.create({
        name: form.name.trim(),
        description: form.description.trim() || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['companies'] });
      setShowCreate(false);
      setForm({ name: '', description: '' });
      setErrorMsg(null);
      setSuccessMsg('Company created successfully');
      setTimeout(() => setSuccessMsg(null), 4000);
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to create company'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: (id: string) =>
      companiesApi.update(id, {
        name: form.name.trim(),
        description: form.description.trim() || '',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['companies'] });
      setEditCompany(null);
      setForm({ name: '', description: '' });
      setErrorMsg(null);
      setSuccessMsg('Company updated successfully');
      setTimeout(() => setSuccessMsg(null), 4000);
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to update company'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => companiesApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['companies'] });
      setDeleteId(null);
      setSuccessMsg('Company deleted successfully');
      setTimeout(() => setSuccessMsg(null), 4000);
    },
    onError: (err: any) => {
      setErrorMsg(getErrorMessage(err, 'Failed to delete company'));
      setDeleteId(null);
    },
  });

  const openCreate = () => {
    setErrorMsg(null);
    setForm({ name: '', description: '' });
    setShowCreate(true);
  };

  const openEdit = (company: Company) => {
    setErrorMsg(null);
    setEditCompany(company);
    setForm({ name: company.name || '', description: company.description || '' });
  };

  const columns = [
    {
      key: 'name',
      header: 'Company Name',
      render: (c: Company) => (
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <span className="font-semibold text-slate-900 text-sm block tracking-tight">{c.name}</span>
            {c.slug && <span className="text-[11px] text-slate-400 font-poppins">{c.slug}</span>}
          </div>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (c: Company) => (
        <span className="text-xs text-slate-600">{c.description || '—'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (c: Company) => (
        <Badge color={c.isActive !== false ? 'green' : 'red'} dot>
          {c.isActive !== false ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Operations',
      render: (c: Company) =>
        isSuperAdmin() ? (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => openEdit(c)} leftIcon={<Edit2 className="w-3.5 h-3.5" />}>
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
              onClick={() => setDeleteId(String(c.id || c._id || ''))}
              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Delete
            </Button>
          </div>
        ) : (
          <span className="text-xs text-slate-400">View Only</span>
        ),
    },
  ];

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-7xl mx-auto font-sans">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Companies</h1>
          <p className="text-xs text-slate-500 mt-1">
            Create and manage isolated client organizations (e.g. Dataxscape, Codethon, Demo) for roles, staff, and assessments
          </p>
        </div>
        {isSuperAdmin() && (
          <Button size="sm" onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
            Create Company
          </Button>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2.5 p-3.5 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-500 hover:text-rose-700 font-bold">
            &times;
          </button>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-[8px] bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      <Table
        columns={columns}
        data={companies}
        loading={isLoading}
        rowKey={(c) => String(c.id || c._id || c.name)}
        emptyMessage="No companies created yet. Click Create Company to add Dataxscape, Codethon, or Demo."
      />

      {/* Create Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create Company">
        <div className="space-y-4">
          {errorMsg && (
            <div className="flex items-center gap-2 p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          <Input
            label="Company Name *"
            placeholder="e.g. Dataxscape"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
          />
          <Input
            label="Description (optional)"
            placeholder="Brief description of this organization"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          <div className="flex gap-2.5 justify-end pt-2">
            <Button variant="outline" size="sm" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => createMutation.mutate()}
              loading={createMutation.isPending}
              disabled={!form.name.trim()}
            >
              Create Company
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Modal */}
      <Modal open={!!editCompany} onClose={() => setEditCompany(null)} title="Edit Company">
        <div className="space-y-4">
          {errorMsg && (
            <div className="flex items-center gap-2 p-3 rounded-[8px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          <Input
            label="Company Name *"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
          />
          <Input
            label="Description (optional)"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          <div className="flex gap-2.5 justify-end pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditCompany(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => editCompany && updateMutation.mutate(String(editCompany.id || editCompany._id))}
              loading={updateMutation.isPending}
              disabled={!form.name.trim()}
            >
              Save Changes
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
        loading={deleteMutation.isPending}
        title="Delete Company"
        message="Are you sure you want to delete this company? Roles and staff assigned to it will remain in the database."
        confirmLabel="Delete Company"
        danger
      />
    </div>
  );
}
