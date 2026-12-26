import { LogOut } from "lucide-react";
import { MobileNav, ShellLink, ShellLogout, ShellMain, SideNav, SideSettingsEntry } from "@/components/nav-client";
import { getCurrentUser } from "@/lib/auth";
import { getPendingShippingCount } from "@/lib/data";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import { getFulfillmentNavBadges } from "@/lib/sample-server";

export async function AppShell({ children, wide = false, maxWidthClassName, catalogAccess }: {
  children: React.ReactNode;
  wide?: boolean;
  maxWidthClassName?: string;
  catalogAccess?: boolean;
}) {
  const [user, pendingShippingCount, fulfillmentBadges] = await Promise.all([
    getCurrentUser(),
    getPendingShippingCount(),
    getFulfillmentNavBadges(),
  ]);
  const email = user?.email ?? "未识别账号";
  const showCatalog = catalogAccess ?? (catalogEnabled() && Boolean(user));

  return (
    <div className="workspace min-h-screen">
      <aside className="workspace-sidebar fixed inset-y-0 left-0 hidden w-64 px-4 py-5 md:flex md:flex-col">
        <ShellLink href="/dashboard" className="workspace-brand self-start">
          <Brand />
        </ShellLink>
        <SideNav
          showCatalog={showCatalog}
          pendingShippingCount={pendingShippingCount}
          samplePendingCount={fulfillmentBadges.samplePendingCount}
          productionBlockedCount={fulfillmentBadges.productionBlockedCount}
          newInquiryCount={fulfillmentBadges.newInquiryCount}
        />
        <SideSettingsEntry />
        <UserPanel email={email} />
      </aside>
      <div className="md:pl-64">
        <header className="mobile-header sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 pb-2 shadow-sm shadow-slate-200/60 backdrop-blur md:hidden">
          <div className="flex items-center gap-3 border-b border-slate-100 py-2">
            <ShellLink href="/dashboard" className="workspace-brand"><Brand /></ShellLink>
            <div className="ml-auto truncate text-xs text-slate-500" title={email}>{email}</div>
            <ShellLogout className="shrink-0" buttonClassName="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100">
              退出
            </ShellLogout>
          </div>
          <MobileNav
            showCatalog={showCatalog}
            pendingShippingCount={pendingShippingCount}
            samplePendingCount={fulfillmentBadges.samplePendingCount}
            productionBlockedCount={fulfillmentBadges.productionBlockedCount}
            newInquiryCount={fulfillmentBadges.newInquiryCount}
          />
        </header>
        <ShellMain wide={wide} maxWidthClassName={maxWidthClassName}>{children}</ShellMain>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <>
      <span className="workspace-wordmark">ROVON</span>
      <span className="whitespace-nowrap">经营管理系统</span>
    </>
  );
}

function UserPanel({ email }: { email: string }) {
  return (
    <div className="mt-auto flex shrink-0 items-center gap-2.5 border-t border-slate-200 px-1 pt-4">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">
        {email.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-slate-500">当前登录</div>
        <div className="mt-0.5 truncate text-[13px]" title={email}>{email}</div>
      </div>
      <ShellLogout buttonClassName="flex size-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900">
        <LogOut className="size-4" aria-hidden />
        <span className="sr-only">退出登录</span>
      </ShellLogout>
    </div>
  );
}
