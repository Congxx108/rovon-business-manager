'use client';

import { Badge } from '@/components/ui';
import { DEFAULT_CLEARANCE } from '@/lib/catalog/factoryTaxonomy';
import { uploadClearanceBatch } from '@/lib/catalog/clearanceUpload';
import { useMemo, useRef, useState } from 'react';
import { ImagePlus, Link2, Loader2, Package, Search, Star, Trash2, Upload } from 'lucide-react';
import { compressImageInBrowser } from '@/lib/catalog/browserImage';
import { factoryImageSrc } from '@/lib/catalog/catalogAssetUrl';
import { catalogFetch as fetch } from '@/lib/catalog/catalogSession';
import { isClearanceProduct, usd } from '@/lib/catalog/factoryCatalog';

async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || '操作失败，请重试。'), { status: response.status });
  }
  return data;
}

const prepareClearanceImage = file =>
  compressImageInBrowser(file, {
    allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
    invalidTypeMessage: '请选择 20MB 内 JPG、PNG 或 WebP 图片。',
    maxInputBytes: 20 * 1024 * 1024,
    maxWidth: 1600,
    maxHeight: 1600,
    quality: 0.88,
    maxOutputBytes: 3 * 1024 * 1024,
    maxOutputMessage: '图片压缩后仍超过 3MB，请使用较小图片。',
    fileName: 'clearance.jpg',
  });

async function uploadImages(files) {
  const form = new FormData();
  for (const file of files) form.append('batchImage', file);
  return api('/api/catalog/factory/images', { method: 'POST', body: form });
}

