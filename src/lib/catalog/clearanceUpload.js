async function parallel(items, concurrency, run) {
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) await run(items[cursor++]);
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

// Keep image requests below the proxy body limit. Number in file order, not completion order.
export async function uploadClearanceBatch(jobs, compress, upload, save, progress) {
  let done = 0;
  const failed = [], saved = [];
  for (let start = 0; start < jobs.length; start += 20) {
    const batch = jobs.slice(start, start + 20);
    const prepared = new Map();
    await parallel(batch, 3, async job => {
      if (job.image) return;
      try {
        prepared.set(job, await compress(job.file));
      } catch (error) {
        failed.push({ job, message: error.message });
      }
    });
    const groups = [];
    let bytes = 0;
    for (const job of batch) {
      const file = prepared.get(job);
      if (!file) { progress(++done); continue; }
      if (!groups.length || groups.at(-1).length >= 5 || bytes + file.size > 3500000) {
        groups.push([]);
        bytes = 0;
      }
      groups.at(-1).push(job);
      bytes += file.size;
    }
    await parallel(groups, 2, async group => {
      let results;
      try {
        results = await upload(group.map(job => prepared.get(job)));
      } catch (error) {
        results = group.map(() => ({ error: error.message }));
      }
      group.forEach((job, i) => {
        const result = results[i];
        if (result?.url) job.image = result.url;
        else failed.push({ job, message: result?.error || '图片上传未返回地址' });
        progress(++done);
      });
    });
    const ready = batch.filter(job => job.image);
    if (!ready.length) continue;
    try {
      const result = await save(ready.map(({ id, image, priceCny, stockQty, clearanceCategory }) => ({ id, image, priceCny, stockQty, clearanceCategory })));
      if (result.length !== ready.length) throw new Error('未完整返回录入结果');
      saved.push(...result);
    } catch (error) {
      failed.push(...ready.map(job => ({ job, message: error.message })));
    }
  }
  return { saved, failed };
}
