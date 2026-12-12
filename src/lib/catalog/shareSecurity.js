import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_PREFIX = 'scrypt';
const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function createShareToken() {
  return randomBytes(32).toString('base64url');
}

export function createShortCode(length = 6) {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SHORT_CODE_ALPHABET[bytes[i] % SHORT_CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeWatermarkText(raw) {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function hashSharePassword(password) {
  const clean = String(password ?? '').normalize('NFKC').trim();
  if (!clean) return '';
  if (clean.length < 4 || clean.length > 64) {
    throw Object.assign(new Error('访问密码长度需在 4–64 位之间。'), { status: 400 });
  }
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(clean, salt, 32).toString('hex');
  return `${SCRYPT_PREFIX}$${salt}$${hash}`;
}

export function verifySharePassword(password, stored) {
  if (!stored) return true;
  const clean = String(password ?? '').normalize('NFKC').trim();
  if (!clean) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) return false;
  try {
    const derived = scryptSync(clean, parts[1], 32);
    const expected = Buffer.from(parts[2], 'hex');
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function shareCookieName(token) {
  return `rovon_sh_${String(token || '').slice(0, 12)}`;
}

export function shareCookieValue(share) {
  return createHash('sha256')
    .update(`${share.passwordHash || ''}|${share.token || ''}`)
    .digest('hex')
    .slice(0, 32);
}

export function shareCookieMatches(share, value) {
  if (!share?.passwordHash) return true;
  const provided = String(value || '');
  const expected = shareCookieValue(share);
  if (provided.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  } catch {
    return false;
  }
}

export function shareBlockReason(share, now = new Date()) {
  if (!share) return 'not_found';
  if (share.revokedAt) return 'revoked';
  if (share.expiresAt) {
    const at = new Date(share.expiresAt).getTime();
    if (Number.isFinite(at) && at <= now.getTime()) return 'expired';
  }
  if (Number(share.maxViews) > 0 && Number(share.viewCount || 0) >= Number(share.maxViews)) {
    return 'exhausted';
  }
  return '';
}

export const SHARE_BLOCK_MESSAGES = {
  not_found: {
    zh: '该产品手册链接不存在或已删除。',
    en: 'This catalog link does not exist or has been removed.',
  },
  revoked: {
    zh: '该产品手册链接已被发布方撤销。',
    en: 'This catalog link has been revoked by the sender.',
  },
  expired: {
    zh: '该产品手册链接已过期，请联系销售获取最新链接。',
    en: 'This catalog link has expired. Please contact ROVON for an updated catalog.',
  },
  exhausted: {
    zh: '该产品手册链接已达到最大查看次数，请联系销售重新发送。',
    en: 'This catalog link has reached its view limit. Please contact ROVON for access.',
  },
};

export function hongKongDateString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function formatShareWatermark(share, dateStr = hongKongDateString()) {
  if (!share?.watermarkEnabled) return '';
  const custom = normalizeWatermarkText(share.watermarkText);
  if (custom) return custom;
  const label = normalizeWatermarkText(share.customerLabel || 'ROVON');
  const code = String(share.shortCode || '').trim().toUpperCase();
  return [label, code ? `#${code}` : '', dateStr].filter(Boolean).join(' · ').slice(0, 80);
}

export function normalizeWhatsAppDigits(raw) {
  const formatted = String(raw || '').trim().replace(/[\s()-]/g, '');
  return /^\+?[1-9]\d{6,14}$/.test(formatted) ? formatted.replace(/^\+/, '') : '';
}

export function readCookieFromHeader(cookieHeader, name) {
  if (!cookieHeader || !name) return '';
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}
