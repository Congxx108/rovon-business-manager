"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function SlideOverDrawer({
  open,
  title,
  subtitle,
  onClose,
  footer,
  widthClass = "max-w-xl",
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: ReactNode;
  widthClass?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  function requestClose() {
    const dialog = ref.current;
    if (!dialog || dialog.dataset.closing) return;
    if (!dialog.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onClose();
      return;
    }
    dialog.dataset.closing = "true";
    const exit = dialog.animate([{ transform: getComputedStyle(dialog).transform }, { transform: "translateX(100%)" }],
      { duration: 100, easing: "ease-in", fill: "forwards" });
    exit.onfinish = () => { if (dialog.open && ref.current === dialog) onClose(); };
  }

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = prevOverflow;
      trigger?.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      aria-modal="true"
      onCancel={(event) => {
        // Portaled payment and shipping dialogs are still React descendants.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }}
      className={`workspace-drawer fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full bg-white p-0 text-slate-950 shadow-2xl backdrop:bg-slate-950/45 backdrop:backdrop-blur-[1px] ${widthClass}`}
    >
      <div className="flex h-full w-full flex-col border-l border-slate-200">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold tracking-tight text-slate-950">{title}</h2>
            {subtitle ? <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            aria-label="关闭抽屉"
            onClick={requestClose}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer ? (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-5 py-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </dialog>,
    document.body,
  );
}
