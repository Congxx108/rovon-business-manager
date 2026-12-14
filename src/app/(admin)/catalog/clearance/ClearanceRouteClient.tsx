"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import ClearanceCatalog from "../ClearanceCatalog";
import { catalogApi, useCatalogUser } from "../catalog-client-helpers";

export function ClearanceRouteClient({
  userId,
  initialProducts,
  initialSettings,
}: {
  userId: string;
  initialProducts: any[];
  initialSettings: any;
}) {
  useCatalogUser(userId);
  const router = useRouter();
  const [products, setProducts] = useState<any[]>(initialProducts);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function reloadProducts() {
    setBusy(true);
    try {
      setProducts(await catalogApi("/api/catalog/factory/products"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "刷新尾货失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="factory-app space-y-4">
      {error && (
        <div role="alert" className="f-alert">
          {error}
          <button aria-label="关闭错误" onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="f-notice">
          {notice}
        </div>
      )}
      <ClearanceCatalog
        products={products}
        settings={initialSettings}
        busy={busy}
        onProductsChanged={reloadProducts}
        onOpenClearanceShare={() => router.push("/catalog/shares?line=clearance")}
        onNotice={setNotice}
        onError={setError}
      />
    </div>
  );
}
