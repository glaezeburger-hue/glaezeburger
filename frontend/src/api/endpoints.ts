import { apiRequest, apiRequestWithEtag } from './client';
import type {
  ApiMetaPagination,
  AppSettings,
  AuditLog,
  Branch,
  CheckoutPayload,
  DashboardSummary,
  Expense,
  FinanceOverview,
  KdsOrder,
  PosBootstrapPayload,
  PosStockPayload,
  ProfitLossReport,
  QrisCharge,
  RawMaterial,
  ReceiptPayload,
  Shift,
  ShiftSummary,
  StockMovement,
  Transaction,
  User,
  Voucher,
  Wastage,
} from '@/types/api';

function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const q = sp.toString();
  return q ? `?${q}` : '';
}

export const authApi = {
  login: (payload: { email: string; password: string; device_name?: string }) =>
    apiRequest<{
      token: string;
      token_type: string;
      user: User;
      active_branch_id: number | null;
      available_branches: Branch[];
    }>('/auth/login', { method: 'POST', body: payload, skipBranchHeader: true }),

  logout: () => apiRequest<null>('/auth/logout', { method: 'POST' }),

  me: () =>
    apiRequest<{
      user: User;
      active_branch_id: number | null;
      active_branch: Branch | null;
      available_branches: Branch[];
    }>('/me'),

  switchBranch: (branchId: number | 'all') =>
    apiRequest<{ active_branch_id: number | null; branch?: Branch; mode?: string }>('/branches/switch', {
      method: 'POST',
      body: { branch_id: branchId },
    }),

  getSettings: () => apiRequest<AppSettings>('/settings'),

  updateSettings: (payload: Partial<AppSettings> & { scope?: 'global' | 'branch' }) =>
    apiRequest<AppSettings>('/settings', { method: 'PUT', body: payload }),
};

export const posApi = {
  bootstrap: (etag?: string | null) => apiRequestWithEtag<PosBootstrapPayload>('/pos/bootstrap', etag),

  stock: (etag?: string | null) => apiRequestWithEtag<PosStockPayload>('/pos/stock', etag),

  checkout: (payload: CheckoutPayload) =>
    apiRequest<Transaction>('/pos/checkout', {
      method: 'POST',
      body: payload,
      headers: { 'Idempotency-Key': payload.idempotency_key },
    }),

  validateVoucher: (payload: {
    voucher_code: string;
    cart_subtotal: number;
    cart_items: Array<{ id: number }>;
  }) =>
    apiRequest<{
      voucher_code: string;
      reward_type: string;
      discount_amount: number;
    }>('/pos/vouchers/validate', { method: 'POST', body: payload }),

  generateQris: (transactionId: number) =>
    apiRequest<QrisCharge>('/pos/qris/generate', {
      method: 'POST',
      body: { transaction_id: transactionId },
    }),
};

