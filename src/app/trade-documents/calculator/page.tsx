import { AppShell } from "@/components/app-shell";
import { PackingCalculator } from "@/components/packing-calculator";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { DEFAULT_CARTON_TEMPLATES } from "@/lib/trade-documents/model";
import { readSettings } from "@/lib/trade-documents/server";

export const dynamic = "force-dynamic";

export default async function PackingCalculatorPage() {
  await requireUser();
  const settings = await readSettings();
  const templates =
    settings.data.carton_templates && settings.data.carton_templates.length > 0
      ? settings.data.carton_templates
      : DEFAULT_CARTON_TEMPLATES;

  return (
    <AppShell>
      <PageHeader
        title="装柜 / 拼箱 CBM 估算"
        description="谈单前快速核算货代拼箱体积（CBM）、毛重、空运泡重与 20GP / 40GP / 40HQ 整柜装载率。"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button href="/trade-documents/settings" variant="secondary">
              维护常用箱规
            </Button>
            <Button href="/trade-documents" variant="ghost">
              返回外贸单据
            </Button>
          </div>
        }
      />
      <PackingCalculator templates={templates} />
    </AppShell>
  );
}
