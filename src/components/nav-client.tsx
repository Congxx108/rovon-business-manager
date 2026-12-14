"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type ComponentType, type MouseEvent } from "react";
import {
  BarChart3,
  BookOpen,
  Calculator,
  ChevronDown,
  ClipboardList,
  FileText,
  LayoutDashboard,
  Package,
  Settings,
  Tag,
  Users,
} from "lucide-react";
import { logoutAction } from "@/app/auth/actions";
import { useCatalogNavigation } from "@/components/catalog-navigation";
import { catalogHref, type CatalogModule } from "@/lib/catalog/navigation";

type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  module?: CatalogModule;
  badgeCount?: number | null;
};

type NavGroup = {
  id: string;
  label: string;
  defaultOpen: boolean;
  items: NavItem[];
};

const dashboardItem: NavItem = {
  href: "/dashboard",
  label: "工作台",
  icon: LayoutDashboard,
};

function buildNavGroups(showCatalog: boolean, pendingShippingCount?: number | null): NavGroup[] {
  const groups: NavGroup[] = [
    {
      id: "sales",
      label: "销售与履约",
      defaultOpen: true,
      items: [
        { href: "/customers", label: "客户管理", icon: Users },
        { href: "/orders", label: "订单管理", icon: ClipboardList, badgeCount: pendingShippingCount },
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
        { href: catalogHref("library"), label: "工厂产品库", icon: Package, module: "library" },
        { href: catalogHref("clearance"), label: "尾货专区", icon: Tag, module: "clearance" },
        { href: catalogHref("catalog"), label: "在线画册与分享", icon: BookOpen, module: "catalog" },
        { href: catalogHref("analytics"), label: "产品结构与动销", icon: BarChart3, module: "analytics" },
      ],
    });
  }

  groups.push({
    id: "system",
    label: "系统与设置",
    defaultOpen: true,
    items: [{ href: "/settings", label: "系统设置", icon: Settings }],
  });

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
  const widthClass =
    maxWidthClassName ??
    (wide
      ? "max-w-none"
      : pathname === "/orders"
        ? "max-w-[2240px]"
        : pathname === "/customers"
          ? "max-w-none"
          : "max-w-[1480px]");
  return (
    <main id="main-content" className={`mx-auto w-full ${widthClass} px-4 py-6 md:px-8 md:py-8`}>
      {children}
    </main>
  );
}

export function ShellLink({ href, module, ...props }: Omit<ComponentPropsWithoutRef<"a">, "href"> & {
  href: string;
  module?: CatalogModule;
}) {
  const navigation = useCatalogNavigation();
  const router = useRouter();
  if (!navigation) return <Link {...props} href={href} />;

  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const workspace = navigation?.workspace.current;
    if (!workspace) return;
    event.preventDefault();
    if (module) {
      workspace.switchModule(module);
    } else if (workspace.leave()) {
      router.push(href);
    }
  }

  return <a {...props} href={href} onClick={follow} />;
}

export function ShellLogout({ className, buttonClassName, children }: {
  className?: string;
  buttonClassName: string;
  children: React.ReactNode;
}) {
  const navigation = useCatalogNavigation();
  return (
    <form action={logoutAction} className={className} onSubmit={event => {
      const workspace = navigation?.workspace.current;
      if (!workspace) return;
      event.preventDefault();
      void workspace.logout();
    }}>
      <button type="submit" className={buttonClassName}>{children}</button>
    </form>
  );
}

const businessRoutePrefixes = ["/dashboard", "/orders", "/trade-documents", "/customers", "/settings"];

function useActiveHref() {
  const pathname = usePathname();
  const navigation = useCatalogNavigation();
  if (pathname === "/catalog" && navigation) {
    if (navigation.module === "taxonomy" || navigation.module === "settings") return "/settings";
    return catalogHref(navigation.module);
  }
  if (pathname === "/trade-documents/calculator" || pathname.startsWith("/trade-documents/calculator/")) {
    return "/trade-documents/calculator";
  }
  if (
    pathname === "/trade-documents/settings" ||
    pathname.startsWith("/trade-documents/settings/") ||
    pathname === "/data-check" ||
    pathname.startsWith("/data-check/") ||
    pathname === "/data-cleanup" ||
    pathname.startsWith("/data-cleanup/")
  ) {
    return "/settings";
  }
  return businessRoutePrefixes.find(href => pathname === href || pathname.startsWith(href + "/"));
}

