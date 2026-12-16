import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { getCatalogShareByToken, recordShareEvent } from "@/lib/catalog/catalogShareRepository";
import { isSupabaseMode } from "@/lib/catalog/dataSource";
import { buildPublicSharePayload, checkShareAccess } from "@/lib/catalog/catalogShareResolver";
import { SHARE_BLOCK_MESSAGES, shareCookieName } from "@/lib/catalog/shareSecurity";
import { catalogPublicOrigin } from "@/lib/catalog/public-origin";
import ShareCatalogClient, { ShareBlockedView, SharePasswordGate } from "./ShareCatalogClient";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const title = "ROVON Bag Factory | Wholesale Catalog";
const description = "Browse wholesale bags direct from our Baigou factory and share your shortlist with Cason.";
const previewAgent = /\b(?:WhatsApp|facebookexternalhit|Facebot|meta-externalagent|meta-externalfetcher)\b/i;

export async function generateMetadata({ params }: PageProps<"/c/[token]">): Promise<Metadata> {
  const { token } = await params;
  const origin = catalogPublicOrigin() || "https://catalog.rovonglobal.com";
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      url: new URL(`/c/${encodeURIComponent(token)}`, origin),
      siteName: "CASON / ROVON",
      locale: "en_US",
      type: "website",
      images: [{
        url: new URL("/showroom/rovon-wholesale-catalog-v1.jpg", origin),
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: "Cason inspecting bags on the ROVON factory floor in Baigou, China",
      }],
    },
  };
}

export default async function SharedCatalogPage({ params, searchParams }: PageProps<"/c/[token]">) {
  // Give preview agents brand copy only, without looking up a share or using a customer visit.
  if (previewAgent.test((await headers()).get("user-agent") || "")) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-6 text-[#F5F7FA]">
        <h1 className="showroom-serif text-3xl font-normal tracking-[-0.008em] text-[#F5F7FA]">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#A7B0BC]">{description}</p>
      </main>
    );
  }

  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const rawWa = typeof sp?.wa === "string" ? sp.wa : Array.isArray(sp?.wa) ? sp.wa[0] || "" : "";
  const share = await getCatalogShareByToken(token);
  const cookieStore = await cookies();
  const passCookie = cookieStore.get(shareCookieName(token))?.value || "";
  const access = checkShareAccess(share, passCookie);

  if (access.status === "blocked") {
    const reason = access.reason as keyof typeof SHARE_BLOCK_MESSAGES;
    const message = SHARE_BLOCK_MESSAGES[reason] || SHARE_BLOCK_MESSAGES.not_found;
    return <ShareBlockedView title="Catalog Unavailable" en={message.en} zh={message.zh} />;
  }

  if (access.status === "locked" && share) {
    return (
      <SharePasswordGate
        token={share.token}
        title={share.title}
        customerLabel={share.customerLabel}
        shortCode={share.shortCode}
      />
    );
  }

  if (!share) {
    const message = SHARE_BLOCK_MESSAGES.not_found;
    return <ShareBlockedView title="Catalog Unavailable" en={message.en} zh={message.zh} />;
  }

  const payload = await buildPublicSharePayload(share, { wa: rawWa }).catch((error: unknown) => {
    if ((error as { code?: string })?.code !== "SHARE_SCOPE_UNAVAILABLE") throw error;
    return null;
  });
  if (!payload) {
    return <ShareBlockedView title="Catalog Unavailable" en="This catalog is no longer available. Please ask ROVON for a new link." zh="此手册的分享范围已失效，请联系销售重新发送。" />;
  }
  const viewEvent = payload.brand.whatsappCode
    ? { eventType: "view", meta: { waCode: payload.brand.whatsappCode } }
    : { eventType: "view" };
  if (isSupabaseMode() && !share.maxViews) {
    after(() => recordShareEvent(share, viewEvent).catch(() => {}));
  } else {
    const recorded = await recordShareEvent(share, viewEvent).catch(() => undefined);
    if (recorded === null) {
      return <ShareBlockedView title="Catalog Unavailable" en="This link is no longer available." zh="此链接已不可用，请联系销售。" />;
    }
    if (!recorded) {
      return <ShareBlockedView title="Please try again" en="Unable to verify access. Please refresh." zh="暂时无法核实访问权限，请刷新重试。" />;
    }
  }

  return <ShareCatalogClient data={payload} />;
}
