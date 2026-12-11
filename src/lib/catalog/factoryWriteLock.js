// Shared across product, brand, template, taxonomy and catalog-order mutations in Local mode.
let queue = Promise.resolve();
export function factoryWriteLock(fn) { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; }
