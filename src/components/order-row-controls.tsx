"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  FilePlus2,
  FileText,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  UserRound,
} from "lucide-react";
import { orderEditHref } from "@/lib/order-navigation";
import { OrderQuickDrawer } from "@/components/order-quick-drawer";
import {
  DOC_PILL_LABELS,
  buildOrderDocChain,
  tradeDocPdfHref,
  type LinkedTradeDocSummary,
} from "@/lib/trade-documents/order-linkage";

export function CopyInlineButton({
  value,
  label = "复制",
}: {
  value: string;
  label?: string;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function handleCopy(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus("idle"), 1500);
  }

  const message = status === "copied" ? "已复制" : status === "failed" ? "复制失败，请手动复制" : "";
  return (
    <button
      type="button"
      onClick={handleCopy}
      title={message || `${label}：${value}`}
      aria-label={message || `${label} ${value}`}
      className={`copy-action inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded transition ${
        status === "copied" ? "bg-emerald-50 text-emerald-700" :
        status === "failed" ? "bg-rose-50 text-rose-700" :
        "text-slate-500 opacity-0 hover:bg-slate-200/70 hover:text-slate-700 group-hover/copy:opacity-100 focus-visible:opacity-100"
      }`}
    >
      {status === "copied" ? <Check className="size-3.5" /> : status === "failed" ? <AlertCircle className="size-3.5" /> : <Copy className="size-3" />}
      <span className="sr-only" role="status">{message}</span>
    </button>
  );
}

function usePortalMenu(open: boolean, onClose: () => void, align: "left" | "right" = "right") {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ top: number; left: number; right: number; above: boolean } | null>(null);

  useEffect(() => {
    if (!open) return;

    function updatePosition() {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const box = anchor.getBoundingClientRect();
      const spaceBelow = window.innerHeight - box.bottom;
      const above = spaceBelow < 240 && box.top > 240;
      setRect({
        top: above ? box.top - 6 : box.bottom + 6,
        left: box.left,
        right: window.innerWidth - box.right,
        above,
      });
    }

    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!anchorRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); anchorRef.current?.focus({ preventScroll: true }); }
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const style: React.CSSProperties | undefined = rect
    ? {
        position: "fixed",
        top: rect.top,
        ...(align === "right" ? { right: Math.max(12, rect.right) } : { left: Math.max(12, rect.left) }),
        transform: rect.above ? "translateY(-100%)" : undefined,
      }
    : undefined;

  return { anchorRef, menuRef, style, ready: Boolean(rect) };
}

