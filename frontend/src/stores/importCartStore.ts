import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CartItem,
  OrderChannel,
  PaymentMethod,
  Product,
  SelectedAddon,
  SelectedVariation,
} from '@/types/api';
import { generateUuidV4 } from '@/lib/format';
import { buildCartSignature } from './cartStore';

export interface ImportCartItem extends CartItem {
  customUnitPrice: number | null;
}

export function getImportItemUnitPrice(item: ImportCartItem): number {
  if (item.customUnitPrice !== null && Number.isFinite(item.customUnitPrice)) {
    return Math.max(0, item.customUnitPrice);
  }
  const varDelta = item.variations.reduce((acc, v) => acc + v.priceModifier, 0);
  const addonTotal = item.addons.reduce((acc, a) => acc + a.price * a.quantity, 0);
  return Math.max(0, item.basePrice + varDelta + addonTotal);
}

function todayStr(): string {
  const now = new Date();
  const jakarta = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${jakarta.getFullYear()}-${pad(jakarta.getMonth() + 1)}-${pad(jakarta.getDate())}`;
}

interface ImportDraft {
  items: ImportCartItem[];
  transactionDate: string;
  transactionTime: string;
  customerName: string;
  orderChannel: OrderChannel;
  paymentMethod: PaymentMethod;
  platformCommission: number;
  deductStock: boolean;
  discountType: 'percentage' | 'nominal' | null;
  discountValue: number;
}

const emptyImportDraft = (): ImportDraft => ({
  items: [],
  transactionDate: todayStr(),
  transactionTime: '',
  customerName: '',
  orderChannel: 'takeaway',
  paymentMethod: 'Cash',
  platformCommission: 0,
  deductStock: false,
  discountType: null,
  discountValue: 0,
});

function pickImportDraft(s: ImportCartState): ImportDraft {
  return {
    items: s.items,
    transactionDate: s.transactionDate,
    transactionTime: s.transactionTime,
    customerName: s.customerName,
    orderChannel: s.orderChannel,
    paymentMethod: s.paymentMethod,
    platformCommission: s.platformCommission,
    deductStock: s.deductStock,
    discountType: s.discountType,
    discountValue: s.discountValue,
  };
}

interface ImportCartState extends ImportDraft {
  branchId: number | null;
  draftsByBranch: Record<string, ImportDraft>;
  syncBranchContext: (branchId: number | null) => void;

  addItem: (params: {
    product: Product;
    quantity?: number;
    variations?: SelectedVariation[];
    addons?: SelectedAddon[];
    notes?: string;
  }) => void;
  updateQty: (signature: string, delta: number) => void;
  updateNotes: (signature: string, notes: string) => void;
  updateCustomUnitPrice: (signature: string, price: number | null) => void;
  setTransactionDate: (date: string) => void;
  setTransactionTime: (time: string) => void;
  setCustomerName: (name: string) => void;
  setOrderChannel: (channel: OrderChannel) => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  setPlatformCommission: (amount: number) => void;
  setDeductStock: (deduct: boolean) => void;
  setDiscount: (type: 'percentage' | 'nominal' | null, value: number) => void;
  clearCart: () => void;
  resetAfterImport: () => void;

  getTotals: () => {
    itemCount: number;
    subtotal: number;
    discountAmount: number;
    total: number;
  };

  buildImportPayload: () => {
    idempotency_key: string;
    transaction_date: string;
    transaction_time: string | null;
    customer_name: string | null;
    payment_method: PaymentMethod;
    order_channel: OrderChannel;
    platform_commission_amount: number;
    deduct_stock: boolean;
    apply_tax: boolean;
    discount_type: 'percentage' | 'nominal' | null;
    discount_value: number | null;
    cart: Array<{
      id: number;
      quantity: number;
      custom_price: number | null;
      notes: string | null;
      variations: Record<string, { selected: number[] }>;
      addons: Array<{ id: number; quantity: number }>;
    }>;
  };
}

export const useImportCartStore = create<ImportCartState>()(
  persist(
    (set, get) => ({
      ...emptyImportDraft(),
      branchId: null,
      draftsByBranch: {},

      syncBranchContext: (nextBranchId) => {
        const state = get();
        if (state.branchId === nextBranchId) return;

        const nextDrafts = { ...state.draftsByBranch };
        if (state.branchId !== null) {
          nextDrafts[String(state.branchId)] = pickImportDraft(state);
        }
        const restored =
          nextBranchId !== null
            ? nextDrafts[String(nextBranchId)] ?? emptyImportDraft()
            : emptyImportDraft();

        set({
          ...restored,
          branchId: nextBranchId,
          draftsByBranch: nextDrafts,
        });
      },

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
                customUnitPrice: null,
              },
            ],
          });
        }
      },

      updateQty: (signature, delta) => {
        set({
          items: get()
            .items.map((item) =>
              item.signature === signature
                ? { ...item, quantity: Math.max(0, item.quantity + delta) }
                : item
            )
            .filter((item) => item.quantity > 0),
        });
      },

      updateNotes: (signature, notes) => {
        set({
          items: get().items.map((item) =>
            item.signature === signature ? { ...item, notes } : item
          ),
        });
      },

      updateCustomUnitPrice: (signature, price) => {
        set({
          items: get().items.map((item) =>
            item.signature === signature
              ? {
                  ...item,
                  customUnitPrice:
                    price !== null && Number.isFinite(price) && price >= 0
                      ? Math.round(price)
                      : null,
                }
              : item
          ),
        });
      },

      setTransactionDate: (transactionDate) => set({ transactionDate }),
      setTransactionTime: (transactionTime) => set({ transactionTime }),
      setCustomerName: (customerName) => set({ customerName }),
      setOrderChannel: (orderChannel) =>
        set((s) => ({
          orderChannel,
          platformCommission: ['gofood', 'grabfood', 'shopeefood'].includes(orderChannel)
            ? s.platformCommission
            : 0,
        })),
      setPaymentMethod: (paymentMethod) => set({ paymentMethod }),
      setPlatformCommission: (platformCommission) =>
        set({ platformCommission: Math.max(0, Number(platformCommission || 0)) }),
      setDeductStock: (deductStock) => set({ deductStock }),
      setDiscount: (discountType, discountValue) =>
        set({ discountType, discountValue: Math.max(0, Number(discountValue || 0)) }),

      clearCart: () =>
        set({
          items: [],
          customerName: '',
          platformCommission: 0,
          discountType: null,
          discountValue: 0,
        }),

      resetAfterImport: () =>
        set({
          items: [],
          customerName: '',
          transactionTime: '',
          platformCommission: 0,
          discountType: null,
          discountValue: 0,
        }),

      getTotals: () => {
        const state = get();
        const itemCount = state.items.reduce((acc, i) => acc + i.quantity, 0);
        const subtotal = state.items.reduce(
          (acc, i) => acc + getImportItemUnitPrice(i) * i.quantity,
          0
        );

        let discountAmount = 0;
        if (state.discountType === 'percentage') {
          discountAmount = Math.round(
            subtotal * (Math.min(100, Math.max(0, state.discountValue)) / 100)
          );
        } else if (state.discountType === 'nominal') {
          discountAmount = Math.round(Math.max(0, state.discountValue));
        }
        discountAmount = Math.min(discountAmount, subtotal);

        const total = Math.max(0, subtotal - discountAmount);
        return { itemCount, subtotal, discountAmount, total };
      },

      buildImportPayload: () => {
        const state = get();
        return {
          idempotency_key: generateUuidV4(),
          transaction_date: state.transactionDate,
          transaction_time: state.transactionTime.trim() || null,
          customer_name: state.customerName.trim() || null,
          payment_method: state.paymentMethod,
          order_channel: state.orderChannel,
          platform_commission_amount: state.platformCommission,
          deduct_stock: state.deductStock,
          apply_tax: false,
          discount_type: state.discountType,
          discount_value: state.discountType ? state.discountValue : null,
          cart: state.items.map((item) => {
            const variations: Record<string, { selected: number[] }> = {};
            for (const v of item.variations) {
              const key = String(v.groupId);
              if (!variations[key]) variations[key] = { selected: [] };
              variations[key].selected.push(v.optionId);
            }
            return {
              id: item.productId,
              quantity: item.quantity,
              custom_price: item.customUnitPrice,
              notes: item.notes.trim() || null,
              variations,
              addons: item.addons.map((a) => ({ id: a.id, quantity: a.quantity })),
            };
          }),
        };
      },
    }),
    {
      name: 'glaeze-pos-import-cart-v1',
      partialize: (s) => ({
        branchId: s.branchId,
        draftsByBranch: s.draftsByBranch,
        items: s.items,
        transactionDate: s.transactionDate,
        transactionTime: s.transactionTime,
        customerName: s.customerName,
        orderChannel: s.orderChannel,
        paymentMethod: s.paymentMethod,
        platformCommission: s.platformCommission,
        deductStock: s.deductStock,
        discountType: s.discountType,
        discountValue: s.discountValue,
      }),
    }
  )
);
