import type { CatalogLine } from "@/lib/catalog/sales-selection";

export type Order = {
  id: string;
  order_no: string;
  legacy_order_no?: string | null;
  order_date: string;
  customer_name: string;
  customer_id?: string | null;
  source_pi_id?: string | null;
  source_pi_revision?: number | null;
  source_pi_version?: number | null;
  contact: string | null;
  country: string | null;
  product_line: string | null;
  quantity: number;
  sales_amount_rmb: number;
  sales_amount_effective_rmb: number;
  order_status: string;
  payment_status: string;
  deposit_amount_rmb: number;
  payments_tracked?: boolean;
  received_amount_rmb?: number | null;
  waived_amount_rmb?: number | null;
  payment_currency: string | null;
  rmb_payment_method: string | null;
  payment_remark: string | null;
  shipping_status: string;
  shipping_method: string | null;
  shipping_company: string | null;
  tracking_no: string | null;
  shipping_date: string | null;
  shipping_remark: string | null;
  is_refund_or_cancelled: boolean;
  remark: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderItem = {
  id: string;
  order_id: string;
  product_line: string;
  quantity: number;
  sales_amount_rmb: number;
  sort_order: number;
  catalog_snapshot?: CatalogLine | null;
  business_line?: "factory" | "clearance" | null;
  manual_code?: string | null;
  item_description?: string | null;
  unit_price_rmb?: number | null;
  created_at: string;
  updated_at: string;
};

export type OrderPayment = {
  id: string;
  order_id: string;
  payment_date: string;
  payment_type: string;
  payment_currency: string;
  foreign_amount: number | null;
  amount_rmb: number;
  waived_rmb?: number;
  waiver_reason?: string | null;
  recorded_by?: string | null;
  rmb_payment_method: string | null;
  remark: string | null;
  created_at: string;
};

export type CustomerSecondaryContact = {
  id: string;
  role: string;
  channel: string;
  value: string;
  note?: string;
};

export type Customer = {
  id: string;
  customer_key: string | null;
  name: string;
  contact: string | null;
  country: string | null;
  first_order_date: string | null;
  last_order_date: string | null;
  main_product_line: string | null;
  total_orders: number;
  total_quantity: number;
  total_sales_rmb: number;
  repurchase_status: string;
  customer_value_level: string;
  repurchase_potential: string;
  days_since_last_order: number | null;
  follow_priority: string;
  follow_suggestion: string | null;
  last_follow_date: string | null;
  last_follow_result: string | null;
  next_follow_date: string | null;
  remark: string | null;
  default_buyer_name?: string | null;
  default_buyer_address?: string | null;
  default_currency?: string | null;
  default_incoterm?: string | null;
  default_payment_terms?: string | null;
  secondary_contacts?: CustomerSecondaryContact[] | null;
  shipping_warehouse?: string | null;
  created_at: string;
  updated_at: string;
};

export type CustomerFollowup = {
  id: string;
  customer_id: string;
  follow_date: string;
  channel: string;
  action_type: string;
  result: string;
  summary: string;
  next_follow_date: string | null;
  created_at: string;
};
