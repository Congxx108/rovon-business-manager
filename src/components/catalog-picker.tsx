"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, inputClassName } from "@/components/ui";
import {
  catalogChoiceKey,
  type CatalogCurrencyRate,
  type CatalogOption,
} from "@/lib/catalog/sales-selection";
import { catalogMatches, pasteCodes } from "@/lib/catalog/catalog-search";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";

export function useCatalogOptions(enabled: boolean) {
  const [version, setVersion] = useState(0);
  const [options, setOptions] = useState<CatalogOption[] | null>(null);
  const [currencies, setCurrencies] = useState<CatalogCurrencyRate[]>([]);
  const [error, setError] = useState("");

  const load = enabled && options === null;
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    fetch("/api/catalog/order-options", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "产品库加载失败。");
        if (controller.signal.aborted) return;
        setOptions(data.options ?? []);
        setCurrencies(Array.isArray(data.currencies) ? data.currencies : []);
      })
      .catch(problem => {
        if (!controller.signal.aborted) {
          setError(problem instanceof Error ? problem.message : "产品库加载失败。");
        }
      });
    return () => controller.abort();
  }, [load, version]);

  function refresh() {
    setOptions(null);
    setError("");
    setVersion(v => v + 1);
  }

  return { options, currencies, error, refresh };
}

