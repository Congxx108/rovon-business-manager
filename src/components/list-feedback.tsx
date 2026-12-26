"use client";

import { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function ListProgress({ pending }: { pending: boolean }) {
  if (!pending || typeof document === "undefined") return null;
  return createPortal(
    <div className="list-progress pointer-events-none fixed inset-x-0 top-0 z-[150] h-0.5" role="status">
      <span className="sr-only">正在更新列表</span>
      <div className="nav-progress h-full bg-blue-600" />
    </div>,
    document.body,
  );
}

export function LinkProgress() {
  const { pending } = useLinkStatus();
  return <ListProgress pending={pending} />;
}

export function useListNavigation() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const prefetched = useRef<Set<string>>(new Set());
  function navigate(href: string) {
    startTransition(() => router.push(href, { scroll: false }));
  }
  const prefetch = useCallback(
    (href: string) => {
      if (prefetched.current.has(href)) return;
      prefetched.current.add(href);
      router.prefetch(href);
    },
    [router],
  );
  return { navigate, prefetch, pending };
}

export function FilterForm({ action, className, children }: {
  action: "/orders" | "/trade-documents" | "/dashboard" | "/samples" | "/production";
  className?: string;
  children: ReactNode;
}) {
  const { pending, navigate } = useListNavigation();
  return (
    <form action={action} className={className} aria-busy={pending} onSubmit={event => {
      event.preventDefault();
      const params = new URLSearchParams();
      for (const [key, value] of new FormData(event.currentTarget)) {
        if (typeof value === "string" && value.trim()) params.set(key, value.trim());
      }
      navigate(params.size ? action + "?" + params : action);
    }}>
      <ListProgress pending={pending} />
      {children}
    </form>
  );
}
