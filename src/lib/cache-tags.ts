import * as nextCache from "next/cache";

export type DataCacheTag = "orders" | "customers" | "samples" | "production" | "catalog";

export function invalidateDataTags(...tags: DataCacheTag[]) {
  const revalidateTag = (nextCache as { revalidateTag?: (tag: string, profile: { expire: number }) => void }).revalidateTag;
  if (typeof revalidateTag !== "function") return;
  for (const tag of tags) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      // Outside Next.js request context (e.g. isolated unit tests).
    }
  }
}
