"use client";

import { useMemo, useRef, useState } from "react";
import { Copy, ImageOff, PackageSearch, Search, Trash2 } from "lucide-react";
import { Badge, Button, inputClassName } from "@/components/ui";
import { CatalogPicker, useCatalogOptions } from "@/components/catalog-picker";
import { catalogChoiceKey, type CatalogOption } from "@/lib/catalog/sales-selection";
import { catalogMatches, pasteCodes } from "@/lib/catalog/catalog-search";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import { catalogOrigin, lineAmount, orderCategory, type OrderDraft, type OrderSources } from "@/lib/order-lines";

type Row = {
  key: number;
  draft: OrderDraft;
  qty: string;
  price: string;
  amount: string;
  totalMode: boolean;
};
const field = inputClassName + " mt-0! h-9! px-2!";
const money = (n: number) => n.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const origin = { factory: "工厂", clearance: "尾货" };

function initialRow(draft: OrderDraft, key: number): Row {
  const unit = draft.unit_price_rmb;
  const hasTotal = !!draft.id || draft.sales_amount_rmb > 0;
  return {
    key, draft,
    qty: draft.quantity || draft.id ? String(draft.quantity) : "",
    price: unit != null ? Number(unit).toFixed(2) : "",
    amount: hasTotal ? Number(draft.sales_amount_rmb).toFixed(2) : "",
    totalMode: unit == null && hasTotal,
  };
}

function total(row: Row) {
  if (row.totalMode) return row.amount;
  return row.qty && row.price ? lineAmount(Number(row.qty), Number(row.price)).toFixed(2) : "";
}

