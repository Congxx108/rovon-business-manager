'use client';
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { factoryProductLabel } from '@/lib/catalog/factorySku';
import ProductImage from './ProductImage';

export default function FactorySelectionDialog({ entries, registry, busy, error, onRemove, onClear, onRefresh, onClose, onContinue, onCatalog }) {
  const panel = useRef(null);
  const navigating = useRef(false);
  useEffect(() => {
    const before = document.activeElement, overflow = document.body.style.overflow;
    const position = { left: window.scrollX, top: window.scrollY };
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = overflow; if (!navigating.current) { window.scrollTo({ ...position, behavior: 'instant' }); before?.focus({ preventScroll: true }); } };
  }, []);
  const label = (list, key) => list.find(x => x.key === key)?.zh || key;
  const invalid = entries.filter(e => e.problem).length;
  function keyDown(e) {
    if (e.key === 'Escape' && !busy) { e.preventDefault(); onClose(); }
    if (e.key !== 'Tab') return;
    const nodes = [...panel.current.querySelectorAll('button:not(:disabled)')];
    if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes.at(-1)?.focus(); }
    if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0]?.focus(); }
  }
  return <div className="f-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <section className="f-editor f-selection-dialog" role="dialog" aria-modal="true" aria-labelledby="selection-title" ref={panel} onKeyDown={keyDown}>
      <div className="f-editor-heading"><h2 id="selection-title">自选出册清单（{entries.length} 款）</h2><button className="f-button" aria-label="关闭自选清单" disabled={busy} onClick={onClose}><X size={18}/></button></div>
      <div className="f-editor-body">
        <p className="f-help">清单跨筛选保留，按现有出册顺序展示。移除只影响这次选款。</p>
        {error && <p className="f-alert" role="alert">{error}</p>}
        {invalid > 0 && <p className="f-alert" role="alert">有 {invalid} 款失效产品，请移除或修复后刷新清单，再生成手册。</p>}
        <div className="f-selection-list">{entries.map(({ id, product: p, problem }) => <div className={`f-selection-row${problem ? ' invalid' : ''}`} key={id}>
          <ProductImage src={problem ? '' : p.mainImage} label={p ? factoryProductLabel(p, registry) : id}/>
          <div className="f-selection-info"><strong>{p ? factoryProductLabel(p, registry) : id}</strong><small>{p ? `${label(registry.categories, p.category)} · ${label(registry.materials, p.material)}` : '原产品记录已不存在'}</small>{problem && <span className="f-selection-problem">{problem}</span>}</div>
          <button className="f-button" aria-label={`移出清单 ${p ? factoryProductLabel(p, registry) : id}`} disabled={busy} onClick={() => onRemove([id])}>移除</button>
        </div>)}</div>
        {!entries.length && <p className="f-empty">清单为空，回到产品库挑选要导出的款式。</p>}
      </div>
      <div className="f-editor-footer"><div className="f-actions">
        <button className="f-button" disabled={busy} onClick={onRefresh}>{busy ? '正在刷新…' : '刷新产品状态'}</button>
        <button className="f-button" disabled={busy || !entries.length} onClick={onClear}>清空清单</button>
        <button className="f-button" disabled={busy} onClick={() => { navigating.current = true; onContinue(); }}>继续选款</button>
        <button className="f-button primary" disabled={busy || !entries.length || invalid > 0} onClick={() => { navigating.current = true; onCatalog(); }}>去生成手册</button>
      </div></div>
    </section>
  </div>;
}
