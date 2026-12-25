export interface ApiMetaPagination {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
  from: number | null;
  to: number | null;
}

export interface ApiResponse<T, M = Record<string, unknown> | ApiMetaPagination | null> {
  success: boolean;
  message: string;
  data: T;
  meta: M;
  errors: Record<string, string[]> | null;
}

export type UserRole = 'super_owner' | 'owner' | 'cashier' | 'kitchen';

export interface Branch {
  id: number;
  name: string;
  code: string;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  receipt_header?: string | null;
  receipt_footer?: string | null;
  receipt_instagram?: string | null;
  receipt_tiktok?: string | null;
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  status: boolean;
  branch_id: number | null;
  branch?: Branch | null;
  last_login_at?: string | null;
}

export interface AppSettings {
  brand_name: string;
  pb1_tax_rate: number;
  hpp_costing_method?: 'weighted_average' | 'latest';
  logo_url: string;
  kds_overdue_minutes: number;
  qris_expiry_minutes: number;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
}

export interface VariationOption {
  id: number;
  name: string;
  short_name: string;
  price_modifier: number;
  cost_modifier: number;
  is_default: boolean;
  is_active: boolean;
}

export interface VariationGroup {
  id: number;
  name: string;
  type: 'single' | 'multiple';
  is_required: boolean;
  sort_order: number;
  options: VariationOption[];
}

export interface Addon {
  id: number;
  name: string;
  selling_price: number;
  cost_price?: number;
  is_active: boolean;
  is_available: boolean;
}

export interface Product {
  id: number;
  branch_id: number;
  category_id: number;
  category?: Category;
  name: string;
  slug: string;
  sku: string | null;
  description: string | null;
  cost_price: number;
  selling_price: number;
  is_recipe_based: boolean;
  is_active: boolean;
  stock: number;
  calculated_stock: number;
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock' | string;
  image_url: string | null;
  variation_groups?: VariationGroup[];
  addons?: Addon[];
  updated_at?: string | null;
}

export interface RawMaterial {
  id: number;
  branch_id: number;
  name: string;
  sku: string | null;
  unit: string;
  stock: number;
  low_stock_threshold: number;
  cost_per_unit: number;
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock' | string;
  updated_at?: string | null;
}

export interface Shift {
  id: number;
  branch_id: number;
  user_id: number;
  opened_by?: string | null;
  status: 'open' | 'closed';
  opening_balance: number;
  closing_balance: number | null;
  expected_balance: number | null;
  total_cash_sales: number;
  total_qris_sales: number;
  difference: number | null;
  notes: string | null;
  opened_at: string | null;
  closed_at: string | null;
  movements?: CashMovement[];
}

export interface CashMovement {
  id: number;
  type: 'in' | 'out';
  amount: number;
  reason: string;
  expense_id?: number | null;
  user_id?: number;
  created_at: string | null;
}

export interface ShiftSummary {
  opening_balance: number;
  total_cash_sales: number;
  total_qris_sales: number;
  total_cash_in: number;
  total_cash_out: number;
  expected_balance: number;
}

export interface PosBootstrapPayload {
  sync_timestamp: string;
  catalog_version: string | null;
  branch: Branch;
  settings: AppSettings;
  active_shift: Shift | null;
  categories: Category[];
  products: Product[];
  raw_materials: RawMaterial[];
}

export interface PosStockPayload {
  sync_timestamp: string;
  products: Array<{
    id: number;
    stock: number;
    calculated_stock: number;
    stock_status: string;
    updated_at: string | null;
  }>;
  raw_materials: Array<{
    id: number;
    sku: string | null;
    stock: number;
    stock_status: string;
    updated_at: string | null;
  }>;
}

export type OrderChannel = 'pos' | 'dine_in' | 'takeaway' | 'gofood' | 'grabfood' | 'shopeefood';
export type PaymentMethod = 'Cash' | 'QRIS';

export interface SelectedVariation {
  groupId: number;
  groupName: string;
  optionId: number;
  optionName: string;
  shortName: string;
  priceModifier: number;
}

export interface SelectedAddon {
  id: number;
  name: string;
  price: number;
  quantity: number;
}

export interface CartItem {
  signature: string;
  productId: number;
  productName: string;
  imageUrl: string | null;
  basePrice: number;
  quantity: number;
  notes: string;
  variations: SelectedVariation[];
  addons: SelectedAddon[];
}

export interface CheckoutPayload {
  idempotency_key: string;
  client_created_at: string;
  payment_method: PaymentMethod;
  cash_received?: number | null;
  customer_name?: string | null;
  order_channel?: OrderChannel;
  apply_tax: boolean;
  discount_type?: 'percentage' | 'nominal' | null;
  discount_value?: number | null;
  voucher_code?: string | null;
  cart: Array<{
    id: number;
    quantity: number;
    notes: string | null;
    variations: Record<string, { selected: number[] }>;
    addons: Array<{ id: number; quantity: number }>;
  }>;
}

export interface TransactionItem {
  id: number;
  product_id: number;
  product_name: string | null;
  quantity: number;
  price: number;
  cost_price: number;
  subtotal: number;
  notes: string | null;
  variations: Array<{
    group: string;
    option: string;
    price_modifier: number;
    cost_modifier: number;
  }>;
  addons: Array<{
    addon_id: number;
    name: string;
    price: number;
    cost_price: number;
    quantity: number;
  }>;
}

