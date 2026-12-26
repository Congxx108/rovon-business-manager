"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { isClearanceProduct } from "@/lib/catalog/factoryCatalog";
import ClearanceCatalog from "../ClearanceCatalog";
import { useCatalogUser } from "../catalog-client-helpers";
import { useCatalogData } from "../CatalogDataProvider";

export function ClearanceRouteClient() {
  const { userId, products: allProducts, rawSettings, setProducts } = useCatalogData();
  useCatalogUser(userId);
  const router = useRouter();
  const products = useMemo(() => allProducts.filter(isClearanceProduct), [allProducts]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  function updateProducts(saved: any[], removedId?: string) {
    setProducts((current) => {
      const changes = new Map(saved.map((product) => [product.id, product]));
      const existing = new Set(current.map((product) => product.id));
      return [
        ...saved.filter((product) => !existing.has(product.id)),
        ...current
          .filter((product) => product.id !== removedId)
          .map((product) => changes.get(product.id) ?? product),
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
        settings={rawSettings}
        busy={false}
        onProductsChanged={updateProducts}
        onOpenClearanceShare={() => router.push("/catalog/shares?line=clearance")}
        onNotice={setNotice}
        onError={setError}
      />
    </div>
  );
}