export const transactionsApi = {
  list: (params: {
    page?: number;
    per_page?: number;
    search?: string;
    payment_method?: string;
    payment_status?: string;
    order_status?: string;
    order_channel?: string;
    date_from?: string;
    date_to?: string;
  }) =>
    apiRequest<Transaction[]>(`/transactions${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: Transaction[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  detail: (id: number) => apiRequest<Transaction>(`/transactions/${id}`),

  receiptData: (id: number) => apiRequest<ReceiptPayload>(`/transactions/${id}/receipt-data`),

  confirmPayment: (id: number, paymentReference?: string) =>
    apiRequest<Transaction>(`/transactions/${id}/confirm-payment`, {
      method: 'PATCH',
      body: paymentReference ? { payment_reference: paymentReference } : {},
    }),

  void: (id: number, reason: string) =>
    apiRequest<Transaction>(`/transactions/${id}/void`, {
      method: 'POST',
      body: { reason },
    }),
};

export const kdsApi = {
  orders: () => apiRequest<KdsOrder[]>('/kds/orders'),

  complete: (transactionId: number) =>
    apiRequest<{ id: number; order_status: string }>(`/kds/orders/${transactionId}/complete`, {
      method: 'POST',
    }),
};

export const shiftApi = {
  active: () => apiRequest<Shift | null>('/shifts/active'),

  open: (openingBalance: number) =>
    apiRequest<Shift>('/shifts/open', {
      method: 'POST',
      body: { opening_balance: openingBalance },
    }),

  summary: () => apiRequest<{ shift: Shift; summary: ShiftSummary }>('/shifts/summary'),

  addMovement: (payload: { type: 'in' | 'out'; amount: number; reason: string }) =>
    apiRequest<{ id: number; type: string; amount: number; reason: string; created_at: string }>(
      '/shifts/movements',
      { method: 'POST', body: payload }
    ),

  close: (payload: { closing_balance: number; notes?: string }) =>
    apiRequest<Shift>('/shifts/close', { method: 'POST', body: payload }),

  history: (page = 1, perPage = 10) =>
    apiRequest<Shift[]>(`/shifts/history${buildQuery({ page, per_page: perPage })}`) as Promise<{
      success: boolean;
      message: string;
      data: Shift[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  show: (id: number) => apiRequest<{ shift: Shift; summary: ShiftSummary }>(`/shifts/${id}`),
};

export const catalogApi = {
  rawMaterials: (params: { page?: number; per_page?: number; search?: string; low_stock_only?: boolean }) =>
    apiRequest<RawMaterial[]>(`/raw-materials${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: RawMaterial[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  stockMovements: (params: {
    page?: number;
    per_page?: number;
    type?: string;
    date_from?: string;
    date_to?: string;
  }) =>
    apiRequest<StockMovement[]>(`/stock-movements${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: StockMovement[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  vouchers: (page = 1, perPage = 20) =>
    apiRequest<Voucher[]>(`/vouchers${buildQuery({ page, per_page: perPage })}`) as Promise<{
      success: boolean;
      message: string;
      data: Voucher[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  storeVoucher: (payload: {
    code: string;
    reward_type: 'percentage' | 'nominal' | 'free_item';
    reward_value?: number;
    free_product_id?: number | null;
    min_purchase?: number;
    max_discount?: number | null;
    quota?: number | null;
    valid_from?: string | null;
    valid_until?: string | null;
    is_active: boolean;
  }) => apiRequest<Voucher>('/vouchers', { method: 'POST', body: payload }),

  updateVoucher: (
    id: number,
    payload: {
      code: string;
      reward_type: 'percentage' | 'nominal' | 'free_item';
      reward_value?: number;
      free_product_id?: number | null;
      min_purchase?: number;
      max_discount?: number | null;
      quota?: number | null;
      valid_from?: string | null;
      valid_until?: string | null;
      is_active: boolean;
    }
  ) => apiRequest<Voucher>(`/vouchers/${id}`, { method: 'PUT', body: payload }),

  deleteVoucher: (id: number) => apiRequest<null>(`/vouchers/${id}`, { method: 'DELETE' }),
};

export const financeApi = {
  dashboardSummary: () => apiRequest<DashboardSummary>('/dashboard/summary'),

  overview: (params: { period?: string; date_from?: string; date_to?: string }) =>
    apiRequest<FinanceOverview>(`/finance/overview${buildQuery(params)}`),

  profitLoss: (params: { period?: string; date_from?: string; date_to?: string }) =>
    apiRequest<ProfitLossReport>(`/finance/profit-loss${buildQuery(params)}`),

  expenses: (params: { page?: number; per_page?: number; date_from?: string; date_to?: string }) =>
    apiRequest<Expense[]>(`/expenses${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: Expense[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  deleteExpense: (id: number) => apiRequest<null>(`/expenses/${id}`, { method: 'DELETE' }),

  wastages: (params: { page?: number; per_page?: number; date_from?: string; date_to?: string }) =>
    apiRequest<Wastage[]>(`/wastages${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: Wastage[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  auditLogs: (params: { page?: number; per_page?: number; action?: string; date_from?: string; date_to?: string }) =>
    apiRequest<AuditLog[]>(`/audit-logs${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: AuditLog[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,
};
