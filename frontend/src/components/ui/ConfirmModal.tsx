import { useState, useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';

export interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  loading?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Batal',
  variant = 'danger',
  loading = false,
  requireReason = false,
  reasonLabel = 'Alasan',
  reasonPlaceholder = 'Tulis alasan tindakan ini...',
}: ConfirmModalProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setError('');
    }
  }, [open]);

  const handleConfirm = async () => {
    if (requireReason && !reason.trim()) {
      setError(`${reasonLabel} wajib diisi.`);
      return;
    }
    setError('');
    await onConfirm(requireReason ? reason.trim() : undefined);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      hideClose={loading}
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={variant} onClick={handleConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="flex gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
            variant === 'danger' ? 'bg-red-50 text-[#EF4444]' : 'bg-[#EFF6FF] text-[#0A56C8]'
          }`}
        >
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="flex-1 text-sm text-[#475569] leading-relaxed">{description}</div>
      </div>

      {requireReason && (
        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
            {reasonLabel} <span className="text-[#EF4444]">*</span>
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError('');
            }}
            placeholder={reasonPlaceholder}
            className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0A56C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15"
          />
          {error && <p className="mt-1 text-xs font-medium text-[#EF4444]">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
