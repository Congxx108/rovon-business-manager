"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useState } from "react";
import { Loader2, X } from "lucide-react";
import FactoryTaxonomy from "../FactoryTaxonomy";
import { catalogApi, jsonBody, useBeforeUnloadGuard, useCatalogUser } from "../catalog-client-helpers";

export function FactoryTaxonomyClient({
  userId,
  initialProducts,
  initialRawSettings,
  initialTaxonomy,
}: {
  userId: string;
  initialProducts: any[];
  initialRawSettings: any;
  initialTaxonomy: any;
}) {
  useCatalogUser(userId);
  const [products, setProducts] = useState<any[]>(initialProducts);
  const [rawSettings, setRawSettings] = useState<any>(initialRawSettings);
  const [taxonomyConfig, setTaxonomyConfig] = useState<any>(initialTaxonomy);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useBeforeUnloadGuard(dirty || busy);
  const reportDirty = useCallback((v: boolean) => setDirty(v), []);

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const [p, s, t] = await Promise.all([
        catalogApi("/api/catalog/factory/products?projection=categories"),
        catalogApi("/api/catalog/factory/settings"),
        catalogApi("/api/catalog/factory/taxonomy"),
      ]);
      setProducts(p);
      setRawSettings(s);
      setTaxonomyConfig(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : "刷新分类失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveTaxonomy(registry: any) {
    setBusy(true);
    setError("");
    try {
      await catalogApi(
        "/api/catalog/factory/taxonomy",
        jsonBody("PUT", { registry, updatedAt: taxonomyConfig?.updatedAt }),
      );
      await refresh();
      setNotice("品类与材质已保存，录入、筛选、统计、订单类目及手册配置已同步。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  if (!taxonomyConfig || !rawSettings) {
    return (
      <div className="factory-app">
        <p role="alert" className="f-alert">
          暂时无法加载品类与材质配置，请刷新重试。
        </p>
      </div>
    );
  }

  return (
    <div className="factory-app">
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
      {busy && (
        <div role="status" className="f-progress">
          <Loader2 size={16} className="animate-spin" />
          正在处理…
        </div>
      )}
      <FactoryTaxonomy
        config={taxonomyConfig}
        products={products}
        templates={rawSettings.templates}
        busy={busy}
        onSave={saveTaxonomy}
        onRefresh={refresh}
        onDirty={reportDirty}
        onBusy={setBusy}
      />
    </div>
  );
}
