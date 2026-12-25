import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import { adminApi } from '@/api/endpoints';
import type { User, UserRole } from '@/types/api';
import { cn, formatDateTime } from '@/lib/format';
import { isSuperOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';
import { BranchesPage } from './BranchesPage';

type AdminTab = 'users' | 'branches';

function roleLabel(role: UserRole): string {
  switch (role) {
    case 'super_owner':
      return 'Super Owner';
    case 'owner':
      return 'Owner';
    case 'kitchen':
      return 'Dapur';
    default:
      return 'Kasir';
  }
}

export function UsersPage() {
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const availableBranches = useAuthStore((s) => s.availableBranches);
  const isSuper = isSuperOwnerRole(currentUser);
  const toast = useUiStore((s) => s.toast);

  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: AdminTab =
    isSuper && searchParams.get('tab') === 'branches' ? 'branches' : 'users';
  const setActiveTab = (next: AdminTab) => {
    setSearchParams(next === 'users' ? {} : { tab: next }, { replace: true });
  };
  const [branchCreateSignal, setBranchCreateSignal] = useState(0);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('cashier');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin-users', page, search, roleFilter, statusFilter],
    queryFn: () =>
      adminApi.users({
        page,
        per_page: 15,
        search: search.trim() || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  const openCreate = () => {
    setEditing(null);
    setName('');
    setEmail('');
    setPassword('');
    setRole('cashier');
    setBranchId(
      currentUser?.branch_id
        ? String(currentUser.branch_id)
        : availableBranches[0]
        ? String(availableBranches[0].id)
        : ''
    );
    setStatus(true);
    setModalOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setName(u.name);
    setEmail(u.email);
    setPassword('');
    setRole(u.role);
    setBranchId(u.branch_id ? String(u.branch_id) : '');
    setStatus(u.status);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !email.trim() || !branchId) {
      toast({ type: 'error', title: 'Lengkapi data', message: 'Nama, email, dan cabang wajib diisi.' });
      return;
    }
    if (!editing && password.length < 8) {
      toast({ type: 'error', title: 'Password terlalu pendek', message: 'Minimal 8 karakter untuk akun baru.' });
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await adminApi.updateUser(editing.id, {
          name: name.trim(),
          email: email.trim(),
          ...(password.trim() ? { password: password.trim() } : {}),
          role,
          branch_id: Number(branchId),
          status,
        });
        toast({
          type: 'success',
          title: 'Akun diperbarui',
          message: !status ? 'Seluruh sesi & token pengguna otomatis dicabut.' : undefined,
        });
      } else {
        await adminApi.storeUser({
          name: name.trim(),
          email: email.trim(),
          password: password.trim(),
          role,
          branch_id: Number(branchId),
        });
        toast({ type: 'success', title: 'Akun baru berhasil dibuat' });
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan akun',
        message: err instanceof Error ? err.message : 'Periksa kembali input.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await adminApi.deleteUser(deleteTarget.id);
      toast({ type: 'success', title: 'Akun dinonaktifkan' });
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      toast({ type: 'error', title: 'Gagal menghapus akun', message: err instanceof Error ? err.message : '' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
              {isSuper ? 'Akun & Cabang' : 'Kelola Akun'}
            </h1>
            <p className="text-xs text-[#64748B]">
              {isSuper
                ? 'Atur akses staff/owner serta kelola daftar outlet dan identitas struk thermal per cabang.'
                : 'Atur akses staff, kasir, dan owner. Menonaktifkan akun otomatis mencabut semua token login aktif.'}
            </p>
          </div>
          {activeTab === 'users' ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Tambah Akun
            </Button>
          ) : (
            <Button onClick={() => setBranchCreateSignal((n) => n + 1)}>
              <Plus className="h-4 w-4" />
              Tambah Cabang
            </Button>
          )}
        </div>

        {isSuper && (
          <div className="no-scrollbar flex w-fit max-w-full gap-1.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1">
            {(
              [
                { id: 'users', label: 'Kelola Akun' },
                { id: 'branches', label: 'Cabang' },
              ] as Array<{ id: AdminTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  'min-h-[38px] shrink-0 rounded-lg px-4 text-xs font-semibold transition-colors',
                  activeTab === t.id
                    ? 'bg-[#0A56C8] text-white shadow-sm'
                    : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'branches' ? (
          <BranchesPage embedded createSignal={branchCreateSignal} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full min-w-0 sm:min-w-[220px] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama atau email..."
              className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-3 text-base focus:border-[#0A56C8] focus:outline-none sm:text-xs"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-base font-medium text-[#0F172A] sm:text-xs"
          >
            <option value="">Semua Role</option>
            {isSuper && <option value="super_owner">Super Owner</option>}
            <option value="owner">Owner</option>
            <option value="cashier">Kasir</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-base font-medium text-[#0F172A] sm:text-xs"
          >
            <option value="">Semua Status</option>
            <option value="true">Aktif</option>
            <option value="false">Nonaktif</option>
          </select>
        </div>

        {usersQuery.isLoading ? (
          <PageLoader />
        ) : !(usersQuery.data?.data.length) ? (
          <EmptyState icon={<Users className="h-6 w-6" />} title="Belum ada akun ditemukan" />
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="space-y-2.5 md:hidden">
              {usersQuery.data.data.map((u) => (
                <div
                  key={u.id}
                  className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0F172A]">{u.name}</p>
                      <p className="truncate text-[11px] text-[#64748B]">{u.email}</p>
                    </div>
                    <Badge variant={u.status ? 'success' : 'danger'}>
                      {u.status ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-2.5 text-xs">
                    <Badge variant={u.role === 'super_owner' || u.role === 'owner' ? 'primary' : 'default'}>
                      {roleLabel(u.role)}
                    </Badge>
                    <span className="text-[#475569]">
                      {u.branch ? `${u.branch.name} (${u.branch.code})` : 'Semua Cabang'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#64748B]">
                    Login terakhir: {u.last_login_at ? formatDateTime(u.last_login_at) : '-'}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button variant="outline" size="sm" className="flex-1" onClick={() => openEdit(u)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    {u.id !== currentUser?.id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="border border-red-200 text-[#EF4444] hover:bg-red-50"
                        onClick={() => setDeleteTarget(u)}
                        aria-label="Hapus akun"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Nama &amp; Email</th>
                    <th className="px-4 py-3 font-semibold">Role</th>
                    <th className="px-4 py-3 font-semibold">Cabang</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Login Terakhir</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                  {usersQuery.data.data.map((u) => (
                    <tr key={u.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F172A]">{u.name}</p>
                        <p className="text-[11px] text-[#64748B]">{u.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={u.role === 'super_owner' || u.role === 'owner' ? 'primary' : 'default'}>
                          {roleLabel(u.role)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[#475569]">
                        {u.branch ? `${u.branch.name} (${u.branch.code})` : 'Semua Cabang'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={u.status ? 'success' : 'danger'}>
                          {u.status ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[#64748B]">
                        {u.last_login_at ? formatDateTime(u.last_login_at) : '-'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => openEdit(u)}>
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          {u.id !== currentUser?.id && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-[#EF4444] hover:bg-red-50"
                              onClick={() => setDeleteTarget(u)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={usersQuery.data.meta} onPageChange={setPage} />
          </>
        )}
          </>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Akun Pengguna' : 'Tambah Akun Baru'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Batal</Button>
            <Button loading={saving} onClick={handleSave}>Simpan</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <Input label="Nama Lengkap" value={name} onChange={(e) => setName(e.target.value)} />
          <Input type="email" label="Email Login" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input
            type="password"
            label={editing ? 'Password Baru (Kosongkan jika tidak diubah)' : 'Password (Min. 8 karakter)'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
              >
                {isSuper && <option value="super_owner">Super Owner</option>}
                <option value="owner">Owner</option>
                <option value="cashier">Kasir</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Cabang</label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                disabled={!isSuper}
                className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm disabled:opacity-60"
              >
                {availableBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {editing && (
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#334155]">
              <input
                type="checkbox"
                checked={status}
                onChange={(e) => setStatus(e.target.checked)}
                className="h-4 w-4 rounded text-[#0A56C8]"
              />
              Akun aktif (dapat login ke POS)
            </label>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Nonaktifkan Akun "${deleteTarget?.name ?? ''}"?`}
        description="Akun akan di-soft-delete dan seluruh sesi/token aktif pengguna langsung dicabut."
        confirmLabel="Ya, Nonaktifkan"
        loading={saving}
      />
    </div>
  );
}
