"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { normalizeAppearance } from "@/lib/catalog/factoryAppearance";
import { taxonomyOf } from "@/lib/catalog/factoryTaxonomy";
import FactoryAnalytics from "../FactoryAnalytics";
import FactoryProductEditor from "../FactoryProductEditor";
import {
  catalogApi,
  jsonBody,
  useBeforeUnloadGuard,
  useCatalogUser,
  useFactoryProductEditor,
} from "../catalog-client-helpers";

export function FactoryAnalyticsClient({
  userId,
  initialProducts,
  initialRawSettings,
  initialTaxonomy,
  initialAnalytics,
}: {
  userId: string;
  initialProducts: any[];
  initialRawSettings: any;
  initialTaxonomy: any;
  initialAnalytics: any;
}) {
  useCatalogUser(userId);
  const [products, setProducts] = useState<any[]>(initialProducts);
  const [analyticsConfig, setAnalyticsConfig] = useState<any>(initialAnalytics);
  const [analyticsDirty, setAnalyticsDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const settings = useMemo(
    () => (initialRawSettings && initialTaxonomy ? normalizeAppearance({ ...initialRawSettings, registry: initialTaxonomy.registry }) : null),
    [initialRawSettings, initialTaxonomy],
  );
  const registry = useMemo(() => taxonomyOf(settings), [settings]);

  const editor = useFactoryProductEditor({
    registry,
    busyRef,
    setBusy,
    setProducts,
    setNotice,
    setError,
  });

  useBeforeUnloadGuard(analyticsDirty || editor.dirty || busy);

  const reportDirty = useCallback((v: boolean) => setAnalyticsDirty(v), []);

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const [p, a] = await Promise.all([
        catalogApi("/api/catalog/factory/products"),
        catalogApi("/api/catalog/factory/analytics-settings"),
      ]);
      setProducts(p);
      setAnalyticsConfig(a);
      setNotice("已刷新产品结构与动销数据。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "刷新失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveAnalyticsConfig(priceBands: any) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await catalogApi(
        "/api/catalog/factory/analytics-settings",
        jsonBody("PUT", { priceBands, updatedAt: analyticsConfig?.updatedAt }),
      );
      setAnalyticsConfig(saved);
      setNotice("品类价格段已保存，结构统计已更新。");
      return saved;
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
      return null;
    } finally {
      setBusy(false);
    }
  }

  if (!analyticsConfig || !settings) {
    return (
      <div className="factory-app">
        <p role="alert" className="f-alert">
          暂时无法加载结构统计配置，请刷新重试。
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
      <FactoryAnalytics
        products={products}
        registry={registry}
        config={analyticsConfig}
        busy={busy}
        onSave={saveAnalyticsConfig}
        onRefresh={refresh}
        onEdit={editor.openEditor}
        onDirty={reportDirty}
      />
      {editor.draft && (
        <FactoryProductEditor
          draft={editor.draft}
          creatingProduct={editor.creatingProduct}
          settings={settings}
          dirty={editor.dirty}
          busy={busy}
          error={error}
          editorRef={editor.editorRef}
          closeEditor={editor.closeEditor}
          change={editor.change}
          variant={editor.variant}
          upload={editor.uploadProductImages}
          save={editor.save}
          moveColor={editor.moveColor}
        />
      )}
    </div>
  );
}
