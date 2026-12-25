import { detectCountryFromContact } from "./country-detection";
import { hongKongToday } from "./followups";

export type ParsedSkuHint = {
  code: string;
  quantity: number | null;
};

export type ParsedCustomerText = {
  customerName: string;
  companyName: string;
  contact: string;
  country: string;
  address: string;
  email: string;
  skuHints: ParsedSkuHint[];
  remark: string;
  mode: "rule" | "ai";
  /** Step 3 CRM chat-snippet enrichments (backward-compatible optional fields) */
  suggestedSummary?: string;
  suggestedActionType?: string;
  suggestedResult?: string;
  suggestedNextFollowDate?: string;
  suggestedPipelineStage?: string;
  suggestedTags?: string[];
};

export type WaybillOcrResult = {
  shipping_company: string;
  tracking_no: string;
  shipping_date: string;
  shipping_method: string;
  shipping_remark: string;
};

export function isAiTextConfigured() {
  return Boolean(
    process.env.AI_HELPER_API_KEY?.trim() ||
      process.env.AI_OCR_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim(),
  );
}

export function isWaybillOcrConfigured() {
  return Boolean(
    process.env.AI_OCR_API_KEY?.trim() ||
      process.env.AI_HELPER_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim(),
  );
}

function cleanLine(line: string) {
  return line.replace(/\u200b|\u200e|\u200f/g, "").trim();
}

function stripPrefix(line: string, pattern: RegExp) {
  return line.replace(pattern, "").trim();
}

