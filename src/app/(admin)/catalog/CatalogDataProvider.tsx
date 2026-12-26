"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import useSWR from "swr";
import { catalogSwrFetcher, preloadCatalogSwrKey } from "@/components/swr-provider";
import { setCatalogWorkspaceUser } from "@/lib/catalog/catalogSession";
import { normalizeAppearance } from "@/lib/catalog/factoryAppearance";
import type { CatalogInquiryRecord } from "./CatalogInquiriesPanel";

export const CATALOG_CORE_KEY = "/api/catalog/factory/bootstrap?scope=core";
export const CATALOG_SHARES_KEY = "/api/catalog/factory/bootstrap?scope=shares";

export type CatalogCoreBundle = {
  products: any[];
  rawSettings: any;
  taxonomy: any;
  order: any;
  analytics: any;
};

export type CatalogSharesBundle = {
  presets: any[];
  shares: any[];
  inquiries: CatalogInquiryRecord[];
};

type CatalogContextValue = {
  userId: string;
  publicOrigin: string;
  directTemplateUpload: boolean;
  products: any[];
  rawSettings: any;
  taxonomy: any;
  order: any;
  analytics: any;
  settings: any;
  setProducts: Dispatch<SetStateAction<any[]>>;
  setRawSettings: (next: any) => void;
  setTaxonomy: (next: any) => void;
  setOrder: (next: any) => void;
  setAnalytics: (next: any) => void;
  refreshCore: () => Promise<CatalogCoreBundle | undefined>;
};

const CatalogDataContext = createContext<CatalogContextValue | null>(null);

export function CatalogDataProvider({
  userId,
  publicOrigin,
  directTemplateUpload,
  initialCore,
  children,
}: {
  userId: string;
  publicOrigin: string;
  directTemplateUpload: boolean;
  initialCore: CatalogCoreBundle;
  children: ReactNode;
}) {
  useEffect(() => {
    setCatalogWorkspaceUser(userId);
  }, [userId]);

  // Quietly pre-warm the shares bundle in the background after layout mounts
  // so switching to /catalog/shares is instant (0ms).
  useEffect(() => {
    setCatalogWorkspaceUser(userId);
    const timer = window.setTimeout(() => {
      preloadCatalogSwrKey(CATALOG_SHARES_KEY);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [userId]);

  const { data, mutate } = useSWR<CatalogCoreBundle>(CATALOG_CORE_KEY, catalogSwrFetcher, {
    fallbackData: initialCore,
    revalidateOnMount: false,
    revalidateIfStale: true,
    dedupingInterval: 10000,
    keepPreviousData: true,
  });

  const core = data ?? initialCore;

  const settings = useMemo(
    () =>
      core.rawSettings && core.taxonomy
        ? normalizeAppearance({ ...core.rawSettings, registry: core.taxonomy.registry })
        : null,
    [core.rawSettings, core.taxonomy],
  );

  const setProducts: Dispatch<SetStateAction<any[]>> = useCallback(
    (updater) => {
      void mutate(
        (prev) => {
          const base = prev ?? initialCore;
          const nextProducts =
            typeof updater === "function"
              ? (updater as (current: any[]) => any[])(base.products)
              : updater;
          return { ...base, products: nextProducts };
        },
        { revalidate: false },
      );
    },
    [initialCore, mutate],
  );

  const setRawSettings = useCallback(
    (nextRaw: any) => {
      void mutate((prev) => ({ ...(prev ?? initialCore), rawSettings: nextRaw }), { revalidate: false });
    },
    [initialCore, mutate],
  );

  const setTaxonomy = useCallback(
    (nextTaxonomy: any) => {
      void mutate((prev) => ({ ...(prev ?? initialCore), taxonomy: nextTaxonomy }), { revalidate: false });
    },
    [initialCore, mutate],
  );

  const setOrder = useCallback(
    (nextOrder: any) => {
      void mutate((prev) => ({ ...(prev ?? initialCore), order: nextOrder }), { revalidate: false });
    },
    [initialCore, mutate],
  );

  const setAnalytics = useCallback(
    (nextAnalytics: any) => {
      void mutate((prev) => ({ ...(prev ?? initialCore), analytics: nextAnalytics }), { revalidate: false });
    },
    [initialCore, mutate],
  );

  const refreshCore = useCallback(() => mutate(), [mutate]);

  const value = useMemo<CatalogContextValue>(
    () => ({
      userId,
      publicOrigin,
      directTemplateUpload,
      products: core.products,
      rawSettings: core.rawSettings,
      taxonomy: core.taxonomy,
      order: core.order,
      analytics: core.analytics,
      settings,
      setProducts,
      setRawSettings,
      setTaxonomy,
      setOrder,
      setAnalytics,
      refreshCore,
    }),
    [
      userId,
      publicOrigin,
      directTemplateUpload,
      core.products,
      core.rawSettings,
      core.taxonomy,
      core.order,
      core.analytics,
      settings,
      setProducts,
      setRawSettings,
      setTaxonomy,
      setOrder,
      setAnalytics,
      refreshCore,
    ],
  );

  return <CatalogDataContext.Provider value={value}>{children}</CatalogDataContext.Provider>;
}

export function useCatalogData() {
  const ctx = useContext(CatalogDataContext);
  if (!ctx) {
    throw new Error("useCatalogData must be used inside CatalogDataProvider");
  }
  return ctx;
}

const EMPTY_SHARES: CatalogSharesBundle = { presets: [], shares: [], inquiries: [] };

export function useCatalogSharesData() {
  const { data, isLoading, isValidating, mutate } = useSWR<CatalogSharesBundle>(
    CATALOG_SHARES_KEY,
    catalogSwrFetcher,
    {
      revalidateOnMount: true,
      dedupingInterval: 5000,
      keepPreviousData: true,
    },
  );

  const bundle = data ?? EMPTY_SHARES;

  const setPresets = useCallback(
    (updater: SetStateAction<any[]>) => {
      void mutate(
        (prev) => {
          const base = prev ?? EMPTY_SHARES;
          const next = typeof updater === "function" ? (updater as (v: any[]) => any[])(base.presets) : updater;
          return { ...base, presets: next };
        },
        { revalidate: false },
      );
    },
    [mutate],
  );

  const setShares = useCallback(
    (updater: SetStateAction<any[]>) => {
      void mutate(
        (prev) => {
          const base = prev ?? EMPTY_SHARES;
          const next = typeof updater === "function" ? (updater as (v: any[]) => any[])(base.shares) : updater;
          return { ...base, shares: next };
        },
        { revalidate: false },
      );
    },
    [mutate],
  );

  const setInquiries = useCallback(
    (updater: SetStateAction<CatalogInquiryRecord[]>) => {
      void mutate(
        (prev) => {
          const base = prev ?? EMPTY_SHARES;
          const next =
            typeof updater === "function"
              ? (updater as (v: CatalogInquiryRecord[]) => CatalogInquiryRecord[])(base.inquiries)
              : updater;
          return { ...base, inquiries: next };
        },
        { revalidate: false },
      );
    },
    [mutate],
  );

  return {
    presets: bundle.presets,
    shares: bundle.shares,
    inquiries: bundle.inquiries,
    loading: isLoading && !data,
    validating: isValidating,
    setPresets,
    setShares,
    setInquiries,
    refreshSharesBundle: mutate,
  };
}
