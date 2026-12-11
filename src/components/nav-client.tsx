"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ComponentPropsWithoutRef, type MouseEvent } from "react";
import { BarChart3, BookOpen, ClipboardCheck, ClipboardList, FileText, LayoutDashboard, Package, Settings, Users } from "lucide-react";
import { logoutAction } from "@/app/auth/actions";
import { useCatalogNavigation } from "@/components/catalog-navigation";
import { catalogHref, catalogModules, type CatalogModule } from "@/lib/catalog/navigation";

const businessItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/orders", label: "订单管理", icon: ClipboardList },
  { href: "/trade-documents", label: "外贸单据", icon: FileText },
  { href: "/customers", label: "客户管理", icon: Users },
  { href: "/data-check", label: "数据检查", icon: ClipboardCheck },
];

const catalogIcons = {
  library: Package, analytics: BarChart3, taxonomy: Settings,
  legacy: Package, catalog: BookOpen, settings: Settings,
};

const catalogItems = catalogModules.map(({ key, label }) => ({
  href: catalogHref(key), label, icon: catalogIcons[key], module: key,
}));

type NavItem = typeof businessItems[number] & { module?: CatalogModule };

export function ShellLink({ href, module, ...props }: Omit<ComponentPropsWithoutRef<"a">, "href"> & {
  href: string;
  module?: CatalogModule;
}) {
  const navigation = useCatalogNavigation();
  if (!navigation && !module) return <Link {...props} href={href} />;

  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const workspace = navigation?.workspace.current;
    if (!workspace) return;
    if (module) {
      event.preventDefault();
      workspace.switchModule(module);
    } else if (!workspace.leave()) {
      event.preventDefault();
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

function useActiveHref() {
  const pathname = usePathname();
  const navigation = useCatalogNavigation();
  if (pathname === "/catalog" && navigation) return catalogHref(navigation.module);
  return businessItems.find(({ href }) => pathname === href || pathname.startsWith(href + "/"))?.href;
}

export function SideNav({ showCatalog = false }: { showCatalog?: boolean }) {
  const activeHref = useActiveHref();
  return (
    <nav aria-label="主要导航" className="mb-4 mt-7 min-h-0 space-y-1.5 overflow-y-auto overscroll-contain p-0.5 -mx-0.5">
      {businessItems.map(item => <NavEntry key={item.href} item={item} active={activeHref === item.href} />)}
      {showCatalog && (
        <div role="group" aria-label="产品手册模块" className="!mt-3 space-y-1.5 border-t border-slate-200 pt-3">
          {catalogItems.map(item => <NavEntry key={item.href} item={item} active={activeHref === item.href} />)}
        </div>
      )}
    </nav>
  );
}

export function MobileNav({ showCatalog = false }: { showCatalog?: boolean }) {
  const activeHref = useActiveHref();
  return (
    <div className="mt-3 space-y-2">
      <MobileRibbon items={businessItems} activeHref={activeHref} label="经营导航" />
      {showCatalog && <MobileRibbon items={catalogItems} activeHref={activeHref} label="产品手册模块" />}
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
  const linkStyle = mobile
    ? "flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-semibold transition " +
      (active ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")
    : "group flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition duration-150 " +
      (active ? "bg-blue-50 text-blue-700 shadow-inner shadow-blue-100 ring-1 ring-blue-100" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950");
  return (
    <ShellLink href={item.href} module={item.module} aria-current={active ? "page" : undefined} className={linkStyle}>
      {mobile ? <Icon className="h-4 w-4" aria-hidden="true" /> : (
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition ${active ? "bg-blue-100" : "bg-slate-100 group-hover:bg-white"}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      )}
      {item.label}
    </ShellLink>
  );
}
