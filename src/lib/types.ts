import type { CatalogLine } from "@/lib/catalog/sales-selection";

export type Order = {
  cost_status?: "未填" | "估算" | "已核实";
  direct_shipping_cost_rmb?: number | null;
  extra_processing_cost_rmb?: number | null;
  other_direct_cost_rmb?: number | null;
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
  contract_currency?: string | null;
  contract_amount?: number | null;
  contract_due?: number | null;
  payments_tracked?: boolean;
  received_amount_rmb?: number | null;
  sample_credit_applied_rmb?: number;
  promised_delivery_date?: string | null;
  original_promised_date?: string | null;
  delivery_milestone?: string;
  actual_delivered_date?: string | null;
  legacy_partial_needs_reconcile?: boolean;
  partial_ready?: boolean;
  production_stage?: string | null;
  fulfillment_mode?: string;
  customization_notes?: string | null;
  sample_confirmation?: string | null;
  source_sample_id?: string | null;
  source_sample_revision?: number | null;
  owner_email?: string | null;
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
  unit_cost_rmb?: number | null;
  supply_mode?: "spot" | "in_house" | "outsourced";
  color_breakdown?: string | null;
  item_customization?: string | null;
  ready_qty?: number | null;
  shipped_qty?: number;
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
  contract_applied?: number | null;
  contract_waived?: number | null;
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
  pipeline_stage?: string | null;
  lost_reason?: string | null;
  lead_source?: string | null;
  wa_channel?: string | null;
  tags?: string[] | null;
  unpaid_balance_rmb?: number | null;
  shipped_unpaid_rmb?: number | null;
  shipped_unpaid_count?: number | null;
  pending_ship_count?: number | null;
  avg_order_value_rmb?: number | null;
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

export type CustomerSampleType = "现货样" | "OEM打样" | "色卡/配件";
export type CustomerSampleFeeStatus = "免费样" | "待收样费" | "已收样费" | "已抵扣货款" | "已退样费";
export type CustomerSampleStatus =
  | "准备中"
  | "已寄出"
  | "客户已收"
  | "确认满意"
  | "需修改"
  | "已取消";

export type CustomerSample = {
  id: string;
  customer_id: string;
  sample_type: CustomerSampleType;
  sku_summary: string;
  quantity: number;
  sample_fee_rmb: number;
  fee_status: CustomerSampleFeeStatus;
  status: CustomerSampleStatus;
  courier: string | null;
  tracking_no: string | null;
  shipped_date: string | null;
  received_date: string | null;
  linked_pi_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};
