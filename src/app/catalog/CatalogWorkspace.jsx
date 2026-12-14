'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { Plus, Search, Pencil, Download, Eye, X, Package, Loader2, Trash2, Link2 } from 'lucide-react';
import { useCatalogNavigation } from '@/components/catalog-navigation';
import { CLEARANCE_CATEGORY, FACTORY_GENDERS, factoryGender, isClearanceProduct, isFactoryProduct, MAX_FACTORY_COLORS, emptyProduct, filterFactoryProducts, sortFactoryProductsForCatalog, minimumPrice, catalogPlanForItems, catalogIssuesForItems, catalogIssues, usd, defaultFactoryFilters, normalizeFactoryFilters, factoryFiltersForCategory, selectCatalogProducts, catalogTargets, factoryFilterSummary } from '@/lib/catalog/factoryCatalog';
import { hasContents } from '@/lib/catalog/factoryAppearance';
import AppearanceEditor from './AppearanceEditor';
import { taxonomyOf, reconcileFactoryFilters } from '@/lib/catalog/factoryTaxonomy';
import { factoryOrderCode, factoryProductLabel, factorySkuReserved, factoryVariantLabel, requestedFactoryVariant } from '@/lib/catalog/factorySku';
import { normalizeAppearance } from '@/lib/catalog/factoryAppearance';
import { catalogFetch as fetch, logoutCatalogSession, SESSION_RESTORED, setCatalogWorkspaceUser } from '@/lib/catalog/catalogSession';
import { MAX_INLINE_TEMPLATE_BYTES, validateFactoryTemplateImage } from '@/lib/catalog/factoryTemplateImage';
const FactoryTaxonomy = dynamic(() => import('./FactoryTaxonomy'), { loading: () => <p>加载分类配置…</p> });
import FactoryFilters from './FactoryFilters';
import FactoryProductEditor from './FactoryProductEditor';
import FactoryDeleteDialog from './FactoryDeleteDialog';
import FactorySelectionDialog from './FactorySelectionDialog';
import { inspectFactorySelection, selectionProblem, restoreFactorySelection, persistFactorySelection, clearFactorySelection, resolveFactoryExportScope } from '@/lib/catalog/factorySelection';
import ProductImage, { ProductImagePreviewProvider } from './ProductImage';
import FactoryCurrenciesEditor, { FactoryCurrencySelection, CurrencyPlanSummary } from './FactoryCurrencies';
import { DEFAULT_CURRENCY_SELECTION, resolveCurrencyPlan, formatCurrencyPrice } from '@/lib/catalog/factoryCurrencies';
import { CatalogPresetsBar, CatalogShareModal, CatalogSharesPanel } from './CatalogPresetsShares';
import { WhatsAppChannelsEditor } from './WhatsAppChannelsEditor';
import { normalizeWhatsAppChannels } from '@/lib/catalog/whatsappChannels';
import { factoryImageSrc as imageSrc } from '@/lib/catalog/catalogAssetUrl';
import { compressImageInBrowser } from '@/lib/catalog/browserImage';
const ClearanceCatalog = dynamic(() => import('./ClearanceCatalog'), { loading: () => <p>加载尾货专区…</p> });
const FactoryAnalytics = dynamic(() => import('./FactoryAnalytics'), { loading: () => <p>加载产品结构统计…</p> });
const FactoryOrderEditor = dynamic(() => import('./FactoryOrderEditor'), { loading: () => <div className="f-overlay"><p className="f-panel f-section">正在打开出册顺序…</p></div> });
async function api(url, options) { const r = await fetch(url, options); const data = await r.json(); if (!r.ok) throw Object.assign(new Error(data.error || '操作失败，请重试。'), { status: r.status }); return data; }
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const COPY_WA_STORAGE_KEY = 'rovon_catalog_copy_wa_code';
const COPY_WA_EVENT = 'rovon-catalog-copy-wa-change';
const subscribeCopyWa = onStoreChange => {
  if (typeof window === 'undefined') return () => {};
  const onStorage = e => { if (!e.key || e.key === COPY_WA_STORAGE_KEY) onStoreChange(); };
  window.addEventListener('storage', onStorage);
  window.addEventListener(COPY_WA_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(COPY_WA_EVENT, onStoreChange);
  };
};
const readCopyWaSnapshot = () => {
  if (typeof window === 'undefined') return '';
  try { return window.localStorage.getItem(COPY_WA_STORAGE_KEY) || ''; } catch { return ''; }
};
const label = (list, key) => list.find(x => x.key === key)?.zh || key;

const prepareImage = file => compressImageInBrowser(file, { allowedTypes: ['image/jpeg', 'image/png', 'image/webp'], invalidTypeMessage: '请选择 20MB 内 JPG、PNG 或 WebP 原图。', maxInputBytes: 20 * 1024 * 1024, maxWidth: 1600, maxHeight: 1600, quality: 0.9, maxOutputBytes: 3 * 1024 * 1024, maxOutputMessage: '图片压缩后仍超过 3MB，请使用较小图片。', fileName: 'product.jpg' });

async function uploadCompressedImage(file) {
  const form = new FormData();
  form.set('image', await prepareImage(file));
  return api('/api/catalog/factory/images', { method: 'POST', body: form });
}

