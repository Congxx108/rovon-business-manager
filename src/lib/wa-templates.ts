import { whatsAppHrefFromContact } from "./followups";

export type WaLanguage = "EN" | "FR" | "ES" | "AR";

export type WaTemplateScene =
  | "send_catalog"
  | "catalog_viewed"
  | "pi_followup"
  | "sample_followup"
  | "balance_reminder"
  | "repurchase_wakeup";

export const WA_LANGUAGES: ReadonlyArray<{ code: WaLanguage; label: string; shortLabel: string }> = [
  { code: "EN", label: "English (英语)", shortLabel: "EN" },
  { code: "FR", label: "Français (法语·西非/北非)", shortLabel: "FR" },
  { code: "ES", label: "Español (西语·拉美)", shortLabel: "ES" },
  { code: "AR", label: "العربية (阿语·中东)", shortLabel: "AR" },
];

export const WA_TEMPLATE_SCENES: ReadonlyArray<{
  key: WaTemplateScene;
  label: string;
  hint: string;
}> = [
  { key: "send_catalog", label: "发专属画册", hint: "初聊/推新发送画册链接邀请选款" },
  { key: "catalog_viewed", label: "看完画册跟进", hint: "客户刚点开画册或看中具体款号时趁热追单" },
  { key: "pi_followup", label: "PI 催确认/定金", hint: "已发形式发票，推进确认数量与打定金" },
  { key: "sample_followup", label: "寄样后跟进", hint: "寄出样品 7-10 天后询问收货与大货确认" },
  { key: "balance_reminder", label: "催尾款/备货通知", hint: "提醒未结尾款或同步排产/发运进度" },
  { key: "repurchase_wakeup", label: "老客复购唤醒", hint: "沉默老客问候、推荐新季热卖批发款" },
];

export type WaTemplateContext = {
  customerName?: string | null;
  country?: string | null;
  shareUrl?: string | null;
  hotSkus?: string[] | null;
  piNo?: string | null;
  sampleSku?: string | null;
  trackingNo?: string | null;
  unpaidRmb?: number | null;
  unpaidLabel?: string | null;
};

const FR_COUNTRY_PATTERNS = [
  "法国", "塞内加尔", "科特迪瓦", "象牙海岸", "喀麦隆", "马里", "几内亚", "布基纳法索",
  "贝宁", "多哥", "刚果", "加蓬", "尼日尔", "乍得", "马达加斯加", "摩洛哥", "阿尔及利亚",
  "突尼斯", "毛里塔尼亚", "海地", "比利时", "瑞士",
  "france", "senegal", "ivory", "cote d'ivoire", "cameroon", "mali", "guinea", "burkina",
  "benin", "togo", "congo", "gabon", "niger", "chad", "madagascar", "morocco", "algeria",
  "tunisia", "mauritania", "haiti", "belgium",
];

const ES_COUNTRY_PATTERNS = [
  "西班牙", "墨西哥", "智利", "秘鲁", "哥伦比亚", "阿根廷", "厄瓜多尔", "巴拿马",
  "委内瑞拉", "危地马拉", "多米尼加", "哥斯达黎加", "洪都拉斯", "巴拉圭", "乌拉圭", "玻利维亚", "萨尔瓦多", "尼加拉瓜",
  "spain", "mexico", "chile", "peru", "colombia", "argentina", "ecuador", "panama",
  "venezuela", "guatemala", "dominican", "costa rica", "honduras", "paraguay", "uruguay", "bolivia",
];

const AR_COUNTRY_PATTERNS = [
  "阿联酋", "迪拜", "沙特", "伊拉克", "埃及", "约旦", "科威特", "卡塔尔", "阿曼", "巴林",
  "也门", "黎巴嫩", "利比亚", "苏丹", "叙利亚", "巴勒斯坦",
  "uae", "dubai", "saudi", "iraq", "egypt", "jordan", "kuwait", "qatar", "oman", "bahrain",
  "yemen", "lebanon", "libya", "sudan",
];