function addDaysYmd(ymd: string, delta: number): string {
  const dt = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return "";
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

/**
 * Detect common WhatsApp exported / copied line prefixes, e.g.:
 *   [12/25, 10:15] Ahmed Lagos: Hi please send catalog
 *   12/25/26, 10:15 AM - +234 803 123 4567: Need 200 pcs TR-1001
 */
function stripWhatsAppHeader(line: string): { sender: string; message: string } | null {
  const bracketed = line.match(
    /^\[?\d{1,4}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?\]?\s*(?:-|\u2013)?\s*([^:：]{1,48})[:：]\s*(.+)$/i,
  );
  if (bracketed) {
    return { sender: bracketed[1].trim(), message: bracketed[2].trim() };
  }
  const timeOnly = line.match(
    /^\[?\d{1,2}:\d{2}(?:\s*[AP]M)?\]?\s*(?:-|\u2013)?\s*([^:：]{1,48})[:：]\s*(.+)$/i,
  );
  if (timeOnly) {
    return { sender: timeOnly[1].trim(), message: timeOnly[2].trim() };
  }
  return null;
}

function inferCrmSignalsFromChat(
  rawText: string,
  skuHints: ParsedSkuHint[],
  today = hongKongToday(),
): {
  suggestedSummary: string;
  suggestedActionType: string;
  suggestedResult: string;
  suggestedNextFollowDate: string;
  suggestedPipelineStage: string;
  suggestedTags: string[];
} {
  const lower = rawText.toLowerCase();

  // Tags inference
  const tags = new Set<string>();
  if (/\b(?:oem|odm|custom\s*logo|private\s*label|brand\s*logo)\b|定制|打标|贴牌/.test(lower)) {
    tags.add("OEM定制");
  }
  if (/\b(?:ready\s*stock|in\s*stock|stock\s*available)\b|现货|库存/.test(lower)) {
    tags.add("看重现货");
  }
  if (/\b(?:wholesale|container|bulk|distributor|20ft|40hq)\b|批发|整柜|大货/.test(lower)) {
    tags.add("大批发商");
  }
  if (/\b(?:cheaper|best\s*price|discount|lower\s*price|too\s*expensive)\b|便宜|降价|太贵|低价/.test(lower)) {
    tags.add("价格敏感");
  }
  if (/\b(?:forwarder|warehouse|guangzhou|yiwu|agent)\b|货代|广州仓|义乌仓|集拼/.test(lower)) {
    tags.add("货代集拼");
  }
  if (/\b(?:luggage|suitcase|trolley)\b|拉杆箱|行李箱/.test(lower)) tags.add("拉杆箱");
  if (/\b(?:travel\s*bag|duffel|duffle|weekend\s*bag)\b|旅行包|手提旅行/.test(lower)) tags.add("旅行包");
  if (/\b(?:handbag|lady\s*bag|tote|shoulder\s*bag|crossbody)\b|女包|单肩包/.test(lower)) tags.add("女包");
  if (/\b(?:backpack|school\s*bag|laptop\s*bag)\b|双肩包|书包/.test(lower)) tags.add("双肩包");
  if (/\b(?:clearance|stocklot|closeout)\b|清仓|尾货/.test(lower)) tags.add("清仓尾货");

  // Action type / result / stage inference
  let suggestedActionType = "常规跟进";
  let suggestedResult = "已联系-有兴趣";
  let suggestedPipelineStage = "";

  if (/\b(?:deposit|transfer|tt|bank\s*slip|pay\s*today|wire)\b|定金|打款|水单|尾款|付款/.test(lower)) {
    suggestedActionType = "催定金/尾款";
    suggestedResult = "已联系-有兴趣";
    suggestedPipelineStage = "待付定金";
  } else if (/\b(?:sample|swatch|dhl|fedex|ups|courier)\b|寄样|打样|样品|色卡/.test(lower)) {
    suggestedActionType = "寄样/确认";
    suggestedResult = "已联系-有兴趣";
    suggestedPipelineStage = "寄样/确认细节";
  } else if (/\b(?:proforma|invoice|pi\b|quote|quotation|fob|exw|price\s*list)\b|报价|形式发票|\bpi\b/.test(lower)) {
    suggestedActionType = "报价/PI";
    suggestedResult = "已发PI待确认";
    suggestedPipelineStage = "报价/已发PI";
  } else if (/\b(?:catalog|catalogue|brochure|pdf|models?|styles?)\b|画册|手册|款式|目录/.test(lower)) {
    suggestedActionType = "发产品手册";
    suggestedResult = "已发手册待看款";
    suggestedPipelineStage = "已发画册";
  } else if (/\b(?:reorder|repeat\s*order|restock|new\s*arrival)\b|返单|补货|新款/.test(lower)) {
    suggestedActionType = "推新款/返单";
    suggestedResult = "已联系-有兴趣";
  }

  if (/\b(?:no\s*reply|not\s*responding)\b|未回|没回复|已读不回/.test(lower)) {
    suggestedResult = "未回复";
  } else if (/\b(?:not\s*interested|stop|cancel|no\s*need)\b|不需要|暂不考虑|不做/.test(lower)) {
    suggestedResult = "已联系-暂不需要";
  }

  // Next follow date inference
  let suggestedNextFollowDate = "";
  const inDaysMatch = lower.match(/(?:in\s+)?(\d{1,2})\s*(?:days?|天后)/);
  if (/\b(?:tomorrow|tmrw)\b|明天/.test(lower)) {
    suggestedNextFollowDate = addDaysYmd(today, 1);
  } else if (/\b(?:day\s+after\s+tomorrow)\b|后天/.test(lower)) {
    suggestedNextFollowDate = addDaysYmd(today, 2);
  } else if (inDaysMatch) {
    const n = Number.parseInt(inDaysMatch[1], 10);
    if (Number.isFinite(n) && n >= 1 && n <= 60) {
      suggestedNextFollowDate = addDaysYmd(today, n);
    }
  } else if (/\b(?:next\s+week|next\s+monday|monday)\b|下周/.test(lower)) {
    suggestedNextFollowDate = addDaysYmd(today, 7);
  } else if (/\b(?:next\s+month|end\s+of\s+month)\b|下个月|月底/.test(lower)) {
    suggestedNextFollowDate = addDaysYmd(today, 21);
  } else if (suggestedActionType === "寄样/确认") {
    suggestedNextFollowDate = addDaysYmd(today, 7);
  } else if (suggestedActionType === "报价/PI" || suggestedActionType === "发产品手册") {
    suggestedNextFollowDate = addDaysYmd(today, 3);
  }

  // Build concise summary
  const summaryParts: string[] = [];
  if (skuHints.length > 0) {
    summaryParts.push(
      `意向款号：${skuHints.map((s) => (s.quantity ? `${s.code}×${s.quantity}` : s.code)).join("、")}`,
    );
  }
  const tagList = Array.from(tags);
  if (tagList.length > 0) {
    summaryParts.push(`关注点：${tagList.slice(0, 4).join("/")}`);
  }
  const compactChat = rawText
    .split("\n")
    .map((line) => {
      const stripped = stripWhatsAppHeader(cleanLine(line));
      return stripped ? stripped.message : cleanLine(line);
    })
    .filter(Boolean)
    .join("；")
    .replace(/\s+/g, " ")
    .trim();

  if (compactChat) {
    const excerpt = compactChat.length > 140 ? `${compactChat.slice(0, 140)}…` : compactChat;
    summaryParts.push(`沟通要点：${excerpt}`);
  }

  return {
    suggestedSummary: summaryParts.join("。").slice(0, 450),
    suggestedActionType,
    suggestedResult,
    suggestedNextFollowDate,
    suggestedPipelineStage,
    suggestedTags: tagList.slice(0, 6),
  };
}

export function parseCustomerTextDeterministic(rawText: string): ParsedCustomerText {
  const text = String(rawText ?? "").replace(/\r\n?/g, "\n").trim();
  const rawLines = text
    .split("\n")
    .map(cleanLine)
    .filter(Boolean);

  let customerName = "";
  let companyName = "";
  let contact = "";
  let country = "";
  let email = "";
  const addressParts: string[] = [];
  const remarkParts: string[] = [];

  const emailMatch = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (emailMatch) email = emailMatch[0];

  const phoneInlineRegex = /(?:\+|00)\d[\d\s\-()]{6,20}\d|\b0\d{8,11}\b/;

  // Normalize WhatsApp exported chat lines while harvesting sender name / phone
  const lines: string[] = [];
  for (const rawLine of rawLines) {
    const wa = stripWhatsAppHeader(rawLine);
    if (wa) {
      const senderIsSelf = /^(?:me|rovon|factory|sales|我|客服|老板)$/i.test(wa.sender);
      if (!senderIsSelf) {
        const senderPhone = wa.sender.match(phoneInlineRegex);
        if (senderPhone && !contact) {
          contact = senderPhone[0].trim();
        } else if (!customerName && wa.sender.length <= 45) {
          customerName = wa.sender;
        }
      }
      lines.push(wa.message);
    } else {
      lines.push(rawLine);
    }
  }

  // SKU + Qty hints (e.g., TR-1001 x 50, SC-204 100pcs, R-205 * 30)
  const skuHints: ParsedSkuHint[] = [];
  const seenSku = new Set<string>();
  const skuRegex = /\b([A-Z]{1,4}-\d{2,5}[A-Z0-9-]*)\b(?:[\s:：xX×*]*?(\d{1,6})\s*(?:pcs?|pieces?|bags?|件|个|箱|ctns?)?)?/gi;
  let match: RegExpExecArray | null;
  while ((match = skuRegex.exec(text)) !== null) {
    const code = match[1].toUpperCase();
    const qty = match[2] ? Number.parseInt(match[2], 10) : null;
    if (!seenSku.has(code)) {
      seenSku.add(code);
      skuHints.push({ code, quantity: Number.isFinite(qty) && (qty ?? 0) > 0 ? qty : null });
    }
  }

  const labelPatterns = {
    company: /^(?:company(?:\s*name)?|buyer|firm|shop|store|公司(?:名称)?|买方)\s*[:：]\s*/i,
    name: /^(?:name|contact(?:\s*person)?|receiver|consignee|attn|attention|客户(?:名|姓名)?|收件人|联系人)\s*[:：]\s*/i,
    phone: /^(?:phone|tel(?:ephone)?|mobile|whatsapp|wa|call|电话|手机|联系方式|微信)\s*[:：]\s*/i,
    address: /^(?:addr(?:ess)?|shipping\s*address|delivery\s*address|destination|city|port|地址|收货地址|目的地|港口)\s*[:：]\s*/i,
    country: /^(?:country|nation|国家|渠道)\s*[:：]\s*/i,
    note: /^(?:note|remark|memo|order|qty|quantity|备注|要求|定制)\s*[:：]\s*/i,
  };

  const unclaimed: string[] = [];

  for (const line of lines) {
    if (labelPatterns.company.test(line)) {
      companyName = companyName || stripPrefix(line, labelPatterns.company);
      continue;
    }
    if (labelPatterns.name.test(line)) {
      customerName = customerName || stripPrefix(line, labelPatterns.name);
      continue;
    }
    if (labelPatterns.phone.test(line)) {
      const value = stripPrefix(line, labelPatterns.phone);
      if (value && !contact) contact = value;
      continue;
    }
    if (labelPatterns.country.test(line)) {
      country = country || stripPrefix(line, labelPatterns.country);
      continue;
    }
    if (labelPatterns.address.test(line)) {
      const value = stripPrefix(line, labelPatterns.address);
      if (value) addressParts.push(value);
      continue;
    }
    if (labelPatterns.note.test(line)) {
      const value = stripPrefix(line, labelPatterns.note);
      if (value) remarkParts.push(value);
      continue;
    }

    // Check unlabeled phone line
    const foundPhone = line.match(phoneInlineRegex);
    if (foundPhone && !contact) {
      contact = foundPhone[0].trim();
      const remainder = line
        .replace(foundPhone[0], "")
        .replace(/^[\s,，\-|/:：]+|[\s,，\-|/:：]+$/g, "")
        .trim();
      if (remainder && !customerName && remainder.length <= 45 && !/\d{3,}/.test(remainder)) {
        customerName = remainder;
      } else if (remainder) {
        unclaimed.push(remainder);
      }
      continue;
    }

    if (email && line === email) continue;

    unclaimed.push(line);
  }

  for (const line of unclaimed) {
    const looksLikeSkuOnly = skuHints.some((s) => line.toUpperCase().includes(s.code));
    if (looksLikeSkuOnly) {
      remarkParts.push(line);
      continue;
    }
    const looksLikeAddress =
      /\b(?:road|rd|street|st|avenue|ave|market|plaza|building|bldg|floor|shop|no\.|district|city|state|lagos|accra|kumasi|nairobi|kampala|dubai|guangzhou|yiwu|warehouse)\b/i.test(
        line,
      ) ||
      /(?:省|市|区|路|街|号|仓|市场|大厦|栋|室)/.test(line) ||
      (line.includes(",") && line.length >= 16);

    if (looksLikeAddress) {
      addressParts.push(line);
      continue;
    }

    if (!customerName && line.length <= 48) {
      customerName = line;
    } else if (!companyName && /(?:ltd|llc|co\.|inc|trading|enterprise|group|bags?|fashion|公司|商行|贸易)/i.test(line)) {
      companyName = line;
    } else {
      addressParts.push(line);
    }
  }

  if (!customerName && companyName) {
    customerName = companyName;
  }

  const detectedCountry = detectCountryFromContact(contact);
  if (!country && detectedCountry) {
    country = detectedCountry;
  }

  if (skuHints.length > 0 && remarkParts.length === 0) {
    remarkParts.push(
      `提及款号：${skuHints.map((s) => (s.quantity ? `${s.code} × ${s.quantity}` : s.code)).join("，")}`,
    );
  }

  const crmSignals = inferCrmSignalsFromChat(text, skuHints);

  return {
    customerName: customerName.slice(0, 120),
    companyName: companyName.slice(0, 180),
    contact: contact.slice(0, 80),
    country: country.slice(0, 80),
    address: addressParts.join(", ").slice(0, 500),
    email: email.slice(0, 120),
    skuHints,
    remark: remarkParts.join("\n").slice(0, 500),
    mode: "rule",
    ...crmSignals,
  };
}

function resolveAiEndpoint() {
  const apiKey =
    process.env.AI_OCR_API_KEY?.trim() ||
    process.env.AI_HELPER_API_KEY?.trim() ||
    process.env.OPENAI_API_KEY?.trim() ||
    "";
  const baseUrl =
    process.env.AI_OCR_API_URL?.trim() ||
    process.env.AI_HELPER_API_URL?.trim() ||
    "https://api.openai.com/v1/chat/completions";
  const model =
    process.env.AI_OCR_MODEL?.trim() ||
    process.env.AI_HELPER_MODEL?.trim() ||
    "gpt-4o-mini";
  return { apiKey, baseUrl, model };
}

function extractJsonObject(content: string): Record<string, unknown> | null {
  const trimmed = content.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function parseCustomerTextWithOptionalAi(rawText: string): Promise<ParsedCustomerText> {
  const fallback = parseCustomerTextDeterministic(rawText);
  if (!isAiTextConfigured()) return fallback;

  const { apiKey, baseUrl, model } = resolveAiEndpoint();
  try {
    const res = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "Extract B2B wholesale luggage/bag buyer info and a concise Chinese CRM follow-up summary from messy WhatsApp/chat text into strict JSON with keys: customerName, companyName, contact, country, address, email, remark, suggestedSummary (concise Chinese summary <= 180 chars of what buyer wants & next step). Use empty string for missing values. Keep country in concise Chinese if obvious (e.g. 加纳, 尼日利亚, 肯尼亚) or standard name.",
          },
          { role: "user", content: rawText.slice(0, 2500) },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const obj = extractJsonObject(json.choices?.[0]?.message?.content ?? "");
    if (!obj) return fallback;

    const contact = typeof obj.contact === "string" && obj.contact.trim() ? obj.contact.trim() : fallback.contact;
    const country =
      (typeof obj.country === "string" && obj.country.trim()) ||
      detectCountryFromContact(contact) ||
      fallback.country;

    return {
      ...fallback,
      customerName:
        typeof obj.customerName === "string" && obj.customerName.trim()
          ? obj.customerName.trim().slice(0, 120)
          : fallback.customerName,
      companyName:
        typeof obj.companyName === "string" && obj.companyName.trim()
          ? obj.companyName.trim().slice(0, 180)
          : fallback.companyName,
      contact: contact.slice(0, 80),
      country: country.slice(0, 80),
      address:
        typeof obj.address === "string" && obj.address.trim()
          ? obj.address.trim().slice(0, 500)
          : fallback.address,
      email:
        typeof obj.email === "string" && obj.email.trim()
          ? obj.email.trim().slice(0, 120)
          : fallback.email,
      skuHints: fallback.skuHints,
      remark:
        typeof obj.remark === "string" && obj.remark.trim()
          ? obj.remark.trim().slice(0, 500)
          : fallback.remark,
      suggestedSummary:
        typeof obj.suggestedSummary === "string" && obj.suggestedSummary.trim()
          ? obj.suggestedSummary.trim().slice(0, 450)
          : fallback.suggestedSummary,
      mode: "ai",
    };
  } catch {
    return fallback;
  }
}

export async function recognizeWaybillImage(
  imageBytes: Uint8Array,
  mimeType: string,
): Promise<WaybillOcrResult> {
  if (!isWaybillOcrConfigured()) {
    throw new Error("未配置 AI_OCR_API_KEY / AI_HELPER_API_KEY，无法调用底单识别");
  }
  const { apiKey, baseUrl, model } = resolveAiEndpoint();
  const base64 = Buffer.from(imageBytes).toString("base64");
  const dataUrl = `data:${mimeType};base64,${base64}`;

  const res = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        {
          role: "system",
          content:
            "You read Chinese or international freight/logistics waybills (物流底单/快递单/货代收货单). Return ONLY JSON with keys: shipping_company, tracking_no, shipping_date (YYYY-MM-DD or empty), shipping_method (one of 物流, 快递, 货代, 空运, 海运, 自提, or empty), shipping_remark (cartons/weight/destination summary). Leave unknown fields as empty strings.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: "请提取这张物流底单上的物流公司、单号、日期及件数重量摘要。" },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`AI 识别接口返回异常（HTTP ${res.status}）`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const obj = extractJsonObject(json.choices?.[0]?.message?.content ?? "");
  if (!obj) {
    throw new Error("未能从底单图片解析出结构化字段，请手动填写。");
  }
  const strField = (key: string, max = 160) =>
    typeof obj[key] === "string" ? obj[key].trim().slice(0, max) : "";

  const rawDate = strField("shipping_date", 16);
  const shipping_date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "";

  return {
    shipping_company: strField("shipping_company", 100),
    tracking_no: strField("tracking_no", 100),
    shipping_date,
    shipping_method: strField("shipping_method", 30),
    shipping_remark: strField("shipping_remark", 300),
  };
}
