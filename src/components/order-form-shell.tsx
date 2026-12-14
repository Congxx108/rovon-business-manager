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
  initialError = null,
  initialCountry = "",
  className = "business-form space-y-4",
  children,
}: {
  action: (prevState: OrderFormState, formData: FormData) => Promise<OrderFormState>;
  initialError?: string | null;
  initialCountry?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {
    ...initialState,
    error: initialError,
  });
  const [country, setCountry] = useState(initialCountry);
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
    () => ({ country, notifyCountryChange, subscribePrefill, applyParsedText }),
    [country, notifyCountryChange, subscribePrefill, applyParsedText],
  );

  return (
    <OrderFormContext.Provider value={ctx}>
      <form ref={formRef} action={formAction} className={className} aria-busy={pending}>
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