export function CatalogPicker({ open, onClose, onPick, max = Infinity, defaultMultiple = false, catalog }: {
  catalog?: ReturnType<typeof useCatalogOptions>;
  open: boolean;
  onClose: () => void;
  onPick: (options: CatalogOption[], currencies: CatalogCurrencyRate[]) => void;
  max?: number;
  defaultMultiple?: boolean;
}) {
  const [selected, setSelected] = useState<CatalogOption[]>([]);
  const [manualMultiple, setManualMultiple] = useState<boolean | null>(null);
  const multiple = max > 1 && (manualMultiple ?? defaultMultiple);
  const [limit, setLimit] = useState(40);
  const [source, setSource] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [materialFilter, setMaterialFilter] = useState("");
  const local = useCatalogOptions(open && !catalog);
  const { options, currencies, error, refresh } = catalog ?? local;
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [open]);

  function close() {
    setSelected([]);
    setQuery("");
    setCategoryFilter("");
    setMaterialFilter("");
    setSource("");
    dialog.current?.scrollTo(0, 0);
    setLimit(40);
    setManualMultiple(null);
    onClose();
  }

  const visible = useMemo(() => (options ?? []).filter(o => !source || o.businessLine === source), [options, source]);
  const categories = [...new Set(visible.map(o => o.category).filter(Boolean))];
  const materials = [...new Set(visible.map(o => o.material || "").filter(Boolean))];
  if (!open) return null;
  const { rows: matching, missing, ambiguous } = catalogMatches(visible.filter(o =>
    (!categoryFilter || o.category === categoryFilter) && (!materialFilter || o.material === materialFilter)), query);
  const canSelectAll = multiple && matching.length > 1 && !ambiguous.length && !missing.length && /[\s,，、;；]/.test(query.trim()) && /\d/.test(query);

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="catalog-picker-title"
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-3xl max-h-[86dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-950 shadow-xl backdrop:bg-slate-950/45 sm:p-6"
      onCancel={event => { event.preventDefault(); close(); }}
    >
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-white py-2">
        <div>
          <h2 id="catalog-picker-title" className="text-base font-semibold">从产品库看图选款</h2>
          <p className="mt-0.5 text-xs text-slate-500">支持按货号、下单号、品名搜索，或按品类和材质快速筛选。</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" disabled={!!selected.length} onClick={() => { setCategoryFilter(""); setMaterialFilter(""); refresh(); }}>刷新</Button>
          {max > 1 && <Button type="button" variant="secondary" onClick={() => { setManualMultiple(!multiple); setSelected([]); }}>
            {multiple ? "退出多选" : "多选"}
          </Button>}
          {multiple && <Button type="button" disabled={!selected.length} onClick={() => { onPick(selected, currencies); close(); }}>
            添加 {selected.length} 款
          </Button>}
          <Button type="button" variant="secondary" onClick={close}>关闭</Button>
        </div>
      </div>
      <label className="mt-4 block space-y-1 text-sm font-medium">
        <span>搜索货号、下单号或品名</span>
        <input
          autoFocus
          type="search" onPaste={e => pasteCodes(e, setQuery)}
          placeholder="可粘贴多个货号，用逗号或空格分隔"
          value={query}
          onChange={event => setQuery(event.target.value)}
          className={inputClassName}
        />
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-slate-500">货源</span>
        {[["", "全部"], ["factory", "工厂款"], ["clearance", "尾货"]].map(([key, label]) =>
          <FilterPill key={key} active={source === key} onClick={() => { setSource(key); setCategoryFilter(""); setMaterialFilter(""); }}>{label}</FilterPill>
        )}
      </div>
      {categories.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500">品类：</span>
          <FilterPill active={!categoryFilter} onClick={() => setCategoryFilter("")}>全部</FilterPill>
          {categories.map(cat => (
            <FilterPill key={cat} active={categoryFilter === cat} onClick={() => setCategoryFilter(categoryFilter === cat ? "" : cat)}>
              {cat}
            </FilterPill>
          ))}
        </div>
      )}

      {materials.length > 1 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500">材质：</span>
          <FilterPill active={!materialFilter} onClick={() => setMaterialFilter("")}>全部</FilterPill>
          {materials.map(mat => (
            <FilterPill key={mat} active={materialFilter === mat} onClick={() => setMaterialFilter(materialFilter === mat ? "" : mat)}>
              {mat}
            </FilterPill>
          ))}
        </div>
      )}

      {missing.length > 0 && <p className="mt-2 break-all text-xs text-amber-800">未匹配 {missing.join("、")}，请检查货号和筛选条件。</p>}
      {ambiguous.length > 0 && <p className="mt-2 text-xs text-amber-800">{ambiguous.join("、")} 有多个规格，请逐个勾选。</p>}
      {canSelectAll && <Button variant="secondary" className="mt-2" disabled={new Set([...selected, ...matching]).size > max}
        onClick={() => setSelected([...new Set([...selected, ...matching])])}>选中全部匹配结果</Button>}
      {error ? <p className="mt-4 text-sm text-red-700" role="alert">{error}</p> :
        options === null ? <p className="mt-4 text-sm" role="status">正在读取已上架款式…</p> :
        matching.length === 0 ? <p className="mt-4 text-sm" role="status">没有找到符合条件的款式。</p> :
        <>
          <p className="mt-3 text-xs text-slate-600" role="status">
            找到 <strong>{matching.length}</strong> 个规格{multiple ? "，可跨货源勾选" : ""}
          </p>
          <ul className="mt-2 divide-y divide-slate-200 rounded-xl border border-slate-200">
            {matching.slice(0, limit).map(option => (
              <li key={catalogChoiceKey(option)}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-blue-50 focus-visible:bg-blue-50"
                  aria-pressed={multiple ? selected.includes(option) : undefined}
                  disabled={multiple && selected.length >= max && !selected.includes(option)}
                  onClick={() => {
                    if (!multiple) { onPick([option], currencies); close(); return; }
                    setSelected(rows => rows.includes(option) ? rows.filter(x => x !== option) : [...rows, option]);
                  }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {multiple && <span className="w-5 text-blue-700">{selected.includes(option) ? "✓" : "○"}</span>}
                    {option.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={factoryImageSrc(option.imageUrl, 0, "thumb")}
                        alt={option.catalogSku}
                        loading="lazy"
                        className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 bg-white object-contain"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-[10px] text-slate-400">
                        无图
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-slate-950">{option.orderCode}</strong>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                          {option.businessLine === "clearance" ? "尾货" : "工厂"} · {option.category}{option.catalogSku !== option.orderCode && " · " + option.catalogSku}
                        </span>
                        {option.material ? (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">
                            {option.material}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 truncate text-slate-700">{option.title || option.category}</div>
                      <div className="text-xs text-slate-500">
                        {[
                          option.specification,
                          option.weightKg ? `单件 ${option.weightKg} kg` : "",
                        ].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-right font-semibold text-slate-800">
                    {option.referenceCny === null ? "待报价" : `¥${option.referenceCny} / 件`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {matching.length > limit && <Button type="button" variant="secondary" onClick={() => setLimit(limit + 40)}>加载更多</Button>}
        </>}
    </dialog>, document.body
  );
}

function FilterPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
        active
          ? "bg-[#0f274a] text-white"
          : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
      }`}
    >
      {children}
    </button>
  );
}
