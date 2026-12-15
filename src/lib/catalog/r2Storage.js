import { createHash, createHmac } from 'node:crypto';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const DEFAULT_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const R2_REGION = 'auto';
const R2_SERVICE = 's3';

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986Segment(segment) {
  return encodeURIComponent(String(segment)).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function encodeR2Key(objectKey) {
  return String(objectKey || '')
    .replace(/^\/+/, '')
    .split('/')
    .map(encodeRfc3986Segment)
    .join('/');
}

export function normalizeBaseUrl(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) return '';
  return trimmed;
}

export function getR2PublicBaseUrl() {
  return normalizeBaseUrl(
    process.env.R2_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL || ''
  );
}

export function getR2Config() {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = String(process.env.R2_BUCKET || '').trim();
  const publicBaseUrl = getR2PublicBaseUrl();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBaseUrl) {
    return null;
  }

  const host = `${accountId}.r2.cloudflarestorage.com`;
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    publicBaseUrl,
    host,
    endpoint: `https://${host}`,
  };
}

export function isR2Configured() {
  return Boolean(getR2Config());
}

export function r2PublicUrl(objectKey, baseUrl = getR2PublicBaseUrl()) {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  if (!normalizedBase) {
    throw new Error('R2_PUBLIC_BASE_URL is not configured.');
  }
  return `${normalizedBase}/${encodeR2Key(objectKey)}`;
}

export function extractR2ObjectKey(url) {
  if (typeof url !== 'string' || !url) return null;
  const baseUrl = getR2PublicBaseUrl();
  if (!baseUrl) return null;
  const prefix = `${baseUrl}/`;
  if (!url.startsWith(prefix)) return null;
  const raw = url.slice(prefix.length).split('?', 1)[0];
  if (!raw || raw.includes('..') || raw.startsWith('/') || raw.includes('\\')) return null;
  let decoded;
  try {
    decoded = raw
      .split('/')
      .map((seg) => decodeURIComponent(seg))
      .join('/');
  } catch {
    return null;
  }
  if (!decoded || decoded.includes('..') || decoded.startsWith('/') || decoded.includes('\\')) {
    return null;
  }
  return decoded;
}

export function isManagedR2ImageUrl(url) {
  const key = extractR2ObjectKey(url);
  if (!key) return false;
  return /^(?:factory|products|handbag)\/[A-Za-z0-9._/%-]+\.(?:jpe?g|png|webp)$/i.test(key);
}

/**
 * Derive the pre-generated variant stem (without `_t.jpg` / `_f.jpg`) for a
 * managed R2 product image URL. Returns `null` for non-R2 URLs or templates.
 */
export function deriveR2ImageStem(url) {
  if (!isManagedR2ImageUrl(url)) return null;
  const key = extractR2ObjectKey(url);
  if (!key) return null;
  const stripped = key.replace(/(?:_[tf])?\.(?:jpe?g|png|webp)$/i, '');
  if (!stripped || stripped === key) return null;
  return encodeR2Key(stripped);
}

export function deriveR2VariantPath(objectKey, size = 'thumb') {
  if (typeof objectKey !== 'string' || !objectKey) return null;
  if (!/^(?:factory|products|handbag)\/[A-Za-z0-9._/%-]+\.(?:jpe?g|png|webp)$/i.test(objectKey)) {
    return null;
  }
  const stem = objectKey.replace(/(?:_[tf])?\.(?:jpe?g|png|webp)$/i, '');
  const suffix = size === 'full' ? '_f.jpg' : '_t.jpg';
  return `${stem}${suffix}`;
}

function buildSigV4Headers({ config, method, canonicalUri, payloadHash, extraHeaders = {}, now = new Date() }) {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const amzDate = iso.slice(0, 15) + 'Z';
  const dateStamp = iso.slice(0, 8);

  const headersToSign = {
    host: config.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null && v !== '') {
      headersToSign[k.toLowerCase()] = String(v).trim();
    }
  }

  const sortedNames = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedNames.map((name) => `${name}:${headersToSign[name]}\n`).join('');
  const signedHeaders = sortedNames.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${R2_REGION}/${R2_SERVICE}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, R2_REGION);
  const kService = hmacSha256(kRegion, R2_SERVICE);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const out = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null && v !== '') {
      out[k] = String(v).trim();
    }
  }
  return out;
}

async function r2Request({ method, objectKey, body, extraHeaders = {}, timeoutMs = 25000 }) {
  const config = getR2Config();
  if (!config) {
    throw new Error('Cloudflare R2 storage is not configured.');
  }
  const encodedBucket = encodeRfc3986Segment(config.bucket);
  const encodedKey = encodeR2Key(objectKey);
  const canonicalUri = `/${encodedBucket}/${encodedKey}`;
  const url = `${config.endpoint}${canonicalUri}`;

  const bodyBytes = body !== undefined ? (Buffer.isBuffer(body) ? body : Buffer.from(body)) : undefined;
  const payloadHash = bodyBytes ? sha256Hex(bodyBytes) : EMPTY_SHA256;
  const headers = buildSigV4Headers({
    config,
    method,
    canonicalUri,
    payloadHash,
    extraHeaders,
  });

  return fetch(url, {
    method,
    headers,
    body: bodyBytes,
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function uploadR2Object(
  objectKey,
  body,
  { contentType = 'application/octet-stream', cacheControl = DEFAULT_CACHE_CONTROL } = {}
) {
  const config = getR2Config();
  if (!config) {
    throw new Error('Cloudflare R2 storage is not configured.');
  }
  const response = await r2Request({
    method: 'PUT',
    objectKey,
    body,
    extraHeaders: {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`R2 upload failed (${response.status}): ${text || objectKey}`);
  }
  return r2PublicUrl(objectKey, config.publicBaseUrl);
}

export async function deleteR2Object(objectKey) {
  if (!objectKey) return;
  const response = await r2Request({
    method: 'DELETE',
    objectKey,
  });
  if (response.status === 404) return;
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`R2 delete failed (${response.status}): ${text || objectKey}`);
  }
}

export async function headR2Object(objectKey) {
  const response = await r2Request({
    method: 'HEAD',
    objectKey,
    timeoutMs: 12000,
  });
  if (response.status === 404) {
    return { exists: false };
  }
  if (!response.ok) {
    throw new Error(`R2 head failed (${response.status}): ${objectKey}`);
  }
  return {
    exists: true,
    contentLength: Number(response.headers.get('content-length') || 0),
    contentType: response.headers.get('content-type') || '',
    etag: response.headers.get('etag') || '',
  };
}
