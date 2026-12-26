"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

function canWarm() {
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  return !document.hidden && !connection?.saveData && !connection?.effectiveType?.includes("2g");
}

// A short dwell avoids fetching each row crossed on the way to a target.
function useIntent(startOnPress = false) {
  const timer = useRef<number | undefined>(undefined);
  function cancel() {
    window.clearTimeout(timer.current);
  }
  useEffect(() => cancel, []);
  return (warm: () => void) => {
    function schedule() {
      cancel();
      if (canWarm()) timer.current = window.setTimeout(warm, 100);
    }
    return {
      onMouseEnter: schedule,
      onMouseLeave: cancel,
      onFocus: (event: React.FocusEvent) => {
        if (event.currentTarget.matches(":focus-visible")) schedule();
      },
      onBlur: cancel,
      onPointerCancel: cancel,
      onClickCapture: cancel,
      onPointerDown: (event: React.PointerEvent) => {
        cancel();
        if (event.pointerType === "touch") schedule();
        else if (startOnPress && event.button === 0 && canWarm()) warm();
      },
    };
  };
}

export function useRouteIntent() {
  const router = useRouter();
  const intent = useIntent();
  return (href: string) => intent(() => {
    if (href !== location.pathname + location.search) {
      router.prefetch(href);
    }
  });
}

// One single-use response, never persisted or shared between records.
// Expiry starts at request time, including time spent on the network.
let preview: { url: string; request: Promise<Response | null>; expires: number } | undefined;

export function useQuickIntent() {
  const intent = useIntent(true);
  return (url: string) => intent(() => {
    if (preview?.url === url && preview.expires > performance.now()) return;
    const request = fetch(url, { cache: "no-store" }).then(
      response => response.ok ? response : null,
      () => null,
    );
    preview = { url, request, expires: performance.now() + 2000 };
    window.setTimeout(() => {
      if (preview?.request === request) preview = undefined;
    }, 2000);
  });
}

export async function readQuick(url: string) {
  const hit = preview;
  preview = undefined;
  if (hit?.url === url && hit.expires > performance.now()) {
    const response = await hit.request;
    if (response) return response;
  }
  return fetch(url, { cache: "no-store" });
}
