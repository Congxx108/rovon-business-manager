import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  deriveR2VariantPath,
  encodeR2Key,
  getR2Config,
  headR2Object,
  r2PublicUrl,
  uploadR2Object,
} from '../../src/lib/catalog/r2Storage.js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!Object.hasOwn(process.env, key)) {
      process.env[key] = value;
    }
  }
}

function parseArgs(argv) {
  const args = {
    dryRun: false,
    uploadOnly: false,
    rewriteDbOnly: false,
    force: false,
    verifyPublic: true,
    concurrency: 8,
  };
  for (const token of argv) {
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--upload-only') args.uploadOnly = true;
    else if (token === '--rewrite-db') args.rewriteDbOnly = true;
    else if (token === '--force') args.force = true;
    else if (token === '--no-verify-public') args.verifyPublic = false;
    else if (token.startsWith('--concurrency=')) {
      const n = Number(token.split('=')[1]);
      if (Number.isFinite(n) && n >= 1) args.concurrency = Math.min(16, Math.floor(n));
    }
  }
  return args;
}

function getSupabaseConfig() {
  const url = String(process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = 'catalog-product-images';
  if (!url || !serviceRoleKey) {
    throw new Error('缺少 Supabase 配置（请检查 .env.local 中的 NEXT_PUBLIC_SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY）。');
  }
  return { url, serviceRoleKey, bucket };
}

function supabaseHeaders(sb) {
  return {
    apikey: sb.serviceRoleKey,
    Authorization: `Bearer ${sb.serviceRoleKey}`,
    'Content-Type': 'application/json',
  };
}

async function listAllBucketObjects(sb) {
  const files = [];
  const stack = [''];
  while (stack.length > 0) {
    const prefix = stack.pop();
    for (let offset = 0; ; offset += 1000) {
      const res = await fetch(`${sb.url}/storage/v1/object/list/${sb.bucket}`, {
        method: 'POST',
        headers: supabaseHeaders(sb),
        body: JSON.stringify({
          prefix,
          limit: 1000,
          offset,
          sortBy: { column: 'name', order: 'asc' },
        }),
      });
      if (!res.ok) {
        throw new Error(`Supabase storage list failed (${res.status}): ${await res.text()}`);
      }
      const items = await res.json();
      if (!Array.isArray(items) || items.length === 0) break;
      for (const item of items) {
        if (!item?.name) continue;
        const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
        if (item.id === null) {
          stack.push(fullPath);
        } else {
          files.push({
            path: fullPath,
            size: Number(item.metadata?.size || 0),
            contentType: item.metadata?.mimetype || guessContentType(fullPath),
          });
        }
      }
      if (items.length < 1000) break;
    }
  }
  return files;
}

function guessContentType(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function isVariantKey(objectKey) {
  return /_[tf]\.jpg$/i.test(objectKey);
}

function isCanonicalProductImage(objectKey) {
  if (isVariantKey(objectKey)) return false;
  return /^(?:factory|products|handbag)\/[A-Za-z0-9._/%-]+\.(?:jpe?g|png|webp)$/i.test(objectKey);
}

async function downloadSupabaseObject(sb, objectPath) {
  const encoded = encodeR2Key(objectPath);
  const res = await fetch(`${sb.url}/storage/v1/object/public/${sb.bucket}/${encoded}`, {
    signal: AbortSignal.timeout(25000),
    redirect: 'error',
  });
  if (!res.ok) {
    throw new Error(`Download Supabase object ${objectPath} failed (${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function readAllTableRows(sb, table, select = '*') {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const res = await fetch(`${sb.url}/rest/v1/${table}?select=${encodeURIComponent(select)}&limit=500&offset=${offset}&order=id.asc`, {
      headers: { ...supabaseHeaders(sb), Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Read ${table} failed (${res.status}): ${await res.text()}`);
    }
    const page = await res.json();
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}

async function patchTableRow(sb, table, id, body) {
  const res = await fetch(`${sb.url}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      ...supabaseHeaders(sb),
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Patch ${table} id=${id} failed (${res.status}): ${await res.text()}`);
  }
}

function rewriteUrl(url, sbPrefix, r2Base) {
  if (typeof url !== 'string' || !url.startsWith(sbPrefix)) return { changed: false, value: url, key: null };
  const rawKey = url.slice(sbPrefix.length).split('?', 1)[0];
  let decodedKey;
  try {
    decodedKey = rawKey.split('/').map(decodeURIComponent).join('/');
  } catch {
    return { changed: false, value: url, key: null };
  }
  if (!/^(?:factory|products|handbag)\/[A-Za-z0-9._/%-]+\.(?:jpe?g|png|webp)$/i.test(decodedKey)) {
    return { changed: false, value: url, key: null };
  }
  return { changed: true, value: r2PublicUrl(decodedKey, r2Base), key: decodedKey };
}

function rewriteProductData(data, sbPrefix, r2Base) {
  if (!data || typeof data !== 'object') return { changed: false, next: data, keys: [] };
  let changed = false;
  const keys = new Set();
  const next = { ...data };

  if (typeof data.mainImage === 'string') {
    const r = rewriteUrl(data.mainImage, sbPrefix, r2Base);
    if (r.changed) {
      next.mainImage = r.value;
      keys.add(r.key);
      changed = true;
    }
  }
  if (Array.isArray(data.images)) {
    next.images = data.images.map((u) => {
      const r = rewriteUrl(u, sbPrefix, r2Base);
      if (r.changed) {
        keys.add(r.key);
        changed = true;
      }
      return r.value;
    });
  }
  if (Array.isArray(data.imageHistory)) {
    next.imageHistory = data.imageHistory.map((u) => {
      const r = rewriteUrl(u, sbPrefix, r2Base);
      if (r.changed) {
        keys.add(r.key);
        changed = true;
      }
      return r.value;
    });
  }
  if (Array.isArray(data.variants)) {
    next.variants = data.variants.map((v) => {
      if (!v || typeof v.image !== 'string' || !v.image) return v;
      const r = rewriteUrl(v.image, sbPrefix, r2Base);
      if (!r.changed) return v;
      keys.add(r.key);
      changed = true;
      return { ...v, image: r.value };
    });
  }
  return { changed, next, keys: [...keys] };
}

function rewriteDeepUrls(value, sbPrefix, r2Base, keys = new Set()) {
  if (typeof value === 'string') {
    const r = rewriteUrl(value, sbPrefix, r2Base);
    if (r.changed) keys.add(r.key);
    return { changed: r.changed, value: r.value, keys };
  }
  if (Array.isArray(value)) {
    let any = false;
    const mapped = value.map((item) => {
      const res = rewriteDeepUrls(item, sbPrefix, r2Base, keys);
      if (res.changed) any = true;
      return res.value;
    });
    return { changed: any, value: mapped, keys };
  }
  if (value && typeof value === 'object') {
    let any = false;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const res = rewriteDeepUrls(v, sbPrefix, r2Base, keys);
      if (res.changed) any = true;
      out[k] = res.value;
    }
    return { changed: any, value: out, keys };
  }
  return { changed: false, value, keys };
}

