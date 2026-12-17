"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PackageSearch, Plus, Trash2 } from "lucide-react";
import { searchOrderCustomers, type OrderCustomerSuggestion } from "@/app/(admin)/orders/actions";
import { useOrderFormContext } from "@/components/order-form-shell";
import { Button, inputClassName, labelClassName, tableHeadClassName, tableRowClassName, textareaClassName } from "@/components/ui";
import { detectCountryFromContact } from "@/lib/country-detection";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { PAYMENT_CURRENCIES, RMB_PAYMENT_METHODS, formatPaymentCurrency, suggestPaymentCurrency } from "@/lib/payment";
import type { OrderItem } from "@/lib/types";
import { catalogChoiceKey } from "@/lib/catalog/sales-selection";
import { CatalogPicker } from "@/components/catalog-picker";

const defaultProductLineOptions = ["女包", "书包", "男包", "混合", "其他"];

type OrderItemDraft = Pick<OrderItem, "id" | "product_line" | "quantity" | "sales_amount_rmb" | "catalog_snapshot">;

export function CustomerAutocompleteFields({
  defaultCustomerName = "",
  defaultContact = "",
  defaultCountry = "",
  defaultCustomerId = null,
}: {
  defaultCustomerName?: string | null;
  defaultContact?: string | null;
  defaultCountry?: string | null;
  defaultCustomerId?: string | null;
}) {
  const orderForm = useOrderFormContext();
  const [customerName, setCustomerName] = useState(defaultCustomerName ?? "");
  const [selectedCustomerId, setSelectedCustomerId] = useState(defaultCustomerId);
  const [contact, setContact] = useState(defaultContact ?? "");
  const initialDetectedCountry = detectCountryFromContact(defaultContact);
  const [country, setCountry] = useState(defaultCountry || initialDetectedCountry || "");
  const [lastDetected, setLastDetected] = useState<string | null>(initialDetectedCountry);
  const [countryTouched, setCountryTouched] = useState(Boolean(defaultCountry));
  const [suggestions, setSuggestions] = useState<OrderCustomerSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [activeField, setActiveField] = useState<"name" | "contact" | null>(null);
  const [dropdownRect, setDropdownRect] = useState<{ left: number; top: number; width: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const nameAnchorRef = useRef<HTMLDivElement>(null);
  const contactAnchorRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const detected = detectCountryFromContact(contact);
  const activeSearchText = activeField === "contact" ? contact.trim() : activeField === "name" ? customerName.trim() : "";
  const searchText = activeSearchText || (contact.trim().length >= 2 ? contact.trim() : customerName.trim());
  const visibleSuggestions = open && searchText.length >= 2 ? suggestions : [];
  const activeAnchorRef = activeField === "name" ? nameAnchorRef : activeField === "contact" ? contactAnchorRef : null;

  useEffect(() => {
    if (searchText.length < 2) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchOrderCustomers(searchText).then((results) => {
        if (!cancelled) {
          setSuggestions(results);
          setOpen(true);
        }
      });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchText]);

  useEffect(() => {
    if (!visibleSuggestions.length) return;

    function updateDropdownPosition() {
      const anchor = activeAnchorRef?.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      setDropdownRect({
        left: rect.left,
        top: rect.bottom + 8,
        width: rect.width,
      });
    }

    const frame = window.requestAnimationFrame(updateDropdownPosition);
    window.addEventListener("resize", updateDropdownPosition);
    window.addEventListener("scroll", updateDropdownPosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateDropdownPosition);
      window.removeEventListener("scroll", updateDropdownPosition, true);
    };
  }, [activeAnchorRef, visibleSuggestions.length]);

  useEffect(() => {
    if (!orderForm) return;
    return orderForm.subscribePrefill((detail) => {
      setSelectedCustomerId(null);
      const nextName = detail.customerName || detail.companyName || "";
      if (nextName) setCustomerName(nextName);
      if (detail.contact) setContact(detail.contact);
      if (detail.country) {
        setCountry(detail.country);
        setCountryTouched(true);
      }
      setOpen(false);
    });
  }, [orderForm]);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !dropdownRef.current?.contains(target)) {
        setOpen(false);
        setActiveField(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setActiveField(null);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  function updateCountry(nextCountry: string, touched: boolean) {
    setCountry(nextCountry);
    setCountryTouched(touched);
    orderForm?.notifyCountryChange(nextCountry);
  }

  function chooseCustomer(customer: OrderCustomerSuggestion) {
    setSelectedCustomerId(customer.id);
    setCustomerName(customer.name);
    setContact(customer.contact ?? "");
    updateCountry(customer.country ?? "", true);
    setOpen(false);
    setActiveField(null);
  }

  return (
    <div ref={rootRef} className="contents">
      {(selectedCustomerId || defaultCustomerId) ? <input type="hidden" name="customer_id" value={selectedCustomerId ?? ""} /> : null}
      <div ref={nameAnchorRef} className="relative">
        <label className={labelClassName}>
          客户名
          <input
            name="customer_name"
            value={customerName}
            onFocus={() => {
              setActiveField("name");
              if (customerName.trim().length >= 2) setOpen(true);
            }}
            onChange={(event) => {
              const nextName = event.target.value;
              setSelectedCustomerId(null);
              setCustomerName(nextName);
              setActiveField("name");
              setOpen(nextName.trim().length >= 2);
            }}
            placeholder="输入客户名可匹配老客户"
            className={inputClassName}
          />
        </label>
        {activeField === "name" ? <CustomerDropdown refObject={dropdownRef} rect={dropdownRect} customers={visibleSuggestions} onChoose={chooseCustomer} /> : null}
      </div>
      <div ref={contactAnchorRef} className="relative">
        <label className={labelClassName}>
          联系方式 / WhatsApp
          <input
            name="contact"
            value={contact}
            onFocus={() => {
              setActiveField("contact");
              if (contact.trim().length >= 2) setOpen(true);
            }}
            onChange={(event) => {
              const nextContact = event.target.value;
              setSelectedCustomerId(null);
              const nextDetected = detectCountryFromContact(nextContact);
              setContact(nextContact);
              setActiveField("contact");
              setOpen(nextContact.trim().length >= 2);
              if (nextDetected && (!countryTouched || !country || country === lastDetected)) {
                updateCountry(nextDetected, false);
                setLastDetected(nextDetected);
              }
            }}
            placeholder="输入 WhatsApp 可匹配老客户"
            className={inputClassName}
          />
        </label>
        {activeField === "contact" ? <CustomerDropdown refObject={dropdownRef} rect={dropdownRect} customers={visibleSuggestions} onChoose={chooseCustomer} /> : null}
      </div>
      <label className={labelClassName}>
        国家/渠道<span className="ml-1 text-rose-600">*</span>
        <input
          name="country"
          required
          value={country}
          onChange={(event) => updateCountry(event.target.value, true)}
          placeholder="例如 加纳 / 微信订单"
          className={inputClassName}
        />
        {detected ? <span className="mt-1 block text-xs text-slate-500">已根据联系方式识别：{detected}，可手动修改。</span> : null}
      </label>
    </div>
  );
}

function CustomerDropdown({
  refObject,
  rect,
  customers,
  onChoose,
}: {
  refObject: React.RefObject<HTMLDivElement | null>;
  rect: { left: number; top: number; width: number } | null;
  customers: OrderCustomerSuggestion[];
  onChoose: (customer: OrderCustomerSuggestion) => void;
}) {
  if (!customers.length || !rect) return null;

  return createPortal(
    <div
      ref={refObject}
      className="fixed z-[140] max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl shadow-slate-900/18"
      style={{ left: rect.left, top: rect.top, width: rect.width }}
    >
      {customers.map((customer) => (
        <button
          key={customer.id}
          type="button"
          onClick={() => onChoose(customer)}
          className="block w-full rounded-xl px-3 py-2 text-left text-sm transition hover:bg-blue-50/70"
        >
          <div className="flex min-w-0 items-center gap-2 font-semibold text-slate-950">
            <span className="truncate">{customer.name}</span>
            <span className="shrink-0 text-xs font-medium text-slate-500">{customer.country ?? "-"}</span>
          </div>
          <div className="mt-1 truncate text-xs text-slate-500">{customer.contact ?? "-"}</div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
            <span>最近下单 {formatDate(customer.last_order_date)}</span>
            <span>历史订单 {formatNumber(customer.total_orders)}</span>
            <span>历史销售 {formatRmb(Number(customer.total_sales_rmb ?? 0))}</span>
          </div>
        </button>
      ))}
    </div>,
    document.body,
  );
}

export function OrderItemsInput({
  defaultItems,
  catalogAvailable = false,
  productLineOptions = defaultProductLineOptions,
}: {
  defaultItems?: OrderItemDraft[];
  catalogAvailable?: boolean;
  productLineOptions?: string[];
}) {
  const fallbackLine = productLineOptions[0] ?? "女包";
  const [pickTarget, setPickTarget] = useState<{ mode: "row"; index: number } | { mode: "batch" } | null>(null);
  const hasCatalogFields = catalogAvailable || !!defaultItems?.some(item => item.catalog_snapshot);
  const [items, setItems] = useState<OrderItemDraft[]>(
    defaultItems?.length
      ? defaultItems
      : [{ id: "", product_line: fallbackLine, quantity: 0, sales_amount_rmb: 0 }],
  );
  const totals = useMemo(
    () => ({
      quantity: items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
      sales: items.reduce((sum, item) => sum + Number(item.sales_amount_rmb || 0), 0),
    }),
    [items],
  );

  function updateItem(index: number, patch: Partial<OrderItemDraft>) {
    setItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  }

  function removeItem(index: number) {
    setItems((current) => (current.length > 1 ? current.filter((_, itemIndex) => itemIndex !== index) : current));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 tabular-nums">
            共 {items.length} 行 · {totals.quantity.toLocaleString()} 件
          </span>
          <span className="rounded-full bg-blue-50 px-2.5 py-1 font-semibold text-blue-800 tabular-nums">
            总销售额 ¥{totals.sales.toLocaleString()}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {catalogAvailable ? (
            <Button
              type="button"
              variant="primary"
              className="h-8 gap-1.5 px-3 text-xs"
              onClick={() => setPickTarget({ mode: "batch" })}
            >
              <PackageSearch className="size-3.5" />
              <span>从产品库批量选款</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            className="h-8 gap-1 px-3 text-xs"
            onClick={() => setItems((current) => [...current, { id: "", product_line: fallbackLine, quantity: 0, sales_amount_rmb: 0 }])}
          >
            <Plus className="size-3.5" />
            <span>添加产品类目</span>
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="w-full min-w-[700px] table-fixed text-left text-sm">
          <thead className={tableHeadClassName}>
            <tr>
              <th className="w-[44px] px-2 py-2.5 text-center font-medium">#</th>
              <th className="px-3 py-2.5 font-medium">产品类目 / 货号快照</th>
              <th className="w-[132px] px-3 py-2.5 text-right font-medium">数量（件）</th>
              <th className="w-[168px] px-3 py-2.5 text-right font-medium">销售额 RMB</th>
              <th className="w-[96px] px-3 py-2.5 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const avgUnit =
                Number(item.quantity) > 0 && Number(item.sales_amount_rmb) > 0
                  ? (Number(item.sales_amount_rmb) / Number(item.quantity)).toFixed(2)
                  : null;
              return (
                <tr key={`${item.id}-${index}`} className={tableRowClassName}>
                  <td className="px-2 py-2.5 text-center text-xs font-semibold text-slate-400 tabular-nums">
                    {index + 1}
                  </td>
                  <td className="px-3 py-2.5">
                    <input type="hidden" name="item_id" value={item.id} />
                    {hasCatalogFields && (
                      <input
                        type="hidden"
                        name="item_catalog_choice"
                        value={
                          item.catalog_snapshot
                            ? JSON.stringify({
                                productId: item.catalog_snapshot.productId,
                                suffix: item.catalog_snapshot.suffix,
                              })
                            : ""
                        }
                      />
                    )}
                    <select
                      name="item_product_line"
                      required={Boolean(item.catalog_snapshot)}
                      value={item.product_line}
                      onChange={(event) => updateItem(index, { product_line: event.target.value })}
                      className={`${inputClassName} mt-0! h-9!`}
                    >
                      <option value="" disabled>请选择统计类目</option>
                      {item.product_line && !productLineOptions.includes(item.product_line) && (
                        <option value={item.product_line}>{item.product_line}</option>
                      )}
                      {productLineOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                    {item.catalog_snapshot ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          #{item.catalog_snapshot.orderCode}
                        </span>
                        {item.catalog_snapshot.specification ? <span>{item.catalog_snapshot.specification}</span> : null}
                        {item.catalog_snapshot.referenceCny !== null ? (
                          <span className="text-slate-400 tabular-nums">参考 ¥{item.catalog_snapshot.referenceCny}/件</span>
                        ) : null}
                        <button
                          type="button"
                          className="cursor-pointer text-slate-400 hover:text-rose-600 hover:underline"
                          onClick={() => updateItem(index, { catalog_snapshot: null })}
                        >
                          解绑
                        </button>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <input
                      name="item_quantity"
                      type="number"
                      min={0}
                      value={item.quantity}
                      onChange={(event) => updateItem(index, { quantity: Number(event.target.value) })}
                      className={`${inputClassName} mt-0! h-9! text-right tabular-nums`}
                    />
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <input
                      name="item_sales_amount_rmb"
                      type="number"
                      min={0}
                      step="0.01"
                      value={item.sales_amount_rmb}
                      onChange={(event) => updateItem(index, { sales_amount_rmb: Number(event.target.value) })}
                      className={`${inputClassName} mt-0! h-9! text-right tabular-nums`}
                    />
                    {avgUnit ? (
                      <div className="mt-1 text-right text-[11px] text-slate-400 tabular-nums">
                        均价 ¥{avgUnit}/件
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right align-top">
                    <div className="inline-flex items-center justify-end gap-1 pt-0.5">
                      {catalogAvailable ? (
                        <button
                          type="button"
                          onClick={() => setPickTarget({ mode: "row", index })}
                          title={item.catalog_snapshot ? "从产品库换款" : "从产品库选款"}
                          aria-label={item.catalog_snapshot ? `第 ${index + 1} 行换款` : `第 ${index + 1} 行选款`}
                          className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-blue-50 hover:text-blue-700"
                        >
                          <PackageSearch className="size-4" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        disabled={items.length === 1}
                        title="删除该行"
                        aria-label={`删除第 ${index + 1} 行`}
                        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <CatalogPicker
        open={pickTarget !== null}
        defaultMultiple={pickTarget?.mode === "batch"}
        onClose={() => setPickTarget(null)}
        onPick={(picked) => {
          if (!pickTarget || !picked.length) return;
          if (pickTarget.mode === "row") {
            const [line, ...extra] = picked;
            const current = items[pickTarget.index];
            const previous = current.catalog_snapshot;
            const nextSnap = previous && catalogChoiceKey(previous) === catalogChoiceKey(line) ? previous : line;
            setItems((rows) => [
              ...rows.map((row, idx) =>
                idx === pickTarget.index
                  ? { ...row, catalog_snapshot: nextSnap, product_line: nextSnap.category || row.product_line }
                  : row,
              ),
              ...extra.map((option) => ({
                id: "",
                product_line: option.category || fallbackLine,
                quantity: 0,
                sales_amount_rmb: 0,
                catalog_snapshot: option,
              })),
            ]);
          } else {
            const replaceFirstEmpty =
              items.length === 1 && !items[0].catalog_snapshot && Number(items[0].quantity) === 0 && Number(items[0].sales_amount_rmb) === 0;
            const added = picked.map((option) => ({
              id: "",
              product_line: option.category || fallbackLine,
              quantity: 0,
              sales_amount_rmb: 0,
              catalog_snapshot: option,
            }));
            setItems((rows) => (replaceFirstEmpty ? added : [...rows, ...added]));
          }
          setPickTarget(null);
        }}
      />
    </div>
  );
}

export function PaymentFields({
  defaultPaymentStatus = "已付全款",
  defaultDepositAmount = 0,
  defaultPaymentCurrency = "",
  defaultRmbPaymentMethod = "",
  defaultPaymentRemark = "",
  children,
}: {
  defaultPaymentStatus?: string | null;
  defaultDepositAmount?: number | null;
  defaultPaymentCurrency?: string | null;
  defaultRmbPaymentMethod?: string | null;
  defaultPaymentRemark?: string | null;
  children?: React.ReactNode;
}) {
  const orderForm = useOrderFormContext();
  const normalizedStatus = defaultPaymentStatus === "定金" ? "定金" : "已付全款";
  const [paymentStatus, setPaymentStatus] = useState(normalizedStatus);
  const [paymentCurrency, setPaymentCurrency] = useState(defaultPaymentCurrency ?? "");
  const [currencyTouched, setCurrencyTouched] = useState(Boolean(defaultPaymentCurrency));
  const suggestedCurrency = orderForm?.country ? suggestPaymentCurrency(orderForm.country) : "";
  const effectiveCurrency = currencyTouched ? paymentCurrency : (suggestedCurrency || paymentCurrency);

  return (
    <>
      <label className={labelClassName}>
        付款状态
        <select
          name="payment_status"
          value={paymentStatus}
          onChange={(event) => setPaymentStatus(event.target.value)}
          className={inputClassName}
        >
          <option value="已付全款">已付全款</option>
          <option value="定金">定金</option>
        </select>
      </label>
      {paymentStatus === "定金" ? (
        <label className={`${labelClassName} polish-fade-in`}>
          定金金额 RMB
          <input
            name="deposit_amount_rmb"
            type="number"
            min={0}
            step="0.01"
            defaultValue={defaultDepositAmount ?? 0}
            className={inputClassName}
          />
        </label>
      ) : (
        <input type="hidden" name="deposit_amount_rmb" value="0" />
      )}
      <label className={labelClassName}>
        客户支付货币
        <select
          name="payment_currency"
          value={effectiveCurrency}
          onChange={(event) => {
            setPaymentCurrency(event.target.value);
            setCurrencyTouched(true);
          }}
          className={inputClassName}
        >
          <option value="">未填写</option>
          {PAYMENT_CURRENCIES.map((currency) => (
            <option key={currency} value={currency}>
              {formatPaymentCurrency(currency)}
            </option>
          ))}
        </select>
      </label>
      {effectiveCurrency === "RMB" ? (
        <label className={`${labelClassName} polish-fade-in`}>
          人民币收款方式
          <select name="rmb_payment_method" defaultValue={defaultRmbPaymentMethod ?? ""} className={inputClassName}>
            <option value="">未填写</option>
            {RMB_PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="rmb_payment_method" value="" />
      )}
      {children}
      <label className={`${labelClassName} business-field-full`}>
        付款备注
        <textarea name="payment_remark" defaultValue={defaultPaymentRemark ?? ""} rows={2} className={textareaClassName} />
      </label>
    </>
  );
}