export function detectWaLanguageFromCountry(country?: string | null): WaLanguage {
  const lower = String(country ?? "").trim().toLowerCase();
  if (!lower) return "EN";
  if (FR_COUNTRY_PATTERNS.some((p) => lower.includes(p))) return "FR";
  if (ES_COUNTRY_PATTERNS.some((p) => lower.includes(p))) return "ES";
  if (AR_COUNTRY_PATTERNS.some((p) => lower.includes(p))) return "AR";
  return "EN";
}

function greetingName(raw?: string | null, fallback = "friend"): string {
  const cleaned = String(raw ?? "")
    .replace(/（.*?）|\(.*?\)/g, "")
    .trim();
  if (!cleaned) return fallback;
  // Take first short token when name is very long
  const parts = cleaned.split(/\s+/);
  return parts[0].length <= 24 ? cleaned.slice(0, 32) : parts[0].slice(0, 24);
}

function skuSnippet(skus?: string[] | null, fallback = ""): string {
  const valid = (skus ?? []).map((s) => String(s).trim()).filter(Boolean).slice(0, 3);
  return valid.length > 0 ? valid.join(", ") : fallback;
}

export function renderWaTemplate(
  scene: WaTemplateScene,
  lang: WaLanguage,
  ctx: WaTemplateContext,
): string {
  const nameEn = greetingName(ctx.customerName, "friend");
  const nameFr = greetingName(ctx.customerName, "cher client");
  const nameEs = greetingName(ctx.customerName, "amigo");
  const nameAr = greetingName(ctx.customerName, "عزيزي");

  const shareUrl = ctx.shareUrl?.trim() || "[Catalog Link]";
  const skus = skuSnippet(ctx.hotSkus);
  const piNo = ctx.piNo?.trim() || "your PI";
  const sampleSku = ctx.sampleSku?.trim() || "your sample";
  const trackingNo = ctx.trackingNo?.trim() || "";
  const unpaidText = ctx.unpaidLabel?.trim()
    ? ctx.unpaidLabel.trim()
    : typeof ctx.unpaidRmb === "number" && ctx.unpaidRmb > 0
      ? `RMB ${Math.round(ctx.unpaidRmb).toLocaleString("en-US")}`
      : "";

  switch (scene) {
    case "send_catalog": {
      if (lang === "FR") {
        return [
          `Bonjour ${nameFr},`,
          `Voici notre catalogue d'usine ROVON (prix gros direct usine, stock disponible & OEM) :`,
          shareUrl,
          `Vous pouvez sélectionner directement les modèles et quantités qui vous intéressent, je vous prépare le devis / PI rapidement.`,
        ].join("\n\n");
      }
      if (lang === "ES") {
        return [
          `Hola ${nameEs},`,
          `Aquí tienes nuestro catálogo directo de fábrica ROVON (stock listo para envío y OEM):`,
          shareUrl,
          `Por favor revisa los modelos y dime cuáles te interesan con tus cantidades para prepararte la cotización / PI.`,
        ].join("\n\n");
      }
      if (lang === "AR") {
        return [
          `مرحباً ${nameAr}،`,
          `إليك كتالوج مصنع ROVON المحدث بأسعار الجملة المباشرة (متوفر جاهز للشحن وتصنيع OEM):`,
          shareUrl,
          `يرجى اختيار الموديلات والكميات المطلوبة وسأرسل لك عرض السعر / الفاتورة (PI) فوراً.`,
        ].join("\n\n");
      }
      return [
        `Hi ${nameEn},`,
        `Here is our updated ROVON factory wholesale catalog (ready stock & OEM supported):`,
        shareUrl,
        `Feel free to pick the styles and quantities you like — I will send you the best factory quote / PI right away.`,
      ].join("\n\n");
    }

    case "catalog_viewed": {
      const skuEn = skus ? ` (${skus})` : "";
      const skuFr = skus ? ` (${skus})` : "";
      const skuEs = skus ? ` (${skus})` : "";
      const skuAr = skus ? ` (${skus})` : "";
      if (lang === "FR") {
        return [
          `Bonjour ${nameFr},`,
          `J'ai vu que vous avez consulté notre catalogue récemment${skuFr}.`,
          `Avez-vous besoin des photos détaillées, des prix par carton ou d'un devis PI pour ces modèles ? Nous avons du stock prêt pour expédition rapide vers votre transitaire en Chine.`,
        ].join("\n\n");
      }
      if (lang === "ES") {
        return [
          `Hola ${nameEs},`,
          `Vi que estuviste revisando nuestro catálogo${skuEs}.`,
          `¿Necesitas más fotos, detalle de empaque o una proforma (PI) de estos modelos? Tenemos stock listo para entregar rápidamente a tu bodega/agente en China.`,
        ].join("\n\n");
      }
      if (lang === "AR") {
        return [
          `مرحباً ${nameAr}،`,
          `لاحظت أنك تصفحت الكتالوج مؤخراً${skuAr}.`,
          `هل تحتاج إلى صور إضافية أو أسعار الكرتون أو فاتورة مبدئية (PI) لهذه الموديلات؟ لدينا بضاعة جاهزة للتسليم السريع لمكتب الشحن الخاص بك في الصين.`,
        ].join("\n\n");
      }
      return [
        `Hi ${nameEn},`,
        `I noticed you were browsing our catalog${skuEn}.`,
        `Would you like real photos, carton packing details, or a quick PI for these styles? We have ready stock available for fast delivery to your China warehouse / forwarder.`,
      ].join("\n\n");
    }

    case "pi_followup": {
      if (lang === "FR") {
        return [
          `Bonjour ${nameFr},`,
          `Je reviens vers vous concernant la facture proforma ${piNo}.`,
          `Tout est-il bon pour les modèles et quantités ? Dès réception de l'acompte, nous réservons le stock / lançons la production immédiatement.`,
        ].join("\n\n");
      }
      if (lang === "ES") {
        return [
          `Hola ${nameEs},`,
          `Te escribo para dar seguimiento a la factura proforma ${piNo}.`,
          `¿Todo correcto con los modelos y cantidades? En cuanto confirmes el depósito, reservamos el stock / iniciamos producción de inmediato.`,
        ].join("\n\n");
      }
      if (lang === "AR") {
        return [
          `مرحباً ${nameAr}،`,
          `أتابع معك بخصوص الفاتورة المبدئية ${piNo}.`,
          `هل الموديلات والكميات مناسبة لك؟ فور استلام الدفعة المقدمة سنحجز البضاعة ونبدأ التجهيز مباشرة.`,
        ].join("\n\n");
      }
      return [
        `Hi ${nameEn},`,
        `Just following up on Proforma Invoice ${piNo}.`,
        `Does everything look good on styles and quantities? Once the deposit is arranged, we can lock the stock / start production right away.`,
      ].join("\n\n");
    }

    case "sample_followup": {
      const trackEn = trackingNo ? ` (Tracking: ${trackingNo})` : "";
      const trackFr = trackingNo ? ` (Suivi : ${trackingNo})` : "";
      const trackEs = trackingNo ? ` (Guía: ${trackingNo})` : "";
      const trackAr = trackingNo ? ` (رقم التتبع: ${trackingNo})` : "";
      if (lang === "FR") {
        return [
          `Bonjour ${nameFr},`,
          `Avez-vous bien reçu l'échantillon ${sampleSku}${trackFr} ?`,
          `Que pensez-vous de la qualité et des finitions ? Si tout vous convient, nous pouvons préparer le PI pour la commande en gros.`,
        ].join("\n\n");
      }
      if (lang === "ES") {
        return [
          `Hola ${nameEs},`,
          `¿Ya recibiste la muestra de ${sampleSku}${trackEs}?`,
          `¿Qué te pareció la calidad y el acabado? Si todo está bien, podemos preparar la proforma (PI) para el pedido al por mayor.`,
        ].join("\n\n");
      }
      if (lang === "AR") {
        return [
          `مرحباً ${nameAr}،`,
          `هل وصلتك عينة ${sampleSku}${trackAr}؟`,
          `ما رأيك في الجودة والتشطيب؟ إذا كانت مناسبة، يسعدنا تجهيز فاتورة الطلب بالجملة لك.`,
        ].join("\n\n");
      }
      return [
        `Hi ${nameEn},`,
        `Hope you are doing well! Have you received the sample for ${sampleSku}${trackEn}?`,
        `How do you like the material and workmanship? Let me know if any adjustment is needed or if we can prepare the bulk order PI.`,
      ].join("\n\n");
    }

    case "balance_reminder": {
      const amtEn = unpaidText ? ` (${unpaidText})` : "";
      const amtFr = unpaidText ? ` (${unpaidText})` : "";
      const amtEs = unpaidText ? ` (${unpaidText})` : "";
      const amtAr = unpaidText ? ` (${unpaidText})` : "";
      if (lang === "FR") {
        return [
          `Bonjour ${nameFr},`,
          `Votre commande est prête pour la suite. Pourriez-vous s'il vous plaît vérifier le règlement du solde restant${amtFr} ?`,
          `Merci de nous envoyer le reçu de paiement afin que nous puissions finaliser l'expédition rapidement.`,
        ].join("\n\n");
      }
      if (lang === "ES") {
        return [
          `Hola ${nameEs},`,
          `Tu pedido está listo para el siguiente paso. ¿Podrías ayudarnos a confirmar el pago del saldo pendiente${amtEs}?`,
          `Por favor envíanos el comprobante para coordinar el despacho cuanto antes.`,
        ].join("\n\n");
      }
      if (lang === "AR") {
        return [
          `مرحباً ${nameAr}،`,
          `طلبك جاهز للمرحلة التالية. يرجى التفضل بترتيب الرصيد المتبقي${amtAr} وإرسال إيصال التحويل لنقوم بإنهاء الشحن فوراً.`,
        ].join("\n\n");
      }
      return [
        `Hi ${nameEn},`,
        `Your order is ready for the next step. Could you please arrange the remaining balance${amtEn} and share the payment slip?`,
        `We will coordinate shipment right after confirmation. Thank you!`,
      ].join("\n\n");
    }

    case "repurchase_wakeup": {
      if (lang === "FR") {
        return [
          `Bonjour ${nameFr}, j'espère que vos ventes se portent très bien !`,
          `Nous venons de sortir de nouveaux modèles best-sellers en stock à prix usine :`,
          shareUrl,
          `Avez-vous un plan de réassort bientôt ? N'hésitez pas à me dire les styles dont vous avez besoin.`,
        ].join("\n\n");
      }
      if (lang === "ES") {
        return [
          `Hola ${nameEs}, ¡espero que tus ventas vayan excelente!`,
          `Acabamos de lanzar nuevos modelos súper vendidos con stock listo y precio directo de fábrica:`,
          shareUrl,
          `¿Tienes plan de reposición pronto? Avísame qué estilos te interesan para cotizarte.`,
        ].join("\n\n");
      }
      if (lang === "AR") {
        return [
          `مرحباً ${nameAr}، أتمنى أن تكون مبيعاتك ممتازة!`,
          `أطلقنا موديلات جديدة الأكثر مبيعاً متوفرة جاهزة بسعر المصنع المباشر:`,
          shareUrl,
          `هل لديك خطة لإعادة الطلب قريباً؟ أخبرني بالموديلات المطلوبة وسأخدمك بأفضل سعر.`,
        ].join("\n\n");
      }
      return [
        `Hi ${nameEn}, hope business is booming on your side!`,
        `We just released new fast-selling bag styles with ready factory stock:`,
        shareUrl,
        `Are you planning a restock soon? Let me know which styles fit your market and I'll prepare our best returning-customer offer.`,
      ].join("\n\n");
    }
  }
}

export function buildWhatsAppSendHref(contact?: string | null, message?: string): string | null {
  const base = whatsAppHrefFromContact(contact);
  if (!base) return null;
  const text = String(message ?? "").trim();
  if (!text) return base;
  return `${base}?text=${encodeURIComponent(text)}`;
}
