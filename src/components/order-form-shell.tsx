"use client";

import { createContext, useActionState, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ParsedCustomerText } from "@/lib/ai-helpers";

export type OrderFormState = {
  error: string | null;
};

type PrefillListener = (parsed: ParsedCustomerText) => void;

type OrderFormContextValue = {
  country: string;
  notifyCountryChange: (nextCountry: string) => void;
  warehouseHint: string;
  notifyWarehouseChange: (nextWarehouse: string) => void;
  applyWarehouseToShippingRemark: (warehouse: string) => boolean;
  subscribePrefill: (listener: PrefillListener) => () => void;
  applyParsedText: (parsed: ParsedCustomerText) => void;
};

const OrderFormContext = createContext<OrderFormContextValue | null>(null);

export function useOrderFormContext() {
  return useContext(OrderFormContext);
}

const initialState: OrderFormState = { error: null };

export function OrderFormShell({
  action,
  confirmCreditCancellation = false,
  initialError = null,
  initialCountry = "",
  initialShippingWarehouse = "",
  className = "business-form space-y-4",
  children,
}: {
  action: (prevState: OrderFormState, formData: FormData) => Promise<OrderFormState>;
  confirmCreditCancellation?: boolean;
  initialError?: string | null;
  initialCountry?: string;
  initialShippingWarehouse?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {
    ...initialState,
    error: initialError,
  });
  const [country, setCountry] = useState(initialCountry);
  const [warehouseHint, setWarehouseHint] = useState(initialShippingWarehouse);
  const listenersRef = useRef<Set<PrefillListener>>(new Set());
  const errorRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.error) {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [state.error]);

  const notifyCountryChange = useCallback((nextCountry: string) => {
    setCountry(nextCountry);
  }, []);

  const notifyWarehouseChange = useCallback((nextWarehouse: string) => {
    setWarehouseHint(nextWarehouse.trim());
  }, []);

  const applyWarehouseToShippingRemark = useCallback((warehouse: string) => {
    const clean = warehouse.trim();
    const el = formRef.current?.querySelector<HTMLTextAreaElement>('textarea[name="shipping_remark"]');
    if (!clean || !el) return false;
    if (!el.value.includes(clean)) {
      el.value = el.value.trim() ? `${el.value.trim()}\n货代/仓库：${clean}` : `货代/仓库：${clean}`;
    }
    el.focus();
    return true;
  }, []);

  const subscribePrefill = useCallback((listener: PrefillListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const applyParsedText = useCallback((parsed: ParsedCustomerText) => {
    listenersRef.current.forEach((listener) => listener(parsed));
    if (parsed.country) setCountry(parsed.country);
    const remarkEl = formRef.current?.querySelector<HTMLTextAreaElement>('textarea[name="remark"]');
    if (remarkEl && (parsed.address || parsed.remark)) {
      const extra = [parsed.address ? `收货地址：${parsed.address}` : "", parsed.remark].filter(Boolean).join("\n");
      if (extra && !remarkEl.value.includes(extra)) {
        remarkEl.value = remarkEl.value ? `${remarkEl.value}\n${extra}` : extra;
      }
    }
  }, []);

  const ctx = useMemo<OrderFormContextValue>(
    () => ({
      country,
      notifyCountryChange,
      warehouseHint,
      notifyWarehouseChange,
      applyWarehouseToShippingRemark,
      subscribePrefill,
      applyParsedText,
    }),
    [
      country,
      notifyCountryChange,
      warehouseHint,
      notifyWarehouseChange,
      applyWarehouseToShippingRemark,
      subscribePrefill,
      applyParsedText,
    ],
  );

  return (
    <OrderFormContext.Provider value={ctx}>
      <form ref={formRef} onSubmit={e=>{
        if(confirmCreditCancellation && e.currentTarget.querySelector('[name="is_refund_or_cancelled"]:checked') &&
          !window.confirm("取消后样费仍占用额度，请在订单下方打开样费台账，按约释放或退款。确认取消？")) e.preventDefault();
      }} action={formAction} className={className} aria-busy={pending}>
        {state.error ? (
          <div
            ref={errorRef}
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 shadow-xs"
          >
            {state.error}
          </div>
        ) : null}
        <fieldset disabled={pending} className="space-y-4 disabled:opacity-75">
          {children}
        </fieldset>
      </form>
    </OrderFormContext.Provider>
  );
}
