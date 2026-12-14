import { PageHeader } from "@/components/page-header";
import { OrderImportClient } from "@/app/(admin)/orders/import/order-import-client";

export default function OrdersImportPage() {
  return (
    <>
      <PageHeader
        title="导入历史订单"
        description="支持 CSV 模板、UTF-8/GBK 编码识别、导入前预览和同订单编号更新。"
      />
      <OrderImportClient />
    </>
  );
}
