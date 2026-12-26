"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { invalidateSwrPrefixes } from "./swr-provider";
import { Button, inputClassName } from "./ui";

const endpoints = {
  save: "/api/samples",
  upload: "/api/samples",
  credit: "/api/samples",
  deliver: "/api/orders/delivery",
  production: "/api/production",
  ship: "/api/orders/shipments",
  voidShipment: "/api/orders/shipments",
};

export function MutationForm({
  action,
  children,
  label,
  done,
}: {
  action: keyof typeof endpoints;
  children: ReactNode;
  label: string;
  done?: (id: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = e.currentTarget;
        const body = new FormData(form);
        body.set("action", action);
        if (action === "credit" || action === "ship")
          body.set("request_id", (form.dataset.requestId ??= crypto.randomUUID()));
        setBusy(true);
        setError("");
        setSaved(false);
        try {
          const response = await fetch(endpoints[action], {
            method: "POST",
            body,
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error);
          delete form.dataset.requestId;
          setSaved(true);
          if (action !== "save" && action !== "production") form.reset();
          void invalidateSwrPrefixes("/api/samples", "/api/production", "/api/orders", "/api/customers");
          done?.(result.id);
          router.refresh();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
      <div className="col-span-full flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "保存中…" : label}
        </Button>
        <span role="status" className={error ? "text-red-700" : "text-emerald-700"}>
          {error || (saved && "已保存")}
        </span>
      </div>
    </form>
  );
}

export function Field({
  name,
  title,
  value,
  type = "text",
  required = false,
}: {
  name: string;
  title: string;
  value?: string | number | null;
  type?: string;
  required?: boolean;
}) {
  return (
    <label>
      {title}
      <input
        className={inputClassName}
        type={type}
        name={name}
        required={required}
        defaultValue={value ?? ""}
        min={type === "number" ? 0 : undefined}
        step={type === "number" ? (name === "quantity" ? 1 : "0.01") : undefined}
      />
    </label>
  );
}
