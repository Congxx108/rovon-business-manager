'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react';
import { minimumPrice, sortFactoryProductsForCatalog } from '@/lib/catalog/factoryCatalog';
import { factoryProductLabel, matchesFactorySearch } from '@/lib/catalog/factorySku';
import { chapterOrderKey, mergeVisibleFactoryOrder, moveFactoryOrder, savedChapterOrder } from '@/lib/catalog/factoryOrder';
import { factoryImageSrc } from '@/lib/catalog/catalogAssetUrl';
const fingerprint = chapters => JSON.stringify(chapters.slice().sort((a, b) => chapterOrderKey(a.category, a.material).localeCompare(chapterOrderKey(b.category, b.material))));

export default function FactoryOrderEditor({ products, candidates, registry, config, busy, onSave, onReload, onClose, onDirty }) {
  const [chapters, setChapters] = useState(() => structuredClone(config.chapters));
  const [baseline, setBaseline] = useState(config);
  const [scope, setScope] = useState(''), [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]), [target, setTarget] = useState(''), [placement, setPlacement] = useState('before');
  const [error, setError] = useState(''), [conflict, setConflict] = useState(false);
  const [dragging, setDragging] = useState(''), [over, setOver] = useState('');
  const editorRef = useRef(null), dirtyRef = useRef(false), busyRef = useRef(busy);
  const dirty = fingerprint(chapters) !== fingerprint(baseline.chapters);
  useEffect(() => {
    busyRef.current = busy;
    dirtyRef.current = dirty;
  }, [busy, dirty]);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  const groups = useMemo(() => registry.categories.flatMap(category => registry.materials.flatMap(material => {
    const count = candidates.filter(p => p.category === category.key && p.material === material.key).length;
    return count ? [{ category, material, count, key: chapterOrderKey(category.key, material.key) }] : [];
  })), [registry, candidates]);
  const current = groups.find(group => group.key === scope) || groups[0];
  const currentCategory = current?.category.key;
  const currentMaterial = current?.material.key;
  const fullItems = useMemo(() => (currentCategory && currentMaterial)
    ? sortFactoryProductsForCatalog(
        products.filter(p => p.businessLine === 'factory' && !p.deletionPending && p.category === currentCategory && p.material === currentMaterial),
        { ...registry, catalogOrder: { chapters } }
      )
    : [], [products, registry, chapters, currentCategory, currentMaterial]);
  const candidateIds = useMemo(() => new Set(candidates.map(p => p.id)), [candidates]);
  const items = fullItems.filter(p => candidateIds.has(p.id) && matchesFactorySearch(p, search, registry));
  const selectedSet = new Set(selected), selectedItems = items.filter(p => selectedSet.has(p.id));
  const saved = current && savedChapterOrder(baseline, current.category.key, current.material.key);
  const savedIds = new Set(saved?.ids || []);
  const manual = current && savedChapterOrder({ chapters }, current.category.key, current.material.key);
  function resetSelection() { setSelected([]); setTarget(''); setDragging(''); setOver(''); }
  const close = useCallback(() => {
    if (busyRef.current) return;
    if (dirtyRef.current && !window.confirm('出册顺序尚未保存，确认放弃这些调整？')) return;
    onClose();
  }, [onClose]);
  useLayoutEffect(() => {
    const focus = document.activeElement, x = window.scrollX, y = window.scrollY;
    const overflow = document.body.style.overflow, anchor = document.documentElement.style.overflowAnchor;
    document.body.style.overflow = 'hidden'; document.documentElement.style.overflowAnchor = 'none';
    editorRef.current?.querySelector('select')?.focus({ preventScroll: true });
    const key = event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const nodes = [...editorRef.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)')];
        if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus(); }
        if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0]?.focus(); }
      }
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      document.body.style.overflow = overflow; document.documentElement.style.overflowAnchor = anchor;
      if (focus?.isConnected) focus.focus({ preventScroll: true });
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
    };
  }, [close]);
  function reorder(ids) {
    if (busy || !current) return;
    const chapter = { category: current.category.key, material: current.material.key, ids: mergeVisibleFactoryOrder(fullItems.map(p => p.id), ids) };
    setChapters(previous => [...previous.filter(c => chapterOrderKey(c.category, c.material) !== current.key), chapter]);
    setError('');
  }
  function move(ids, targetId, side) { reorder(moveFactoryOrder(items.map(p => p.id), ids, targetId, side)); }
  async function save() {
    setError('');
    const before = new Map(baseline.chapters.map(c => [chapterOrderKey(c.category, c.material), c]));
    const after = new Map(chapters.map(c => [chapterOrderKey(c.category, c.material), c]));
    const changes = [...new Set([...before.keys(), ...after.keys()])].filter(key => JSON.stringify(before.get(key)) !== JSON.stringify(after.get(key))).map(key => after.get(key) || { ...before.get(key), ids: null });
    try { const next = await onSave(changes, baseline.updatedAt); setBaseline(next); setChapters(structuredClone(next.chapters)); setConflict(false); }
    catch (e) { setError(e.message); setConflict(e.status === 409); }
  }
  async function reload() {
    if (dirty && !window.confirm('载入最新顺序会放弃当前未保存调整，确认继续？')) return;
    try { const next = await onReload(); setBaseline(next); setChapters(structuredClone(next.chapters)); setSelected([]); setTarget(''); setError(''); setConflict(false); }
    catch (e) { setError(e.message); }
  }
  return <div className="f-overlay" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}><section ref={editorRef} role="dialog" aria-modal="true" aria-labelledby="order-title" className="f-editor f-order-editor">
    <div className="f-editor-heading"><div><h2 id="order-title">调整出册顺序</h2><p>{dirty ? '有未保存的顺序调整' : '同系列连续排列 · 保存后用于产品库和手册'}</p></div><button className="f-button" aria-label="关闭顺序面板" disabled={busy} onClick={close}><X size={18}/></button></div>
    <fieldset disabled={busy} className="f-editor-body f-order-body">
      <div className="f-grid"><label className="f-field">编排章节<select value={current?.key || ''} onChange={event => { setScope(event.target.value); setSearch(''); resetSelection(); }}>{groups.map(group => <option key={group.key} value={group.key}>{group.category.zh} · {group.material.zh}（{group.count}款）</option>)}</select></label><label className="f-field">查找当前章节<input value={search} onChange={event => { setSearch(event.target.value); resetSelection(); }} placeholder="输入货号或产品名称" /></label></div>
      <p className="f-help">沿用当前手册筛选，仅调整同一品类和材质中的款式顺序。隐藏款式保持原位置；系列可连续跨页。</p>
      <div className="f-order-summary"><span>{manual ? '采用人工顺序' : '按最低人民币价格排列'} · 显示 {items.length} 款</span><div className="f-actions"><button className="f-button" disabled={busy || !manual} onClick={() => { setChapters(previous => previous.filter(c => chapterOrderKey(c.category, c.material) !== current.key)); setSelected([]); }}>恢复本章节默认排序</button><button className="f-button" disabled={busy || !chapters.length} onClick={() => { if (window.confirm('全部章节将恢复价格默认排序，保存后生效。确认恢复？')) { setChapters([]); setSelected([]); } }}>全部恢复默认排序</button></div></div>
      <div className="f-order-bulk"><label><input type="checkbox" aria-label="全选当前编排款式" checked={items.length > 0 && selectedItems.length === items.length} onChange={event => setSelected(event.target.checked ? items.map(p => p.id) : [])}/> 全选 · 已选 {selectedItems.length} 款</label><label className="f-field">移动目标<select value={target} onChange={event => setTarget(event.target.value)}><option value="">选择一款产品</option>{items.filter(p => !selectedSet.has(p.id)).map(p => <option key={p.id} value={p.id}>{factoryProductLabel(p, registry)}</option>)}</select></label><label className="f-field">放置位置<select value={placement} onChange={event => setPlacement(event.target.value)}><option value="before">目标前面</option><option value="after">目标后面</option></select></label><button className="f-button" disabled={busy || !selectedItems.length || !target || selectedSet.has(target) || !items.some(p => p.id === target)} onClick={() => move(selectedItems.map(p => p.id), target, placement)}>整体移动</button></div>
      <div className="f-order-list" aria-label="章节款式顺序">{items.map((p, index) => <div key={p.id} className={`f-order-row${selectedSet.has(p.id) ? ' selected' : ''}${over === p.id ? ' drop-target' : ''}`} data-product-id={p.id} onDragOver={event => { if (!busy && dragging && dragging !== p.id) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(p.id); } }} onDrop={event => { event.preventDefault(); if (dragging && !busy) move([dragging], p.id, 'before'); setDragging(''); setOver(''); }}>
        <button className="f-order-grip" aria-label={`拖动 ${factoryProductLabel(p, registry)}`} title="拖到目标款前面；也可使用右侧上下移动" draggable={!busy} disabled={busy} onDragStart={event => { setDragging(p.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', p.id); }} onDragEnd={() => { setDragging(''); setOver(''); }}><GripVertical size={18}/></button>
        <input type="checkbox" aria-label={`编排选择 ${factoryProductLabel(p, registry)}`} checked={selectedSet.has(p.id)} onChange={event => setSelected(previous => event.target.checked ? [...previous, p.id] : previous.filter(id => id !== p.id))}/><span className="f-order-number">{index + 1}</span>
        {p.mainImage ? <img src={factoryImageSrc(p.mainImage, 0, 'thumb')} alt="款式主图" loading="lazy"/> : <span className="f-order-image-empty">无主图</span>}
        <div className="f-order-info"><strong>{factoryProductLabel(p, registry)}</strong>{p.sku && p.title && <small>{p.title}</small>}<small>{Number.isFinite(minimumPrice(p)) ? `CNY ${minimumPrice(p).toFixed(2)}` : '待补报价'}{p.variants.length > 1 ? ' · 双规格' : ''}</small>{manual && saved && !savedIds.has(p.id) && <span className="f-badge off">新增待编排</span>}</div>
        <div className="f-actions"><button className="f-button" aria-label={`上移 ${factoryProductLabel(p, registry)}`} disabled={busy || index === 0} onClick={() => move([p.id], items[index - 1].id, 'before')}><ArrowUp size={15}/></button><button className="f-button" aria-label={`下移 ${factoryProductLabel(p, registry)}`} disabled={busy || index === items.length - 1} onClick={() => move([p.id], items[index + 1].id, 'after')}><ArrowDown size={15}/></button></div>
      </div>)}</div>{!items.length && <p className="f-empty">当前章节没有匹配款式。</p>}
    </fieldset>
    <div className="f-editor-footer"><p>未调整章节沿用默认规则。人工章节新款追加在末尾；保存后，预览和下载使用同一顺序。</p><div className="f-actions"><button className="f-button" disabled={busy} onClick={close}>关闭</button><button className="f-button" disabled={busy} onClick={reload}>载入最新顺序</button><button className="f-button primary" disabled={busy || !dirty || conflict} onClick={save}>{busy ? '正在保存…' : '保存出册顺序'}</button></div>{error && <p role="alert" className="text-red-700">{error}</p>}</div>
  </section></div>;
}
