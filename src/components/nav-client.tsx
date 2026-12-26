"use client";

import { useRouteIntent } from "@/components/intent";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import {
  BarChart3,
  BookOpen,
  Calculator,
  ChevronDown,
  ClipboardList,
  Factory,
  FileText,
  LayoutDashboard,
  type LucideIcon,
  Package,
  PackageCheck,
  Settings,
  Tag,
  Users,
} from "lucide-react";
import { clearListPositions } from "@/components/list-position";
import { logoutAction } from "@/app/auth/actions";
import { catalogHref } from "@/lib/catalog/navigation";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badgeCount?: number | null;
  badgeTone?: "neutral" | "danger";
};

type NavGroup = {
  id: string;
  label: string;
  defaultOpen: boolean;
  items: NavItem[];
};

type NavBadgeCounts = {
  pendingShippingCount?: number | null;
  samplePendingCount?: number | null;
  productionBlockedCount?: number | null;
  newInquiryCount?: number | null;
};

const dashboardItem: NavItem = {
  href: "/dashboard",
  label: "工作台",
  icon: LayoutDashboard,
};

const settingsItem: NavItem = {
  href: "/settings",
  label: "系统设置",
  icon: Settings,
};

function buildNavGroups(showCatalog: boolean, counts: NavBadgeCounts = {}): NavGroup[] {
  const groups: NavGroup[] = [
    {
      id: "sales",
      label: "销售与履约",
      defaultOpen: true,
      items: [
        { href: "/customers", label: "客户管理", icon: Users },
        { href: "/samples", label: "样品管理", icon: PackageCheck, badgeCount: counts.samplePendingCount },
        { href: "/orders", label: "订单管理", icon: ClipboardList, badgeCount: counts.pendingShippingCount },
        {
          href: "/production",
          label: "生产跟单",
          icon: Factory,
          badgeCount: counts.productionBlockedCount,
          badgeTone: "danger",
        },
        { href: "/trade-documents", label: "外贸单据", icon: FileText },
        { href: "/trade-documents/calculator", label: "装柜估算", icon: Calculator },
      ],
    },
  ];

  if (showCatalog) {
    groups.push({
      id: "catalog",
      label: "商品与获客",
      defaultOpen: true,
      items: [
        { href: catalogHref("library"), label: "工厂产品库", icon: Package },
        { href: catalogHref("clearance"), label: "尾货专区", icon: Tag },
        { href: catalogHref("catalog"), label: "在线画册与分享", icon: BookOpen, badgeCount: counts.newInquiryCount },
        { href: catalogHref("analytics"), label: "产品结构与动销", icon: BarChart3 },
      ],
    });
  }

  return groups;
}

export function ShellMain({
  children,
  wide,
  maxWidthClassName,
}: {
  children: React.ReactNode;
  wide?: boolean;
  maxWidthClassName?: string;
}) {
  const pathname = usePathname();
  const isTradeDocEditor =
    pathname === "/trade-documents/new" ||
    /^\/trade-documents\/[0-9a-f-]{36}$/i.test(pathname);
  const widthClass =
    maxWidthClassName ??
    (wide
      ? "max-w-none"
      : isTradeDocEditor
        ? "max-w-[1920px]"
        : pathname === "/orders"
          ? "max-w-[2240px]"
          : pathname === "/customers"
            ? "max-w-none"
            : pathname.startsWith("/trade-documents")
              ? "max-w-[1720px]"
              : "max-w-[1480px]");
  const paddingClass = isTradeDocEditor
    ? "px-3 py-4 md:px-5 md:py-5"
    : "px-4 py-6 md:px-8 md:py-8";
  return (
    <main id="main-content" className={`mx-auto w-full ${widthClass} ${paddingClass}`}>
      {children}
    </main>
  );
}

export function ShellLink({ href, ...props }: Omit<ComponentPropsWithoutRef<"a">, "href"> & { href: string }) {
  return <Link {...props} onNavigate={clearListPositions} href={href} />;
}

