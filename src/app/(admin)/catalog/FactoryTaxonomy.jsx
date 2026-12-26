'use client';
import { useEffect, useState } from 'react';
import { Plus, ArrowUp, ArrowDown, ChevronDown, Trash2 } from 'lucide-react';
import { FONT_PRESETS, normalizeTaxonomy, seedFactoryNumbering } from '@/lib/catalog/factoryTaxonomy';
import { factoryNumberingEnabled } from '@/lib/catalog/factorySku';
import FactoryTextureEditor from './FactoryTextureEditor';

export default function FactoryTaxonomy({ config, products, templates, busy, onSave, onRefresh, onDirty, onBusy }) {
  const [draftState, setDraftState] = useState(() => ({ base: config, value: structuredClone(config.registry) }));
  const draft = draftState.base === config ? draftState.value : config.registry;
  function setDraft(updater) {
    setDraftState(prev => {
      const current = prev.base === config ? prev.value : structuredClone(config.registry);
      return { base: config, value: typeof updater === 'function' ? updater(current) : updater };
    });
  }
  const [openRangeKey, setOpenRangeKey] = useState('');
  const dirty = JSON.stringify(draft) !== JSON.stringify(config.registry);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  let validation = ''; try { normalizeTaxonomy(draft); } catch (e) { validation = e.message; }
  function update(field, index, patch) { setDraft(d => ({ ...d, [field]: d[field].map((r, i) => i === index ? { ...r, ...patch } : r) })); }
  function add(field, zh = '', en = '') {
    const key = `${field === 'categories' ? 'cat' : 'mat'}_${crypto.randomUUID().replaceAll('-', '').slice(0,24)}`;
    setDraft(d => ({ ...d, [field]: [...d[field], { key, zh, en, active: true, ...(field === 'materials' ? { fontPreset: 'default', texture: '' } : {}) }] }));
  }
  function move(field, index, offset) { setDraft(d => { const rows = [...d[field]]; [rows[index], rows[index + offset]] = [rows[index + offset], rows[index]]; return { ...d, [field]: rows }; }); }
  return <div className="f-taxonomy">
    <div className="f-title"><div><p>FACTORY CLASSIFICATION</p><h1>品类与材质管理</h1><span>统一管理录入、筛选、结构统计及产品手册使用的分类。</span></div><button className="f-button" disabled={busy || dirty} onClick={onRefresh}>刷新配置</button></div>
    <p className="f-help">修改在保存后生效。停用后不供新产品选择，原有产品仍可编辑、统计和出册；已使用的选项不能删除。每类最多 50 项。</p>
    {['categories', 'materials'].map(field => {
      const material = field === 'materials', name = material ? '材质' : '品类', rows = draft[field];
      return <section className={`f-panel f-section${material ? '' : ' f-taxonomy-categories'}`} key={field} aria-label={`${name}管理`}>
        <div className="f-title"><h2>{name}管理</h2><div className="f-actions">
          {!material && !factoryNumberingEnabled(draft) && <button className="f-button" disabled={busy || !!validation || rows.length > 46} onClick={() => setDraft(seedFactoryNumbering(draft))}>填入 ROVON 初始号段</button>}
          <button className="f-button" disabled={busy || rows.length >= 50} onClick={() => add(field)}><Plus size={16} />新增{name}</button>
        </div></div>
        <p className="f-help">{material ? '名称由你自由填写。新材质默认使用通用字体与配色，无纹理也可出册；上传纹理后自动裁切，保存后生效。配色在品牌与模板设置中调整。' : '一个品类可分配多个号段。新增产品使用该品类的当前发号段。'}</p>
        {material ? <p className="f-help" id="f-taxonomy-texture-help">横图、竖图或方图均可，自动裁成页眉纹理条。建议上传清晰的材质近景。</p> : <div className="f-taxonomy-category-head" aria-hidden="true">
          {['中文名称', '英文名称', '货号缩写', '已分配号段', '当前发号段', '状态与操作'].map(label => <span key={label}>{label}</span>)}
        </div>}
        <fieldset disabled={busy} className={`f-taxonomy-rows f-taxonomy-rows--${field}`}>{rows.map((row,index) => {
          const count = products.filter(p => p[material ? 'material' : 'category'] === row.key).length;
          const referenced = !material && Object.values(templates?.[row.key] || {}).some(Boolean);
          const updateRow = patch => update(field,index,patch);
          const expanded = !material && openRangeKey === row.key;
          const names = <>
            <label className="f-field f-taxonomy-name"><span className="f-taxonomy-cell-label">中文名称</span><input aria-label={`${name}中文名称 ${row.key}`} maxLength={30} value={row.zh} onChange={e => updateRow({zh:e.target.value})} /></label>
            <label className="f-field f-taxonomy-name"><span className="f-taxonomy-cell-label">英文名称</span><input aria-label={`${name}英文名称 ${row.key}`} maxLength={64} value={row.en} onChange={e => updateRow({en:e.target.value})} /></label>
          </>;
          return <article key={row.key} className={`f-taxonomy-row f-taxonomy-row--${material ? 'material' : 'category'}`}>
            {material ? <div className="f-grid">{names}
              <label className="f-field">字体组合<select aria-label={`材质字体 ${row.key}`} value={row.fontPreset} onChange={e => updateRow({fontPreset:e.target.value})}>{FONT_PRESETS.map(p => <option key={p.key} value={p.key}>{p.zh}</option>)}</select></label>
              <FactoryTextureEditor value={row.texture} material={row.zh || row.key} busy={busy} showHelp={false} helpId="f-taxonomy-texture-help" onChange={texture => updateRow({texture})} onBusy={onBusy} />
            </div> : <>{names}<CategoryNumbering row={row} expanded={expanded} toggle={() => setOpenRangeKey(expanded ? '' : row.key)} update={updateRow} /></>}
            <TaxonomyActions row={row} name={name} count={count} referenced={referenced} compact={!material}
              update={updateRow} moveRow={offset => move(field,index,offset)} atStart={index === 0} atEnd={index === rows.length-1}
              removeDisabled={!!count || referenced || rows.length === 1}
              remove={() => setDraft(d => ({...d,[field]:d[field].filter(r => r.key !== row.key)}))} />
            {expanded && <CategoryRangeEditor row={row} categories={rows} update={updateRow} />}
          </article>;
        })}</fieldset>
      </section>;
    })}
    {validation && <p role="alert" className="f-filter-error">{validation}</p>}
    <section className="f-panel f-section" aria-label="尾货品类管理">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>尾货品类</h2>
        <button className="f-button" disabled={busy || draft.clearanceCategories.length >= 50} onClick={() => add('clearanceCategories')}><Plus size={16}/>新增尾货品类</button>
      </div>
      <p className="f-help">供尾货入库、订单和单据选款使用，不占工厂号段。原有尾货沿用女包品类。已保存的品类可停用。</p>
      <fieldset disabled={busy}>{draft.clearanceCategories.map((row,i) => (
        <div key={row.key} className="mt-3 flex flex-wrap items-end gap-3">
          <label className="f-field">中文名称<input maxLength={30} value={row.zh} onChange={e => update('clearanceCategories',i,{zh:e.target.value})}/></label>
          <label className="f-field">英文名称<input maxLength={64} value={row.en} onChange={e => update('clearanceCategories',i,{en:e.target.value})}/></label>
          <label className="flex h-10 items-center gap-2"><input type="checkbox" checked={row.active} onChange={e => update('clearanceCategories',i,{active:e.target.checked})}/>启用</label>
          {!config.registry.clearanceCategories.some(c => c.key === row.key) && <button className="f-button" onClick={() => setDraft(d => ({...d,clearanceCategories:d.clearanceCategories.filter(c => c.key !== row.key)}))}>移除</button>}
        </div>
      ))}</fieldset>
    </section>
    <div className="f-taxonomy-save"><div className="f-panel f-actions"><button className="f-button primary" disabled={busy || !dirty || !!validation} onClick={() => onSave(normalizeTaxonomy(draft))}>保存品类与材质</button><button className="f-button" disabled={busy || !dirty} onClick={() => setDraft(structuredClone(config.registry))}>放弃修改</button><span>{dirty ? '有未保存修改' : '分类配置已同步'}</span></div></div>
    <p className="f-help">纹理仅作为装饰参考，不代表产品实物材质。男／女／中性／未设置在产品录入中逐款选择。</p>
  </div>;
}

