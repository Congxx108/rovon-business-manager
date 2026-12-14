"use client";

import { useActionState, useEffect, useRef } from "react";

export type OrderFormState = {
  error: string | null;
};

const initialState: OrderFormState = { error: null };

export function OrderFormShell({
  action,
  initialError = null,
  className = "business-form space-y-4",
  children,
}: {
  action: (prevState: OrderFormState, formData: FormData) => Promise<OrderFormState>;
  initialError?: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {
    ...initialState,
    error: initialError,
  });
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.error) {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [state.error]);

  return (
    <form action={formAction} className={className} aria-busy={pending}>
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
  );
}