export function ShellLogout({
  className,
  buttonClassName,
  children,
}: {
  className?: string;
  buttonClassName: string;
  children: React.ReactNode;
}) {
  return (
    <form action={logoutAction} className={className}>
      <button type="submit" className={buttonClassName}>
        {children}
      </button>
    </form>
  );
}

const exactNavPrefixes = [
  "/dashboard",
  "/orders",
  "/trade-documents",
  "/customers",
  "/samples",
  "/production",
  "/settings",
  "/catalog/products",
  "/catalog/clearance",
  "/catalog/shares",
  "/catalog/analytics",
];

function useActiveHref() {
  const pathname = usePathname();
  if (pathname === "/trade-documents/calculator" || pathname.startsWith("/trade-documents/calculator/")) {
    return "/trade-documents/calculator";
  }
  if (
    pathname === "/trade-documents/settings" ||
    pathname.startsWith("/trade-documents/settings/") ||
    pathname === "/catalog/taxonomy" ||
    pathname.startsWith("/catalog/taxonomy/") ||
    pathname === "/catalog/settings" ||
    pathname.startsWith("/catalog/settings/") ||
    pathname === "/data-check" ||
    pathname.startsWith("/data-check/") ||
    pathname === "/data-cleanup" ||
    pathname.startsWith("/data-cleanup/")
  ) {
    return "/settings";
  }
  return exactNavPrefixes.find((href) => pathname === href || pathname.startsWith(href + "/"));
}

