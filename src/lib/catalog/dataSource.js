export function getDataSource() {
  const source = process.env.CATALOG_DATA_SOURCE;
  return source === 'unified' || source === 'supabase' ? source : 'local';
}

export function isSupabaseMode() {
  return getDataSource() !== 'local';
}

export function catalogEnabled() {
  return isSupabaseMode() || (
    process.env.CATALOG_DATA_SOURCE === 'local' &&
    Boolean(process.env.CATALOG_LOCAL_ROOT) &&
    !process.env.VERCEL
  );
}

export function catalogLocalRoot() {
  const root = process.env.CATALOG_LOCAL_ROOT;
  if (!root) throw new Error('本地产品手册需要设置 CATALOG_LOCAL_ROOT。');
  return root;
}
