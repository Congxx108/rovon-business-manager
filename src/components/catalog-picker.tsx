"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, inputClassName } from "@/components/ui";
import {
  catalogChoiceKey,
  type CatalogCurrencyRate,
  type CatalogOption,
} from "@/lib/catalog/sales-selection";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";

export function CatalogPicker({ open, onClose, onPick }: {
  open: boolean;
  onClose: () => void;
  onPick: (option: CatalogOption, currencies: CatalogCurrencyRate[]) => void;
}) {
  return open ? createPortal(<CatalogDialog onClose={onClose} onPick={onPick} />, document.body) : null;
}

function CatalogDialog({ onClose, onPick }: {
  onClose: () => void;
  onPick: (option: CatalogOption, currencies: CatalogCurrencyRate[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [materialFilter, setMaterialFilter] = useState("");
  const [options, setOptions] = useState<CatalogOption[] | null>(null);
  const [currencies, setCurrencies] = useState<CatalogCurrencyRate[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const controller = new AbortController();
    fetch("/api/catalog/order-options", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "产品库加载失败。");
        setOptions(data.options ?? []);
        setCurrencies(Array.isArray(data.currencies) ? data.currencies : []);
      })
      .catch(problem => {
        if (!controller.signal.aborted) {
          setError(problem instanceof Error ? problem.message : "产品库加载失败。");
        }
      });
    return () => {
      controller.abort();
      if (element?.open) element.close();
    };
  }, []);

  const categories = useMemo(
    () => Array.from(new Set((options ?? []).map(o => o.category).filter(Boolean))),
    [options],
  );
  const materials = useMemo(
    () => Array.from(new Set((options ?? []).map(o => o.material || "").filter(Boolean))),
    [options],
  );

  const key = query.trim().toLowerCase();
  const matching = (options ?? []).filter(option => {
    if (categoryFilter && option.category !== categoryFilter) return false;
    if (materialFilter && option.material !== materialFilter) return false;
    if (!key) return true;
    const compact = key.replace(/\s+/g, "");
    const exactVariant = /^(?:[a-z]{2,6}-?)?\d{4}-[12]$/.test(compact);
    if (exactVariant) {
      return compact === option.orderCode || compact ===
        (option.catalogSku + "-" + option.suffix).toLowerCase() ||
        compact === (option.catalogSku.replace("-", "") + "-" + option.suffix).toLowerCase() ||
        key === option.previousSku.toLowerCase();
    }
    return [option.orderCode, option.catalogSku, option.title, option.previousSku, option.category, option.material ?? ""]
      .some(value => value.toLowerCase().includes(key));
  });

  return (
    <dialog
      ref={dialog}
      aria-labelledby="catalog-picker-title"
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-3xl max-h-[86dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-950 shadow-xl backdrop:bg-slate-950/45 sm:p-6"
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="catalog-picker-title" className="text-base font-semibold">从产品库看图选款</h2>
          <p className="mt-0.5 text-xs text-slate-500">支持按货号、下单号、品名搜索，或按品类和材质快速筛选。</p>
        </div>
        <Button type="button" variant="secondary" onClick={onClose}>关闭</Button>
      </div>
      <label className="mt-4 block space-y-1 text-sm font-medium">
        <span>搜索货号、下单号或品名</span>
        <input
          autoFocus
          type="search"
          placeholder="例如 1001、TR-1001、3001-1 或品名关键词"
          value={query}
          onChange={event => setQuery(event.target.value)}
          className={inputClassName}
        />
      </label>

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

      {error ? <p className="mt-4 text-sm text-red-700" role="alert">{error}</p> :
        options === null ? <p className="mt-4 text-sm" role="status">正在读取已上架款式…</p> :
        matching.length === 0 ? <p className="mt-4 text-sm" role="status">没有找到符合条件的款式。</p> :
        <>
          <p className="mt-3 text-xs text-slate-600" role="status">
            找到 <strong>{matching.length}</strong> 个规格{matching.length > 40 ? "，显示前 40 个，可继续筛选或搜索" : ""}
          </p>
          <ul className="mt-2 divide-y divide-slate-200 rounded-xl border border-slate-200">
            {matching.slice(0, 40).map(option => (
              <li key={catalogChoiceKey(option)}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-blue-50 focus-visible:bg-blue-50"
                  onClick={() => onPick(option, currencies)}
                >
                  <div className="flex min-w-0 items-center gap-3">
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
                          {option.catalogSku}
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
        </>}
    </dialog>
  );
}

function FilterPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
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