/** @param {{ userId: string, directTemplateUpload?: boolean, shareCustomer?: any, publicOrigin?: string, initialData?: any }} props */
export default function CatalogWorkspace({ userId, directTemplateUpload, shareCustomer, publicOrigin, initialData = null }) {
  const initialSettings = useMemo(() => (
    initialData ? normalizeAppearance({ ...initialData.rawSettings, registry: initialData.taxonomy.registry }) : null
  ), []);
  const initialCategories = initialData?.taxonomy?.registry?.categories || [];
  const defaultCategoryKey = initialCategories.some(c => c.key === 'travel') ? 'travel' : (initialCategories[0]?.key || 'travel');
  const { module: tab, activateModule, bind } = useCatalogNavigation();
  const [products, setProducts] = useState(() => initialData?.products || []), [settings, setSettings] = useState(() => initialSettings);
  const [loading, setLoading] = useState(() => !initialData), [busy, setBusy] = useState(false);
  const [analyticsConfig, setAnalyticsConfig] = useState(() => initialData?.analytics || null), [analyticsDirty, setAnalyticsDirty] = useState(false);
  const [taxonomyConfig, setTaxonomyConfig] = useState(() => initialData?.taxonomy || null), [taxonomyDirty, setTaxonomyDirty] = useState(false);
  const [orderConfig, setOrderConfig] = useState(() => initialData?.order || null), [orderOpen, setOrderOpen] = useState(false), [orderDirty, setOrderDirty] = useState(false);
  const reportOrderDirty = useCallback(value => setOrderDirty(value), []);
  const reportTaxonomyDirty = useCallback(value => setTaxonomyDirty(value), []);
  const registry = useMemo(() => taxonomyOf(settings), [settings?.registry]);
  const catalogSource = useMemo(() => ({ ...registry, catalogOrder: orderConfig }), [registry, orderConfig]);
  const { categories: FACTORY_CATEGORIES, materials: MATERIALS } = registry;
  const catalogLabel = key => key === 'combined' ? '多品类合并手册' : label(FACTORY_CATEGORIES, key);
  const reportAnalyticsDirty = useCallback(value => setAnalyticsDirty(value), []);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [filters, setFilters] = useState(() => ({ ...defaultFactoryFilters(initialSettings || undefined), search: '', status: 'listed' }));
  const [draft, setDraft] = useState(null), [baseline, setBaseline] = useState('');
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]), [deleteTargets, setDeleteTargets] = useState(null);
  const [exportIds, setExportIds] = useState([]), [selectionOwner, setSelectionOwner] = useState('');
  const selectionOwnerRef = useRef('');
  const [libraryPicking, setLibraryPicking] = useState(false), [selectionOpen, setSelectionOpen] = useState(false);
  const [exportSource, setExportSource] = useState('filters');
  const customSelection = exportSource === 'selected';
  const exportSet = useMemo(() => new Set(exportIds), [exportIds]);
  const [selectionStorageError, setSelectionStorageError] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState('');
  const [savedSettings, setSavedSettings] = useState(() => (initialSettings ? JSON.stringify(initialSettings) : ''));
  const [settingsConflict, setSettingsConflict] = useState(false);
  const [omissions, setOmissions] = useState(false);
  const [exportMode, setExportMode] = useState('separate');
  const [exportCurrencies, setExportCurrencies] = useState(DEFAULT_CURRENCY_SELECTION);
  const [combinedTemplateCategory, setCombinedTemplateCategory] = useState(defaultCategoryKey);
  const [pdfWatermark, setPdfWatermark] = useState('');
  const [presets, setPresets] = useState(() => initialData?.presets || []), [activePresetId, setActivePresetId] = useState('');
  const [shares, setShares] = useState(() => initialData?.shares || []), [shareModalOpen, setShareModalOpen] = useState(false);
  const copyWaCode = useSyncExternalStore(subscribeCopyWa, readCopyWaSnapshot, () => '');
  const changeCopyWaCode = useCallback(code => {
    try {
      if (code) window.localStorage.setItem(COPY_WA_STORAGE_KEY, code);
      else window.localStorage.removeItem(COPY_WA_STORAGE_KEY);
      window.dispatchEvent(new Event(COPY_WA_EVENT));
    } catch {}
  }, []);
  const savedWhatsAppChannels = useMemo(() => {
    if (!savedSettings) return normalizeWhatsAppChannels(settings || {});
    try { return normalizeWhatsAppChannels(JSON.parse(savedSettings)); } catch { return normalizeWhatsAppChannels(settings || {}); }
  }, [savedSettings, settings]);
  const savedWhatsAppCodes = useMemo(() => new Set(savedWhatsAppChannels.map(c => c.code)), [savedWhatsAppChannels]);
  const activeCopyWaCode = useMemo(
    () => (savedWhatsAppChannels.some(c => c.code === copyWaCode) ? copyWaCode : ''),
    [savedWhatsAppChannels, copyWaCode]
  );
  const combining = (customSelection || !filters.category) && exportMode === 'combined';
  const perCategoryPrices = !customSelection && !filters.category && filters.priceMode === 'perCategory';
  const [templateCategory, setTemplateCategory] = useState(defaultCategoryKey), [fontStatus, setFontStatus] = useState(() => initialData?.fonts || []);
  const [preview, setPreview] = useState(null), [progress, setProgress] = useState('');

  const previewRef = useRef(null), editorRef = useRef(null), busyRef = useRef(false);
  const editorReturnRef = useRef(null);
  const issueRequestRef = useRef(null);
  const issueReceiptRef = useRef(null);
  busyRef.current = busy;
  const dirty = !!draft && JSON.stringify(draft) !== baseline;
  const settingsDirty = !!settings && JSON.stringify(settings) !== savedSettings;
  const factoryProducts = useMemo(() => products.filter(isFactoryProduct), [products]);
  const clearanceMode = !customSelection && filters.businessLine === 'clearance';
  const filteredCatalogSelection = useMemo(() => {
    try {
      const normalized = normalizeFactoryFilters(filters, registry), candidates = selectCatalogProducts(products, normalized, registry);
      const groups = normalized.businessLine === 'clearance'
        ? (candidates.length ? [{ category: CLEARANCE_CATEGORY, items: candidates }] : [])
        : FACTORY_CATEGORIES.map(category => ({ category, items: candidates.filter(p => p.category === category.key) })).filter(group => group.items.length);
      return { normalized, candidates, groups, categoryCounts: Object.fromEntries(groups.map(group => [group.category.key, group.items.length])), targets: groups.map(group => group.category), summary: factoryFilterSummary(normalized, registry), error: '' };
    } catch (e) { return { candidates: [], groups: [], targets: [], summary: '', error: e.message }; }
  }, [products, registry, filters.businessLine, filters.category, filters.priceMode, filters.priceMin, filters.priceMax, filters.categoryPrices, filters.materials, filters.genders]);
  const orderedProducts = useMemo(() => sortFactoryProductsForCatalog(factoryProducts, catalogSource), [factoryProducts, catalogSource]);
  const manualSelection = useMemo(() => inspectFactorySelection(products, exportIds, registry), [products, exportIds, registry]);
  const selectionEntries = useMemo(() => {
    const ranks = new Map(sortFactoryProductsForCatalog(products, catalogSource).map((p, i) => [p.id, i]));
    return [...manualSelection.entries].sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity));
  }, [manualSelection, products, catalogSource]);
  const catalogSelection = useMemo(() => {
    if (!customSelection) return filteredCatalogSelection;
    const candidates = manualSelection.items;
    const groups = FACTORY_CATEGORIES.map(category => ({ category, items: candidates.filter(p => p.category === category.key) })).filter(g => g.items.length);
    const clearanceItems = candidates.filter(isClearanceProduct);
    if (clearanceItems.length) groups.push({ category: CLEARANCE_CATEGORY, items: clearanceItems });
    return { normalized: normalizeFactoryFilters({}, registry), candidates, groups, targets: groups.map(g => g.category), summary: `自选 ${exportIds.length} 款`, error: manualSelection.invalid.length ? `自选清单中有 ${manualSelection.invalid.length} 款失效产品，请查看已选清单并处理。` : '' };
  }, [customSelection, filteredCatalogSelection, manualSelection, registry, exportIds.length, FACTORY_CATEGORIES]);
  const visible = useMemo(() => filteredCatalogSelection.error ? [] : filterFactoryProducts(orderedProducts, { ...filteredCatalogSelection.normalized, businessLine: 'factory', search: filters.search, status: filters.status }, registry), [orderedProducts, registry, filteredCatalogSelection, filters.search, filters.status]);
  const pickableVisible = useMemo(() => visible.filter(p => !selectionProblem(p, registry)), [visible, registry]);
  const allVisiblePicked = pickableVisible.length > 0 && pickableVisible.every(p => exportSet.has(p.id));
  const selectedSet = new Set(selectedIds);
  const selectedProducts = visible.filter(p => selectedSet.has(p.id));
  const allVisibleSelected = visible.length > 0 && selectedProducts.length === visible.length;
  useEffect(() => { setSelectedIds([]); }, [filters.category, filters.priceMode, filters.priceMin, filters.priceMax, filters.categoryPrices, filters.materials, filters.genders, filters.search, filters.status]);
  const contentsPattern = FACTORY_CATEGORIES.map(c => hasContents(settings || {}, c.key) ? '1' : '0').join('');
  const plans = useMemo(() => catalogSelection.groups.map(({ category, items }) => ({ category, chapters: catalogPlanForItems(items, contentsPattern[FACTORY_CATEGORIES.findIndex(c => c.key === category.key)] === '1' ? 4 : 3, catalogSource) })), [catalogSelection, contentsPattern, catalogSource]);
  const currencySelection = useMemo(() => {
    if (!settings) return { plan: null, error: '' };
    try { return { plan: resolveCurrencyPlan(settings, exportCurrencies, catalogSelection.candidates), error: '' }; }
    catch (e) { return { plan: null, error: e.message }; }
  }, [settings, exportCurrencies, catalogSelection.candidates]);
  const colors = settings?.colors;
  const issues = useMemo(() => {
    const result = { errors: [], warnings: [] };
    if (colors) for (const { category, items } of catalogSelection.groups) {
      const check = catalogIssuesForItems(items, settings, exportCurrencies);
      for (const key of ['errors', 'warnings']) result[key].push(...check[key].map(x => ({ ...x, message: `${category.zh}：${x.message}` })));
    }
    return result;
  }, [catalogSelection, settings, colors, exportCurrencies]);
  const selection = catalogSelection, { candidates } = catalogSelection;
  const hydratedRef = useRef(Boolean(initialData));
  useEffect(() => {
    setCatalogWorkspaceUser(userId);
    if (hydratedRef.current) {
      hydratedRef.current = false;
      if (selectionOwnerRef.current !== userId) {
        let restored = [];
        try { restored = restoreFactorySelection(window.sessionStorage, userId); } catch { setSelectionStorageError(true); }
        setExportIds(restored); selectionOwnerRef.current = userId; setSelectionOwner(userId);
      }
    } else {
      load();
    }
    return () => { for (const url of previewRef.current || []) URL.revokeObjectURL(url); };
  }, [userId]);
  useEffect(() => {
    if (!selectionOwner) return;
    try { setSelectionStorageError(!persistFactorySelection(window.sessionStorage, selectionOwner, exportIds)); }
    catch { setSelectionStorageError(true); }
  }, [exportIds, selectionOwner]);
  useEffect(() => {
    const restored = async () => {
      setError('');
      try { const identity = await api('/api/catalog/session'); if (!settings || identity.user.id !== selectionOwnerRef.current) await load(); }
      catch (e) { setError(e.message); }
    };
    window.addEventListener(SESSION_RESTORED, restored); return () => window.removeEventListener(SESSION_RESTORED, restored);
  }, [!!settings]);
  const leavingRef = useRef(false);
  useEffect(() => {
    const handler = e => { if (!leavingRef.current && (dirty || settingsDirty || analyticsDirty || taxonomyDirty || orderDirty || busy)) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', handler); return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, settingsDirty, analyticsDirty, taxonomyDirty, orderDirty, busy]);
  useLayoutEffect(() => {
    const returnTo = editorReturnRef.current;
    if (!draft) {
      if (returnTo) {
        // The edited row may move or disappear. Restore coordinates, not its position.
        if (returnTo.focus?.isConnected) returnTo.focus.focus({ preventScroll: true });
        window.scrollTo({ left: returnTo.x, top: returnTo.y, behavior: 'instant' });
        editorReturnRef.current = null;
      }
      return;
    }
    const previousOverflow = document.body.style.overflow;
    const previousAnchor = document.documentElement.style.overflowAnchor;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflowAnchor = 'none';
    editorRef.current?.querySelector('input[type="text"]')?.focus({ preventScroll: true });
    if (returnTo) window.scrollTo({ left: returnTo.x, top: returnTo.y, behavior: 'instant' });
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflowAnchor = previousAnchor;
    };
  }, [!!draft]);
  useLayoutEffect(() => {
    if (!draft?.numbered || issueReceiptRef.current !== draft.id) return;
    issueReceiptRef.current = null;
    const editor = editorRef.current;
    const body = editor?.querySelector('.f-editor-body');
    const sku = editor?.querySelector('[data-editor-sku]');
    if (!body || !sku) return;
    body.scrollTo({ top: 0, behavior: 'instant' });
    const bounds = sku.parentElement.getBoundingClientRect();
    const viewport = body.getBoundingClientRect();
    if (bounds.bottom > viewport.bottom || bounds.top < viewport.top) {
      const top = Math.max(0, body.scrollTop + bounds.top - viewport.top - 16);
      body.scrollTo({ top, behavior: 'instant' });
    }
    sku.focus({ preventScroll: true });
  }, [draft?.id, draft?.numbered, draft?.sku]);
  useEffect(() => {
    if (!draft) return;
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); closeEditor(); }
      if (e.key === 'Tab') {
        const nodes = Array.from(editorRef.current?.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)') || []);
        if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes.at(-1)?.focus(); }
        if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0]?.focus(); }
      }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [!!draft]);
  const dirtyRef = useRef(false); dirtyRef.current = dirty;
  function clearPdf() { for (const url of previewRef.current || []) URL.revokeObjectURL(url); previewRef.current = null; setPreview(null); }
  function changeFilters(next) { if (busyRef.current) return; setFilters(next); if (!customSelection) { if (next.category) setExportMode('separate'); clearPdf(); setOmissions(false); } setNotice(''); setError(''); }
  function changeExportSource(next) {
    if (busyRef.current) return;
    setExportSource(next); setExportMode(next === 'selected' ? 'combined' : 'separate');
    clearPdf(); setOmissions(false); setNotice(''); setError('');
  }
  function updateExportIds(ids, add = false) {
    if (busyRef.current) return;
    const removing = new Set(ids);
    setExportIds(previous => add ? [...new Set([...previous, ...ids])] : previous.filter(id => !removing.has(id)));
    clearPdf(); setOmissions(false); setNotice(''); setError('');
  }
  function clearExportIds() { updateExportIds(exportIds); }
  function startPicking() { setLibraryPicking(true); setSelectedIds([]); changeExportSource('selected'); }
  function showCatalog(source) { setSelectionOpen(false); changeTab('catalog', true); if (source !== exportSource) changeExportSource(source); }
  function continuePicking() { setSelectionOpen(false); setLibraryPicking(true); changeTab('library', true); if (!customSelection) changeExportSource('selected'); }
  async function refreshSelection() {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    try { setProducts(await api('/api/catalog/factory/products')); clearPdf(); setOmissions(false); setNotice('已刷新产品状态，请核对自选清单。'); }
    catch (e) { setError(e.message); } finally { busyRef.current = false; setBusy(false); }
  }
  function changeExportCurrencies(next) { if (busyRef.current) return; setExportCurrencies(next); clearPdf(); setNotice(''); setError(''); }
  function changeExportMode(next) { if (busyRef.current) return; setExportMode(next); if (next === 'combined') setCombinedTemplateCategory(selection.targets[0]?.key || 'travel'); clearPdf(); setNotice(''); setError(''); }
  function changeCombinedTemplate(next) { if (busyRef.current) return; setCombinedTemplateCategory(next); clearPdf(); setNotice(''); setError(''); }
  async function load() {
    setLoading(true); setError('');
    try {
      const [p, rawSettings, fonts, analytics, taxonomy, order, identity, presetData, shareData] = await Promise.all([
        api('/api/catalog/factory/products'),
        api('/api/catalog/factory/settings'),
        api('/api/catalog/factory/fonts'),
        api('/api/catalog/factory/analytics-settings'),
        api('/api/catalog/factory/taxonomy'),
        api('/api/catalog/factory/catalog-order'),
        api('/api/catalog/session'),
        api('/api/catalog/factory/presets').catch(() => ({ presets: [] })),
        api('/api/catalog/factory/shares').catch(() => ({ shares: [] })),
      ]);
      const s = normalizeAppearance({ ...rawSettings, registry: taxonomy.registry });
      const owner = identity.user.id;
      if (selectionOwnerRef.current !== owner) {
        let restored = [];
        try { restored = restoreFactorySelection(window.sessionStorage, owner); } catch { setSelectionStorageError(true); }
        setExportIds(restored); setSelectionOpen(false); setLibraryPicking(false); setExportSource('filters');
        selectionOwnerRef.current = owner; setSelectionOwner(owner);
      }
      setProducts(p); setSettings(s); setSavedSettings(JSON.stringify(s)); setFontStatus(fonts); setAnalyticsConfig(analytics); setTaxonomyConfig(taxonomy); setOrderConfig(order); setPresets(presetData.presets || []); setShares(shareData.shares || []); setFilters(f => reconcileFactoryFilters(f, registry, taxonomy.registry)); if (!taxonomy.registry.categories.some(c => c.key === templateCategory)) setTemplateCategory(taxonomy.registry.categories[0].key); if (!taxonomy.registry.categories.some(c => c.key === combinedTemplateCategory)) setCombinedTemplateCategory(taxonomy.registry.categories[0].key); clearPdf(); setOmissions(false);
    }
    catch (e) { setError(e.message); } finally { setLoading(false); }
  }
  function openEditor(p) {
    const value = structuredClone(p || emptyProduct(FACTORY_CATEGORIES.find(c => c.active).key, MATERIALS.find(m => m.active).key));
    issueRequestRef.current = null;
    editorReturnRef.current = { x: window.scrollX, y: window.scrollY, focus: document.activeElement };
    setCreatingProduct(!p);
    setDraft(value); setBaseline(JSON.stringify(value)); setError('');
  }
  function closeEditor() { if (busyRef.current) return; if (dirtyRef.current && !window.confirm('有未保存修改，确认放弃这些修改？')) return; setDraft(null); }
  function changeTab(next, fromSelection = false) {
    if (next === tab || draft || deleteTargets || orderOpen || (selectionOpen && !fromSelection) || busyRef.current) return;
    if (legacyActivityRef.current.dirty && !window.confirm('尾货女包有未保存的产品、设置或排序，离开会放弃这些修改。确认离开？')) return;
    if (settingsDirty && !window.confirm('品牌设置尚未保存，确认放弃修改？')) return;
    if (taxonomyDirty && !window.confirm('品类与材质有未保存修改，确认放弃修改？')) return;
    if (analyticsDirty && !window.confirm('品类价格段尚未保存，确认放弃修改？')) return;
    if (settingsDirty) setSettings(JSON.parse(savedSettings));
    if (next === 'catalog' && preview?.some(pdf => pdf.source !== exportSource)) clearPdf();
    activateModule(next); setError(''); setNotice('');
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }
  function change(field, value) { setDraft(d => ({ ...d, [field]: value })); }
  function variant(index, field, value) { setDraft(d => ({ ...d, variants: d.variants.map((v, i) => i === index ? { ...v, [field]: value } : v) })); }
  async function copyOrderCode(code) {
    try { await navigator.clipboard.writeText(code); setNotice(`已复制下单货号 ${code}。`); }
    catch { setError(`无法访问剪贴板，请复制下单货号 ${code}。`); }
  }
  async function uploadProductImages(files) {
    if (busyRef.current || !files.length) return;
    if (draft.images.length + files.length > 8) {
      setError(`每款最多 8 张图，本次还可添加 ${8 - draft.images.length} 张。`);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    const uploaded = [];
    const failed = [];
    try {
      for (const file of files) {
        try {
          const { url } = await uploadCompressedImage(file);
          uploaded.push(url);
        } catch (error) {
          failed.push(`${file.name}（${error.message}）`);
        }
      }
      if (uploaded.length) {
        setDraft(current => ({ ...current, images: [...current.images, ...uploaded], mainImage: current.mainImage || uploaded[0] }));
      }
      if (failed.length) setError(`上传失败，可单独重试：${failed.join('、')}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function uploadTemplate(file, slot) {
    if (!file) return;
    if (settingsDirty) { setError('请先保存或放弃品牌设置修改，再上传模板。'); return; }
    setBusy(true); setError('');
    try {
      const prepared = file;
      const endpoint = '/api/catalog/factory/images';
      const template = { slot, category: templateCategory, updatedAt: settings?.updatedAt };
      validateFactoryTemplateImage(prepared);
      let data;
      if (directTemplateUpload && prepared.size > MAX_INLINE_TEMPLATE_BYTES) {
        const { uploadId, url } = await api(endpoint, json('POST', {
          action: 'prepare-template', ...template, size: prepared.size, type: prepared.type,
        }));
        const uploaded = await window.fetch(url, {
          method: 'PUT', body: prepared, credentials: 'omit', redirect: 'error',
          headers: { 'Content-Type': prepared.type, 'x-upsert': 'false' },
        });
        if (!uploaded.ok) throw new Error('模板上传到存储失败，请重试。');
        data = await api(endpoint, json('POST', { action: 'save-template', ...template, uploadId }));
      } else {
        const form = new FormData(); form.append('image', prepared);
        form.append('slot', slot);
        form.append('category', templateCategory);
        form.append('updatedAt', JSON.stringify(settings.updatedAt));
        data = await api(endpoint, { method: 'POST', body: form });
      }
      setSettings(data); setSavedSettings(JSON.stringify(data)); clearPdf(); setNotice('品类模板已保存；导出完整适配图片，不裁切。');
    } catch (e) { if (e.status === 409) { setSettingsConflict(true); window.scrollTo({ top: 0 }); } setError(e.message); } finally { setBusy(false); }
  }
  async function save(mode) {
    if (busyRef.current) return;
    setBusy(true); setError('');
    try {
      const value = { ...draft, listed: mode === 'list' ? true : draft.listed, issueSku: mode === 'issue' };
      if (value.issueSku && !draft.id) {
        issueRequestRef.current ??= crypto.randomUUID();
        value.issueRequestId = issueRequestRef.current;
      }
      const p = await api(draft.id ? `/api/catalog/factory/products/${draft.id}` : '/api/catalog/factory/products', json(draft.id ? 'PATCH' : 'POST', value));
      setProducts(items => items.some(x => x.id === p.id) ? items.map(x => x.id === p.id ? p : x) : [p, ...items]); clearPdf(); setOmissions(false);
      const result = mode === 'issue' ? (factorySkuReserved(p) ? ' 已预留货号' : ' 已发放正式货号') : ' 已保存';
      setNotice(`${factoryProductLabel(p, registry)}${result}${p.listed ? '，目录已上架' : '，目录未上架'}。`);
      if (mode === 'next') {
        const category = FACTORY_CATEGORIES.some(c => c.key === p.category && c.active) ? p.category : FACTORY_CATEGORIES.find(c => c.active).key;
        const material = MATERIALS.some(m => m.key === p.material && m.active) ? p.material : MATERIALS.find(m => m.active).key;
        const next = { ...emptyProduct(category, material, p.listed), gender: p.gender };
        issueRequestRef.current = null;
        setCreatingProduct(true);
        setDraft(next); setBaseline(JSON.stringify(next));
      }
      else if (mode === 'keep' || mode === 'issue') {
        const next = mode === 'issue' ? { ...p, listed: value.listed } : p;
        if (mode === 'issue') issueReceiptRef.current = p.id;
        setDraft(next); setBaseline(JSON.stringify(next));
      }
      else setDraft(null);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function toggle(p) {
    setBusy(true); setError('');
    try { const updated = await api(`/api/catalog/factory/products/${p.id}`, json('PATCH', { action: 'status', listed: !p.listed, updatedAt: p.updatedAt })); setProducts(items => items.map(x => x.id === p.id ? updated : x)); clearPdf(); setOmissions(false); setNotice(`${p.sku || p.title || '未完成款式'} 已${updated.listed ? '上架' : '下架'}，资料仍保留。`); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function toggleBestSeller(p) {
    setBusy(true); setError('');
    try { const updated = await api(`/api/catalog/factory/products/${p.id}`, json('PATCH', { action: 'bestseller', isBestSeller: !p.isBestSeller, updatedAt: p.updatedAt })); setProducts(items => items.map(x => x.id === p.id ? updated : x)); setNotice(`${factoryProductLabel(p, registry) || p.title || '该款式'} 已${updated.isBestSeller ? '设为 Best Seller' : '取消 Best Seller'}。`); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function askDelete(items) {
    if (busyRef.current || !items.length) return;
    setError(''); setNotice(''); setDeleteTargets(items.map(p => ({ ...p }))); setDeleteProgress('');
  }
  async function confirmDelete() {
    if (busyRef.current || !deleteTargets?.length) return;
    busyRef.current = true; setBusy(true); setError(''); setNotice(''); clearPdf(); setOmissions(false);
    const deleted = [], failed = [];
    try {
      // Small sequential requests keep large selections within serverless limits.
      // The user confirms the entire selection once; completed chunks are removed
      // immediately even if a later request fails or the connection is interrupted.
      for (let i = 0; i < deleteTargets.length; i += 5) {
        setDeleteProgress(`正在处理 ${i + 1}–${Math.min(i + 5, deleteTargets.length)} / ${deleteTargets.length} 款…`);
        const result = await api('/api/catalog/factory/products', json('DELETE', { items: deleteTargets.slice(i, i + 5).map(p => ({ id: p.id, updatedAt: p.updatedAt })) }));
        deleted.push(...result.deleted); failed.push(...result.failed);
        const done = new Set(result.deleted);
        setProducts(items => items.filter(p => !done.has(p.id)));
      }
    } catch (e) { setError(`请求中断：${e.message} 请刷新列表核对，仍保留的款式可重试删除。`); }
    finally {
      try { setProducts(await api('/api/catalog/factory/products')); }
      catch { setError(previous => `${previous ? previous + ' ' : ''}列表刷新失败，请刷新页面核对删除结果。`); }
      setSelectedIds(failed.map(p => p.id)); setDeleteTargets(null);
      setNotice(`已永久删除 ${deleted.length} 款${failed.length ? `；${failed.length} 款未完成，可选中重试` : ''}。`);
      if (failed.length) setError(previous => `${previous ? previous + ' ' : ''}${failed.map(p => `${factoryProductLabel(p, registry)}：${p.message}`).join('；')}`);
      busyRef.current = false; setBusy(false);
    }
  }
  async function saveSettings() {
    setBusy(true); setError('');
    try { const s = await api('/api/catalog/factory/settings', json('PUT', settings)); setSettings(s); setSavedSettings(JSON.stringify(s)); setSettingsConflict(false); clearPdf(); setNotice('外观与报价设置已保存，后续预览和导出使用新配置。'); return s; }
    catch (e) { if (e.status === 409) { setSettingsConflict(true); window.scrollTo({ top: 0 }); } setError(e.message); } finally { setBusy(false); }
  }
  async function reloadSettings() {
    if (settingsDirty && !window.confirm('当前未保存的品牌设置修改会被放弃，确认载入最新设置？')) return;
    setBusy(true);
    try { const s = await api('/api/catalog/factory/settings'); setSettings(s); setSavedSettings(JSON.stringify(s)); setSettingsConflict(false); setError(''); clearPdf(); setNotice('已载入最新设置，请重新修改需要调整的内容。'); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function resetTemplate(slot) {
    if (settingsDirty) { setError('请先保存或放弃品牌设置修改，再清除模板。'); return; }
    setBusy(true); setError('');
    try { const s = await api('/api/catalog/factory/images', json('DELETE', { category: templateCategory, slot, updatedAt: settings.updatedAt })); setSettings(s); setSavedSettings(JSON.stringify(s)); clearPdf(); setNotice('已清除关联；对应整页将为空白，原图片仍保留。'); }
    catch (e) { if (e.status === 409) { setSettingsConflict(true); window.scrollTo({ top: 0 }); } setError(e.message); } finally { setBusy(false); }
  }
  function download(pdf) { const a = document.createElement('a'); a.href = pdf.url; a.download = pdf.fileName; a.click(); }
  async function refreshPresets(nextActiveId) {
    const data = await api('/api/catalog/factory/presets');
    setPresets(data.presets || []);
    if (nextActiveId !== undefined) setActivePresetId(nextActiveId);
  }
  async function uploadShowroomPhoto(slot, file) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const { url } = await uploadCompressedImage(file);
      setSetting('showroomPhotos', { ...settings.showroomPhotos, [slot]: url });
      setNotice('照片已上传，保存设置后会显示在客户画册。');
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function refreshShares() {
    const data = await api('/api/catalog/factory/shares');
    setShares(data.shares || []);
  }
  function applyPreset(preset) {
    if (busyRef.current) return;
    setActivePresetId(preset.id);
    if (preset.source === 'selected') {
      setExportSource('selected');
      setExportIds(Array.isArray(preset.productIds) ? preset.productIds : []);
    } else {
      setExportSource('filters');
      setFilters(prev => ({
        ...normalizeFactoryFilters(preset.filters || {}, registry),
        search: prev.search,
        status: prev.status,
      }));
    }
    if (preset.currencies?.primary && preset.currencies?.secondary) {
      setExportCurrencies({ primary: preset.currencies.primary, secondary: preset.currencies.secondary });
    }
    setExportMode(preset.exportMode === 'combined' ? 'combined' : 'separate');
    if (preset.templateCategory && FACTORY_CATEGORIES.some(c => c.key === preset.templateCategory)) {
      setCombinedTemplateCategory(preset.templateCategory);
    }
    clearPdf();
    setOmissions(false);
    setError('');
    setNotice(`已套用预设「${preset.name}」。`);
  }
  const currentCatalogPresetPayload = useMemo(() => ({
    source: exportSource,
    filters: filteredCatalogSelection.normalized || defaultFactoryFilters(registry),
    productIds: exportIds,
    currencies: exportCurrencies,
    exportMode,
    templateCategory: combinedTemplateCategory,
  }), [exportSource, filteredCatalogSelection.normalized, registry, exportIds, exportCurrencies, exportMode, combinedTemplateCategory]);
  async function getPdfs(fixedFilters, allowOmissions, mode, source = exportSource) {
    setProgress('正在检查资料和读取图片…');
    const r = await fetch('/api/catalog/factory/pdf', json('POST', { source, ...(source === 'selected' ? { productIds: exportIds } : { filters: fixedFilters }), allowOmissions, exportMode: mode, orderUpdatedAt: orderConfig?.updatedAt ?? null, currencies: exportCurrencies, ...(pdfWatermark.trim() ? { watermarkText: pdfWatermark.trim() } : {}), ...(mode === 'combined' ? { templateCategory: combinedTemplateCategory } : {}) }));
    if (!r.ok) { const e = await r.json(); throw new Error([e.error, ...(e.errors || []).map(x => `${x.sku}: ${x.message}`), ...(e.warnings || []).map(x => `${x.sku}: ${x.message}`)].join('\n')); }
    const reader = r.body.getReader(), decoder = new TextDecoder(), chunks = new Map(), files = []; let buffer = '', complete = false, currencyPlan;
    try { while (true) {
      const { done, value } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true }); let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const event = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
        if (event.type === 'currencies') currencyPlan = event.plan;
        if (event.type === 'progress') setProgress(`${catalogLabel(event.category)}：已排版 ${event.done} / ${event.total} 款`);
        if (event.type === 'chunk') { if (!chunks.has(event.category)) chunks.set(event.category, []); chunks.get(event.category).push(Uint8Array.from(atob(event.data), c => c.charCodeAt(0))); }
        if (event.type === 'error') throw new Error(event.message);
        if (event.type === 'done') { files.push({ source, category: event.category, fileName: event.fileName, currencyPlan, url: URL.createObjectURL(new Blob(chunks.get(event.category), { type: 'application/pdf' })) }); chunks.delete(event.category); }
        if (event.type === 'complete') complete = event.count === files.length;
      }
    }
    if (!complete || !files.length) throw new Error('PDF 生成中断，请重试。');
    return files;
    } catch (e) { for (const file of files) URL.revokeObjectURL(file.url); try { await reader.cancel(); } catch {} throw e; }
  }
  async function makePdf(all = false, category = filters.category, allowOmissions = omissions, currentSettings = settings, source = exportSource) {
    if (settingsDirty && currentSettings === settings) { setError('请先保存品牌设置，再生成手册，以确保使用已保存的汇率和报价规则。'); return; }
    busyRef.current = true;
    setBusy(true); setError('');
    try {
      const isSelected = source === 'selected';
      const scope = resolveFactoryExportScope(products, currentSettings, { source, ...(isSelected ? { productIds: exportIds } : { filters }) });
      const activeFilters = scope.filters;
      const fixedFilters = isSelected ? activeFilters : all ? normalizeFactoryFilters({ ...activeFilters, category: '' }, currentSettings) : category ? factoryFiltersForCategory(activeFilters, category, currentSettings) : activeFilters;
      const mode = !fixedFilters.category && exportMode === 'combined' ? 'combined' : 'separate';
      const targets = catalogTargets(scope.products, fixedFilters, currentSettings);
      if (!targets.length) throw new Error('当前筛选没有匹配的已上架产品，未生成手册。');
      for (const c of targets) {
        const check = catalogIssues(scope.products, c.key, currentSettings, fixedFilters, exportCurrencies);
        if (check.errors.length || (check.warnings.length && !allowOmissions)) throw new Error(`${c.zh}：请处理本次入选资料或确认省略尺寸／颜色。\n${[...check.errors, ...check.warnings].map(x => `${x.sku}: ${x.message}`).join('\n')}`);
      }
      const files = await getPdfs(fixedFilters, allowOmissions, mode, source);
      clearPdf(); previewRef.current = files.map(p => p.url); setPreview(files);
      if (all) { for (const pdf of files) download(pdf); setNotice(isSelected ? `已按自选清单生成并下载 ${files.length} 份手册，共 ${exportIds.length} 款。` : mode === 'combined' ? '已按当前价格和材质筛选生成并下载一份合并手册，空品类已跳过。' : '已按当前价格和材质筛选生成各品类独立PDF，空品类已跳过。若浏览器拦截多文件下载，可在下方逐份下载。'); }
      else setNotice(`已生成 ${files.length} 份实际PDF；预览与下载使用相同字节。`);
    } catch (e) { clearPdf(); setError(e.message); } finally { busyRef.current = false; setBusy(false); setProgress(''); }
  }
  function confirmWorkspaceExit() {
    if (busy || busyRef.current) return false;
    const hasChanges = dirty || settingsDirty || analyticsDirty || taxonomyDirty || orderDirty;
    return !hasChanges || window.confirm('有未保存的产品、设置或排序，确认放弃修改并离开？');
  }
  function leaveWorkspace() {
    if (!confirmWorkspaceExit()) return false;
    leavingRef.current = true;
    return true;
  }
  async function logout() {
    if (!confirmWorkspaceExit()) return;
    setBusy(true);
    try {
      await logoutCatalogSession();
      try { clearFactorySelection(window.sessionStorage); } catch {}
      leavingRef.current = true;
      window.location.replace('/login');
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }
  useLayoutEffect(() => bind({ switchModule: changeTab, leave: leaveWorkspace, logout }));
  async function saveOrder(changes, updatedAt) {
    if (busyRef.current) throw new Error('正在处理，请稍后再保存。');
    busyRef.current = true; setBusy(true);
    try { const saved = await api('/api/catalog/factory/catalog-order', json('PUT', { changes, updatedAt })); setOrderConfig(saved); clearPdf(); setNotice('出册顺序已保存，产品库和手册候选清单已同步。'); return saved; }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function reloadOrder() {
    if (busyRef.current) throw new Error('正在处理，请稍后再载入。');
    busyRef.current = true; setBusy(true);
    try { const [order, items, taxonomy] = await Promise.all([api('/api/catalog/factory/catalog-order'), api('/api/catalog/factory/products'), api('/api/catalog/factory/taxonomy')]); setOrderConfig(order); setProducts(items); setSettings(s => ({ ...s, registry: taxonomy.registry })); setSavedSettings(s => JSON.stringify({ ...JSON.parse(s), registry: taxonomy.registry })); setTaxonomyConfig(taxonomy); setFilters(f => reconcileFactoryFilters(f, registry, taxonomy.registry)); clearPdf(); return order; }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function saveAnalyticsConfig(priceBands) {
    setBusy(true); setError(''); setNotice('');
    try { const saved = await api('/api/catalog/factory/analytics-settings', json('PUT', { priceBands, updatedAt: analyticsConfig.updatedAt })); setAnalyticsConfig(saved); setNotice('品类价格段已保存，结构统计已更新。'); return saved; }
    catch (e) { setError(e.message); return null; } finally { setBusy(false); }
  }
  async function saveTaxonomy(registry) {
    setBusy(true); setError('');
    try { await api('/api/catalog/factory/taxonomy', json('PUT', { registry, updatedAt: taxonomyConfig.updatedAt })); await load(); setNotice('品类与材质已保存，录入、筛选、统计及手册配置已同步。'); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function moveColor(index, offset) { const colors = [...draft.colors]; [colors[index], colors[index + offset]] = [colors[index + offset], colors[index]]; change('colors', colors); }
  const setSetting = (key, value) => { clearPdf(); setNotice(''); setSettings(s => ({ ...s, [key]: value })); };
  async function saveAndPreview(category) { const saved = settingsDirty ? await saveSettings() : settings; if (!saved) return; await makePdf(false, category, omissions, saved, 'filters'); }
  function pdfPreviews(title) { return preview && <div className="f-pdf-files">{preview.map(pdf => <div className="f-panel f-preview" key={pdf.category}><div className="f-actions"><a href={pdf.url} target="_blank" rel="noreferrer">{catalogLabel(pdf.category)} · {pdf.fileName}</a><button className="f-button" onClick={() => download(pdf)}>{pdf.category === 'combined' ? '下载合并手册' : '下载此品类'}</button></div>{pdf.currencyPlan && <CurrencyPlanSummary plan={pdf.currencyPlan} />}<iframe title={`${title} · ${catalogLabel(pdf.category)}`} src={pdf.url} /></div>)}</div>; }
  return <ProductImagePreviewProvider enabled={!busy && !draft && !deleteTargets && !orderOpen && !selectionOpen && (tab === 'library' || tab === 'catalog')} scope={tab}><div className="factory-app">
      {error && <div role="alert" className="f-alert">{error}<button aria-label="关闭错误" onClick={() => setError('')}><X size={16} /></button></div>}
      {notice && <div role="status" className="f-notice">{notice}</div>}
      {selectionStorageError && <p className="f-alert" role="alert">浏览器暂时无法保存自选清单，本次选款仍可导出；刷新页面可能丢失。</p>}
      {busy && <div role="status" className="f-progress"><Loader2 size={16} className="animate-spin" />{progress || '正在保存／处理图片…'}</div>}
      {loading ? <p>正在读取产品资料…</p> : !settings ? <button className="f-button" onClick={load}>重新连接数据</button> : <>
      {tab === 'clearance' && (
        <ClearanceCatalog
          products={products}
          settings={settings}
          busy={busy}
          onProductsChanged={load}
          onOpenClearanceShare={() => {
            setExportSource('filters');
            setFilters(prev => ({ ...defaultFactoryFilters(registry), businessLine: 'clearance', search: prev.search, status: prev.status }));
            clearPdf();
            changeTab('catalog');
          }}
          onNotice={setNotice}
          onError={setError}
        />
      )}
      {tab === 'analytics' && analyticsConfig && <FactoryAnalytics products={products} registry={registry} config={analyticsConfig} busy={busy} onSave={saveAnalyticsConfig} onRefresh={load} onEdit={openEditor} onDirty={reportAnalyticsDirty} />}
      {tab === 'taxonomy' && taxonomyConfig && <FactoryTaxonomy config={taxonomyConfig} products={products} templates={settings.templates} busy={busy} onSave={saveTaxonomy} onRefresh={load} onDirty={reportTaxonomyDirty} onBusy={setBusy} />}
      {tab === 'library' && <>
        <div className="f-title"><div><p>FACTORY COLLECTION</p><h1>工厂产品库</h1><span>一款一个固定货号，长期维护规格与报价。</span></div><div className="f-actions"><button className="f-button" aria-pressed={libraryPicking} onClick={() => libraryPicking ? setLibraryPicking(false) : startPicking()} disabled={busy}>{libraryPicking ? '返回产品管理' : '自选出册'}</button><button className="f-button primary" onClick={() => openEditor()} disabled={busy}><Plus size={17} />新增产品</button></div></div>
        {(libraryPicking || exportIds.length > 0) && <div className="f-panel f-selection-bar" aria-label="自选出册操作栏">
          <div aria-live="polite"><strong>已选 {exportIds.length} 款</strong><span>涉及 {new Set(manualSelection.items.map(p => p.category)).size} 个品类、{new Set(manualSelection.items.map(p => p.material)).size} 种材质{manualSelection.invalid.length > 0 && ` · ${manualSelection.invalid.length} 款失效`}</span></div>
          <div className="f-actions"><button className="f-button" disabled={busy} onClick={() => setSelectionOpen(true)}>查看已选清单</button><button className="f-button primary" disabled={busy || !exportIds.length} onClick={() => showCatalog('selected')}>去生成手册</button></div>
          {libraryPicking && <p className="f-help">逐款勾选加入出册清单；切换筛选或搜索会保留已选产品，数量不限。</p>}
        </div>}
        <div className="f-panel f-section f-library-filters"><FactoryFilters registry={registry} value={filters} onChange={changeFilters} disabled={busy} error={filteredCatalogSelection.error} summary={filteredCatalogSelection.summary} categoryCounts={filteredCatalogSelection.categoryCounts} />
          <div className="f-filters f-management-filters"><label className="f-search"><Search size={17} /><input aria-label="搜索货号或名称" disabled={busy} placeholder="搜索货号 / 产品名称" value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })} /></label><Select label="目录状态" disabled={busy} value={filters.status} onChange={v => setFilters({ ...filters, status: v })} options={[{ key: 'listed', zh: '已上架' }, { key: 'unlisted', zh: '未上架' }, { key: 'all', zh: '全部状态' }]} /><button className="f-button" disabled={busy} onClick={() => setFilters(f => ({ ...f, search: '', status: 'all' }))}>清除搜索和状态</button></div>
          <div className="f-library-results"><p className="f-result">工厂产品总数 <strong>{factoryProducts.length}</strong> 款 · 已上架 {factoryProducts.filter(p => p.listed && !p.deletionPending).length} · 未上架 {factoryProducts.filter(p => !p.listed && !p.deletionPending).length}{factoryProducts.some(p => p.deletionPending) && ` · 待完成删除 ${factoryProducts.filter(p => p.deletionPending).length}`}；管理查询找到 <strong>{visible.length}</strong> 款；当前组合筛选匹配已上架 <strong>{filteredCatalogSelection.candidates.length}</strong> 款。</p>
          {!libraryPicking && <button className="f-button" disabled={busy || !!filteredCatalogSelection.error} onClick={() => showCatalog('filters')}>查看当前筛选手册（{filteredCatalogSelection.candidates.length} 款已上架）</button>}
          <p className="f-help">{libraryPicking ? '当前条件只帮助查找产品，已选清单不会随筛选缩减。未上架及待删除产品不能加入。' : '搜索和目录状态仅用于管理，不带入手册；品类、CNY价格、材质与款式适用条件完整带入。出册前仍须通过资料检查。'}</p></div>
        </div>
        <div className="f-panel">{libraryPicking ? <div className="f-bulk-actions" aria-label="自选出册选款操作"><label><input type="checkbox" aria-label="将当前结果全部加入出册清单" checked={allVisiblePicked} disabled={busy || !pickableVisible.length} onChange={e => updateExportIds(pickableVisible.map(p => p.id), e.target.checked)}/>当前结果全部加入</label><span>本次可选 {pickableVisible.length} 款 · 已选清单共 {exportIds.length} 款</span><button className="f-button" disabled={busy || !visible.some(p => exportSet.has(p.id))} onClick={() => updateExportIds(visible.map(p => p.id))}>移除当前结果</button><button className="f-button" disabled={busy || !exportIds.length} onClick={clearExportIds}>清空出册清单</button></div> : <div className="f-bulk-actions"><label><input type="checkbox" aria-label="全选当前筛选结果" checked={allVisibleSelected} ref={node => { if (node) node.indeterminate = selectedProducts.length > 0 && !allVisibleSelected; }} disabled={busy || !visible.length} onChange={e => setSelectedIds(e.target.checked ? visible.map(p => p.id) : [])}/>全选当前筛选结果</label><span>已选 {selectedProducts.length} 款</span><button className="f-button danger" disabled={busy || !selectedProducts.length} onClick={() => askDelete(selectedProducts)}><Trash2 size={15}/>批量删除</button><button className="f-button" disabled={busy || !selectedProducts.length} onClick={() => setSelectedIds([])}>取消选择</button></div>}<div className="f-table-wrap"><table className="f-table"><thead><tr><th>{libraryPicking ? '加入出册' : '选择'}</th><th>主图 / 真实货号</th><th>品类</th><th>材质</th><th>款式适用</th><th>人民币 / 美元</th><th>目录状态</th><th>操作</th></tr></thead><tbody>{visible.map(p => <tr key={p.id}><td>{libraryPicking ? <input type="checkbox" aria-label={`加入出册清单 ${(p.numbered ? factoryProductLabel(p, registry) : p.sku || p.id)}`} title={selectionProblem(p, registry) || '加入自选出册清单'} checked={exportSet.has(p.id)} disabled={busy || (!exportSet.has(p.id) && !!selectionProblem(p, registry))} onChange={e => updateExportIds([p.id], e.target.checked)}/> : <input type="checkbox" aria-label={`选择产品 ${(p.numbered ? factoryProductLabel(p, registry) : p.sku || p.id)}`} checked={selectedSet.has(p.id)} disabled={busy} onChange={e => setSelectedIds(ids => e.target.checked ? [...ids, p.id] : ids.filter(id => id !== p.id))}/>}</td><td><div className="f-product">{!p.deletionPending && <ProductImage src={p.mainImage} label={factoryProductLabel(p, registry)} />}<div><strong>{factoryProductLabel(p, registry)}{p.isBestSeller && <span className="ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold tracking-wide text-amber-900">Best Seller</span>}</strong><small>{p.numbered ? (p.title || (p.variants.length === 2 ? '双规格' : '单规格')) : [p.sku && p.title, '待发号'].filter(Boolean).join(' · ')}</small></div></div></td><td>{label(FACTORY_CATEGORIES, p.category)}</td><td>{label(MATERIALS, p.material)}</td><td>{label(FACTORY_GENDERS, factoryGender(p))}</td><td><Price p={p} rate={settings.exchangeRate} search={filters.search} registry={registry} /></td><td><span className={p.listed && !p.deletionPending ? 'f-badge' : 'f-badge off'}>{p.deletionPending ? '待完成删除' : p.listed ? '已上架' : '未上架'}</span></td><td><div className="f-actions"><button className="f-button" onClick={() => openEditor(p)} disabled={busy || p.deletionPending}><Pencil size={14} />编辑</button><button className="f-button" onClick={() => toggle(p)} disabled={busy || p.deletionPending}>{p.listed ? '下架' : '上架'}</button><button className="f-button" onClick={() => toggleBestSeller(p)} disabled={busy || p.deletionPending}>{p.isBestSeller ? '取消主推' : '设为主推'}</button>{!libraryPicking && <button className="f-button danger" onClick={() => askDelete([p])} disabled={busy}><Trash2 size={14}/>{p.deletionPending ? '重试删除' : '删除'}</button>}</div></td></tr>)}</tbody></table>{!visible.length && <div className="f-empty"><Package size={30} /><h3>当前筛选没有产品</h3><p>新增真实款式，或切换状态查看未上架产品。</p></div>}</div></div>
      </>}
      {tab === 'catalog' && <>
        <div className="f-title"><div><p>WHOLESALE CATALOG</p><h1>产品手册</h1><span>支持分品类出册或多品类合册，材质分章，章内可手动调整款式顺序。</span></div><button className="f-button" disabled={busy || !orderConfig || !candidates.length || !!selection.error} onClick={() => setOrderOpen(true)}>调整出册顺序</button></div>
        <div className="f-catalog-actions f-panel">
          <div>
            <strong>{candidates.length} 款可用</strong>
            <span className="f-help"> · {selection.targets.length} 个品类 · {exportCurrencies.primary} + {exportCurrencies.secondary}</span>
            {shareCustomer && <div className="f-help">关联客户：{shareCustomer.name}</div>}
          </div>
          <div className="f-actions">
            {!clearanceMode && (
              <button className="f-button" disabled={busy || !!selection.error || !candidates.length || !!issues.errors.length || (!!issues.warnings.length && !omissions)} onClick={() => makePdf()}><Eye size={16} />生成 PDF 预览</button>
            )}
            <button type="button" className="f-button primary" disabled={busy || !!selection.error || !candidates.length} onClick={() => setShareModalOpen(true)}><Link2 size={16} />生成客户分享链接</button>
          </div>
        </div>
        <CatalogPresetsBar
          presets={presets}
          publicOrigin={publicOrigin}
          whatsappChannels={savedWhatsAppChannels}
          copyWaCode={activeCopyWaCode}
          onCopyWaCode={changeCopyWaCode}
          activePresetId={activePresetId}
          currentPayload={currentCatalogPresetPayload}
          busy={busy}
          onApply={applyPreset}
          onChanged={refreshPresets}
          onNotice={setNotice}
          onError={setError}
        />
        <div className="f-panel f-section">
          <div className="f-export-source">
            <Select label="产品来源" disabled={busy} value={exportSource} onChange={changeExportSource} options={[{ key: 'filters', zh: '按条件筛选' }, { key: 'selected', zh: '自选产品' }]} />
            {!customSelection && (
              <Select
                label="产品线"
                disabled={busy}
                value={filters.businessLine || 'factory'}
                onChange={nextLine => changeFilters({ ...filters, businessLine: nextLine, category: nextLine === 'clearance' ? '' : filters.category, priceMode: nextLine === 'clearance' ? 'uniform' : filters.priceMode })}
                options={[{ key: 'factory', zh: '常规工厂款' }, { key: 'clearance', zh: '尾货专区' }]}
              />
            )}
            {customSelection && <div className="f-actions"><button className="f-button" disabled={busy} onClick={() => setSelectionOpen(true)}>查看已选清单（{exportIds.length} 款）</button><button className="f-button" disabled={busy} onClick={() => { changeTab('library'); setLibraryPicking(true); }}>继续选款</button><button className="f-button" disabled={busy} onClick={refreshSelection}>刷新产品状态</button></div>}
          </div>
          {customSelection ? <><p className="f-help">只导出自选清单中的产品。产品库的品类、材质、价格和搜索条件不会缩减本次名单。</p>{selection.error && <p className="f-alert" role="alert">{selection.error}</p>}</> : clearanceMode ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="f-field">
                  最低价（CNY）
                  <input type="number" min="0" step="0.01" disabled={busy} placeholder="不限" value={filters.priceMin ?? ''} onChange={e => changeFilters({ ...filters, priceMin: e.target.value })} />
                </label>
                <label className="f-field">
                  最高价（CNY）
                  <input type="number" min="0" step="0.01" disabled={busy} placeholder="不限" value={filters.priceMax ?? ''} onChange={e => changeFilters({ ...filters, priceMax: e.target.value })} />
                </label>
                <button type="button" className="f-button" disabled={busy} onClick={() => changeFilters({ ...filters, priceMin: '', priceMax: '' })}>重置价格</button>
              </div>
              <p className="f-help mt-2">当前按「尾货专区」筛选，可直接保存预设、发布长期在线展厅链接或生成客户专属防扩散链接。</p>
            </div>
          ) : <FactoryFilters registry={registry} value={filters} onChange={changeFilters} disabled={busy} error={selection.error} summary={selection.summary} categoryCounts={selection.categoryCounts} />}
          <FactoryCurrencySelection currencies={settings.currencies} value={exportCurrencies} onChange={changeExportCurrencies} plan={currencySelection.plan} error={currencySelection.error} busy={busy} />
          {settingsDirty && <p className="f-help">品牌设置尚未保存，请先保存，再生成使用新汇率和规则的手册。</p>}
          {(customSelection || !filters.category) && <><div className="f-grid f-export-options"><Select label="出册方式" disabled={busy} value={exportMode} onChange={changeExportMode} options={[{ key: 'separate', zh: '分品类独立 PDF' }, { key: 'combined', zh: customSelection ? '自选产品合并为一份 PDF' : '全部品类合并为一份 PDF' }]} />{combining && <Select label="合册封面／介绍／结尾模板" disabled={busy} value={combinedTemplateCategory} onChange={changeCombinedTemplate} options={FACTORY_CATEGORIES} />}</div>{combining && <p className="f-help">合册只使用所选品类的一套封面、介绍、结尾及目录开关；建议选择适合多品类的通用图片。正文按品类→材质分章，连续页码，空品类跳过。</p>}</>}
          <p className="f-result" data-testid="catalog-count">{customSelection ? '自选清单' : '匹配已上架'} <strong>{customSelection ? exportIds.length : candidates.length}</strong> 款{customSelection && manualSelection.invalid.length > 0 && `（有效 ${candidates.length} 款，失效 ${manualSelection.invalid.length} 款）`} · {combining ? `${selection.targets.length} 个品类合并为 ${candidates.length ? 1 : 0} 份手册` : `${selection.targets.length} 个品类独立手册`}；资料检查通过后可出册。</p>
          <details className="f-candidates"><summary>查看品类与材质章节</summary><div className="f-material-counts">{MATERIALS.map(m => <span key={m.key}>{m.zh}：<strong>{candidates.filter(p => p.material === m.key).length}</strong> 款</span>)}</div>
          <div className="f-chapters">{plans.map(({ category, chapters }) => <section key={category.key}><h3>{category.zh}</h3>{chapters.map((c, i) => <div key={c.material.key}><strong>{String(i + 1).padStart(2, '0')}　{c.material.en}</strong><span>{c.items.length} 款 · 正常四款布局约 {c.pages.length} 页；实际页序随长信息排版重算</span></div>)}</section>)}{!selection.error && !candidates.length && <p role="status">{customSelection ? '自选清单为空，请先到产品库选款。' : '当前筛选没有匹配的已上架产品，不生成空册。'}</p>}</div></details>
          <details className="f-candidates"><summary>查看候选产品清单（{candidates.length} 款）</summary><div className="f-table-wrap"><table className="f-table"><thead><tr><th>主图 / 货号</th><th>品类</th><th>材质</th><th>款式适用</th><th>全部规格 / 导出报价</th></tr></thead><tbody>{(clearanceMode ? candidates : plans.flatMap(({ chapters }) => chapters.flatMap(c => c.items))).map(p => <tr key={p.id}><td><div className="f-product"><ProductImage src={p.mainImage} label={factoryProductLabel(p, registry)} /><strong>{factoryProductLabel(p, registry)}</strong></div></td><td>{label(FACTORY_CATEGORIES, p.category)}</td><td>{label(MATERIALS, p.material)}</td><td>{label(FACTORY_GENDERS, factoryGender(p))}</td><td><VariantQuotes p={p} plan={currencySelection.plan} copy={copyOrderCode} /></td></tr>)}</tbody></table></div></details>
          {(issues.errors.length > 0 || issues.warnings.length > 0) && <div className="f-preflight"><h3>出册资料检查</h3>{issues.errors.map((x, i) => <p key={'e' + i} className="text-red-700">{x.sku}：{x.message}</p>)}{issues.warnings.map((x, i) => <p key={'w' + i}>{x.sku}：{x.message}</p>)}{issues.warnings.length > 0 && <label><input type="checkbox" disabled={busy} checked={omissions} onChange={e => setOmissions(e.target.checked)} /> 我确认省略未填写完整的尺寸／颜色词条（适用于本次导出）</label>}</div>}
          <div className="f-watermark-row">
            <label className="f-field">
              PDF 客户专属水印（选填，防同行转发；留空则导出原版 PDF）
              <input
                type="text"
                maxLength={80}
                disabled={busy}
                placeholder="例如：Lagos Ahmed · 2026-12-12"
                value={pdfWatermark}
                onChange={e => { setPdfWatermark(e.target.value); clearPdf(); }}
              />
            </label>
          </div>
          <div className="f-actions"><button className="f-button" disabled={busy || !preview} onClick={() => preview.forEach(download)}><Download size={16} />下载当前预览</button><button className="f-button" disabled={busy || !!selection.error || (customSelection && (!candidates.length || !!issues.errors.length || (!!issues.warnings.length && !omissions)))} onClick={() => { if (customSelection) { makePdf(true); return; } const allow = filters.category ? false : omissions; if (filters.category) changeFilters({ ...filters, category: '', priceMode: 'uniform' }); makePdf(true, '', allow); }}>{customSelection ? `导出自选 ${exportIds.length} 款` : `${perCategoryPrices ? '导出当前组合' : combining ? '合并全部品类导出' : '全部品类导出'} · 保留价格/材质/款式`}</button></div>
          <p className="f-help">{customSelection ? '自选名单按品类与材质分章，章内沿用现有出册顺序。清单只保存本次选择，产品资料以生成时的最新记录为准。' : perCategoryPrices ? '当前组合仅包含勾选品类，各自使用本行价格区间；材质和款式适用为共同条件。按上方出册方式生成独立 PDF 或一份合册，无匹配品类跳过。' : '全部品类可以与统一价格、材质、款式适用条件自由组合，也可切换按品类分别设价。单品类点击全部品类导出时，保留当前统一价格、材质和款式适用条件。'}</p>
          <p className="f-help">封面 → 第2页介绍 → 可选目录 → 四款正文 → 结尾。合册目录按实际章节自动分页。缺少的整页模板保留真正空白页。仅收录已上架款式。图片异常会阻止出册，可修复后重试。</p>
        </div>{pdfPreviews('实际生成的产品 PDF')}
        <CatalogSharesPanel
          shares={shares}
          publicOrigin={publicOrigin}
          whatsappChannels={savedWhatsAppChannels}
          copyWaCode={activeCopyWaCode}
          onCopyWaCode={changeCopyWaCode}
          busy={busy}
          onRefresh={refreshShares}
          onNotice={setNotice}
          onError={setError}
        />
        <CatalogShareModal
          key={shareCustomer?.id || 'no-customer'}
          customer={shareCustomer}
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          currentPayload={currentCatalogPresetPayload}
          matchedCount={candidates.length}
          activePresetId={activePresetId}
          publicOrigin={publicOrigin}
          whatsappChannels={savedWhatsAppChannels}
          copyWaCode={activeCopyWaCode}
          onCopyWaCode={changeCopyWaCode}
          onCreated={refreshShares}
          onNotice={setNotice}
          onError={setError}
        />
      </>}
      {tab === 'settings' && <div className="f-settings-page">
        {settingsConflict && <div className="f-panel f-settings-conflict" role="alert"><p>其他窗口已修改设置。本页修改仍保留，继续保存不会覆盖新版本。</p><button className="f-button" disabled={busy} onClick={reloadSettings}>载入最新设置</button></div>}
        <div className="f-title"><div><p>BRAND & TEMPLATES</p><h1>品牌与模板设置</h1><span>外观、字体字号、报价与各品类整页模板。</span></div></div>
        <fieldset disabled={busy} className="f-settings-body">
        <AppearanceEditor settings={settings} onChange={setSetting} busy={busy} dirty={settingsDirty} fontStatus={fontStatus} templateCategory={templateCategory} onTemplateCategory={v => { setTemplateCategory(v); clearPdf(); }} upload={uploadTemplate} clearTemplate={resetTemplate} onPreview={saveAndPreview} />
        <FactoryCurrenciesEditor currencies={settings.currencies} busy={busy} onChange={v => setSetting('currencies', v)} />
        <div className="f-panel f-section">
          <h2>报价与联系方式</h2>
          <div className="f-grid f-contact-grid">
            <Field label="统一 MOQ（pcs，未确定可留空）" type="number" value={settings.moq} onChange={v => setSetting('moq', v)} />
            <Field label="邮箱" value={settings.email} onChange={v => setSetting('email', v)} />
          </div>
          <p className="f-help">产品报价不含运费。PDF 手册里的 WhatsApp 自动采用下方「默认主号」。</p>
          <WhatsAppChannelsEditor
            channels={settings.whatsappChannels || []}
            savedCodes={savedWhatsAppCodes}
            busy={busy}
            onChange={nextChannels => {
              const def = nextChannels.find(c => c.isDefault && c.number?.trim()) || nextChannels.find(c => c.number?.trim());
              setSettings(s => ({ ...s, whatsappChannels: nextChannels, whatsapp: def?.number?.trim() || '' }));
            }}
          />
        </div>
        <div className="f-panel f-section">
          <h2>客户画册 · 工厂与 Cason</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {[['owner', 'Cason 头像'], ['factory', '工厂现场照']].map(([slot, title]) => {
              const photo = settings.showroomPhotos?.[slot];
              return <div key={slot} className="rounded-xl border border-slate-200 p-3">
                {photo && <img src={imageSrc(photo)} alt={title} className="mb-2 h-20 rounded-lg object-cover" />}
                <label className="f-field">
                  <span>{title}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    void uploadShowroomPhoto(slot, file);
                  }} />
                </label>
                {photo && <button type="button" className="f-button mt-2" onClick={() => setSetting('showroomPhotos', { ...settings.showroomPhotos, [slot]: '' })}>移除照片</button>}
              </div>;
            })}
          </div>
          <p className="f-help">保存后显示在客户画册。头像适合用正方形实拍照，工厂现场照适合用横图。</p>
        </div>
        <div className="f-panel f-section"><h2>颜色库</h2><p className="f-help">稳定 key 用于产品关联；可修改中英文与代表色。产品已经使用的颜色不能移除。</p><div className="f-color-library">{settings.colors.map((c, i) => <div key={c.key}><span className="f-dot" style={{ background: c.hex }} /><code>{c.key}</code><input aria-label={`中文颜色 ${c.key}`} value={c.zh} onChange={e => setSetting('colors', settings.colors.map((x, j) => j === i ? { ...x, zh: e.target.value } : x))} /><input aria-label={`英文颜色 ${c.key}`} value={c.en} maxLength={16} onChange={e => setSetting('colors', settings.colors.map((x, j) => j === i ? { ...x, en: e.target.value } : x))} /><input aria-label={`代表色 ${c.key}`} type="color" value={c.hex} onChange={e => setSetting('colors', settings.colors.map((x, j) => j === i ? { ...x, hex: e.target.value } : x))} /></div>)}</div><button className="f-button" disabled={busy || settings.colors.length >= MAX_FACTORY_COLORS} onClick={() => setSetting('colors', [...settings.colors, { key: `color_${Date.now()}`, zh: '新颜色', en: 'New Color', hex: '#777777' }])}><Plus size={15} />新增颜色词条</button></div>
        </fieldset>
        {pdfPreviews('外观设置实际 PDF')}
        <button className="f-button primary f-settings-save" onClick={saveSettings} disabled={busy}>保存设置{settingsDirty ? '（未保存）' : ''}</button>
      </div>}
      </>}
    {draft && <FactoryProductEditor draft={draft} creatingProduct={creatingProduct} settings={settings} dirty={dirty} busy={busy} error={error} editorRef={editorRef} closeEditor={closeEditor} change={change} variant={variant} upload={uploadProductImages} save={save} moveColor={moveColor} />}
    {orderOpen && orderConfig && <FactoryOrderEditor products={products} candidates={candidates} registry={registry} config={orderConfig} busy={busy} onSave={saveOrder} onReload={reloadOrder} onClose={() => setOrderOpen(false)} onDirty={reportOrderDirty} />}
    {selectionOpen && <FactorySelectionDialog entries={selectionEntries} registry={registry} busy={busy} error={error} onRemove={updateExportIds} onClear={clearExportIds} onRefresh={refreshSelection} onClose={() => setSelectionOpen(false)} onContinue={continuePicking} onCatalog={() => showCatalog('selected')} />}
    {deleteTargets && <FactoryDeleteDialog products={deleteTargets} registry={registry} busy={busy} progress={deleteProgress} cancel={() => setDeleteTargets(null)} confirm={confirmDelete} />}
  </div></ProductImagePreviewProvider>;
}
function safeUsd(value, rate) { try { return usd(value, rate); } catch { return '汇率无效'; } }
function CopyOrderCode({ code, copy }) {
  return code && <button type="button" className="f-button f-order-code" aria-label={`复制下单货号 ${code}`} onClick={() => copy(code)}>{code}</button>;
}
function Price({ p, rate, search, registry }) {
  const selected = requestedFactoryVariant(p, search, registry);
  const price = selected ? Number(selected.priceCny) : minimumPrice(p);
  const from = !selected && p.variants.length === 2;
  if (!Number.isFinite(price) || price <= 0) return <span className="text-slate-400">价格待填写</span>;
  return <div><strong>CNY {price.toFixed(2)}{from ? ' 起' : ''}</strong>
    <small className="block text-slate-500">USD {safeUsd(price, rate)}{from ? ' 起 · 双规格' : ' / pc'}{selected && ` · ${selected.name}`}</small>
  </div>;
}
function VariantQuotes({ p, plan, copy }) {
  return <div>{p.variants.map((v, i) => {
    let quotes;
    try { if (plan) quotes = [plan.primary, plan.secondary].map(c => `${c.code} ${formatCurrencyPrice(v.priceCny, c)} / pc`); } catch {}
    return <div key={v.suffix || i} className="f-candidate-variant">
      <strong>{factoryVariantLabel(p, v) || `尺寸 ${i + 1}`} · {quotes?.[0] || '报价待完善'}</strong>
      <small className="block text-slate-500">{quotes?.[1]}{v.l && v.h && v.w ? ` · L${v.l} × H${v.h} × W${v.w} cm` : ''}</small>
      <small className="block text-slate-500">原价：{Number(v.priceCny) > 0 ? `CNY ${Number(v.priceCny).toFixed(2)} / pc` : '价格待填写'}</small>
      <div className="f-actions">
        <CopyOrderCode code={factoryOrderCode(p, v)} copy={copy} />
        {factoryOrderCode(p, v) && <><a className="f-button" href={"/orders/new?product=" + encodeURIComponent(p.id) + "&suffix=" + (v.suffix || 0)} target="_blank" rel="noreferrer">新增订单</a>
          <a className="f-button" href={"/trade-documents/new?type=pi&product=" + encodeURIComponent(p.id) + "&suffix=" + (v.suffix || 0)} target="_blank" rel="noreferrer">制作 PI</a></>}
      </div>
    </div>;
  })}</div>;
}
function Field({ label, value, onChange, type = 'text', maxLength }) { return <label className="f-field">{label}<input type={type} value={value ?? ''} step={type === 'number' ? '0.01' : undefined} min={type === 'number' ? '0' : undefined} maxLength={maxLength} onChange={e => onChange(e.target.value)} /></label>; }
function Select({ label, value, onChange, options, all, disabled }) { return <label className="f-field">{label}<select disabled={disabled} value={value} onChange={e => onChange(e.target.value)}>{all && <option value="">{all}</option>}{options.map(x => <option value={x.key} key={x.key}>{x.zh}</option>)}</select></label>; }
