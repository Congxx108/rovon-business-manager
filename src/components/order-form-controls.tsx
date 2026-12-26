"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { searchOrderCustomers, type OrderCustomerSuggestion } from "@/app/(admin)/orders/actions";
import { useOrderFormContext } from "@/components/order-form-shell";
import { inputClassName, labelClassName, textareaClassName } from "@/components/ui";
import { detectCountryFromContact } from "@/lib/country-detection";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { PAYMENT_CURRENCIES, RMB_PAYMENT_METHODS, formatPaymentCurrency, suggestPaymentCurrency } from "@/lib/payment";
export { OrderItemsInput } from "@/components/order-items-input";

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
    orderForm?.notifyWarehouseChange(customer.shipping_warehouse ?? "");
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

export function OrderWarehouseHint() {
  const orderForm = useOrderFormContext();
  const [applied, setApplied] = useState(false);
  const warehouse = orderForm?.warehouseHint ?? "";
  if (!warehouse) return null;

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/50 px-3.5 py-2 text-xs text-blue-950">
      <div className="min-w-0 flex-1">
        <span className="font-semibold">客户常用货代 / 仓库：</span>
        <span className="whitespace-pre-wrap text-slate-700">{warehouse}</span>
      </div>
      <button
        type="button"
        onClick={() => {
          if (orderForm?.applyWarehouseToShippingRemark(warehouse)) {
            setApplied(true);
            window.setTimeout(() => setApplied(false), 2000);
          }
        }}
        className="shrink-0 cursor-pointer rounded-lg border border-blue-300 bg-white px-2.5 py-1 font-semibold text-blue-700 transition hover:bg-blue-100"
      >
        {applied ? "已填入发货备注" : "一键填入发货备注"}
      </button>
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

export function PaymentFields({
  allowContract = false,
  contract,
  defaultPaymentStatus = "已付全款",
  defaultDepositAmount = 0,
  defaultPaymentCurrency = "",
  defaultRmbPaymentMethod = "",
  defaultPaymentRemark = "",
  children,
}: {
  allowContract?: boolean;
  contract?: { currency: string; amount: string };
  defaultPaymentStatus?: string | null;
  defaultDepositAmount?: number | null;
  defaultPaymentCurrency?: string | null;
  defaultRmbPaymentMethod?: string | null;
  defaultPaymentRemark?: string | null;
  children?: React.ReactNode;
}) {
  const orderForm = useOrderFormContext();
  const [useContract, setUseContract] = useState(Boolean(contract));
  const [code, setCode] = useState(contract?.currency ?? "USD");
  const normalizedStatus = defaultPaymentStatus === "定金" ? "定金" : "已付全款";
  const [paymentStatus, setPaymentStatus] = useState(normalizedStatus);
  const [paymentCurrency, setPaymentCurrency] = useState(defaultPaymentCurrency ?? "");
  const [currencyTouched, setCurrencyTouched] = useState(Boolean(defaultPaymentCurrency));
  const suggestedCurrency = orderForm?.country ? suggestPaymentCurrency(orderForm.country) : "";
  const effectiveCurrency = currencyTouched ? paymentCurrency : (suggestedCurrency || paymentCurrency);

  return (
    <>
      {allowContract && <label className="business-field-full flex items-center gap-2 text-sm">
        <input type="checkbox" checked={useContract} onChange={e=>setUseContract(e.target.checked)}/>
        按外币合同结清后放货
      </label>}
      {useContract ? <>
        <input name="payment_status" type="hidden" value="定金"/>
        <label className={labelClassName}>合同币种
          <input className={inputClassName} required name="contract_currency" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} pattern="[A-Z]{3}" maxLength={3}/>
        </label>
        <label className={labelClassName}>合同应收 {code}
          <input className={inputClassName} required name="contract_amount" type="number" step="0.01" min="0.01" defaultValue={contract?.amount}/>
        </label>
        <label className={labelClassName}>已收 {code}
          <input className={inputClassName} name="opening_foreign" type="number" step="0.01" min="0" placeholder="未收留空"/>
        </label>
        <label className={labelClassName}>折合实收 RMB
          <input className={inputClassName} name="opening_rmb" type="number" step="0.01" min="0" placeholder="未收留空"/>
        </label>
        <p className="business-field-full text-xs text-slate-600">请核对合同总额（含 PI 附加费）。跨币种收款请先保存订单，再登记收款。</p>
      </> : <>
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
      </>}
      {children}
      <label className={`${labelClassName} business-field-full`}>
        付款备注
        <textarea name="payment_remark" defaultValue={defaultPaymentRemark ?? ""} rows={2} className={textareaClassName} />
      </label>
    </>
  );
}
