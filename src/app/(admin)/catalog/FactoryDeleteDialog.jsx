'use client';
import { useEffect, useRef } from 'react';
import { factoryProductLabel, factorySkuReserved, factorySpecsLocked } from '@/lib/catalog/factorySku';
import { factoryImageSrc } from '@/lib/catalog/catalogAssetUrl';
import { Trash2, X } from 'lucide-react';
export default function FactoryDeleteDialog({ products, registry, busy, progress, cancel, confirm }) {
  const panel = useRef(null);
  useEffect(() => {
    const before = document.activeElement, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; panel.current?.querySelector('button')?.focus();
    return () => { document.body.style.overflow = overflow; before?.focus(); };
  }, []);
  function onKeyDown(e) {
    if (e.key === 'Escape' && !busy) { e.preventDefault(); cancel(); }
    if (e.key === 'Tab') {
      const nodes = [...panel.current.querySelectorAll('button:not(:disabled)')];
      if (!nodes.length) { e.preventDefault(); return; }
      if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes.at(-1).focus(); }
      if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0].focus(); }
    }
  }
  return <div className="f-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) cancel(); }}><section className="f-editor f-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-description" ref={panel} onKeyDown={onKeyDown}>
    <div className="f-editor-heading"><h2 id="delete-title">永久删除 {products.length} 款产品</h2><button className="f-button" aria-label="取消删除" disabled={busy} onClick={cancel}><X size={18}/></button></div>
    <div className="f-editor-body"><p id="delete-description">将永久清除所选产品的资料及专属图片，无法恢复。{products.some(factorySkuReserved) && '删除成功后，预留号可重新分配。'}{products.some(factorySpecsLocked) && '正式货号继续占用。'}</p>{products.some(p => p.listed) && <p className="f-delete-warning">其中 {products.filter(p => p.listed).length} 款已上架，删除后会立即移出产品目录。</p>}<p className="f-help">仍被其他产品或模板使用的图片会保留。</p><ul className="f-delete-list">{products.map(p => <li key={p.id}>{p.mainImage && !p.deletionPending && <img src={factoryImageSrc(p.mainImage)} alt="" loading="lazy"/>}<strong>{factoryProductLabel(p, registry)}</strong><span>{p.deletionPending ? '待完成删除' : p.listed ? '已上架' : '未上架'}</span></li>)}</ul>{busy && <p role="status" aria-live="polite">{progress}</p>}</div>
    <div className="f-editor-footer"><div className="f-actions"><button className="f-button" disabled={busy} onClick={cancel}>取消</button><button className="f-button danger-solid" disabled={busy} onClick={confirm}><Trash2 size={16}/>{busy ? '正在永久删除…' : `永久删除 ${products.length} 款`}</button></div></div>
  </section></div>;
}