function ClearanceCard({ item, categories, rate, busy, onSave, onDelete, onToggleListed, onToggleBestSeller }) {
  const [clearanceCategory, setCategory] = useState(item.clearanceCategory || 'handbag');
  const [sku, setSku] = useState(item.sku || '');
  const [price, setPrice] = useState(item.variants?.[0]?.priceCny ?? '');
  const [stockQty, setStockQty] = useState(item.stockQty ?? '');
  const [title, setTitle] = useState(item.title || '');
  const [saving, setSaving] = useState(false);

  const dirty = clearanceCategory !== (item.clearanceCategory || 'handbag') ||
    sku.trim().toUpperCase() !== String(item.sku || '').toUpperCase() ||
    String(price ?? '') !== String(item.variants?.[0]?.priceCny ?? '') ||
    String(stockQty ?? '') !== String(item.stockQty ?? '') ||
    title.trim() !== String(item.title || '').trim();

  let usdPreview = '';
  const numericPrice = Number(price);
  if (Number.isFinite(numericPrice) && numericPrice > 0 && Number(rate) > 0) {
    try {
      usdPreview = `≈ USD ${usd(numericPrice, rate)}`;
    } catch {}
  }

  async function submit(event) {
    event?.preventDefault();
    if (!dirty || saving || busy) return;
    setSaving(true);
    try {
      await onSave(item, {
        clearanceCategory,
        sku: sku.trim().toUpperCase(),
        priceCny: price === '' ? null : Number(price),
        stockQty: stockQty === '' ? null : Number(stockQty),
        title: title.trim(),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-xs transition ${
        item.listed ? 'border-slate-200/90' : 'border-slate-200/70 bg-slate-50/70 opacity-85'
      }`}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-slate-100">
        {item.mainImage ? (
          <img
            src={factoryImageSrc(item.mainImage, 0, 'thumb')}
            alt={item.sku || '尾货商品'}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-slate-400">
            <Package size={28} />
          </div>
        )}
        <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
          <Badge tone={item.listed ? 'success' : 'neutral'}>{item.listed ? '已上架' : '已下架'}</Badge>
          {item.isBestSeller && <Badge tone="warning">主推</Badge>}
        </div>
        <button
          type="button"
          disabled={busy || saving}
          onClick={() => onDelete(item)}
          title="删除此尾货"
          className="absolute right-2.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-slate-600 shadow-xs transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
        >
          <Trash2 size={14} />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3">
        <div className="grid grid-cols-2 gap-2">
          {categories.length > 1 && <label className="text-xs text-slate-600">尾货品类
            <select className="block w-full rounded-lg border border-slate-200 p-2" value={clearanceCategory} onChange={e => setCategory(e.target.value)}>
              {categories.map(c => <option key={c.key} value={c.key} disabled={!c.active}>{c.zh}{!c.active && '（已停用）'}</option>)}
            </select>
          </label>}
          <label className="text-[11px] font-medium text-slate-500">
            尾货编号
            <input
              value={sku}
              onChange={e => setSku(e.target.value)}
              disabled={busy || saving}
              placeholder="ROVON-001"
              className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="text-[11px] font-medium text-slate-500">
            现货件数（选填）
            <input
              type="number"
              min="0"
              step="1"
              value={stockQty}
              onChange={e => setStockQty(e.target.value)}
              disabled={busy || saving}
              placeholder="不限"
              className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>

        <label className="text-[11px] font-medium text-slate-500">
          <span className="flex items-center justify-between">
            <span>批发价（RMB）</span>
            {usdPreview && <span className="font-mono text-[11px] text-slate-400">{usdPreview}</span>}
          </span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={price}
            onChange={e => setPrice(e.target.value)}
            disabled={busy || saving}
            placeholder="输入人民币价"
            className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold tabular-nums text-slate-950 focus:border-blue-600 focus:outline-none"
          />
        </label>

        <label className="text-[11px] font-medium text-slate-500">
          内部备注名（仅后台可见，不对外展示）
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            disabled={busy || saving}
            placeholder="例如：黑色托特尾货"
            maxLength={100}
            className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
          />
        </label>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 pt-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy || saving}
              onClick={() => onToggleListed(item)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {item.listed ? '下架' : '上架'}
            </button>
            <button
              type="button"
              disabled={busy || saving}
              onClick={() => onToggleBestSeller(item)}
              title={item.isBestSeller ? '取消主推' : '设为主推'}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition disabled:opacity-50 ${
                item.isBestSeller
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Star size={12} />
              主推
            </button>
          </div>
          {dirty && (
            <button
              type="submit"
              disabled={busy || saving}
              className="rounded-lg bg-[#0f274a] px-3 py-1 text-xs font-semibold text-white transition hover:bg-blue-900 disabled:opacity-50"
            >
              {saving ? '保存中…' : '保存'}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

export default function ClearanceCatalog({
  products,
  settings,
  busy,
  onProductsChanged,
  onOpenClearanceShare,
  onNotice,
  onError,
}) {
  const [retryJobs, setRetryJobs] = useState([]);
  const fileInputRef = useRef(null);
  const categories = settings?.registry?.clearanceCategories ?? DEFAULT_CLEARANCE;
  const [batchCategory, setBatchCategory] = useState(categories.find(c => c.active)?.key);
  const [defaultPrice, setDefaultPrice] = useState('');
  const [defaultStockQty, setDefaultStockQty] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('listed');
  const [uploadState, setUploadState] = useState({ running: false, done: 0, total: 0 });

  const clearanceProducts = useMemo(
    () => products.filter(p => isClearanceProduct(p) && !p.deletionPending),
    [products]
  );

  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return clearanceProducts.filter(p => {
      if (statusFilter === 'listed' && !p.listed) return false;
      if (statusFilter === 'unlisted' && p.listed) return false;
      if (!keyword) return true;
      return (
        String(p.sku || '').toLowerCase().includes(keyword) ||
        String(p.title || '').toLowerCase().includes(keyword)
      );
    });
  }, [clearanceProducts, search, statusFilter]);

  const listedCount = clearanceProducts.filter(p => p.listed).length;
  const pricedCount = clearanceProducts.filter(p => p.listed && Number(p.variants?.[0]?.priceCny) > 0).length;

  async function handleBatchUpload(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length || uploadState.running || busy) return;
    onError('');
    onNotice('');
    setUploadState({ running: true, done: 0, total: files.length });

    const parsedPrice = defaultPrice.trim() ? Number(defaultPrice) : null;
    const parsedStock = defaultStockQty.trim() ? Number(defaultStockQty) : null;

    if (parsedPrice !== null && (!Number.isFinite(parsedPrice) || parsedPrice <= 0)) {
      setUploadState({ running: false, done: 0, total: 0 });
      onError('默认人民币价格必须为大于 0 的数字。');
      return;
    }
    if (parsedStock !== null && (!Number.isInteger(parsedStock) || parsedStock < 0)) {
      setUploadState({ running: false, done: 0, total: 0 });
      onError('默认现货件数必须为不小于 0 的整数。');
      return;
    }

    await runUpload(files.map(file => ({ file, id: crypto.randomUUID(), clearanceCategory: batchCategory, priceCny: parsedPrice, stockQty: parsedStock })));
  }

  async function runUpload(jobs) {
    onError('');
    onNotice('');
    const progress = done => setUploadState({ running: true, done, total: jobs.length });
    progress(0);
    try {
      const { saved, failed } = await uploadClearanceBatch(jobs, prepareClearanceImage, uploadImages, clearanceBatch =>
        api('/api/catalog/factory/products', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clearanceBatch }),
        }), progress);
      onProductsChanged(saved.reverse());
      setRetryJobs(failed.map(f => f.job));
      if (failed.length) onError('已录入 ' + saved.length + ' 款，失败 ' + failed.length + ' 张。' +
        failed.slice(0, 5).map(f => f.job.file.name + '：' + f.message).join('，'));
      else onNotice('已录入 ' + saved.length + ' 款尾货，已自动分配编号。');
    } finally {
      setUploadState({ running: false, done: 0, total: 0 });
    }
  }

  async function saveCard(item, patch) {
    onError('');
    onNotice('');
    try {
      const saved = await api(`/api/catalog/factory/products/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...item,
          ...patch,
          businessLine: 'clearance',
          updatedAt: item.updatedAt,
        }),
      });
      onProductsChanged([saved]);
      onNotice(`尾货 ${patch.sku || item.sku} 已保存。`);
    } catch (err) {
      onError(err.message || '保存尾货失败。');
    }
  }

  async function toggleListed(item) {
    await saveCard(item, { listed: !item.listed });
  }

  async function toggleBestSeller(item) {
    await saveCard(item, { isBestSeller: !item.isBestSeller });
  }

  async function removeCard(item) {
    if (!window.confirm(`确认删除尾货 ${item.sku || '该款式'}？`)) return;
    onError('');
    onNotice('');
    try {
      const res = await api('/api/catalog/factory/products', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ id: item.id, updatedAt: item.updatedAt }] }),
      });
      if (res.failed?.length) {
        throw new Error(res.failed.map(f => f.message).join('；'));
      }
      onProductsChanged([], item.id);
      onNotice(`已删除尾货 ${item.sku || ''}。`);
    } catch (err) {
      onError(err.message || '删除尾货失败。');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wider text-slate-400">CLEARANCE READY STOCK</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">尾货专区</h1>
          <p className="mt-1 text-sm text-slate-500">
            极速批量传图、轻量流水编号（不占用工厂永久货号段），直接共用统一在线四语展厅、防扩散分享与订单选款。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || uploadState.running || pricedCount === 0}
            onClick={onOpenClearanceShare}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0f274a] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Link2 size={16} />
            发布 / 分享尾货画册（{pricedCount} 款有价）
          </button>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-xs">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-600">尾货品类
            <select value={batchCategory} disabled={uploadState.running} onChange={e => setBatchCategory(e.target.value)} className="mt-1 block h-10 rounded-lg border border-slate-200 px-3 text-sm">
              {categories.filter(c => c.active).map(c => <option key={c.key} value={c.key}>{c.zh}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            批量默认价（RMB，选填）
            <input
              type="number"
              min="0"
              step="0.01"
              value={defaultPrice}
              onChange={e => setDefaultPrice(e.target.value)}
              disabled={uploadState.running || busy}
              placeholder="例如 28"
              className="mt-1 block h-9 w-36 rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            默认现货件数（选填）
            <input
              type="number"
              min="0"
              step="1"
              value={defaultStockQty}
              onChange={e => setDefaultStockQty(e.target.value)}
              disabled={uploadState.running || busy}
              placeholder="留空不限"
              className="mt-1 block h-9 w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={e => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              void handleBatchUpload(files);
            }}
          />
          <button
            type="button"
            disabled={uploadState.running || busy}
            onClick={() => {
              if (!retryJobs.length || window.confirm('开始新批次后将无法重试上一批失败项，是否继续？')) fileInputRef.current?.click();
            }}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 text-sm font-semibold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50"
          >
            {uploadState.running ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
            {uploadState.running
              ? `正在批量录入 (${uploadState.done}/${uploadState.total})…`
              : '批量选图快速入库'}
          </button>
          {retryJobs.length > 0 && <button type="button" disabled={busy || uploadState.running}
            className="text-sm font-medium text-blue-700" onClick={() => runUpload(retryJobs)}>
            重试失败的 {retryJobs.length} 张
          </button>}
          <span className="text-xs text-slate-500">
            <Upload size={13} className="mr-1 inline-block align-text-bottom" />
            支持一次多选图片，自动压缩并生成展厅高清/缩略图，默认不混入常规工厂画册与结构统计。
          </span>
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex items-center">
            <Search size={15} className="pointer-events-none absolute left-2.5 text-slate-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="搜索尾货编号 / 备注名"
              className="h-9 w-56 rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="listed">已上架 ({listedCount})</option>
            <option value="unlisted">已下架 ({clearanceProducts.length - listedCount})</option>
            <option value="all">全部 ({clearanceProducts.length})</option>
          </select>
        </div>
        <div className="text-xs text-slate-500">
          尾货总数 <strong className="text-slate-900">{clearanceProducts.length}</strong> 款 · 已上架{' '}
          <strong className="text-emerald-700">{listedCount}</strong> 款 · 当前显示{' '}
          <strong className="text-slate-900">{visible.length}</strong> 款
        </div>
      </section>

      {visible.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map(item => (
            <ClearanceCard
              key={`${item.id}:${item.updatedAt}`}
              categories={categories}
              item={item}
              rate={settings?.exchangeRate}
              busy={busy || uploadState.running}
              onSave={saveCard}
              onDelete={removeCard}
              onToggleListed={toggleListed}
              onToggleBestSeller={toggleBestSeller}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/80 py-14 text-center">
          <Package size={32} className="text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-800">暂无尾货现货</h3>
          <p className="mt-1 text-sm text-slate-500">
            点击上方「批量选图快速入库」即可极速建档并生成手机端尾货在线画册。
          </p>
        </div>
      )}
    </div>
  );
}
