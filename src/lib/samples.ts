import type { CustomerSample } from "./types";
import type { CatalogLine } from "./catalog/sales-selection";

export type Revision = {
  id: string;
  revision_no: number;
  changes_summary: string;
  factory_name: string;
  completed_date: string;
  customer_feedback: string;
  confirmed_evidence: string;
  status: string;
  shipped_date: string;
  tracking_no: string;
  received_date: string;
  courier: string;
  attachments: string[];
};
export const entries = {
  receipt: "实收样费",
  refund: "退还样费",
  order_offset: "抵扣货款",
  quote_discount: "报价已折价",
  reversal: "释放额度",
};
export type Sample = CustomerSample & {
  country: string;
  sample_no: string;
  customer_name: string;
  customer_contact?: string | null;
  owner_email: string;
  promised_ship_date: string;
  catalog_snapshot: CatalogLine | null;
  fee_currency: string;
  foreign_amount: number;
  deductible_policy: string;
  deductible_limit_rmb: number;
  express_fee_rmb: number;
  net: number;
  used: number;
  available: number;
  revisions: Revision[];
  credits: {
    id: string;
    entry_type: keyof typeof entries;
    amount_rmb: number;
    order_no: string;
    target_order_id: string;
    cancelled: boolean;
    shipping_status?: string | null;
    reversal_of: string;
    remark: string;
    created_at: string;
    recorded_by: string;
  }[];
};
