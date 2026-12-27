import { apiRequest, apiRequestWithEtag } from './client';
import type {
  Addon,
  ApiMetaPagination,
  AppSettings,
  AuditLog,
  Branch,
  Category,
  CheckoutPayload,
  DashboardSummary,
  Expense,
  ExpenseCategory,
  FinanceOverview,
  KdsOrder,
  PosBootstrapPayload,
  PosStockPayload,
  Product,
  ProfitLossReport,
  QrisCharge,
  RawMaterial,
  ReceiptPayload,
  Shift,
  ShiftSummary,
  StockMovement,
  Transaction,
  User,
  VariationGroup,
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

  uploadLogo: (file: File, scope: 'global' | 'branch') => {
    const fd = new FormData();
    fd.append('logo', file);
    fd.append('scope', scope);
    return apiRequest<{ logo_url: string }>('/settings/logo', { method: 'POST', body: fd });
  },

  validateQris: (payload: string) =>
    apiRequest<{ valid: boolean; merchant_name: string | null; merchant_city: string | null }>(
      '/settings/validate-qris',
      { method: 'POST', body: { payload } }
    ),

  updateBranchReceipt: (payload: {
    address?: string;
    city?: string;
    phone?: string;
    receipt_header?: string;
    receipt_footer?: string;
    receipt_instagram?: string;
    receipt_tiktok?: string;
  }) => apiRequest<Branch>('/settings/branch-receipt', { method: 'PUT', body: payload }),

  changePassword: (payload: {
    current_password: string;
    password: string;
    password_confirmation: string;
  }) => apiRequest<null>('/auth/change-password', { method: 'POST', body: payload }),
};

