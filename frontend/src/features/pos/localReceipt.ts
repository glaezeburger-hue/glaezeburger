import { db } from '@/db/schema';
import { getItemUnitPrice } from '@/stores/cartStore';
import { formatDateTime } from '@/lib/format';
import type {
  AppSettings,
  Branch,
  CartItem,
  CheckoutPayload,
  ReceiptPayload,
} from '@/types/api';

function jakartaDateCompact(): string {
  const now = new Date();
  const jakarta = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${jakarta.getFullYear()}${pad(jakarta.getMonth() + 1)}${pad(jakarta.getDate())}`;
}

/**
 * Generates sequential temporary invoice numbers for offline orders:
 *   OFF-{BRANCH_CODE}-{YYYYMMDD}-{001}
 * Stored atomically inside IndexedDB `db.meta`.
 */
export async function generateLocalOfflineInvoice(branchCode?: string | null): Promise<string> {
  const code = (branchCode || 'POS').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'POS';
  const dateStr = jakartaDateCompact();
  const key = `off_seq_${code}_${dateStr}`;

  let nextSeq = 1;
  await db.transaction('rw', db.meta, async () => {
    const existing = await db.meta.get(key);
    const current = typeof existing?.value === 'number' ? existing.value : 0;
    nextSeq = current + 1;
    await db.meta.put({
      key,
      value: nextSeq,
      updatedAt: new Date().toISOString(),
    });
  });

  return `OFF-${code}-${dateStr}-${String(nextSeq).padStart(3, '0')}`;
}

export function buildLocalReceiptPayload(params: {
  localInvoice: string;
  payload: CheckoutPayload;
  items: CartItem[];
  totals: {
    subtotal: number;
    discountAmount: number;
    voucherDiscountAmount: number;
    netSales: number;
    taxAmount: number;
    total: number;
  };
  taxRate: number;
  cashierName: string;
  branch: Branch | null;
  settings: Partial<AppSettings> | null;
}): ReceiptPayload {
  const { localInvoice, payload, items, totals, taxRate, cashierName, branch, settings } = params;
  const isCash = payload.payment_method === 'Cash';
  const cashReceived = isCash
    ? payload.cash_received !== null && payload.cash_received !== undefined && payload.cash_received > 0
      ? payload.cash_received
      : totals.total
    : null;
  const changeAmount =
    isCash && cashReceived !== null && cashReceived >= totals.total
      ? Math.round(cashReceived - totals.total)
      : 0;

  const branchObj: Branch = branch ?? {
    id: 0,
    name: 'Glaeze Burger',
    code: 'POS',
    address: '',
    city: '',
    receipt_header: 'Street Smash Burger',
    receipt_footer: 'Terima kasih sudah mampir!',
    receipt_instagram: '@glaezeburger',
    receipt_tiktok: '@glaezeburger',
  };

  return {
    id: 0,
    invoice_number: localInvoice,
    local_invoice: localInvoice,
    server_invoice: null,
    is_offline_temp: true,
    customer_name: payload.customer_name ?? null,
    created_at: formatDateTime(payload.client_created_at),
    created_at_iso: payload.client_created_at,
    cashier: cashierName || 'Kasir',
    order_channel: payload.order_channel ?? 'takeaway',
    subtotal: totals.subtotal,
    discount_amount: totals.discountAmount,
    voucher_code: payload.voucher_code ?? null,
    voucher_discount_amount: totals.voucherDiscountAmount,
    net_sales: totals.netSales,
    tax_rate: payload.apply_tax ? taxRate : 0,
    tax_amount: totals.taxAmount,
    total_amount: totals.total,
    payment_method: payload.payment_method,
    payment_status: isCash ? 'Paid' : 'Pending',
    payment_provider: isCash ? 'cash' : 'qris_static_manual',
    payment_reference: localInvoice,
    cash_received: cashReceived,
    change_amount: changeAmount,
    brand_name: settings?.brand_name || 'Glaeze Burger',
    logo_url: settings?.logo_url || '/spa/brand/glaeze-logo.png',
    receipt_options: {
      show_logo: settings?.receipt_show_logo ?? true,
      show_notes: settings?.receipt_show_notes ?? true,
      show_social: settings?.receipt_show_social ?? true,
      show_cashier: settings?.receipt_show_cashier ?? true,
      paper_width: settings?.receipt_paper_width ?? '58mm',
      copies: settings?.receipt_copies ?? 1,
      auto_print: settings?.receipt_auto_print ?? false,
    },
    branch: branchObj,
    branch_name: branchObj.name,
    branch_address: branchObj.address || '',
    branch_city: branchObj.city || '',
    receipt_header: branchObj.receipt_header || 'Street Smash Burger',
    receipt_footer: branchObj.receipt_footer || 'Terima kasih sudah mampir!',
    receipt_instagram: branchObj.receipt_instagram || '@glaezeburger',
    receipt_tiktok: branchObj.receipt_tiktok || '@glaezeburger',
    items: items.map((item) => {
      const unitPrice = getItemUnitPrice(item);
      return {
        product_name: item.productName,
        quantity: item.quantity,
        price: unitPrice,
        cost_price: 0,
        subtotal: unitPrice * item.quantity,
        notes: item.notes || null,
        variations: item.variations.map((v) => ({
          group: v.groupName,
          option: v.shortName || v.optionName,
          price_modifier: v.priceModifier,
        })),
        addons: item.addons.map((a) => ({
          name: a.name,
          price: a.price,
          quantity: a.quantity,
        })),
      };
    }),
  };
}
