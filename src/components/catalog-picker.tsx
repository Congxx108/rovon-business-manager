"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, inputClassName } from "@/components/ui";
import { catalogChoiceKey, type CatalogLine, type CatalogOption } from "@/lib/catalog/sales-selection";

export function CatalogPicker({ open, onClose, onPick }: {
  open: boolean;
  onClose: () => void;
  onPick: (line: CatalogLine) => void;
}) {
  return open ? createPortal(<CatalogDialog onClose={onClose} onPick={onPick} />, document.body) : null;
}

function CatalogDialog({ onClose, onPick }: {
  onClose: () => void;
  onPick: (line: CatalogLine) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<CatalogOption[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const controller = new AbortController();
    fetch("/api/catalog/order-options", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "产品库加载失败。");
        setOptions(data.options);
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

  const key = query.trim().toLowerCase();
  const matching = options?.filter(option => {
    const compact = key.replace(/\s+/g, "");
    const exactVariant = /^(?:[a-z]{2,6}-?)?\d{4}-[12]$/.test(compact);
    if (exactVariant) {
      return compact === option.orderCode || compact ===
        (option.catalogSku + "-" + option.suffix).toLowerCase() ||
        compact === (option.catalogSku.replace("-", "") + "-" + option.suffix).toLowerCase() ||
        key === option.previousSku.toLowerCase();
    }
    return [option.orderCode, option.catalogSku, option.title, option.previousSku, option.category]
      .some(value => value.toLowerCase().includes(key));
  }) ?? [];

  return (
    <dialog
      ref={dialog}
      aria-labelledby="catalog-picker-title"
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-2xl max-h-[85dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-950 shadow-xl backdrop:bg-slate-950/45 sm:p-6"
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="catalog-picker-title" className="text-base font-semibold">从产品库选款</h2>
        <Button type="button" variant="secondary" onClick={onClose}>关闭</Button>
      </div>
      <label className="mt-4 block space-y-1 text-sm font-medium">
        <span>搜索货号、下单号或品名</span>
        <input
          autoFocus
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          className={inputClassName}
        />
      </label>
      {error ? <p className="mt-4 text-sm text-red-700" role="alert">{error}</p> :
        options === null ? <p className="mt-4 text-sm" role="status">正在读取已上架款式…</p> :
        matching.length === 0 ? <p className="mt-4 text-sm" role="status">没有找到符合条件的款式。</p> :
        <>
          <p className="mt-3 text-sm text-slate-600" role="status">
            找到 {matching.length} 个规格{matching.length > 30 ? "，显示前 30 个，可继续搜索" : ""}
          </p>
          <ul className="mt-2 divide-y divide-slate-200 rounded-xl border border-slate-200">
            {matching.slice(0, 30).map(option => (
              <li key={catalogChoiceKey(option)}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-3 text-left text-sm hover:bg-blue-50 focus-visible:bg-blue-50"
                  onClick={() => onPick(option)}
                >
                  <span>
                    <strong>{option.orderCode}</strong>
                    <span className="ml-2 text-slate-700">{option.title || option.category}</span>
                    {option.specification && <span className="block text-slate-600">{option.specification}</span>}
                  </span>
                  <span className="text-slate-600">{option.referenceCny === null ? "待报价" : "¥" + option.referenceCny + " / 件"}</span>
                </button>
              </li>
            ))}
          </ul>
        </>}
    </dialog>
  );
}