function Thumbnail({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <div className="grid size-12 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400"><ImageOff size={17} /></div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={factoryImageSrc(url, 0, "thumb")} onError={() => setFailed(true)} loading="lazy" alt="" className="size-12 shrink-0 rounded-lg border border-slate-200 object-contain" />;
}

export function OrderItemsInput({ defaultItems = [], catalogAvailable, productLineOptions: categories }: {
  defaultItems?: OrderDraft[];
  catalogAvailable: boolean;
  productLineOptions: OrderSources;
}) {
  const [rows, setRows] = useState(() => defaultItems.map(initialRow));
  const counter = useRef(defaultItems.length);
  const [query, setQuery] = useState("");
  const [pick, setPick] = useState<number | "batch" | null>(null);
  const needsImage = defaultItems.some(item => item.catalog_snapshot && !item.catalog_snapshot.imageUrl);
  const catalog = useCatalogOptions(catalogAvailable && (!!query || pick !== null || needsImage));
  const images = useMemo(() => new Map(catalog.options?.map(o => [catalogChoiceKey(o), o.imageUrl])), [catalog.options]);
  const matches = useMemo(() => catalogMatches(query.trim() ? catalog.options ?? [] : [], query), [catalog.options, query]);
  const sources = Object.keys(origin) as (keyof OrderSources)[];
  const qty = rows.reduce((sum, row) => sum + Number(row.qty), 0);
  const cents = rows.reduce((sum, row) => sum + Math.round(Number(total(row)) * 100), 0);
  const incomplete = rows.some(row => !row.qty || !total(row));
  const canAdd = !!query.trim() && matches.rows.length > 0 && !matches.missing.length && !matches.ambiguous.length &&
    (matches.rows.length === 1 || /[\s,，、;；]/.test(query.trim()) && /\d/.test(query));

  function patch(key: number, change: Partial<Row>) {
    setRows(current => current.map(row => row.key === key ? { ...row, ...change } : row));
  }
  function addProducts(products: CatalogOption[]) {
    if (typeof pick === "number") {
      const old = rows.find(r => r.key === pick);
      if (old?.draft.catalog_snapshot && catalogChoiceKey(old.draft.catalog_snapshot) === catalogChoiceKey(products[0])) {
        setPick(null);
        return;
      }
      if (old && (old.price || old.amount || old.draft.manual_code || old.draft.item_description) &&
          !window.confirm("更换货号会保留数量，清除原行的临时款号、描述和金额，并带入新款参考价。确认换款？")) return;
    }
    const additions = products.map(p => initialRow({
      id: "", product_line: orderCategory(p), business_line: catalogOrigin(p), catalog_snapshot: p,
      quantity: 0, sales_amount_rmb: 0, unit_price_rmb: p.referenceCny,
    }, counter.current++));
    if (typeof pick === "number") {
      const old = rows.find(row => row.key === pick);
      if (old) {
        const next = additions[0];
        patch(old.key, { ...next, key: old.key, qty: old.qty, draft: { ...next.draft, id: old.draft.id } });
      }
    } else {
      setRows(current => [...current, ...additions]);
    }
    setPick(null);
    setQuery("");
  }

  return <div className="order-lines space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="pending_item_search" value={query.trim()}/>
      {catalogAvailable && <>
        <label className="relative min-w-0 flex-[1_1_260px]">
          <Search size={16} className="absolute top-3 left-3 text-slate-500" />
          <input type="search" onPaste={e => pasteCodes(e, setQuery)} value={query} aria-label="搜索货号" autoComplete="off"
            className={inputClassName + " mt-0! pl-9!"} placeholder="搜货号、下单号或品类，支持批量粘贴"
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (!e.nativeEvent.isComposing && canAdd) addProducts(matches.rows);
              }
              if (e.key === "Escape") setQuery("");
            }} />
        </label>
        <Button className="gap-1.5 px-3!" onClick={() => { setQuery(""); setPick("batch"); }}>
          <PackageSearch size={16}/>看图批量选款
        </Button>
      </>}
      <Button variant="secondary" className="px-3!" onClick={() => {
        const row = initialRow({ id: "", product_line: "", quantity: 0, sales_amount_rmb: 0 }, counter.current++);
        setRows(current => [...current, row]);
        setQuery("");
      }}>无货号录入</Button>
    </div>
    {catalogAvailable && query.trim() && <div className="rounded-xl border border-blue-200 bg-white p-3 text-sm">
      {catalog.error ? <div role="alert">{catalog.error} <Button variant="secondary" onClick={catalog.refresh}>重试</Button></div>
        : !catalog.options ? <p role="status">正在加载在售款式…</p> : <>
          <div className="flex flex-wrap items-center justify-between gap-2" role="status">
            <span>{matches.rows.length ? "匹配 " + matches.rows.length + " 个规格" : "未找到在售款式，请核对货号或使用无货号录入"}</span>
            {canAdd && <Button className="h-8! text-xs!" onClick={() => addProducts(matches.rows)}>加入订单 ↵</Button>}
            <Button variant="ghost" className="h-8!" onClick={() => setQuery("")}>收起</Button>
          </div>
          {matches.missing.length > 0 && <p className="break-all text-amber-800">未匹配 {matches.missing.join("、")}</p>}
          {matches.ambiguous.length > 0 && <p className="text-amber-800">{matches.ambiguous.join("、")} 有多个规格，请选定具体下单号。</p>}
          <div className="mt-1 max-h-64 divide-y divide-slate-100 overflow-auto">
            {matches.rows.map(p => <button type="button" key={catalogChoiceKey(p)} onClick={() => addProducts([p])}
              className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-blue-50">
              <Thumbnail url={p.imageUrl}/>
              <span className="min-w-0 flex-1 break-words"><strong>{p.orderCode}</strong> {p.catalogSku !== p.orderCode && p.catalogSku}
                <span className="block text-xs text-slate-600">{origin[catalogOrigin(p)]} · {p.category} · {p.specification}</span>
              </span>
              <span>{p.referenceCny == null ? "待报价" : "¥" + money(p.referenceCny)}</span>
            </button>)}
          </div>
        </>}
    </div>}
    {!categories.factory.length && !categories.clearance.length && <p role="alert" className="text-amber-800">品类读取失败，请刷新后重试。已有订单明细仍保留。</p>}
    <div className="rounded-xl border border-slate-200 text-sm tabular-nums">
      <div className="order-line order-line-head rounded-t-xl bg-slate-50 text-xs text-slate-600">
        <span>货号 / 规格</span><span>数量（件）</span><span>成交单价（¥）</span><span>小计（¥）</span><span>操作</span>
      </div>
      {!rows.length && <p className="p-6 text-center text-slate-500">还没有商品，请搜索货号或添加明细。</p>}
      {rows.map((row, i) => {
        const { draft: item, key } = row;
        const p = item.catalog_snapshot;
        const imageUrl = p ? p.imageUrl || images.get(catalogChoiceKey(p)) : undefined;
        const source = item.business_line || (p && catalogOrigin(p));
        const isActive = !!source && categories[source].includes(item.product_line);
        const amount = total(row);
        const avg = Number(row.qty) > 0 && amount ? (Number(amount) / Number(row.qty)).toFixed(2) : "";
        const prefix = "第 " + (i + 1) + " 行";
        const input = field + " text-right tabular-nums";
        const bind = (change: Partial<OrderDraft>) => patch(key, { draft: { ...item, ...change } });
        return <div className="order-line border-t border-slate-100" key={key}>
          <div className="min-w-0">
            <input type="hidden" name="item_id" value={item.id}/>
            <input type="hidden" name="item_business_line" value={source ?? ""}/>
            <input type="hidden" name="item_product_line" value={item.product_line}/>
            <input type="hidden" name="item_catalog_choice" value={p ? JSON.stringify({ productId: p.productId, suffix: p.suffix }) : ""}/>
            <input type="hidden" name="item_manual_code" value={item.manual_code ?? ""}/>
            <input type="hidden" name="item_description" value={item.item_description ?? ""}/>
            <input type="hidden" name="item_unit_price_rmb" value={row.totalMode ? "" : row.price}/>
            <input type="hidden" name="item_sales_amount_rmb" value={amount}/>
            {p ? <div className="flex items-center gap-3">
              <Thumbnail key={imageUrl} url={imageUrl}/>
              <div className="min-w-0 break-words">
                <div className="flex flex-wrap items-center gap-1.5">
                  <strong>{p.orderCode}</strong>
                  <Badge tone={source === "clearance" ? "warning" : "info"}>{origin[catalogOrigin(p)]} · {orderCategory(p)}</Badge>
                </div>
                <div className="mt-1 text-xs text-slate-500">{[p.catalogSku !== p.orderCode && p.catalogSku, p.specification, p.referenceCny != null && "参考 ¥" + money(p.referenceCny)].filter(Boolean).join(" · ")}</div>
              </div>
            </div> : <div className="space-y-1.5">
              <select aria-label={prefix + "货源和品类"} className={field} required
                value={isActive ? source + ":" + item.product_line : item.product_line ? "legacy" : ""}
                onChange={e => {
                  const [line, ...name] = e.target.value.split(":");
                  bind({ business_line: line as keyof OrderSources, product_line: name.join(":") });
                }}>
                <option value="" disabled>选择货源和品类</option>
                {!isActive && item.product_line && <option value="legacy" disabled>{item.product_line}（历史）</option>}
                {sources.map(s => <optgroup key={s} label={origin[s]}>
                  {categories[s].map(c => <option key={c} value={s + ":" + c}>{origin[s]} · {c}</option>)}
                </optgroup>)}
              </select>
              <div className="flex gap-1.5">
                <input aria-label={prefix + "临时款号"} maxLength={100} className={field + " min-w-0 flex-1"} placeholder="临时款号" value={item.manual_code ?? ""} onChange={e => bind({ manual_code: e.target.value })}/>
                <input aria-label={prefix + "产品描述"} maxLength={240} className={field + " min-w-0 flex-[1.5]"} placeholder="产品描述（选填）" value={item.item_description ?? ""} onChange={e => bind({ item_description: e.target.value })}/>
              </div>
            </div>}
            <details className="mt-1 text-xs text-slate-600" open={!!item.supply_mode && item.supply_mode!=="spot"}>
              <summary className="cursor-pointer">供货方式 · 配色 · 工艺</summary>
              <div className="mt-2 grid gap-1 sm:grid-cols-2">
                <select className={field} name="item_supply" aria-label={prefix+"供货方式"} value={item.supply_mode??""}
                  onChange={e=>bind({supply_mode:e.target.value as OrderDraft["supply_mode"]})}>
                  <option value="">随订单（生产默认自有厂）</option>
                  <option value="spot">现货</option><option value="in_house">自有工厂</option><option value="outsourced">外协加工</option>
                </select>
                <input className={field} name="item_colors" placeholder="黑 600 / 灰 400" aria-label={prefix+"颜色配比"}
                  value={item.color_breakdown??""} onChange={e=>bind({color_breakdown:e.target.value})}/>
                <input className={field+" sm:col-span-2"} name="item_craft" placeholder="单款工艺（生产单可见）"
                  value={item.item_customization??""} onChange={e=>bind({item_customization:e.target.value})}/>
              </div>
            </details>
          </div>
          <label><span>数量（件）</span><input className={input} type="number" name="item_quantity" aria-label={prefix + "数量"} min={item.id && !item.quantity ? 0 : 1} step="1" required placeholder="数量" value={row.qty} onChange={e => patch(key, { qty: e.target.value })}/></label>
          <label><span>成交单价（¥）</span>
            {row.totalMode ? <div className="py-2 text-slate-600">{avg ? "≈" + avg : "—"}</div> :
              <input aria-label={prefix + "成交单价"} className={input} type="number" min="0" step="0.01" required placeholder="单价" value={row.price} onChange={e => patch(key, { price: e.target.value })}/>}
          </label>
          <div className="min-w-0 break-words">
            <span className="mobile-label">小计（¥）</span>
            {row.totalMode ? <input aria-label={prefix + "整批金额"} className={input} type="number" min="0" step="0.01" required placeholder="整批金额" value={row.amount} onChange={e => patch(key, { amount: e.target.value })}/> :
              <div className="py-2 font-semibold">{amount ? money(Number(amount)) : "—"}</div>}
            <button type="button" className="mt-1 text-xs text-blue-700 hover:underline" onClick={() => {
              if (row.totalMode && avg && lineAmount(Number(row.qty), Number(avg)) !== Number(amount) &&
                !window.confirm("均价四舍五入后小计将变为 ¥" + money(lineAmount(Number(row.qty), Number(avg))) + "，确认按单价计费？")) return;
              patch(key, { totalMode: !row.totalMode, price: row.totalMode ? avg : row.price, amount });
            }}>{row.totalMode ? "改单价" : "填整批价"}</button>
          </div>
          <div className="order-line-tools flex items-center justify-end gap-0.5 text-slate-500">
            {catalogAvailable && <button className="px-1 text-xs text-blue-700 hover:underline" type="button" onClick={() => { setQuery(""); setPick(key); }}>{p ? "换款" : "选款"}</button>}
            <button type="button" title="复制行" aria-label={prefix + "复制"} onClick={() => {
              const copy = { ...row, key: counter.current++, draft: { ...item, id: "" } };
              setRows([...rows.slice(0, i + 1), copy, ...rows.slice(i + 1)]);
            }}><Copy size={15}/></button>
            <button type="button" title="删除行" aria-label={prefix + "删除"} className="hover:text-rose-700" onClick={() => setRows(rows.filter(r => r.key !== key))}><Trash2 size={15}/></button>
          </div>
        </div>;
      })}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-slate-200 bg-slate-50 px-3 py-3" aria-live="polite">
        <span>{rows.length} 行 · {qty.toLocaleString()} 件</span>
        <span>订单合计 <strong className="ml-1 text-lg">{incomplete ? "待填完整" : "¥" + money(cents / 100)}</strong></span>
      </div>
    </div>
    <CatalogPicker open={pick !== null} catalog={catalog} onClose={() => setPick(null)} onPick={addProducts}
      defaultMultiple={pick === "batch"} max={pick === "batch" ? Infinity : 1}/>
  </div>;
}
