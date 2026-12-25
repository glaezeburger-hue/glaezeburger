import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { adminApi, authApi } from '@/api/endpoints';
import type { Branch } from '@/types/api';
import { formatNumber } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader } from '@/components/ui/Misc';

export function BranchesPage({
  embedded = false,
  createSignal = 0,
}: {
  embedded?: boolean;
  createSignal?: number;
} = {}) {
  const queryClient = useQueryClient();
  const setSession = useAuthStore((s) => s.setSession);
  const auth = useAuthStore();
  const toast = useUiStore((s) => s.toast);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [receiptHeader, setReceiptHeader] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('');
  const [receiptInstagram, setReceiptInstagram] = useState('');
  const [receiptTiktok, setReceiptTiktok] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Branch | null>(null);
  const lastCreateRef = useRef(createSignal);

  useEffect(() => {
    if (createSignal > 0 && createSignal !== lastCreateRef.current) {
      lastCreateRef.current = createSignal;
      openCreate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  const branchesQuery = useQuery({
    queryKey: ['admin-branches'],
    queryFn: async () => (await adminApi.branches()).data,
  });

  const refreshAuthBranches = async () => {
    try {
      const me = await authApi.me();
      if (auth.token) {
        setSession({
          token: auth.token,
          user: me.data.user,
          activeBranchId: typeof auth.activeBranchId === 'number' ? auth.activeBranchId : null,
          availableBranches: me.data.available_branches,
        });
      }
    } catch {
      // ignore
    }
  };

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCode('');
    setCity('');
    setPhone('');
    setAddress('');
    setReceiptHeader('Street Smash Burger');
    setReceiptFooter('Terima kasih sudah mampir!');
    setReceiptInstagram('@glaezeburger');
    setReceiptTiktok('@glaezeburger');
    setModalOpen(true);
  };

  const openEdit = (b: Branch) => {
    setEditing(b);
    setName(b.name);
    setCode(b.code);
    setCity(b.city || '');
    setPhone(b.phone || '');
    setAddress(b.address || '');
    setReceiptHeader(b.receipt_header || '');
    setReceiptFooter(b.receipt_footer || '');
    setReceiptInstagram(b.receipt_instagram || '');
    setReceiptTiktok(b.receipt_tiktok || '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !code.trim()) {
      toast({ type: 'error', title: 'Lengkapi data', message: 'Nama dan kode cabang wajib diisi.' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        city: city.trim() || undefined,
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        receipt_header: receiptHeader.trim() || undefined,
        receipt_footer: receiptFooter.trim() || undefined,
        receipt_instagram: receiptInstagram.trim() || undefined,
        receipt_tiktok: receiptTiktok.trim() || undefined,
      };
      if (editing) {
        await adminApi.updateBranch(editing.id, payload);
        toast({ type: 'success', title: 'Data cabang diperbarui' });
      } else {
        await adminApi.storeBranch(payload);
        toast({ type: 'success', title: 'Cabang baru ditambahkan' });
      }
      setModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['admin-branches'] });
      await refreshAuthBranches();
    } catch (err) {
      toast({ type: 'error', title: 'Gagal menyimpan cabang', message: err instanceof Error ? err.message : '' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (b: Branch) => {
    try {
      await adminApi.toggleBranch(b.id);
      toast({
        type: 'success',
        title: b.is_active ? `Cabang ${b.name} dinonaktifkan` : `Cabang ${b.name} diaktifkan`,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-branches'] });
      await refreshAuthBranches();
    } catch (err) {
      toast({ type: 'error', title: 'Gagal mengubah status cabang', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await adminApi.deleteBranch(deleteTarget.id);
      toast({ type: 'success', title: 'Cabang berhasil dihapus' });
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['admin-branches'] });
      await refreshAuthBranches();
    } catch (err) {
      toast({ type: 'error', title: 'Tidak dapat menghapus cabang', message: err instanceof Error ? err.message : '' });
    } finally {
      setSaving(false);
    }
  };

  const content = (
    <div className="space-y-4">
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Manajemen Cabang</h1>
            <p className="text-xs text-[#64748B]">
              Kelola daftar outlet, kode invoice, status aktif, serta identitas struk thermal 58mm per cabang.
            </p>
          </div>
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Tambah Cabang
          </Button>
        </div>
      )}

        {branchesQuery.isLoading ? (
          <PageLoader />
        ) : !(branchesQuery.data?.length) ? (
          <EmptyState icon={<Building2 className="h-6 w-6" />} title="Belum ada cabang" />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {branchesQuery.data.map((b) => (
              <div key={b.id} className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-[#0F172A]">{b.name}</h2>
                      <Badge variant="primary">{b.code}</Badge>
                      <Badge variant={b.is_active ? 'success' : 'danger'}>
                        {b.is_active ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[#64748B]">
                      {b.city || '-'} {b.phone ? `• ${b.phone}` : ''}
                    </p>
                    {b.address && <p className="mt-0.5 text-xs text-[#64748B]">{b.address}</p>}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl bg-[#F8FAFC] p-3 text-xs tabular-nums">
                  <div>
                    <p className="text-[11px] text-[#64748B]">Jumlah Staff</p>
                    <p className="font-bold text-[#0F172A]">{formatNumber(b.users_count ?? 0)} akun</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#64748B]">Total Transaksi</p>
                    <p className="font-bold text-[#0F172A]">{formatNumber(b.transactions_count ?? 0)} order</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => openEdit(b)}>
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleToggle(b)}>
                    <Power className="h-3.5 w-3.5" />
                    {b.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                  </Button>
                  {(b.transactions_count ?? 0) === 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[#EF4444] hover:bg-red-50"
                      onClick={() => setDeleteTarget(b)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Cabang' : 'Tambah Cabang Baru'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Batal</Button>
            <Button loading={saving} onClick={handleSave}>Simpan</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input label="Nama Cabang" value={name} onChange={(e) => setName(e.target.value)} placeholder="GLÆZE Bekasi" />
            </div>
            <Input label="Kode" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CNS" maxLength={10} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Kota" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bekasi" />
            <Input label="No. Telepon" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08..." />
          </div>
          <Input label="Alamat Lengkap" value={address} onChange={(e) => setAddress(e.target.value)} />

          <div className="border-t border-[#F1F5F9] pt-3 space-y-3">
            <p className="text-xs font-bold text-[#0F172A]">Identitas Struk Thermal (58mm)</p>
            <Input label="Header Struk" value={receiptHeader} onChange={(e) => setReceiptHeader(e.target.value)} />
            <Input label="Footer Struk" value={receiptFooter} onChange={(e) => setReceiptFooter(e.target.value)} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input label="Instagram" value={receiptInstagram} onChange={(e) => setReceiptInstagram(e.target.value)} />
              <Input label="TikTok" value={receiptTiktok} onChange={(e) => setReceiptTiktok(e.target.value)} />
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Hapus Cabang "${deleteTarget?.name ?? ''}"?`}
        description="Cabang yang sudah memiliki riwayat transaksi tidak bisa dihapus (gunakan nonaktifkan)."
        confirmLabel="Ya, Hapus"
        loading={saving}
      />
    </div>
  );

  if (embedded) return content;

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl">{content}</div>
    </div>
  );
}