export function OrderDocsCell({
  orderId,
  cancelled,
  docs,
}: {
  orderId: string;
  cancelled: boolean;
  docs: LinkedTradeDocSummary[];
}) {
  const [open, setOpen] = useState(false);
  const chain = buildOrderDocChain(orderId, docs);
  const visibleSlots = chain.filter((slot) => slot.primary !== null);
  const { anchorRef, menuRef, style, ready } = usePortalMenu(open, () => setOpen(false), "left");

  return (
    <div className="flex flex-wrap items-center gap-1">
      {visibleSlots.map((slot) => {
        const doc = slot.primary!;
        const isIssued = doc.status === "issued";
        const isVoid = doc.status === "void";
        const pillClass = isIssued
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100/80"
          : isVoid
            ? "border-slate-200 bg-slate-50 text-slate-400 line-through hover:text-slate-600"
            : "border-dashed border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700";
        const statusText = isIssued ? "已出具" : isVoid ? "已作废" : "草稿";
        return (
          <Link
            key={slot.type}
            href={`/trade-documents/${doc.id}`}
            title={`${slot.label} · ${doc.document_no}（${statusText}${doc.current_version ? ` · v${doc.current_version}` : ""}）`}
            className={`inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-semibold transition ${pillClass}`}
          >
            <span>{DOC_PILL_LABELS[slot.type]}</span>
            {isIssued ? (
              <Check className="size-3 stroke-[2.5]" />
            ) : !isVoid ? (
              <span className="size-1.5 rounded-full bg-amber-400" aria-hidden />
            ) : null}
          </Link>
        );
      })}
      {cancelled && !visibleSlots.length && <span className="text-slate-400">—</span>}
      {!cancelled && (
        <button
          ref={anchorRef}
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          title={visibleSlots.length ? "新建或查看此订单的外贸单据" : "为此订单快速制作外贸单据"}
          aria-expanded={open}
          className={
            visibleSlots.length
              ? "inline-flex size-6 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-slate-500 transition hover:border-blue-100 hover:bg-blue-50 hover:text-blue-700"
              : "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-transparent bg-transparent px-2 text-[11px] font-medium text-slate-600 transition hover:border-blue-100 hover:bg-blue-50 hover:text-blue-700"
          }
        >
          <Plus className="size-3" />
          {!visibleSlots.length ? <span>制单</span> : null}
        </button>
      )}

      {!cancelled && open && ready && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              style={style}
              role="menu"
              className="workspace-menu z-[130] w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/15"
            >
              <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400">快速制单（自动关联本单）</div>
              {chain.map((slot) => (
                <Link
                  key={slot.type}
                  href={slot.createHref}
                  onClick={() => setOpen(false)}
                  role="menuitem"
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-blue-50 hover:text-blue-700"
                >
                  <span className="flex items-center gap-2">
                    <FilePlus2 className="size-3.5 text-slate-400" />
                    新建 {slot.shortLabel}
                  </span>
                  {slot.inheritedFromType ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                      <Sparkles className="size-2.5" />
                      继承 {slot.inheritedFromType.toUpperCase()}
                    </span>
                  ) : null}
                </Link>
              ))}
              {docs.length > 0 ? (
                <>
                  <div className="my-1 border-t border-slate-100" />
                  <Link
                    href={`/trade-documents?order=${orderId}`}
                    onClick={() => setOpen(false)}
                    role="menuitem"
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
                  >
                    <FileText className="size-3.5 text-slate-400" />
                    查看本单全部单据（{docs.length}）
                  </Link>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export function OrderRowOverflowMenu({
  returnTo,
  orderId,
  cancelled,
  orderNo,
  customerId,
  docs,
  onOpenQuickDrawer,
}: {
  orderId: string;
  cancelled: boolean;
  orderNo: string;
  returnTo: string;
  customerId?: string | null;
  docs: LinkedTradeDocSummary[];
  onOpenQuickDrawer?: (orderId: string, orderNo: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const chain = buildOrderDocChain(orderId, docs);
  const { anchorRef, menuRef, style, ready } = usePortalMenu(open, () => setOpen(false), "right");

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`更多操作 ${orderNo}`}
        aria-expanded={open}
        title="更多操作"
        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900"
      >
        <MoreHorizontal className="size-4" />
      </button>

      {open && ready && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              style={style}
              role="menu"
              className="workspace-menu z-[130] w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/15"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  anchorRef.current?.focus({ preventScroll: true });
                  if (onOpenQuickDrawer) onOpenQuickDrawer(orderId, orderNo);
                  else setDrawerOpen(true);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
              >
                <Eye className="size-3.5 text-slate-400" />
                速览订单与单据
              </button>
              <Link
                href={orderEditHref(orderId, returnTo)}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
              >
                <Pencil className="size-3.5 text-slate-400" />
                编辑订单 / 凭证
              </Link>
              {customerId ? (
                <Link
                  href={`/customers/${customerId}`}
                  onClick={() => setOpen(false)}
                  role="menuitem"
                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
                >
                  <UserRound className="size-3.5 text-slate-400" />
                  查看客户档案
                </Link>
              ) : null}
              <div className="my-1 border-t border-slate-100" />
              <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">外贸单据</div>
              {!cancelled && chain.map((slot) => (
                <Link
                  key={slot.type}
                  href={slot.createHref}
                  onClick={() => setOpen(false)}
                  role="menuitem"
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-blue-50 hover:text-blue-700"
                >
                  <span>新建 {slot.shortLabel}</span>
                  {slot.inheritedFromType ? (
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                      继承 {slot.inheritedFromType.toUpperCase()}
                    </span>
                  ) : null}
                </Link>
              ))}
              <Link
                href={`/trade-documents?order=${orderId}`}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
              >
                <FileText className="size-3.5 text-slate-400" />
                全部关联单据（{docs.length}）
              </Link>
            </div>,
            document.body,
          )
        : null}

      {!onOpenQuickDrawer && drawerOpen ? (
        <OrderQuickDrawer returnTo={returnTo} orderId={orderId} initialOrderNo={orderNo} onClose={() => setDrawerOpen(false)} />
      ) : null}
    </>
  );
}

export function OrderDocChainCard({
  orderId,
  cancelled,
  docs,
  compact = false,
}: {
  orderId: string;
  cancelled: boolean;
  docs: LinkedTradeDocSummary[];
  compact?: boolean;
}) {
  const chain = buildOrderDocChain(orderId, docs);

  return (
    <section
      className={
        compact
          ? "space-y-2"
          : "mb-5 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/60"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className={compact ? "text-xs font-semibold tracking-wide text-slate-500 uppercase" : "text-sm font-semibold text-slate-950"}>
            外贸单据链（PI → CI → 装箱单）
          </h3>
          {docs.length > 0 ? (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
              {docs.length} 份
            </span>
          ) : null}
        </div>
        <Link
          href={`/trade-documents?order=${orderId}`}
          className="text-xs font-semibold text-blue-700 hover:underline"
        >
          在单据台管理 →
        </Link>
      </div>

      <div className={`grid gap-2.5 ${compact ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 md:grid-cols-3"}`}>
        {cancelled && !docs.length && <span className="text-xs text-slate-500">取消 / 退款 · 暂无关联单据</span>}
        {chain.map((slot) => {
          const doc = slot.primary;
          if (cancelled && !doc) return null;
          const isIssued = doc?.status === "issued";
          const isVoid = doc?.status === "void";
          return (
            <div
              key={slot.type}
              className={`flex flex-col justify-between rounded-xl border p-3 transition ${
                doc && !isVoid
                  ? isIssued
                    ? "border-emerald-200/90 bg-emerald-50/40"
                    : "border-slate-200 bg-slate-50/70"
                  : "border-dashed border-slate-300 bg-white"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{slot.shortLabel}</span>
                  {doc ? (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        isIssued
                          ? "bg-emerald-100 text-emerald-800"
                          : isVoid
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {isIssued ? `已出具 v${doc.current_version}` : isVoid ? "已作废" : "草稿"}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">未制作</span>
                  )}
                </div>
                {doc ? (
                  <div className="mt-1.5">
                    <div className="truncate font-mono text-xs font-semibold text-slate-900" title={doc.document_no}>
                      {doc.document_no}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {doc.document_date}
                      {slot.all.length > 1 ? ` · 共 ${slot.all.length} 份` : ""}
                    </div>
                  </div>
                ) : (
                  <p className="mt-1.5 text-[11px] leading-4 text-slate-500">
                    {slot.inheritedFromNo
                      ? `可从 ${slot.inheritedFromNo} 一键继承品名与单价`
                      : "关联本单客户与明细快速生成"}
                  </p>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/60">
                {doc ? (
                  <>
                    <Link
                      href={`/trade-documents/${doc.id}`}
                      className="inline-flex h-7 items-center rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
                    >
                      打开编辑
                    </Link>
                    <a
                      href={tradeDocPdfHref(doc)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center rounded-md border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100"
                    >
                      PDF
                    </a>
                    {isVoid && !cancelled ? (
                      <Link
                        href={slot.createHref}
                        className="ml-auto inline-flex h-7 items-center text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        重做
                      </Link>
                    ) : null}
                  </>
                ) : (
                  <Link
                    href={slot.createHref}
                    className="inline-flex h-7 w-full items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50/80 px-2 text-[11px] font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-100"
                  >
                    <Plus className="size-3" />
                    {slot.inheritedFromType ? `生成 ${slot.shortLabel}（继承 ${slot.inheritedFromType.toUpperCase()}）` : `新建 ${slot.shortLabel}`}
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