export interface Transaction {
  id: number;
  branch_id: number;
  invoice_number: string;
  idempotency_key: string | null;
  customer_name: string | null;
  cashier?: { id: number; name: string } | null;
  order_channel: OrderChannel | string;
  platform_commission_amount: number;
  subtotal: number;
  discount_type: string | null;
  discount_value: number;
  discount_amount: number;
  voucher_code?: string | null;
  voucher_discount_amount: number;
  net_sales: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  cash_received: number | null;
  change_amount: number | null;
  payment_method: PaymentMethod | string;
  payment_provider: string | null;
  payment_status: 'Pending' | 'Paid' | 'Voided' | 'Expired' | string;
  payment_reference: string | null;
  external_payment_id: string | null;
  payment_expires_at: string | null;
  payment_confirmed_at: string | null;
  order_status: 'Belum' | 'Sudah' | 'Dibatalkan' | string;
  completed_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
  is_imported: boolean;
  cash_register_id: number | null;
  client_created_at: string | null;
  synced_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  items?: TransactionItem[];
}

export interface QrisCharge {
  provider: string;
  qris_string: string;
  amount: number;
  expires_at: string;
}

export interface ReceiptPayload {
  id: number;
  invoice_number: string;
  customer_name: string | null;
  created_at: string | null;
  created_at_iso: string | null;
  cashier: string;
  order_channel: string;
  subtotal: number;
  discount_amount: number;
  voucher_code: string | null;
  voucher_discount_amount: number;
  net_sales: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  payment_method: string;
  payment_status: string;
  payment_provider: string | null;
  payment_reference: string | null;
  cash_received: number | null;
  change_amount: number | null;
  brand_name: string;
  logo_url: string;
  branch: Branch;
  branch_name: string;
  branch_address: string;
  branch_city: string;
  receipt_header: string;
  receipt_footer: string;
  receipt_instagram: string;
  receipt_tiktok: string;
  items: Array<{
    product_name: string;
    quantity: number;
    price: number;
    cost_price: number;
    subtotal: number;
    notes: string | null;
    variations: Array<{ group: string; option: string; price_modifier: number }>;
    addons: Array<{ name: string; price: number; quantity: number }>;
  }>;
}

export interface KdsOrder {
  id: number;
  invoice_number: string;
  customer_name: string | null;
  order_channel: string;
  payment_status: string;
  order_status: string;
  created_at: string;
  items: Array<{
    id: number;
    name: string;
    quantity: number;
    notes: string | null;
    variations: Array<{ group: string; name: string; price_modifier: number }>;
    addons: Array<{ name: string; quantity: number }>;
  }>;
}

export interface Voucher {
  id: number;
  code: string;
  reward_type: 'percentage' | 'nominal' | 'free_item';
  reward_value: number;
  free_product_id: number | null;
  free_product_name?: string | null;
  min_purchase: number;
  max_discount: number | null;
  quota: number | null;
  used_count: number;
  valid_from: string | null;
  valid_until: string | null;
  is_active: boolean;
}

export interface StockMovement {
  id: number;
  branch_id: number;
  raw_material_id: number | null;
  raw_material_name?: string | null;
  product_id: number | null;
  product_name?: string | null;
  type: string;
  quantity_change: number;
  balance_before: number;
  balance_after: number;
  unit_cost: number;
  reference_type: string | null;
  reference_id: number | null;
  notes: string | null;
  user_name?: string | null;
  created_at: string | null;
}

export interface Expense {
  id: number;
  branch_id: number;
  expense_category_id: number;
  category?: { id: number; name: string; icon?: string; is_restock: boolean } | null;
  user_name?: string | null;
  description: string;
  amount: number;
  expense_date: string;
  payment_method: 'Cash' | 'Transfer' | 'QRIS' | string;
  receipt_url: string | null;
  notes: string | null;
  restock_items?: Array<{
    id: number;
    raw_material_id: number;
    raw_material_name?: string | null;
    quantity: number;
    unit_cost: number;
  }>;
  created_at: string | null;
}

export interface Wastage {
  id: number;
  branch_id: number;
  raw_material_id: number;
  raw_material_name: string | null;
  user_name: string | null;
  quantity: number;
  unit_cost: number;
  total_loss: number;
  reason: string;
  description: string | null;
  wastage_date: string;
  created_at: string | null;
}

export interface AuditLog {
  id: number;
  branch_id: number | null;
  user_id: number | null;
  user_name?: string | null;
  action: string;
  auditable_type: string | null;
  auditable_id: number | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string | null;
}

export interface FinanceSummary {
  order_count: number;
  gross_sales: number;
  discounts: number;
  net_sales: number;
  tax_collected: number;
  platform_commission: number;
  gross_receipts_incl_tax: number;
  cogs: number;
  wastage_loss: number;
  gross_profit: number;
  operating_expenses: number;
  net_profit: number;
  average_order_value: number;
}

export interface DailySeriesPayload {
  days: string[];
  revenueData: number[];
  expenseData: number[];
}

export interface DashboardSummary {
  today: FinanceSummary;
  this_month: FinanceSummary;
  pending_orders_today: number;
  low_stock_materials_count: number;
  payment_split_today: Record<string, number>;
  hourly_pattern_today: number[];
  last_7_days: DailySeriesPayload;
}

export interface FinanceOverview {
  period: string;
  start_date: string;
  end_date: string;
  summary: FinanceSummary;
  payment_split: Record<string, number>;
  expenses_by_category: Array<{ category_id: number; category_name: string; total: number }>;
  daily_series: DailySeriesPayload | null;
}

export interface ProfitLossReport {
  period: string;
  start_date: string;
  end_date: string;
  gross_sales: number;
  discounts: number;
  net_sales: number;
  tax_collected: number;
  platform_commission: number;
  cogs: number;
  wastage_loss: number;
  gross_profit: number;
  operating_expenses: Array<{ category_id: number; category_name: string; total: number }>;
  total_operating_expenses: number;
  net_profit: number;
}
