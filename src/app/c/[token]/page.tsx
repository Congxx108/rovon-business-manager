import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getCatalogShareByToken, recordShareEvent } from "@/lib/catalog/catalogShareRepository";
import { buildPublicSharePayload, checkShareAccess } from "@/lib/catalog/catalogShareResolver";
import { SHARE_BLOCK_MESSAGES, shareCookieName } from "@/lib/catalog/shareSecurity";
import ShareCatalogClient, { ShareBlockedView, SharePasswordGate } from "./ShareCatalogClient";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "ROVON Wholesale Catalog",
  description: "Private wholesale bag catalog shared by ROVON.",
  robots: { index: false, follow: false },
};

export default async function SharedCatalogPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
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

  const payload = await buildPublicSharePayload(share).catch((error: unknown) => {
    if ((error as { code?: string })?.code !== "SHARE_SCOPE_UNAVAILABLE") throw error;
    return null;
  });
  if (!payload) {
    return <ShareBlockedView title="Catalog Unavailable" en="This catalog is no longer available. Please ask ROVON for a new link." zh="此手册的分享范围已失效，请联系销售重新发送。" />;
  }
  await recordShareEvent(share, { eventType: "view" }).catch(() => {});

  return <ShareCatalogClient data={payload} />;
}
