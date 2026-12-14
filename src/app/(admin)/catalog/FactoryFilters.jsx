'use client';
import { FACTORY_GENDERS, PRICE_MATCH_NOTICE, defaultFactoryFilters } from '@/lib/catalog/factoryCatalog';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';

export default function FactoryFilters({ value, onChange, disabled, error, summary, registry, categoryCounts }) {
  const { categories: FACTORY_CATEGORIES, materials: MATERIALS } = taxonomyOf(registry);
  const update = patch => onChange({ ...value, ...patch });
  const perCategory = !value.category && value.priceMode === 'perCategory';
  const changePriceMode = priceMode => update({ priceMode, categoryPrices: priceMode === 'perCategory' && value.categoryPrices == null ? Object.fromEntries(FACTORY_CATEGORIES.map(c => [c.key, { enabled: true, priceMin: value.priceMin ?? '', priceMax: value.priceMax ?? '' }])) : value.categoryPrices });
  const updateRow = (key, patch) => update({ categoryPrices: { ...value.categoryPrices, [key]: { ...value.categoryPrices?.[key], ...patch } } });
  return <fieldset disabled={disabled} className="f-combo-filters">
    <div className="f-filter-inputs">
      <label className="f-field">品类筛选<select value={value.category} onChange={e => update({ category: e.target.value })}><option value="">全部品类</option>{FACTORY_CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.zh}</option>)}</select></label>
      {!perCategory && <><label className="f-field">最低价（CNY）<input type="text" inputMode="decimal" aria-invalid={!!error} placeholder="不限" value={value.priceMin ?? ''} onChange={e => update({ priceMin: e.target.value })} /></label>
      <label className="f-field">最高价（CNY）<input type="text" inputMode="decimal" aria-invalid={!!error} placeholder="不限" value={value.priceMax ?? ''} onChange={e => update({ priceMax: e.target.value })} /></label></>}
      <button className="f-button" onClick={() => onChange({ ...value, ...defaultFactoryFilters(registry) })}>重置筛选</button>
    </div>
    {!value.category && <div className="f-material-filters f-price-mode" role="group" aria-label="价格筛选方式"><span>价格筛选</span><label><input type="radio" name="factory-price-mode" checked={!perCategory} onChange={() => changePriceMode('uniform')} />统一价格</label><label><input type="radio" name="factory-price-mode" checked={perCategory} onChange={() => changePriceMode('perCategory')} />按品类分别设价</label></div>}
    {perCategory && <div className="f-category-prices" role="group" aria-label="各品类价格区间">
      <div className="f-category-price-toolbar"><label><input type="checkbox" aria-label="全选参与品类" checked={FACTORY_CATEGORIES.every(c => value.categoryPrices?.[c.key]?.enabled)} onChange={e => update({ categoryPrices: Object.fromEntries(FACTORY_CATEGORIES.map(c => [c.key, { priceMin: '', priceMax: '', ...value.categoryPrices?.[c.key], enabled: e.target.checked }])) })} />全选参与品类</label><span>仅导出勾选品类；价格留空表示该品类不限价。</span></div>
      {FACTORY_CATEGORIES.map(c => {
        const row = value.categoryPrices?.[c.key] || { enabled: false, priceMin: '', priceMax: '' };
        const count = error ? null : categoryCounts?.[c.key] ?? 0;
        return <div className={`f-category-price-row${row.enabled ? '' : ' off'}`} key={c.key}>
          <label className="f-category-price-name"><input type="checkbox" aria-label={`参与导出 ${c.zh}`} checked={row.enabled} onChange={e => updateRow(c.key, { ...row, enabled: e.target.checked })} />{c.zh}</label>
          <label className="f-field">最低价（CNY）<input aria-label={`${c.zh}最低价`} aria-invalid={row.enabled && !!error} inputMode="decimal" placeholder="不限" disabled={!row.enabled} value={row.priceMin ?? ''} onChange={e => updateRow(c.key, { priceMin: e.target.value })} /></label>
          <label className="f-field">最高价（CNY）<input aria-label={`${c.zh}最高价`} aria-invalid={row.enabled && !!error} inputMode="decimal" placeholder="不限" disabled={!row.enabled} value={row.priceMax ?? ''} onChange={e => updateRow(c.key, { priceMax: e.target.value })} /></label>
          <span className="f-category-price-count">{!row.enabled ? '未参与' : count === null ? '请检查价格' : count ? `匹配 ${count} 款` : '0 款 · 无匹配，跳过'}</span>
        </div>;
      })}
    </div>}
    <div className="f-material-filters"><span>材质多选</span><label><input type="checkbox" aria-label="全选材质" checked={value.materials.length === MATERIALS.length} onChange={e => update({ materials: e.target.checked ? MATERIALS.map(m => m.key) : [] })} />全选</label>{MATERIALS.map(m => <label key={m.key}><input type="checkbox" checked={value.materials.includes(m.key)} onChange={e => update({ materials: e.target.checked ? [...value.materials, m.key] : value.materials.filter(k => k !== m.key) })} />{m.key === 'pu' ? 'PU' : m.zh}</label>)}</div>
    <div className="f-material-filters" role="group" aria-label="款式适用多选"><span>款式适用</span><label><input type="checkbox" aria-label="全选款式适用" checked={value.genders.length === FACTORY_GENDERS.length} onChange={e => update({ genders: e.target.checked ? FACTORY_GENDERS.map(g => g.key) : [] })} />全选</label>{FACTORY_GENDERS.map(g => <label key={g.key}><input type="checkbox" checked={value.genders.includes(g.key)} onChange={e => update({ genders: e.target.checked ? [...value.genders,g.key] : value.genders.filter(k => k !== g.key) })} />{g.zh}</label>)}</div>
    {error ? <p className="f-filter-error" role="alert">{error}</p> : <p className="f-result f-filter-summary">{summary}</p>}
    <p className="f-help">{PRICE_MATCH_NOTICE} 价格上下限均包含在内，留空表示不限。</p>
  </fieldset>;
}
