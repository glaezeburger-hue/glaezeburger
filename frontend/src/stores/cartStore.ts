import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CartItem,
  CheckoutPayload,
  OrderChannel,
  PaymentMethod,
  Product,
  SelectedAddon,
  SelectedVariation,
} from '@/types/api';
import { generateUuidV4, nowJakartaIso } from '@/lib/format';

export function buildCartSignature(
  productId: number,
  variations: SelectedVariation[],
  addons: SelectedAddon[],
  notes: string
): string {
  const varKey = [...variations]
    .map((v) => `${v.groupId}:${v.optionId}`)
    .sort()
    .join(',');
  const addonKey = [...addons]
    .filter((a) => a.quantity > 0)
    .map((a) => `${a.id}x${a.quantity}`)
    .sort()
    .join(',');
  return `${productId}|v:${varKey}|a:${addonKey}|n:${notes.trim()}`;
}

export function getItemUnitPrice(item: CartItem): number {
  const varDelta = item.variations.reduce((acc, v) => acc + v.priceModifier, 0);
  const addonTotal = item.addons.reduce((acc, a) => acc + a.price * a.quantity, 0);
  return Math.max(0, item.basePrice + varDelta + addonTotal);
}

interface CartDraft {
  items: CartItem[];
  customerName: string;
  orderChannel: OrderChannel;
  paymentMethod: PaymentMethod;
  cashReceived: number | null;
  applyTax: boolean;
  discountType: 'percentage' | 'nominal' | null;
  discountValue: number;
  voucherCode: string | null;
  voucherDiscount: number;
}

const emptyDraft = (): CartDraft => ({
  items: [],
  customerName: '',
  orderChannel: 'takeaway',
  paymentMethod: 'Cash',
  cashReceived: null,
  applyTax: false,
  discountType: null,
  discountValue: 0,
  voucherCode: null,
  voucherDiscount: 0,
});

function pickDraft(s: CartState): CartDraft {
  return {
    items: s.items,
    customerName: s.customerName,
    orderChannel: s.orderChannel,
    paymentMethod: s.paymentMethod,
    cashReceived: s.cashReceived,
    applyTax: s.applyTax,
    discountType: s.discountType,
    discountValue: s.discountValue,
    voucherCode: s.voucherCode,
    voucherDiscount: s.voucherDiscount,
  };
}

interface CartState extends CartDraft {
  branchId: number | null;
  draftsByBranch: Record<string, CartDraft>;
  taxRate: number;
  syncBranchContext: (branchId: number | null) => void;
  setTaxRate: (rate: number) => void;
  addItem: (params: {
    product: Product;
    quantity?: number;
    variations?: SelectedVariation[];
    addons?: SelectedAddon[];
    notes?: string;
  }) => void;
  updateQty: (signature: string, delta: number) => void;
  updateNotes: (signature: string, notes: string) => void;
  removeItem: (signature: string) => void;
  setCustomerName: (name: string) => void;
  setOrderChannel: (channel: OrderChannel) => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  setCashReceived: (amount: number | null) => void;
  setApplyTax: (apply: boolean) => void;
  setDiscount: (type: 'percentage' | 'nominal' | null, value: number) => void;
  setVoucher: (code: string | null, discountAmount: number) => void;
  clearCart: () => void;
  getTotals: () => {
    itemCount: number;
    subtotal: number;
    discountAmount: number;
    voucherDiscountAmount: number;
    netSales: number;
    taxAmount: number;
    total: number;
    changeAmount: number;
  };
  buildCheckoutPayload: () => CheckoutPayload;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      ...emptyDraft(),
      branchId: null,
      draftsByBranch: {},
      taxRate: 10,

      syncBranchContext: (nextBranchId) => {
        const state = get();
        if (state.branchId === nextBranchId) return;

        const nextDrafts = { ...state.draftsByBranch };
        if (state.branchId !== null) {
          nextDrafts[String(state.branchId)] = pickDraft(state);
        }
        const restored =
          nextBranchId !== null ? nextDrafts[String(nextBranchId)] ?? emptyDraft() : emptyDraft();

        set({
          ...restored,
          branchId: nextBranchId,
          draftsByBranch: nextDrafts,
        });
      },

      setTaxRate: (rate) => set({ taxRate: Number.isFinite(rate) ? rate : 10 }),

      addItem: ({ product, quantity = 1, variations = [], addons = [], notes = '' }) => {
        const cleanAddons = addons.filter((a) => a.quantity > 0);
        const sig = buildCartSignature(product.id, variations, cleanAddons, notes);
        const items = get().items;
        const existing = items.find((i) => i.signature === sig);
        if (existing) {
          set({
            items: items.map((i) =>
              i.signature === sig ? { ...i, quantity: i.quantity + quantity } : i
            ),
          });
        } else {
          set({
            items: [
              ...items,
              {
                signature: sig,
                productId: product.id,
                productName: product.name,
                imageUrl: product.image_url,
                basePrice: product.selling_price,
                quantity,
                notes: notes.trim(),
                variations,
                addons: cleanAddons,
              },
            ],
          });
        }
      },

