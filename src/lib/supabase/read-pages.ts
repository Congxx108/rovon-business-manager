export async function readAllPages<T>(load: (start: number, end: number) => PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
  count?: number | null;
}>): Promise<T[]> {
  const rows: T[] = [];
  const size = 250;
  while (true) {
    const result = await load(rows.length, rows.length + size - 1);
    if (result.error) throw new Error(result.error.message);
    const page = result.data ?? [];
    rows.push(...page);
    if (!page.length || (result.count == null ? page.length < size : rows.length >= result.count)) return rows;
  }
}