export function SideNav({
  showCatalog = false,
  pendingShippingCount = null,
  samplePendingCount = null,
  productionBlockedCount = null,
  newInquiryCount = null,
}: {
  showCatalog?: boolean;
  pendingShippingCount?: number | null;
  samplePendingCount?: number | null;
  productionBlockedCount?: number | null;
  newInquiryCount?: number | null;
}) {
  const activeHref = useActiveHref();
  const groups = buildNavGroups(showCatalog, {
    pendingShippingCount,
    samplePendingCount,
    productionBlockedCount,
    newInquiryCount,
  });

  const [manualToggle, setManualToggle] = useState<{ route: string | undefined; states: Record<string, boolean> }>({
    route: activeHref,
    states: {},
  });

  const routeStates = manualToggle.route === activeHref ? manualToggle.states : {};

  function isGroupOpen(group: NavGroup, groupHasActive: boolean) {
    if (group.id in routeStates) return routeStates[group.id];
    return group.defaultOpen || groupHasActive;
  }

  function toggleGroup(group: NavGroup, groupHasActive: boolean) {
    const currentOpen = isGroupOpen(group, groupHasActive);
    setManualToggle((prev) => ({
      route: activeHref,
      states: {
        ...(prev.route === activeHref ? prev.states : {}),
        [group.id]: !currentOpen,
      },
    }));
  }

  return (
    <nav aria-label="主要导航" className="sidebar-nav mb-4 mt-6 min-h-0 flex-1 overflow-y-auto overscroll-contain p-0.5 -mx-0.5">
      <div className="space-y-1.5">
        <NavEntry item={dashboardItem} active={activeHref === dashboardItem.href} />
      </div>

      <div className="mt-4 space-y-3">
        {groups.map((group) => {
          const groupHasActive = group.items.some((item) => item.href === activeHref);
          const isOpen = isGroupOpen(group, groupHasActive);
          return (
            <div key={group.id} role="group" aria-label={group.label}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggleGroup(group, groupHasActive)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold transition duration-150 ${
                  groupHasActive && !isOpen
                    ? "text-blue-700 hover:bg-blue-50"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {group.label}
                  {groupHasActive && !isOpen ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-500" aria-hidden />
                  ) : null}
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-150 ${isOpen ? "rotate-0" : "-rotate-90"}`}
                  aria-hidden
                />
              </button>
              <div className="nav-fold" inert={!isOpen}>
                <div className="min-h-0 space-y-0.5 overflow-hidden p-0.5">
                  {group.items.map((item) => (
                    <NavEntry key={item.href} item={item} active={activeHref === item.href} />
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

export function SideSettingsEntry() {
  const activeHref = useActiveHref();
  return (
    <div className="mb-2 shrink-0 border-t border-slate-100 pt-2">
      <NavEntry item={settingsItem} active={activeHref === settingsItem.href} />
    </div>
  );
}

export function MobileNav({
  showCatalog = false,
  pendingShippingCount = null,
  samplePendingCount = null,
  productionBlockedCount = null,
  newInquiryCount = null,
}: {
  showCatalog?: boolean;
  pendingShippingCount?: number | null;
  samplePendingCount?: number | null;
  productionBlockedCount?: number | null;
  newInquiryCount?: number | null;
}) {
  const activeHref = useActiveHref();
  const groups = buildNavGroups(showCatalog, {
    pendingShippingCount,
    samplePendingCount,
    productionBlockedCount,
    newInquiryCount,
  });
  const businessItems = [
    dashboardItem,
    ...(groups.find((g) => g.id === "sales")?.items ?? []),
    settingsItem,
  ];
  const catalogItems = groups.find((g) => g.id === "catalog")?.items ?? [];

  return (
    <div className="mt-2 space-y-1.5">
      <MobileRibbon items={businessItems} activeHref={activeHref} label="经营导航" />
      {showCatalog && catalogItems.length > 0 ? (
        <MobileRibbon items={catalogItems} activeHref={activeHref} label="商品与获客" />
      ) : null}
    </div>
  );
}

function MobileRibbon({ items, activeHref, label }: { items: NavItem[]; activeHref?: string; label: string }) {
  const ribbon = useRef<HTMLElement>(null);
  useEffect(() => {
    if (ribbon.current?.clientWidth) {
      ribbon.current.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [activeHref]);
  return (
    <nav ref={ribbon} aria-label={label} className="flex gap-1.5 overflow-x-auto">
      {items.map((item) => (
        <NavEntry key={item.href} item={item} active={activeHref === item.href} mobile />
      ))}
    </nav>
  );
}

function PendingNavigation() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span role="status" aria-label="正在加载页面" className="flex items-center">
      <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
      <span className="nav-progress pointer-events-none fixed inset-x-0 top-0 z-[110] h-0.5 bg-blue-500" />
    </span>
  ) : null;
}

function NavEntry({ item, active, mobile = false }: { item: NavItem; active: boolean; mobile?: boolean }) {
  const intent = useRouteIntent();
  const Icon = item.icon;
  const hasBadge = typeof item.badgeCount === "number" && item.badgeCount > 0;
  const linkStyle = mobile
    ? "flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition " +
      (active ? "border-transparent bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")
    : "nav-entry flex h-11 items-center gap-3 rounded-[10px] px-3.5 text-sm transition duration-150 " +
      (active
        ? "bg-blue-50 font-semibold text-blue-700"
        : "font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950");

  return (
    <Link {...intent(item.href)} href={item.href} onNavigate={clearListPositions} aria-current={active ? "page" : undefined} className={linkStyle}>
      <Icon className={mobile ? "size-4 shrink-0" : "size-[18px] shrink-0"} strokeWidth={1.75} aria-hidden />
      <span className={mobile ? "" : "min-w-0 flex-1 truncate"}>{item.label}</span>
      <PendingNavigation />
      {hasBadge ? (
        <span
          className={`tabular-nums rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none ${
            item.badgeTone === "danger"
              ? active
                ? "bg-rose-100 text-rose-700"
                : "bg-rose-50 text-rose-700"
              : active
                ? "bg-blue-100 text-blue-800"
                : "bg-slate-100 text-slate-600"
          }`}
        >
          {item.badgeCount}
        </span>
      ) : null}
    </Link>
  );
}