      updateQty: (signature, delta) => {
        const items = get()
          .items.map((item) =>
            item.signature === signature ? { ...item, quantity: item.quantity + delta } : item
          )
          .filter((item) => item.quantity > 0);
        set({ items });
      },

      updateNotes: (signature, notes) => {
        const trimmed = notes.slice(0, 255);
        set({
          items: get().items.map((item) =>
            item.signature === signature ? { ...item, notes: trimmed } : item
          ),
        });
      },

      removeItem: (signature) => {
        set({ items: get().items.filter((i) => i.signature !== signature) });
      },

      setCustomerName: (name) => set({ customerName: name.slice(0, 20) }),
      setOrderChannel: (channel) => set({ orderChannel: channel }),
      setPaymentMethod: (method) => set({ paymentMethod: method }),
      setCashReceived: (amount) => set({ cashReceived: amount }),
      setApplyTax: (apply) => set({ applyTax: apply }),
      setDiscount: (type, value) => set({ discountType: type, discountValue: Math.max(0, value) }),
      setVoucher: (code, discountAmount) =>
        set({ voucherCode: code, voucherDiscount: Math.max(0, discountAmount) }),

      clearCart: () => {
        const state = get();
        const nextDrafts = { ...state.draftsByBranch };
        if (state.branchId !== null) {
          nextDrafts[String(state.branchId)] = emptyDraft();
        }
        set({
          ...emptyDraft(),
          draftsByBranch: nextDrafts,
        });
      },

      getTotals: () => {
        const { items, discountType, discountValue, voucherDiscount, applyTax, taxRate, cashReceived } =
          get();
        const itemCount = items.reduce((acc, i) => acc + i.quantity, 0);
        const subtotal = items.reduce((acc, i) => acc + getItemUnitPrice(i) * i.quantity, 0);

        let discountAmount = 0;
        if (discountType === 'percentage') {
          const pct = Math.min(100, Math.max(0, discountValue));
          discountAmount = Math.round((subtotal * pct) / 100);
        } else if (discountType === 'nominal') {
          discountAmount = Math.min(subtotal, Math.max(0, Math.round(discountValue)));
        }

        const voucherDiscountAmount = Math.min(
          Math.max(0, subtotal - discountAmount),
          Math.round(voucherDiscount)
        );
        const netSales = Math.max(0, subtotal - discountAmount - voucherDiscountAmount);
        const taxAmount = applyTax ? Math.round((netSales * taxRate) / 100) : 0;
        const total = netSales + taxAmount;
        const changeAmount =
          cashReceived !== null && cashReceived >= total ? Math.round(cashReceived - total) : 0;

        return {
          itemCount,
          subtotal,
          discountAmount,
          voucherDiscountAmount,
          netSales,
          taxAmount,
          total,
          changeAmount,
        };
      },

      buildCheckoutPayload: () => {
        const state = get();
        const totals = state.getTotals();
        return {
          idempotency_key: generateUuidV4(),
          client_created_at: nowJakartaIso(),
          payment_method: state.paymentMethod,
          cash_received:
            state.paymentMethod === 'Cash'
              ? state.cashReceived !== null && state.cashReceived > 0
                ? state.cashReceived
                : totals.total
              : null,
          customer_name: state.customerName.trim() || null,
          order_channel: state.orderChannel,
          apply_tax: state.applyTax,
          discount_type: state.discountType,
          discount_value: state.discountType ? state.discountValue : null,
          voucher_code: state.voucherCode,
          cart: state.items.map((item) => {
            const variations: Record<string, { selected: number[] }> = {};
            for (const v of item.variations) {
              const k = String(v.groupId);
              if (!variations[k]) {
                variations[k] = { selected: [] };
              }
              variations[k].selected.push(v.optionId);
            }
            return {
              id: item.productId,
              quantity: item.quantity,
              notes: item.notes || null,
              variations,
              addons: item.addons.map((a) => ({ id: a.id, quantity: a.quantity })),
            };
          }),
        };
      },
    }),
    {
      name: 'glaeze-pos-cart-v1',
      partialize: (s) => ({
        branchId: s.branchId,
        draftsByBranch: s.draftsByBranch,
        items: s.items,
        customerName: s.customerName,
        orderChannel: s.orderChannel,
        paymentMethod: s.paymentMethod,
        cashReceived: s.cashReceived,
        applyTax: s.applyTax,
        discountType: s.discountType,
        discountValue: s.discountValue,
        voucherCode: s.voucherCode,
        voucherDiscount: s.voucherDiscount,
        taxRate: s.taxRate,
      }),
    }
  )
);
