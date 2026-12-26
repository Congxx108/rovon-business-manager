import type { Metadata } from "next";
import { ClearanceRouteClient } from "./ClearanceRouteClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "尾货专区 — ROVON" };

export default function CatalogClearancePage() {
  return <ClearanceRouteClient />;
}
