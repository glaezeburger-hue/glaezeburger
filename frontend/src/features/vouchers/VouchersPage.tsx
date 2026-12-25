import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, TicketPercent, Trash2 } from 'lucide-react';
import { catalogApi } from '@/api/endpoints';
import type { Voucher } from '@/types/api';
import { formatDate, formatRupiah } from '@/lib/format';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';

export function VouchersPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const toast = useUiStore((s) => s.toast);
  const canManage = isOwnerRole(user);

  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Voucher | null>(null);
  const [saving, setSaving] = useState(false);

  const [code, setCode] = useState('');
  const [rewardType, setRewardType] = useState<'percentage' | 'nominal'>('percentage');
  const [rewardValue, setRewardValue] = useState('10');
  const [minPurchase, setMinPurchase] = useState('0');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [quota, setQuota] = useState('');

  const query = useQuery({
    queryKey: ['vouchers', page],
    queryFn: () => catalogApi.vouchers(page, 20),
  });

  const handleSave = async () => {
    if (!code.trim()) {
      toast({ type: 'error', title: 'Kode voucher wajib diisi' });
      return;
    }
    setSaving(true);
    try {
      await catalogApi.storeVoucher({
        code: code.trim().toUpperCase(),
        reward_type: rewardType,
        reward_value: Number(rewardValue || 0),
        min_purchase: Number(minPurchase || 0),
        max_discount: maxDiscount ? Number(maxDiscount) : null,
        quota: quota ? Number(quota) : null,
        is_active: true,
      });
      setFormOpen(false);
      setCode('');
      setRewardValue('10');
      setMinPurchase('0');
      setMaxDiscount('');
      setQuota('');
      queryClient.invalidateQueries({ queryKey: ['vouchers'] });
      toast({ type: 'success', title: 'Voucher berhasil dibuat' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal membuat voucher',
        message: err instanceof Error ? err.message : 'Periksa data voucher.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await catalogApi.deleteVoucher(deleteTarget.id);
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['vouchers'] });
      toast({ type: 'info', title: 'Voucher berhasil dihapus' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menghapus voucher',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Voucher</h1>
            <p className="text-xs text-[#64748B]">
              {canManage
                ? 'Buat dan kelola kode promo (khusus Owner & Super Owner).'
                : 'Daftar voucher aktif yang dapat digunakan di layar Kasir.'}
            </p>
          </div>
          {canManage && (
            <Button onClick={() => setFormOpen(true)}>
              <Plus className="h-4 w-4" />
              Buat Voucher
            </Button>
          )}
        </div>

        {query.isLoading ? (
          <PageLoader />
        ) : !(query.data?.data.length) ? (
          <EmptyState icon={<TicketPercent className="h-6 w-6" />} title="Belum ada voucher" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {query.data.data.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-col rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-lg bg-[#EFF6FF] px-2.5 py-1 text-sm font-bold tracking-wide text-[#0A56C8]">
                      {v.code}
                    </span>
                    <Badge variant={v.is_active ? 'success' : 'default'}>
                      {v.is_active ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>

                  <p className="mt-3 text-lg font-bold text-[#0F172A] tabular-nums">
                    {v.reward_type === 'percentage'
                      ? `Diskon ${v.reward_value}%`
                      : v.reward_type === 'free_item'
                      ? `Gratis ${v.free_product_name || 'Item'}`
                      : `Potongan ${formatRupiah(v.reward_value)}`}
                  </p>
                  <div className="mt-2 space-y-1 text-xs text-[#64748B] tabular-nums">
                    <p>Min. belanja: {formatRupiah(v.min_purchase)}</p>
                    {v.quota !== null && (
                      <p>
                        Terpakai: {v.used_count} / {v.quota}
                      </p>
                    )}
                    {v.valid_until && <p>Berlaku s/d {formatDate(v.valid_until)}</p>}
                  </div>

                  {canManage && (
                    <div className="mt-auto flex justify-end pt-3">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[#EF4444] hover:bg-red-50"
                        onClick={() => setDeleteTarget(v)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <Pagination meta={query.data.meta} onPageChange={setPage} />
          </>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Buat Voucher Baru"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>Batal</Button>
            <Button loading={saving} onClick={handleSave}>Simpan Voucher</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <Input
            label="Kode Voucher"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Contoh: GLAEZE10"
          />
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Jenis Diskon</label>
            <select
              value={rewardType}
              onChange={(e) => setRewardType(e.target.value as 'percentage' | 'nominal')}
              className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
            >
              <option value="percentage">Persentase (%)</option>
              <option value="nominal">Nominal (Rp)</option>
            </select>
          </div>
          <Input
            type="number"
            min={0}
            label={rewardType === 'percentage' ? 'Nilai Persen (%)' : 'Nilai Potongan (Rp)'}
            value={rewardValue}
            onChange={(e) => setRewardValue(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              type="number"
              min={0}
              label="Min. Belanja (Rp)"
              value={minPurchase}
              onChange={(e) => setMinPurchase(e.target.value)}
            />
            <Input
              type="number"
              min={1}
              label="Kuota (Opsional)"
              value={quota}
              onChange={(e) => setQuota(e.target.value)}
            />
          </div>
          {rewardType === 'percentage' && (
            <Input
              type="number"
              min={0}
              label="Maks. Diskon (Rp, Opsional)"
              value={maxDiscount}
              onChange={(e) => setMaxDiscount(e.target.value)}
            />
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Hapus Voucher ${deleteTarget?.code ?? ''}?`}
        description="Voucher tidak lagi dapat digunakan oleh kasir setelah dihapus."
        confirmLabel="Ya, Hapus"
        loading={saving}
      />
    </div>
  );
}
