import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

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
  const args = { dryRun: false, force: false, concurrency: 6, limit: Infinity };
  for (const token of argv) {
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--force') args.force = true;
    else if (token.startsWith('--concurrency=')) {
      const n = Number(token.split('=')[1]);
      if (Number.isFinite(n) && n >= 1) args.concurrency = Math.min(16, Math.floor(n));
    } else if (token.startsWith('--limit=')) {
      const n = Number(token.split('=')[1]);
      if (Number.isFinite(n) && n >= 1) args.limit = Math.floor(n);
    }
  }
  return args;
}

function getStorageConfig() {
  const source = (process.env.CATALOG_DATA_SOURCE || 'unified').trim().toLowerCase();
  const unified = source === 'unified';
  const url = String(
    (unified ? process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL : process.env.CATALOG_SUPABASE_URL) || ''
  ).replace(/\/$/, '');
  const serviceRoleKey = unified
    ? process.env.SUPABASE_SERVICE_ROLE_KEY
    : process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY;
  const bucket = unified
    ? 'catalog-product-images'
    : process.env.CATALOG_SUPABASE_PRODUCTS_BUCKET || 'product-images';

  if (!url || !serviceRoleKey) {
    throw new Error('缺少 Supabase 连接配置（请检查 .env.local 中的 NEXT_PUBLIC_SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY）。');
  }
  return { url, serviceRoleKey, bucket };
}

async function listFactoryObjects(config) {
  const names = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const response = await fetch(`${config.url}/storage/v1/object/list/${config.bucket}`, {
      method: 'POST',
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prefix: 'factory',
        limit: pageSize,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      }),
    });
    if (!response.ok) {
      throw new Error(`Storage list failed (${response.status}): ${await response.text()}`);
    }
    const items = await response.json();
    if (!Array.isArray(items) || items.length === 0) break;
    for (const item of items) {
      if (item?.name) names.push(item.name);
    }
    if (items.length < pageSize) break;
  }
  return names;
}

async function uploadVariant(config, objectPath, buffer) {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(`${config.url}/storage/v1/object/${config.bucket}/${encoded}`, {
    method: 'POST',
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
      'Content-Type': 'image/jpeg',
      'x-upsert': 'true',
      'cache-control': '31536000',
    },
    body: buffer,
  });
  if (!response.ok) {
    throw new Error(`Upload ${objectPath} failed (${response.status}): ${await response.text()}`);
  }
}

async function downloadCanonical(config, fileName) {
  const encoded = `factory/${encodeURIComponent(fileName)}`;
  const response = await fetch(`${config.url}/storage/v1/object/public/${config.bucket}/${encoded}`, {
    signal: AbortSignal.timeout(25000),
    redirect: 'error',
  });
  if (!response.ok) {
    throw new Error(`Download ${fileName} failed (${response.status})`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  loadEnvLocal();
  const args = parseArgs(process.argv.slice(2));
  const config = getStorageConfig();
  const startedAt = Date.now();

  console.log(`[backfill] Bucket: ${config.bucket} | dryRun=${args.dryRun} | force=${args.force} | concurrency=${args.concurrency}`);
  const allNames = await listFactoryObjects(config);
  const nameSet = new Set(allNames);
  const canonicalPattern = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/i;

  const jobs = [];
  let alreadyComplete = 0;
  for (const name of allNames) {
    const match = canonicalPattern.exec(name);
    if (!match) continue;
    const stem = match[1];
    const thumbName = `${stem}_t.jpg`;
    const fullName = `${stem}_f.jpg`;
    const needThumb = args.force || !nameSet.has(thumbName);
    const needFull = args.force || !nameSet.has(fullName);
    if (!needThumb && !needFull) {
      alreadyComplete += 1;
      continue;
    }
    jobs.push({ name, thumbName, fullName, needThumb, needFull });
  }

  const targetJobs = Number.isFinite(args.limit) ? jobs.slice(0, args.limit) : jobs;
  console.log(
    `[backfill] Canonical JPGs found: ${alreadyComplete + jobs.length} | Already complete: ${alreadyComplete} | Pending: ${jobs.length}` +
      (targetJobs.length < jobs.length ? ` (capped to ${targetJobs.length})` : '')
  );

  if (args.dryRun || targetJobs.length === 0) {
    console.log('[backfill] Nothing to upload.');
    return;
  }

  let cursor = 0;
  let processed = 0;
  let uploadedThumbs = 0;
  let uploadedFulls = 0;
  let totalSourceBytes = 0;
  let totalVariantBytes = 0;
  const failures = [];

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= targetJobs.length) return;
      const job = targetJobs[index];
      try {
        const input = await downloadCanonical(config, job.name);
        totalSourceBytes += input.byteLength;
        const base = sharp(input, { limitInputPixels: 40e6 }).rotate().flatten({ background: '#ffffff' });
        const tasks = [];
        if (job.needThumb) {
          tasks.push(
            base
              .clone()
              .resize(520, 520, { fit: 'inside', withoutEnlargement: true })
              .jpeg({ quality: 78, mozjpeg: true })
              .toBuffer()
              .then(async (buf) => {
                await uploadVariant(config, `factory/${job.thumbName}`, buf);
                uploadedThumbs += 1;
                totalVariantBytes += buf.byteLength;
              })
          );
        }
        if (job.needFull) {
          tasks.push(
            base
              .clone()
              .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
              .jpeg({ quality: 84, mozjpeg: true })
              .toBuffer()
              .then(async (buf) => {
                await uploadVariant(config, `factory/${job.fullName}`, buf);
                uploadedFulls += 1;
                totalVariantBytes += buf.byteLength;
              })
          );
        }
        await Promise.all(tasks);
      } catch (err) {
        failures.push({ file: job.name, message: err instanceof Error ? err.message : String(err) });
      } finally {
        processed += 1;
        if (processed % 25 === 0 || processed === targetJobs.length) {
          const pct = Math.round((processed / targetJobs.length) * 100);
          console.log(`[backfill] Progress: ${processed}/${targetJobs.length} (${pct}%) | thumbs=${uploadedThumbs} fulls=${uploadedFulls} failures=${failures.length}`);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(args.concurrency, targetJobs.length) }, () => worker()));

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `[backfill] Done in ${elapsedSec}s | thumbs=${uploadedThumbs} | fulls=${uploadedFulls} | ` +
      `sourceMB=${(totalSourceBytes / 1024 / 1024).toFixed(2)} | variantsMB=${(totalVariantBytes / 1024 / 1024).toFixed(2)} | failures=${failures.length}`
  );
  if (failures.length > 0) {
    console.error('[backfill] Failures:', failures);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[backfill] Fatal error:', err);
  process.exit(1);
});
