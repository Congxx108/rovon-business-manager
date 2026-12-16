"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import ClearanceCatalog from "../ClearanceCatalog";
import { useCatalogUser } from "../catalog-client-helpers";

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
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  function updateProducts(saved: any[], removedId?: string) {
    setProducts(current => {
      const changes = new Map(saved.map(product => [product.id, product]));
      const existing = new Set(current.map(product => product.id));
      return [
        ...saved.filter(product => !existing.has(product.id)),
        ...current.filter(product => product.id !== removedId).map(product => changes.get(product.id) ?? product),
      ];
    });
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
        busy={false}
        onProductsChanged={updateProducts}
        onOpenClearanceShare={() => router.push("/catalog/shares?line=clearance")}
        onNotice={setNotice}
        onError={setError}
      />
    </div>
  );
}
