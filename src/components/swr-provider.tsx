"use client";

import type { ReactNode } from "react";
import { mutate, preload, SWRConfig } from "swr";
import { catalogFetch } from "@/lib/catalog/catalogSession";

export async function swrFetcher<T = unknown>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(
      new Error((data as { error?: string })?.error || "数据加载失败，请重试。"),
      { status: response.status },
    );
  }
  return data as T;
}

export async function catalogSwrFetcher<T = unknown>(url: string): Promise<T> {
  const response = await catalogFetch(url, { cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(
      new Error((data as { error?: string })?.error || "产品手册数据加载失败，请重试。"),
      { status: response.status },
    );
  }
  return data as T;
}

export function preloadSwrKey(url: string) {
  void preload(url, swrFetcher);
}

export function preloadCatalogSwrKey(url: string) {
  void preload(url, catalogSwrFetcher);
}

export function invalidateSwrPrefixes(...prefixes: string[]) {
  return mutate(
    (key) => typeof key === "string" && prefixes.some((prefix) => key.startsWith(prefix)),
  );
}

export function AppSWRProvider({ children }: { children: ReactNode }) {
  return (
    <SWRConfig
      value={{
        fetcher: swrFetcher,
        revalidateOnFocus: false,
        revalidateIfStale: true,
        dedupingInterval: 5000,
        keepPreviousData: true,
        errorRetryCount: 1,
      }}
    >
      {children}
    </SWRConfig>
  );
}