export function SideNav({
  showCatalog = false,
  pendingShippingCount = null,
}: {
  showCatalog?: boolean;
  pendingShippingCount?: number | null;
}) {
  const activeHref = useActiveHref();
  const groups = buildNavGroups(showCatalog, pendingShippingCount);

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
    setManualToggle(prev => ({
      route: activeHref,
      states: {
        ...(prev.route === activeHref ? prev.states : {}),
        [group.id]: !currentOpen,
      },
    }));
  }

  return (
    <nav aria-label="主要导航" className="mb-4 mt-6 min-h-0 flex-1 overflow-y-auto overscroll-contain p-0.5 -mx-0.5">
      <div className="space-y-1.5">
        <NavEntry item={dashboardItem} active={activeHref === dashboardItem.href} />
      </div>

      <div className="mt-4 space-y-4">
        {groups.map(group => {
          const groupHasActive = group.items.some(item => item.href === activeHref);
          const isOpen = isGroupOpen(group, groupHasActive);
          return (
            <div key={group.id} role="group" aria-label={group.label}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggleGroup(group, groupHasActive)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold transition duration-150 ${
                  groupHasActive && !isOpen
                    ? "text-blue-700 hover:bg-blue-50/70"
                    : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {group.label}
                  {groupHasActive && !isOpen ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden />
                  ) : null}
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-150 ${isOpen ? "rotate-0" : "-rotate-90"}`}
                  aria-hidden
                />
              </button>
              {isOpen ? (
                <div className="mt-1 space-y-1.5">
                  {group.items.map(item => (
                    <NavEntry key={item.href} item={item} active={activeHref === item.href} />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </nav>
  );
}

export function MobileNav({
  showCatalog = false,
  pendingShippingCount = null,
}: {
  showCatalog?: boolean;
  pendingShippingCount?: number | null;
}) {
  const activeHref = useActiveHref();
  const groups = buildNavGroups(showCatalog, pendingShippingCount);
  const businessItems = [dashboardItem, ...(groups.find(g => g.id === "sales")?.items ?? []), { href: "/settings", label: "系统设置", icon: Settings }];
  const catalogItems = [
    ...(groups.find(g => g.id === "catalog")?.items ?? []),
  ];

  return (
    <div className="mt-3 space-y-2">
      <MobileRibbon items={businessItems} activeHref={activeHref} label="经营导航" />
      {showCatalog && catalogItems.length > 0 ? (
        <MobileRibbon items={catalogItems} activeHref={activeHref} label="产品手册模块" />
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
    <nav ref={ribbon} aria-label={label} className="flex gap-2 overflow-x-auto pb-1">
      {items.map(item => <NavEntry key={item.href} item={item} active={activeHref === item.href} mobile />)}
    </nav>
  );
}

function NavEntry({ item, active, mobile = false }: { item: NavItem; active: boolean; mobile?: boolean }) {
  const Icon = item.icon;
  const hasBadge = typeof item.badgeCount === "number" && item.badgeCount > 0;
  const linkStyle = mobile
    ? "flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-semibold transition " +
      (active ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")
    : "group flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition duration-150 " +
      (active ? "bg-blue-50 text-blue-700 shadow-inner shadow-blue-100 ring-1 ring-blue-100" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950");

  return (
    <ShellLink href={item.href} module={item.module} aria-current={active ? "page" : undefined} className={linkStyle}>
      {mobile ? (
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition ${active ? "bg-blue-100" : "bg-slate-100 group-hover:bg-white"}`}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
      )}
      <span className={mobile ? "" : "min-w-0 flex-1 truncate"}>{item.label}</span>
      {hasBadge ? (
        <span
          className={`tabular-nums rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none ${
            mobile
              ? active ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"
              : active ? "bg-blue-200/80 text-blue-900" : "bg-amber-100 text-amber-800"
          }`}
        >
          {item.badgeCount}
        </span>
      ) : null}
    </ShellLink>
  );
}
