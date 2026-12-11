import { getDataSource } from './dataSource.js';

const DEFAULT_PRODUCTS_BUCKET = "product-images";
const DEFAULT_TEMPLATES_BUCKET = "catalog-assets";

export function getSupabaseConfig() {
  const unified = getDataSource() === 'unified';
  const endpoint = unified ? process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL : process.env.CATALOG_SUPABASE_URL;
  const url = String(endpoint || '').replace(/\/$/, '');
  const serviceRoleKey = unified ? process.env.SUPABASE_SERVICE_ROLE_KEY : process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error('手册数据连接未配置。');
  }

  return {
    url,
    serviceRoleKey,
    productsBucket: unified ? "catalog-product-images" : process.env.CATALOG_SUPABASE_PRODUCTS_BUCKET || DEFAULT_PRODUCTS_BUCKET,
    templatesBucket: unified ? "catalog-template-assets" : process.env.CATALOG_SUPABASE_TEMPLATES_BUCKET || DEFAULT_TEMPLATES_BUCKET
  };
}

export async function supabaseFetch(path, options = {}) {
  const config = getSupabaseConfig();
  const response = await fetch(`${config.url}${path}`, {
    cache: 'no-store',
    ...options,
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
      ...(options.headers || {})
    }
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Supabase request failed with status ${response.status}.`);
  }

  return response;
}

export async function readTable(tableName, query = "select=*") {
  const response = await supabaseFetch(`/rest/v1/${tableName}?${query}`, {
    headers: { Accept: "application/json" }
  });
  return response.json();
}

export async function upsertRows(tableName, rows, onConflict) {
  const query = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : "";
  const response = await supabaseFetch(`/rest/v1/${tableName}${query}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation"
    },
    body: JSON.stringify(rows)
  });
  return response.json();
}

export async function patchRows(tableName, filters, patch) {
  const response = await supabaseFetch(`/rest/v1/${tableName}?${filters}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(patch)
  });
  return response.json();
}

export async function deleteRows(tableName, filters) {
  if (!filters) throw new Error('Deletion requires explicit row filters.');
  const response = await supabaseFetch(`/rest/v1/${tableName}?${filters}`, {
    method: 'DELETE', headers: { Prefer: 'return=representation' }
  });
  return response.json();
}

export async function uploadStorageObject(bucket, objectPath, file) {
  const config = getSupabaseConfig();
  const bytes = Buffer.from(await file.arrayBuffer());

  await supabaseFetch(`/storage/v1/object/${bucket}/${encodeStoragePath(objectPath)}`, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "x-upsert": "true"
    },
    body: bytes
  });

  return `${config.url}/storage/v1/object/public/${bucket}/${encodeStoragePath(objectPath)}`;
}

export async function deleteStorageObject(bucket, objectPath) {
  if (!objectPath) return;

  await supabaseFetch(`/storage/v1/object/${bucket}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [objectPath] })
  });
}

export function encodeStoragePath(objectPath) {
  return String(objectPath)
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}