export const posApi = {
  bootstrap: (etag?: string | null) => apiRequestWithEtag<PosBootstrapPayload>('/pos/bootstrap', etag),

  stock: (etag?: string | null) => apiRequestWithEtag<PosStockPayload>('/pos/stock', etag),

  checkout: (
    payload: CheckoutPayload,
    options?: { branchId?: number | null; timeoutMs?: number; skipAuthRedirect?: boolean }
  ) =>
    apiRequest<Transaction>('/pos/checkout', {
      method: 'POST',
      body: payload,
      branchId: options?.branchId,
      timeoutMs: options?.timeoutMs ?? 10_000,
      skipAuthRedirect: options?.skipAuthRedirect,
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

  importHistorical: (payload: {
    idempotency_key?: string;
    transaction_date: string;
    transaction_time?: string | null;
    customer_name?: string | null;
    payment_method: 'Cash' | 'QRIS';
    order_channel: string;
    platform_commission_amount?: number;
    deduct_stock?: boolean;
    apply_tax: boolean;
    discount_type?: 'percentage' | 'nominal' | null;
    discount_value?: number | null;
    cart: Array<{
      id: number;
      quantity: number;
      custom_price?: number | null;
      notes?: string | null;
      variations?: Record<string, { selected: number[] }>;
      addons?: Array<{ id: number; quantity: number }>;
    }>;
  }) => apiRequest<Transaction>('/transactions/import', { method: 'POST', body: payload }),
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
  products: (params: {
    page?: number;
    per_page?: number;
    search?: string;
    category_id?: number | string;
    is_active?: boolean | string;
  }) =>
    apiRequest<Product[]>(`/products${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: Product[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  categories: () => apiRequest<Category[]>('/categories'),

  storeProduct: (formData: FormData) =>
    apiRequest<Product>('/products', { method: 'POST', body: formData }),

  updateProduct: (id: number, formData: FormData) =>
    apiRequest<Product>(`/products/${id}`, { method: 'POST', body: formData }),

  toggleProductActive: (id: number) =>
    apiRequest<{ id: number; is_active: boolean }>(`/products/${id}/toggle-active`, {
      method: 'PATCH',
    }),

  duplicateProduct: (id: number, targetBranchId: number) =>
    apiRequest<{ id: number }>(`/products/${id}/duplicate`, {
      method: 'POST',
      body: { target_branch_id: targetBranchId },
    }),

  deleteProduct: (id: number) => apiRequest<null>(`/products/${id}`, { method: 'DELETE' }),

  variations: (params?: { search?: string; type?: string }) =>
    apiRequest<VariationGroup[]>(`/variations${buildQuery(params ?? {})}`),

  storeVariation: (payload: {
    name: string;
    type: 'single' | 'multiple';
    is_required: boolean;
    options: Array<{
      name: string;
      short_name?: string;
      price_modifier?: number;
      cost_modifier?: number;
      is_default?: boolean;
      excluded_ingredients?: number[];
    }>;
  }) => apiRequest<{ id: number }>('/variations', { method: 'POST', body: payload }),

  updateVariation: (
    id: number,
    payload: {
      name: string;
      type: 'single' | 'multiple';
      is_required: boolean;
      options: Array<{
        id?: number;
        name: string;
        short_name?: string;
        price_modifier?: number;
        cost_modifier?: number;
        is_default?: boolean;
        excluded_ingredients?: number[];
      }>;
    }
  ) => apiRequest<{ id: number }>(`/variations/${id}`, { method: 'PUT', body: payload }),

  deleteVariation: (id: number) => apiRequest<null>(`/variations/${id}`, { method: 'DELETE' }),

  addons: (params?: { search?: string }) =>
    apiRequest<Addon[]>(`/addons${buildQuery(params ?? {})}`),

  storeAddon: (payload: {
    name: string;
    selling_price: number;
    is_active: boolean;
    ingredients: Array<{ id: number; quantity: number }>;
  }) => apiRequest<{ id: number }>('/addons', { method: 'POST', body: payload }),

  updateAddon: (
    id: number,
    payload: {
      name: string;
      selling_price: number;
      is_active: boolean;
      ingredients: Array<{ id: number; quantity: number }>;
    }
  ) => apiRequest<{ id: number }>(`/addons/${id}`, { method: 'PUT', body: payload }),

  deleteAddon: (id: number) => apiRequest<null>(`/addons/${id}`, { method: 'DELETE' }),

  syncAddonCosts: () => apiRequest<null>('/addons/sync-costs', { method: 'POST' }),

  rawMaterials: (params: { page?: number; per_page?: number; search?: string; low_stock_only?: boolean }) =>
    apiRequest<RawMaterial[]>(`/raw-materials${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: RawMaterial[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  storeRawMaterial: (payload: {
    name: string;
    sku: string;
    unit: string;
    stock: number;
    low_stock_threshold: number;
    cost_per_unit: number;
  }) => apiRequest<RawMaterial>('/raw-materials', { method: 'POST', body: payload }),

  updateRawMaterial: (
    id: number,
    payload: {
      name: string;
      sku: string;
      unit: string;
      stock: number;
      low_stock_threshold: number;
      cost_per_unit: number;
    }
  ) => apiRequest<RawMaterial>(`/raw-materials/${id}`, { method: 'PUT', body: payload }),

  deleteRawMaterial: (id: number) => apiRequest<null>(`/raw-materials/${id}`, { method: 'DELETE' }),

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

  expenseCategories: () => apiRequest<ExpenseCategory[]>('/expense-categories'),

  storeExpenseCategory: (payload: { name: string; icon?: string; is_restock: boolean }) =>
    apiRequest<ExpenseCategory>('/expense-categories', { method: 'POST', body: payload }),

  expenses: (params: {
    page?: number;
    per_page?: number;
    category_id?: number | string;
    date_from?: string;
    date_to?: string;
  }) =>
    apiRequest<Expense[]>(`/expenses${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: Expense[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  storeExpense: (body: FormData | Record<string, unknown>) =>
    apiRequest<Expense>('/expenses', { method: 'POST', body }),

  updateExpense: (id: number, body: FormData | Record<string, unknown>) =>
    apiRequest<Expense>(`/expenses/${id}`, { method: 'POST', body }),

  deleteExpense: (id: number) => apiRequest<null>(`/expenses/${id}`, { method: 'DELETE' }),

  wastages: (params: { page?: number; per_page?: number; date_from?: string; date_to?: string }) =>
    apiRequest<Wastage[]>(`/wastages${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: Wastage[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  storeWastage: (payload: {
    raw_material_id: number;
    quantity: number;
    reason: 'expired' | 'damaged' | 'spillage' | 'other';
    description?: string;
    wastage_date: string;
  }) =>
    apiRequest<{ id: number; unit_cost: number }>('/wastages', {
      method: 'POST',
      body: payload,
    }),

  deleteWastage: (id: number) => apiRequest<null>(`/wastages/${id}`, { method: 'DELETE' }),

  auditLogs: (params: {
    page?: number;
    per_page?: number;
    action?: string;
    search?: string;
    date_from?: string;
    date_to?: string;
  }) =>
    apiRequest<AuditLog[]>(`/audit-logs${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: AuditLog[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,
};

export const adminApi = {
  users: (params: {
    page?: number;
    per_page?: number;
    search?: string;
    role?: string;
    status?: string;
    branch_id?: number | string;
  }) =>
    apiRequest<User[]>(`/users${buildQuery(params)}`) as Promise<{
      success: boolean;
      message: string;
      data: User[];
      meta: ApiMetaPagination;
      errors: Record<string, string[]> | null;
    }>,

  storeUser: (payload: {
    name: string;
    email: string;
    password: string;
    role: string;
    branch_id: number;
  }) => apiRequest<User>('/users', { method: 'POST', body: payload }),

  updateUser: (
    id: number,
    payload: {
      name: string;
      email: string;
      password?: string;
      role: string;
      branch_id: number;
      status: boolean;
    }
  ) => apiRequest<User>(`/users/${id}`, { method: 'PUT', body: payload }),

  deleteUser: (id: number) => apiRequest<null>(`/users/${id}`, { method: 'DELETE' }),

  branches: () => apiRequest<Branch[]>('/branches'),

  storeBranch: (payload: Partial<Branch> & { name: string; code: string }) =>
    apiRequest<Branch>('/branches', { method: 'POST', body: payload }),

  updateBranch: (id: number, payload: Partial<Branch> & { name: string; code: string }) =>
    apiRequest<Branch>(`/branches/${id}`, { method: 'PUT', body: payload }),

  toggleBranch: (id: number) =>
    apiRequest<{ id: number; is_active: boolean }>(`/branches/${id}/toggle`, {
      method: 'PATCH',
    }),

  deleteBranch: (id: number) => apiRequest<null>(`/branches/${id}`, { method: 'DELETE' }),
};
