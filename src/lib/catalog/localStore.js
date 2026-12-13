import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { catalogLocalRoot, isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, patchRows, supabaseFetch } from '@/lib/catalog/supabaseRest';

export async function readLocalJson(fileName, fallback = null) {
  try {
    const value = JSON.parse(await readFile(path.join(catalogLocalRoot(), fileName), 'utf8'));
    return value ?? fallback;
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
}

export async function writeLocalJson(fileName, value) {
  const dir = catalogLocalRoot();
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, fileName);
  const tmp = `${target}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  await rename(tmp, target);
}

export function nextMonotonicTimestamp(previousUpdatedAt) {
  return new Date(Math.max(Date.now(), (Date.parse(previousUpdatedAt) || 0) + 1)).toISOString();
}

export async function readCatalogSettingRow(rowId, localFileName) {
  if (isSupabaseMode()) {
    return (await readTable('catalog_settings', `select=settings,updated_at&id=eq.${encodeURIComponent(rowId)}&limit=1`))[0] || null;
  }
  return readLocalJson(localFileName, null);
}

export async function writeCatalogSettingRow({
  rowId,
  localFileName,
  settings,
  previousUpdatedAt,
  onConflict,
  localValue,
}) {
  const updatedAt = nextMonotonicTimestamp(previousUpdatedAt);
  const row = { id: rowId, settings, updated_at: updatedAt };
  if (isSupabaseMode()) {
    if (previousUpdatedAt !== null && previousUpdatedAt !== undefined) {
      const rows = await patchRows(
        'catalog_settings',
        `id=eq.${encodeURIComponent(rowId)}&updated_at=eq.${encodeURIComponent(previousUpdatedAt)}`,
        row
      );
      if (!rows.length) throw onConflict();
      return rows[0].updated_at;
    }
    try {
      const response = await supabaseFetch('/rest/v1/catalog_settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(row),
      });
      return (await response.json())[0].updated_at;
    } catch (e) {
      if (/23505|duplicate key/i.test(e.message)) throw onConflict();
      throw e;
    }
  }
  await writeLocalJson(localFileName, localValue ? localValue(updatedAt) : row);
  return updatedAt;
}
