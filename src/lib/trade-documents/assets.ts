import fs from "node:fs/promises";
import path from "node:path";
const assetDir = () => path.join(process.cwd(), "assets", "trade-documents");
const tradeAssetCache = new Map<string, Promise<Buffer>>();
export function readCachedTradeAsset(fileName: string) {
  let pending = tradeAssetCache.get(fileName);
  if (!pending) {
    pending = fs.readFile(path.join(assetDir(), fileName)).catch((err) => {
      tradeAssetCache.delete(fileName);
      throw err;
    });
    tradeAssetCache.set(fileName, pending);
  }
  return pending;
}
