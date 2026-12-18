import { Badge } from "@/components/ui";

export function ShippingStatusBadge({ value, cancelled }: { value?: string | null; cancelled?: boolean }) {
  if (cancelled) return <Badge>取消/退款</Badge>;
  const status = value || "未发货";
  if (status === "未发货") return <Badge tone="neutral">未发货</Badge>;
  if (status === "备货中") return <Badge tone="info">备货中</Badge>;
  if (status === "部分发货") return <Badge tone="info">部分发货</Badge>;
  if (status === "已发货") return <Badge tone="success">已发货</Badge>;
  return <Badge>{status}</Badge>;
}
