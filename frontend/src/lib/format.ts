import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRupiah(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return 'Rp 0';
  const rounded = Math.round(num);
  const absFormatted = new Intl.NumberFormat('id-ID').format(Math.abs(rounded));
  return rounded < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

export function formatNumber(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('id-ID').format(num);
}

export function formatCompactRupiah(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(1).replace('.0', '')}jt`;
  }
  if (Math.abs(amount) >= 1_000) {
    return `${Math.round(amount / 1_000)}rb`;
  }
  return String(Math.round(amount));
}

export function formatTime(isoString: string | null | undefined): string {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  });
}

export function formatDateTime(isoString: string | null | undefined): string {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  });
}

export function formatDate(dateString: string | null | undefined): string {
  if (!dateString) return '-';
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return dateString;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });
}

export function nowJakartaIso(): string {
  const now = new Date();
  const jakarta = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${jakarta.getFullYear()}-${pad(jakarta.getMonth() + 1)}-${pad(jakarta.getDate())}T${pad(
    jakarta.getHours()
  )}:${pad(jakarta.getMinutes())}:${pad(jakarta.getSeconds())}+07:00`;
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function translateChannel(channel: string | null | undefined): string {
  switch (channel) {
    case 'dine_in':
      return 'Dine-in';
    case 'takeaway':
      return 'Takeaway';
    case 'gofood':
      return 'GoFood';
    case 'grabfood':
      return 'GrabFood';
    case 'shopeefood':
      return 'ShopeeFood';
    default:
      return 'Kasir';
  }
}

export function translatePaymentStatus(status: string): string {
  switch (status) {
    case 'Paid':
      return 'Lunas';
    case 'Pending':
      return 'Menunggu Bayar';
    case 'Voided':
      return 'Dibatalkan';
    case 'Expired':
      return 'Kedaluwarsa';
    default:
      return status;
  }
}

export function normalizeStockStatus(
  status: string | null | undefined,
  stock?: number,
  threshold?: number
): 'out_of_stock' | 'low_stock' | 'in_stock' {
  const normalized = String(status ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');

  if (normalized === 'out_of_stock' || (typeof stock === 'number' && stock <= 0)) {
    return 'out_of_stock';
  }
  if (
    normalized === 'low_stock' ||
    (typeof stock === 'number' && typeof threshold === 'number' && stock <= threshold)
  ) {
    return 'low_stock';
  }
  return 'in_stock';
}

export function formatQrisReceiptStatus(status: string | null | undefined): string {
  switch (status) {
    case 'Paid':
      return 'LUNAS (QRIS)';
    case 'Voided':
      return 'DIBATALKAN (VOID)';
    case 'Expired':
      return 'KEDALUWARSA';
    default:
      return 'MENUNGGU BAYAR';
  }
}
