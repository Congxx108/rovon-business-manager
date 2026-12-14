export const MAX_WHATSAPP_CHANNELS = 10;
const MAX_ALIASES_PER_CHANNEL = 5;

export function normalizeWhatsAppDigits(raw) {
  const formatted = String(raw || '').trim().replace(/[\s()-]/g, '');
  return /^\+?[1-9]\d{6,14}$/.test(formatted) ? formatted.replace(/^\+/, '') : '';
}

export function normalizeWhatsAppCode(raw) {
  const clean = String(raw ?? '').trim().toLowerCase();
  return /^[a-z0-9_-]{1,16}$/.test(clean) ? clean : '';
}

export function defaultWhatsAppCode(number) {
  const digits = normalizeWhatsAppDigits(number);
  return digits ? digits.slice(-4) : '';
}

function normalizeAliases(rawAliases, ownCode) {
  if (!Array.isArray(rawAliases)) return [];
  const seen = new Set(ownCode ? [ownCode] : []);
  const out = [];
  for (const item of rawAliases) {
    const code = normalizeWhatsAppCode(item);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
    if (out.length >= MAX_ALIASES_PER_CHANNEL) break;
  }
  return out;
}

export function normalizeWhatsAppChannels(settings = {}) {
  const rawList = Array.isArray(settings?.whatsappChannels) ? settings.whatsappChannels : null;
  let channels = [];

  if (rawList) {
    const seenCodes = new Set();
    for (const item of rawList) {
      const number = String(item?.number || '').trim().slice(0, 48);
      if (!normalizeWhatsAppDigits(number)) continue;
      const code = normalizeWhatsAppCode(item?.code) || defaultWhatsAppCode(number);
      if (!code || seenCodes.has(code)) continue;
      seenCodes.add(code);
      const aliases = normalizeAliases(item?.aliases, code).filter(a => !seenCodes.has(a));
      aliases.forEach(a => seenCodes.add(a));
      channels.push({
        code,
        number,
        label: String(item?.label || '').trim().slice(0, 24),
        isDefault: item?.isDefault === true,
        aliases,
      });
      if (channels.length >= MAX_WHATSAPP_CHANNELS) break;
    }
  } else {
    const legacy = String(settings?.whatsapp || '').trim().slice(0, 48);
    if (normalizeWhatsAppDigits(legacy)) {
      channels = [{
        code: defaultWhatsAppCode(legacy),
        number: legacy,
        label: '',
        isDefault: true,
        aliases: [],
      }];
    }
  }

  if (channels.length > 0) {
    const defaultIndex = Math.max(0, channels.findIndex(c => c.isDefault));
    channels = channels.map((c, idx) => ({ ...c, isDefault: idx === defaultIndex }));
  }

  return channels;
}

export function validateWhatsAppChannels(rawChannels) {
  if (!Array.isArray(rawChannels)) throw new Error('WhatsApp 号码配置格式无效。');
  if (rawChannels.length > MAX_WHATSAPP_CHANNELS) {
    throw new Error(`最多可配置 ${MAX_WHATSAPP_CHANNELS} 个业务 WhatsApp 号码。`);
  }

  const usedCodes = new Set();
  const channels = [];

  for (const raw of rawChannels) {
    const number = String(raw?.number || '').trim();
    const label = String(raw?.label || '').trim().slice(0, 24);
    const rawCode = String(raw?.code || '').trim();

    if (!number && !label && !rawCode) continue;
    if (/[^\x20-\x7E]/.test(number) || number.length > 48 || !normalizeWhatsAppDigits(number)) {
      throw new Error('WhatsApp 请输入含国家区号的业务号码，例如 +861XXXXXXXXXX。');
    }

    const code = rawCode ? normalizeWhatsAppCode(rawCode) : defaultWhatsAppCode(number);
    if (!code) {
      throw new Error('链接尾标请使用 1–16 位字母、数字、- 或 _（默认自动取手机后 4 位）。');
    }
    if (usedCodes.has(code)) {
      throw new Error(`存在重复的链接尾标「${code}」，请修改为后 5 位或自定义短码以区分。`);
    }
    usedCodes.add(code);

    const aliases = [];
    for (const rawAlias of Array.isArray(raw?.aliases) ? raw.aliases : []) {
      const alias = normalizeWhatsAppCode(rawAlias);
      if (!alias || alias === code) continue;
      if (usedCodes.has(alias)) {
        throw new Error(`兼容旧尾标「${alias}」与其他号码冲突，请先移除冲突项。`);
      }
      usedCodes.add(alias);
      aliases.push(alias);
      if (aliases.length >= MAX_ALIASES_PER_CHANNEL) break;
    }

    channels.push({
      code,
      number,
      label,
      isDefault: raw?.isDefault === true,
      aliases,
    });
  }

  if (channels.length > 0) {
    const defaultIndex = Math.max(0, channels.findIndex(c => c.isDefault));
    return channels.map((c, idx) => ({ ...c, isDefault: idx === defaultIndex }));
  }

  return [];
}

export function resolveWhatsAppChannel(settings, requestedCode = '') {
  const channels = normalizeWhatsAppChannels(settings);
  if (!channels.length) return { digits: '', code: '', matched: false };

  const requested = normalizeWhatsAppCode(requestedCode);
  if (requested) {
    const hit = channels.find(
      c => c.code === requested || (Array.isArray(c.aliases) && c.aliases.includes(requested))
    );
    if (hit) {
      return {
        digits: normalizeWhatsAppDigits(hit.number),
        code: hit.code,
        matched: true,
      };
    }
  }

  const fallback = channels.find(c => c.isDefault) || channels[0];
  return {
    digits: normalizeWhatsAppDigits(fallback.number),
    code: fallback.code,
    matched: false,
  };
}

export function appendWhatsAppParam(url, waCode) {
  const code = normalizeWhatsAppCode(waCode);
  if (!url || !code) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}wa=${encodeURIComponent(code)}`;
}