function TaxonomyActions({ row, name, count, referenced, compact, update, moveRow, atStart, atEnd, removeDisabled, remove }) {
  const removeLabel = `删除${row.zh || name}`;
  return <div className={`f-actions f-taxonomy-actions${compact ? ' f-category-actions' : ''}`}>
    <label><input type="checkbox" aria-label={`启用${name} ${row.key}`} checked={row.active} onChange={e => update({active:e.target.checked})} />启用</label>
    <span className="f-help f-taxonomy-linked" title={`${count} 款关联`}>{count} 款{compact ? '' : '关联'}{referenced ? ' · 有模板' : ''}</span>
    <button type="button" className="f-button" aria-label={`${name}上移 ${row.key}`} title="上移" disabled={atStart} onClick={() => moveRow(-1)}><ArrowUp size={14}/></button>
    <button type="button" className="f-button" aria-label={`${name}下移 ${row.key}`} title="下移" disabled={atEnd} onClick={() => moveRow(1)}><ArrowDown size={14}/></button>
    <button type="button" className="f-button danger" aria-label={removeLabel} title={removeLabel} disabled={removeDisabled} onClick={remove}>{compact ? <Trash2 size={14}/> : removeLabel}</button>
  </div>;
}

function CategoryNumbering({ row, expanded, toggle, update }) {
  const ranges = row.skuRanges || [];
  return <>
    <label className="f-field f-category-number-field"><span className="f-taxonomy-cell-label">货号缩写</span><input aria-label={`${row.zh || row.key}货号缩写`} value={row.skuPrefix || ''} maxLength={6} placeholder="如 SC" onChange={e => update({ skuPrefix: e.target.value.toUpperCase() })} /></label>
    <div className="f-field f-category-number-field f-category-ranges">
      <span className="f-taxonomy-cell-label">已分配号段</span>
      <button type="button" className="f-category-range-trigger" aria-label={`${row.zh || row.key}调整号段，当前${ranges.join('、') || '未分配'}`} aria-expanded={expanded} aria-controls={`category-ranges-${row.key}`} onClick={toggle}>
        <span className="f-category-range-list">{ranges.length ? ranges.map(digit => <span className="f-category-range-tag" key={digit}>{digit}</span>) : <span>未分配</span>}</span>
        <span className="f-category-range-edit">{expanded ? '收起' : '调整'}<ChevronDown size={13} aria-hidden="true" /></span>
      </button>
    </div>
    <label className="f-field f-category-number-field"><span className="f-taxonomy-cell-label">当前发号段</span><select aria-label={`${row.zh || row.key}当前发号段`} value={row.skuActiveRange ?? ''} disabled={!ranges.length} onChange={e => update({ skuActiveRange: Number(e.target.value) })}>
      {!ranges.length && <option value="">待分配</option>}{ranges.map(n => <option value={n} key={n}>{n}001–{n}999</option>)}
    </select></label>
  </>;
}

function CategoryRangeEditor({ row, categories, update }) {
  const ranges = row.skuRanges || [];
  function changeRange(digit, checked) {
    const skuRanges = checked ? [...ranges, digit].sort() : ranges.filter(n => n !== digit);
    update({ skuRanges, skuActiveRange: skuRanges.includes(row.skuActiveRange) ? row.skuActiveRange : skuRanges[0] ?? null });
  }
  return <fieldset className="f-category-range-editor" id={`category-ranges-${row.key}`}>
    <legend>分配号段首位</legend>
    <div className="f-category-range-options">{Array.from({ length: 9 }, (_, i) => i + 1).map(digit => {
      const owner = categories.find(c => c.key !== row.key && c.skuRanges?.includes(digit));
      return <label key={digit} title={owner ? `已分配给${owner.zh || owner.key}` : `${digit}001–${digit}999`}>
        <input type="checkbox" aria-label={`号段 ${digit}${owner ? `，已分配给${owner.zh || owner.key}` : ''}`} checked={ranges.includes(digit)} disabled={!!owner} onChange={e => changeRange(digit, e.target.checked)} />{digit}
      </label>;
    })}</div>
    <p className="f-help">灰色号段已分配给其他品类。</p>
  </fieldset>;
}