async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i + 1 < attempts) {
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

async function runPool(items, concurrency, fn) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

async function main() {
  loadEnvLocal();
  const args = parseArgs(process.argv.slice(2));
  const sb = getSupabaseConfig();
  const r2 = getR2Config();
  const sbPrefix = `${sb.url}/storage/v1/object/public/${sb.bucket}/`;

  if (!r2) {
    throw new Error(
      '缺少 Cloudflare R2 配置。请在 .env.local 中配置 R2_ACCOUNT_ID、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY、R2_BUCKET、R2_PUBLIC_BASE_URL。'
    );
  }

  console.log(`[migrate-r2] Source: ${sb.bucket} (${sb.url})`);
  console.log(`[migrate-r2] Target: R2 bucket=${r2.bucket} | public=${r2.publicBaseUrl}`);
  console.log(`[migrate-r2] Flags: dryRun=${args.dryRun} uploadOnly=${args.uploadOnly} rewriteDbOnly=${args.rewriteDbOnly} force=${args.force} concurrency=${args.concurrency}`);

  const allObjects = await listAllBucketObjects(sb);
  const objectMap = new Map(allObjects.map((o) => [o.path, o]));
  const canonicals = allObjects.filter((o) => isCanonicalProductImage(o.path));
  const missingVariantTasks = [];
  for (const obj of canonicals) {
    const thumbKey = deriveR2VariantPath(obj.path, 'thumb');
    const fullKey = deriveR2VariantPath(obj.path, 'full');
    const needThumbGen = thumbKey && !objectMap.has(thumbKey);
    const needFullGen = fullKey && !objectMap.has(fullKey);
    if (needThumbGen || needFullGen) {
      missingVariantTasks.push({ sourcePath: obj.path, thumbKey: needThumbGen ? thumbKey : null, fullKey: needFullGen ? fullKey : null });
    }
  }

  const [productRows, settingRows] = await Promise.all([
    readAllTableRows(sb, 'factory_products', 'id,data'),
    readAllTableRows(sb, 'catalog_settings', 'id,settings'),
  ]);

  const productRewrites = [];
  const referencedKeys = new Set();
  for (const row of productRows) {
    const res = rewriteProductData(row.data, sbPrefix, r2.publicBaseUrl);
    if (res.changed) {
      productRewrites.push({ id: row.id, data: res.next, keys: res.keys });
      res.keys.forEach((k) => referencedKeys.add(k));
    }
  }

  const settingRewrites = [];
  for (const row of settingRows) {
    const res = rewriteDeepUrls(row.settings, sbPrefix, r2.publicBaseUrl);
    if (res.changed) {
      settingRewrites.push({ id: row.id, settings: res.value, keys: [...res.keys] });
      res.keys.forEach((k) => referencedKeys.add(k));
    }
  }

  const totalMB = (allObjects.reduce((s, o) => s + o.size, 0) / 1024 / 1024).toFixed(2);
  console.log(`[migrate-r2] Inventory: ${allObjects.length} files (${totalMB} MB) | canonical=${canonicals.length} | missing _t/_f to generate=${missingVariantTasks.length}`);
  console.log(`[migrate-r2] DB rewrites planned: factory_products=${productRewrites.length}/${productRows.length} | catalog_settings=${settingRewrites.length}/${settingRows.length} | unique referenced keys=${referencedKeys.size}`);

  if (args.dryRun) {
    console.log('[migrate-r2] Dry-run complete. No writes performed.');
    return;
  }

  const startedAt = Date.now();
  const failures = [];

  if (!args.rewriteDbOnly) {
    let copied = 0;
    let skipped = 0;
    let processed = 0;

    console.log('[migrate-r2] Phase 1/3: Syncing existing objects from Supabase -> R2...');
    await runPool(allObjects, args.concurrency, async (obj) => {
      try {
        if (!args.force) {
          const head = await headR2Object(obj.path);
          if (head.exists && (!obj.size || head.contentLength === obj.size)) {
            skipped += 1;
            return;
          }
        }
        const bytes = await downloadSupabaseObject(sb, obj.path);
        await uploadR2Object(obj.path, bytes, { contentType: obj.contentType });
        copied += 1;
      } catch (err) {
        failures.push({ stage: 'copy', path: obj.path, error: err instanceof Error ? err.message : String(err) });
      } finally {
        processed += 1;
        if (processed % 50 === 0 || processed === allObjects.length) {
          console.log(`[migrate-r2] Sync progress: ${processed}/${allObjects.length} | copied=${copied} skipped=${skipped} failures=${failures.length}`);
        }
      }
    });

    if (missingVariantTasks.length > 0) {
      let generated = 0;
      let genSkipped = 0;
      let genProcessed = 0;
      console.log(`[migrate-r2] Phase 2/3: Generating missing _t.jpg/_f.jpg variants for ${missingVariantTasks.length} legacy images...`);
      await runPool(missingVariantTasks, Math.min(args.concurrency, 6), async (task) => {
        try {
          let needThumb = Boolean(task.thumbKey);
          let needFull = Boolean(task.fullKey);
          if (!args.force) {
            if (needThumb && (await headR2Object(task.thumbKey)).exists) {
              needThumb = false;
              genSkipped += 1;
            }
            if (needFull && (await headR2Object(task.fullKey)).exists) {
              needFull = false;
              genSkipped += 1;
            }
          }
          if (!needThumb && !needFull) return;

          const input = await downloadSupabaseObject(sb, task.sourcePath);
          const base = sharp(input, { limitInputPixels: 40e6 }).rotate().flatten({ background: '#ffffff' });
          const uploads = [];
          if (needThumb) {
            uploads.push(
              base
                .clone()
                .resize(520, 520, { fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 78, mozjpeg: true })
                .toBuffer()
                .then((buf) => uploadR2Object(task.thumbKey, buf, { contentType: 'image/jpeg' }))
                .then(() => { generated += 1; })
            );
          }
          if (needFull) {
            uploads.push(
              base
                .clone()
                .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 84, mozjpeg: true })
                .toBuffer()
                .then((buf) => uploadR2Object(task.fullKey, buf, { contentType: 'image/jpeg' }))
                .then(() => { generated += 1; })
            );
          }
          await Promise.all(uploads);
        } catch (err) {
          failures.push({ stage: 'variants', path: task.sourcePath, error: err instanceof Error ? err.message : String(err) });
        } finally {
          genProcessed += 1;
          if (genProcessed % 20 === 0 || genProcessed === missingVariantTasks.length) {
            console.log(`[migrate-r2] Variant progress: ${genProcessed}/${missingVariantTasks.length} | generated=${generated} skipped=${genSkipped} failures=${failures.length}`);
          }
        }
      });
    }

    if (failures.length > 0) {
      console.error('[migrate-r2] Upload phase had failures. Aborting DB rewrite for safety:', failures.slice(0, 10));
      process.exit(1);
    }
  }

  if (args.uploadOnly) {
    console.log(`[migrate-r2] Upload-only done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s. DB untouched.`);
    return;
  }

  // Phase 3: Verify every referenced key + _t/_f exists in R2 and public CDN works before rewriting DB.
  console.log(`[migrate-r2] Phase 3/3: Verifying ${referencedKeys.size} referenced keys in R2 before DB rewrite...`);
  const keysToVerify = [];
  for (const key of referencedKeys) {
    keysToVerify.push(key);
    if (isCanonicalProductImage(key)) {
      const t = deriveR2VariantPath(key, 'thumb');
      const f = deriveR2VariantPath(key, 'full');
      if (t) keysToVerify.push(t);
      if (f) keysToVerify.push(f);
    }
  }
  const uniqueVerify = [...new Set(keysToVerify)];
  const missingInR2 = [];
  await runPool(uniqueVerify, args.concurrency, async (key) => {
    const head = await withRetry(() => headR2Object(key));
    if (!head.exists) missingInR2.push(key);
  });

  if (missingInR2.length > 0) {
    console.error(`[migrate-r2] Verification FAILED: ${missingInR2.length} objects missing in R2. Aborting DB rewrite.`, missingInR2.slice(0, 10));
    process.exit(1);
  }
  console.log(`[migrate-r2] R2 S3 verification passed (${uniqueVerify.length} objects confirmed).`);

  if (args.verifyPublic && uniqueVerify.length > 0) {
    const sampleUrl = r2PublicUrl(uniqueVerify[0], r2.publicBaseUrl);
    const probe = await fetch(sampleUrl, {
      method: 'HEAD',
      headers: { Origin: 'https://catalog.rovonglobal.com' },
      signal: AbortSignal.timeout(15000),
    });
    if (!probe.ok) {
      throw new Error(`Public CDN probe failed (${probe.status}) for ${sampleUrl}. Check R2 custom domain before rewriting DB.`);
    }
    const corsHeader = probe.headers.get('access-control-allow-origin') || '';
    const cacheHeader = probe.headers.get('cache-control') || '';
    console.log(`[migrate-r2] Public CDN probe OK: ${sampleUrl} | Cache-Control="${cacheHeader}" | ACAO="${corsHeader}"`);
    if (!corsHeader) {
      console.warn('[migrate-r2] WARNING: Access-Control-Allow-Origin header missing on public CDN response. Canvas shortlist PNG export needs R2 CORS configured!');
    }
  }

  let updatedProducts = 0;
  await runPool(productRewrites, Math.min(args.concurrency, 6), async (row) => {
    await withRetry(() => patchTableRow(sb, 'factory_products', row.id, { data: row.data }));
    updatedProducts += 1;
  });

  let updatedSettings = 0;
  for (const row of settingRewrites) {
    await patchTableRow(sb, 'catalog_settings', row.id, { settings: row.settings });
    updatedSettings += 1;
  }

  console.log(
    `[migrate-r2] Migration complete in ${((Date.now() - startedAt) / 1000).toFixed(1)}s | ` +
      `updated factory_products=${updatedProducts} | updated catalog_settings=${updatedSettings} | Supabase Storage left intact for rollback safety.`
  );
}

main().catch((err) => {
  console.error('[migrate-r2] Fatal error:', err);
  process.exit(1);
});
