'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Plus, RefreshCw, Settings2, X } from 'lucide-react';
import { factoryProductLabel, factoryVariantLabel } from '@/lib/catalog/factorySku';
import { factoryGender } from '@/lib/catalog/factoryCatalog';
import { analyticsDimensions, categoryPriceBands, defaultAnalyticsFilters, filterAnalyticsProducts, listedFactoryProducts, normalizePriceBands, priceBandLabel, quoteInfo, share } from '@/lib/catalog/factoryAnalytics';

const label = (options, key) => options.find(o => o.key === key)?.zh || key;
const countBy = (items, key, value) => items.filter(r => key === 'gender' ? r.gender === value : r.p[key] === value);
const priceText = value => value === null ? '未定价' : `¥${value.toFixed(2)}`;

export default function FactoryAnalytics({ products, config, registry, busy, onSave, onRefresh, onEdit, onDirty }) {
  const [filters, setFilters] = useState(defaultAnalyticsFilters);
  const [view, setView] = useState('price');
  const [drill, setDrill] = useState(null), [page, setPage] = useState(0);
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(() => structuredClone(config.priceBands));
  const [editCategory, setEditCategory] = useState('travel');
  const detailsRef = useRef(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(config.priceBands);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => { setDraft(structuredClone(config.priceBands)); }, [config]);
  const base = useMemo(() => listedFactoryProducts(products), [products]);
  const dims = useMemo(() => analyticsDimensions(base, registry), [base, registry]);
  useEffect(() => { if (!dims.categories.some(c => c.key === editCategory)) setEditCategory(dims.categories[0].key); }, [dims.categories, editCategory]);
  const selection = useMemo(() => {
    try { return { items: filterAnalyticsProducts(products, filters, config.priceBands, registry), error: '' }; }
    catch (e) { return { items: [], error: e.message }; }
  }, [products, filters, config.priceBands, registry]);
  const records = useMemo(() => selection.items.map(p => ({ p, gender: factoryGender(p), info: quoteInfo(p, config.priceBands) })), [selection.items, config.priceBands]);
  const categories = dims.categories.filter(c => !filters.category || c.key === filters.category);
  const materials = dims.materials.filter(m => !filters.material || m.key === filters.material);
  const maxBands = Math.max(1, ...categories.map(c => categoryPriceBands(config.priceBands, c.key).length));
  const priceNames = [...new Set(categories.flatMap(c => categoryPriceBands(config.priceBands, c.key).map(b => b.label)))];
  const rows = view === 'materialPrice'
    ? categories.flatMap(c => materials.map(m => ({ key: `${c.key}:${m.key}`, category: c.key, material: m.key, title: `${c.zh} · ${m.zh}`, items: records.filter(r => r.p.category === c.key && r.p.material === m.key) })))
    : categories.map(c => ({ key: c.key, category: c.key, title: c.zh, items: records.filter(r => r.p.category === c.key) }));
  const priceView = view === 'price' || view === 'materialPrice';
  const columns = priceView ? Array.from({ length: maxBands }, (_, i) => ({ key: i, zh: `价格段 ${i + 1}` })).concat([{ key: -1, zh: '未定价' }]) : view === 'material' ? dims.materials : dims.genders;
  const details = drill ? records.filter(drill.matches) : [];
  const currentPage = Math.min(page, Math.max(0, Math.ceil(details.length / 24) - 1));
  let draftError = '';
  try { normalizePriceBands(draft, registry); } catch (e) { draftError = e.message; }
  function changeFilters(patch) { setFilters(f => ({ ...f, ...patch })); setDrill(null); setPage(0); }
  function showDetails(title, matches) {
    setDrill({ title, matches }); setPage(0);
    requestAnimationFrame(() => detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
  function setBands(rows) { setDraft(d => ({ ...d, [editCategory]: rows })); }
  function editBand(i, patch) {
    const rows = structuredClone(categoryPriceBands(draft, editCategory)); rows[i] = { ...rows[i], ...patch };
    if ('max' in patch && rows[i + 1]) rows[i + 1].min = patch.max;
    setBands(rows);
  }
  function addBand() {
    const rows = structuredClone(categoryPriceBands(draft, editCategory));
    const next = Math.min(999999, (Number(rows.at(-1).min) || 0) + 10); rows.at(-1).max = next;
    let n = rows.length + 1; while (rows.some(r => r.label === `价格段${n}`)) n++;
    setBands([...rows, { label: `价格段${n}`, min: next, max: null }]);
  }
  function removeBand(i) {
    const rows = structuredClone(categoryPriceBands(draft, editCategory)); rows.splice(i, 1);
    rows[0].min = 0; rows.forEach((r, j) => { r.max = rows[j + 1]?.min ?? null; }); setBands(rows);
  }
  async function saveBands() {
    const saved = await onSave(normalizePriceBands(draft, registry));
    if (saved) { setDraft(structuredClone(saved.priceBands)); setDrill(null); }
  }
  const total = records.length;
  return <div className="f-analytics">
    <div className="f-title"><div><p>FACTORY COLLECTION INSIGHTS</p><h1>工厂产品结构统计</h1><span>查看当前上架款式，发现品类、材质与价格结构中的空缺。</span></div><div className="f-actions"><button className="f-button" disabled={busy || dirty} onClick={onRefresh}><RefreshCw size={16} />刷新数据</button><button className="f-button" aria-expanded={editing} disabled={busy} onClick={() => setEditing(v => !v)}><Settings2 size={16} />设置品类价格段{dirty ? '（未保存）' : ''}</button></div></div>
    <p className="f-help">只含上架产品；一款计一次，按最低有效人民币报价归档。下架、删除及待完成删除均不计入。历史未标注属性的款式按已确认的男款显示。</p>
    {config.isExample && <div className="f-analytics-example" role="status">当前价格段是可调整的示例，并非市场标准。请按各品类的实际价格承载能力设置并保存。</div>}
    {!!config.unconfiguredCategories?.length && <div className="f-analytics-example" role="status">{dims.categories.filter(c => config.unconfiguredCategories.includes(c.key)).map(c => c.zh).join('、')}尚未设置价格段，暂按“全部价格”统计；可在“设置品类价格段”中调整。</div>}
    {editing && <section className="f-panel f-section f-band-editor" aria-label="品类价格段设置">
      <div className="f-title"><div><h2>品类价格段设置</h2><p className="f-help">每个品类独立设置 1–8 段；下限包含、上限不包含，末段不限上限。</p></div><button className="f-button" disabled={busy} onClick={() => setEditing(false)} aria-label="收起价格段设置"><X size={16} /></button></div>
      <Choice label="设置品类" value={editCategory} options={dims.categories} onChange={setEditCategory} disabled={busy} />
      <fieldset disabled={busy} className="f-band-rows">{categoryPriceBands(draft, editCategory).map((b, i, all) => <div className="f-band-row" key={i}>
        <label className="f-field">第 {i + 1} 段名称<input aria-label={`第${i + 1}段名称`} value={b.label} maxLength={16} onChange={e => editBand(i, { label: e.target.value })} /></label>
        <label className="f-field">下限（含，元）<input value={b.min} readOnly aria-label={`第${i + 1}段下限`} /></label>
        <label className="f-field">上限（不含，元）{i === all.length - 1 ? <input value="不限" readOnly /> : <input aria-label={`第${i + 1}段上限`} inputMode="decimal" value={b.max} onChange={e => editBand(i, { max: e.target.value })} />}</label>
        <button className="f-button" disabled={all.length === 1} onClick={() => removeBand(i)} aria-label={`移除第${i + 1}段`}>移除</button>
      </div>)}</fieldset>
      {draftError && <p className="f-filter-error" role="alert">{draftError}</p>}
      <div className="f-actions"><button className="f-button" disabled={busy || categoryPriceBands(draft, editCategory).length >= 8} onClick={addBand}><Plus size={15} />增加价格段</button><button className="f-button" disabled={busy || !dirty} onClick={() => setDraft(structuredClone(config.priceBands))}>放弃修改</button><button className="f-button primary" disabled={busy || !!draftError || (!dirty && !config.isExample)} onClick={saveBands}>保存价格段</button></div>
      <p className="f-help">修改后的统计在保存成功后生效，不修改产品原价、汇率或手册模板。未保存时刷新数据不可用。</p>
    </section>}
    <section className="f-panel f-section" aria-label="统计组合筛选"><div className="f-analytics-filters">
      <Choice label="品类" value={filters.category} options={dims.categories} all="全部品类" disabled={busy} onChange={v => changeFilters({ category: v })} />
      <Choice label="材质" value={filters.material} options={dims.materials} all="全部材质" disabled={busy} onChange={v => changeFilters({ material: v })} />
      <Choice label="款式适用" value={filters.gender} options={dims.genders} all="全部款式" disabled={busy} onChange={v => changeFilters({ gender: v })} />
      <label className="f-field">最低起价（元）<input aria-label="统计最低起价" inputMode="decimal" placeholder="不限" disabled={busy} value={filters.priceMin} onChange={e => changeFilters({ priceMin: e.target.value })} /></label>
      <label className="f-field">最高起价（元）<input aria-label="统计最高起价" inputMode="decimal" placeholder="不限" disabled={busy} value={filters.priceMax} onChange={e => changeFilters({ priceMax: e.target.value })} /></label>
      <label className="f-field">货号／名称<input aria-label="统计搜索货号或名称" disabled={busy} placeholder="搜索款式" value={filters.search} onChange={e => changeFilters({ search: e.target.value })} /></label>
    </div><div className="f-actions"><button className="f-button" disabled={busy} onClick={() => changeFilters(defaultAnalyticsFilters())}>重置统计筛选</button><p className="f-help">临时价格范围包含两端，仅筛选起价；与手册的“任一规格命中”筛选用途不同。</p></div>
      {selection.error ? <p className="f-filter-error" role="alert">{selection.error}</p> : <p className="f-result" data-testid="analytics-scope">当前筛选 <strong>{total}</strong> 款 ／ 全部上架 <strong>{base.length}</strong> 款。分布占比以当前筛选款数为分母。</p>}
    </section>
    <div className="f-stat-cards">
      {[['当前筛选款数', total, '查看全部匹配款式', () => true], ['男款', records.filter(r => r.gender === 'male').length, '当前筛选内的男款', r => r.gender === 'male'], ['女款', records.filter(r => r.gender === 'female').length, '当前筛选内的女款', r => r.gender === 'female'], ['报价待完善', records.filter(r => r.info.incomplete).length, '含完全未定价及部分尺寸缺价', r => r.info.incomplete], ['跨价格段', records.filter(r => r.info.crossBand).length, '不同尺寸报价跨越本品类分段', r => r.info.crossBand]].map(([title, count, text, matches]) => <button className="f-panel f-stat-card" key={title} onClick={() => showDetails(title, matches)}><span>{title}</span><strong>{count}<small>款</small></strong><small>{text}</small></button>)}
    </div>
    {!total && !selection.error && <div className="f-panel f-empty"><BarChart3 size={30} /><h3>{base.length ? '当前筛选没有匹配款式' : '暂无上架工厂产品'}</h3><p>{base.length ? '调整品类、材质、款式或起价范围。' : '上架产品后，这里会自动展示结构统计。'}</p></div>}
    <div className="f-distribution-grid">
      <Distribution title="品类分布" total={total} rows={dims.categories.map(c => ({ ...c, count: countBy(records, 'category', c.key).length, matches: r => r.p.category === c.key }))} onSelect={showDetails} />
      <Distribution title="材质分布" total={total} rows={dims.materials.map(m => ({ ...m, count: countBy(records, 'material', m.key).length, matches: r => r.p.material === m.key }))} onSelect={showDetails} />
      <Distribution title="款式适用分布" total={total} rows={dims.genders.map(g => ({ ...g, count: countBy(records, 'gender', g.key).length, matches: r => r.gender === g.key }))} onSelect={showDetails} />
      <Distribution title="价格段分布" total={total} note="同名价格段按各品类自身金额归档；具体金额见下表。" rows={[...priceNames.map(name => ({ key: name, zh: name, matches: r => categoryPriceBands(config.priceBands, r.p.category)[r.info.band]?.label === name, count: records.filter(r => categoryPriceBands(config.priceBands, r.p.category)[r.info.band]?.label === name).length })), { key: '__unpriced', zh: '未定价', matches: r => r.info.min === null, count: records.filter(r => r.info.min === null).length }]} onSelect={showDetails} />
    </div>
    <section className="f-panel f-section"><div className="f-title"><div><h2>结构交叉表</h2><p className="f-help">格子显示款数及占本行的比例。颜色越深，集中度越高；不代表超标。点击格子查看款式。</p></div></div>
      <div className="f-analytics-tabs" role="group" aria-label="选择交叉表">{[['price', '品类 × 价格段'], ['materialPrice', '材质 × 价格段'], ['material', '品类 × 材质'], ['gender', '品类 × 男／女款']].map(([key, name]) => <button className={'f-button ' + (view === key ? 'selected' : '')} key={key} aria-pressed={view === key} onClick={() => setView(key)}>{name}</button>)}</div>
      {view === 'materialPrice' && <p className="f-help">每行按品类与材质组合统计，价格段沿用该品类的设置。</p>}
      <div className="f-table-wrap"><table className="f-table f-structure-table"><thead><tr><th>{view === 'materialPrice' ? '品类／材质' : '品类'}</th>{columns.map(c => <th key={c.key}>{c.zh}</th>)}<th>合计</th></tr></thead><tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.title}</th>{columns.map(col => {
        const band = priceView && col.key !== -1 ? categoryPriceBands(config.priceBands, row.category)[col.key] : null;
        if (priceView && col.key !== -1 && !band) return <td key={col.key}>—</td>;
        const matches = r => r.p.category === row.category && (!row.material || r.p.material === row.material) && (priceView ? r.info.band === col.key : view === 'material' ? r.p.material === col.key : r.gender === col.key);
        const count = row.items.filter(matches).length;
        const title = `${row.title} · ${band ? `${band.label}（${priceBandLabel(band)}）` : col.zh}`;
        return <td key={col.key}><button className="f-structure-cell" aria-label={`${title}，${count}款`} disabled={!count} style={{ background: `rgba(37,99,235,${count ? 0.06 + 0.22 * count / row.items.length : 0.025})` }} onClick={() => showDetails(title, matches)}>{band && <span>{band.label}<small>{priceBandLabel(band)}</small></span>}<strong>{count}<small>款</small></strong><small>{share(count, row.items.length)}</small></button></td>;
      })}<td><strong>{row.items.length}</strong> 款</td></tr>)}</tbody></table></div>
    </section>
    {drill && <section className="f-panel f-section f-analytics-details" ref={detailsRef} aria-label="统计款式明细"><div className="f-title"><div><h2>{drill.title}</h2><p className="f-help" data-testid="analytics-detail-count">匹配 {details.length} 款，保留全部尺寸与报价。</p></div><button className="f-button" onClick={() => setDrill(null)}><X size={16} />关闭明细</button></div>
      <div className="f-detail-grid">{details.slice(currentPage * 24, currentPage * 24 + 24).map(({ p, gender, info }) => <article className="f-detail-card" key={p.id}>
        {p.mainImage ? <img loading="lazy" src={`/api/catalog/factory/images?url=${encodeURIComponent(p.mainImage)}`} alt={`${p.sku || '产品'}主图`} /> : <div className="f-detail-image-empty">待补主图</div>}
        <div><strong>{factoryProductLabel(p, registry)}</strong><small>{label(dims.categories, p.category)} · {label(dims.materials, p.material)} · {label(dims.genders, gender)}</small><p>起价 {priceText(info.min)}</p>
          {(p.variants || []).map((v, i) => <small key={i}>{factoryVariantLabel(p, v) || `尺寸 ${i + 1}`}：{priceText(v.priceCny !== null && v.priceCny !== undefined && Number(v.priceCny) > 0 ? Number(v.priceCny) : null)}</small>)}
          {(info.crossBand || info.incomplete) && <p className="f-help">{info.crossBand ? '跨价格段 ' : ''}{info.incomplete ? '报价待完善' : ''}</p>}
          <button className="f-button" disabled={busy} onClick={() => onEdit(p)}>查看／编辑产品</button>
        </div>
      </article>)}</div>
      {!details.length && <p className="f-help">该组合当前没有匹配款式。</p>}
      {details.length > 24 && <div className="f-actions f-detail-pages"><button className="f-button" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>上一页</button><span>第 {currentPage + 1} ／ {Math.ceil(details.length / 24)} 页</span><button className="f-button" disabled={(currentPage + 1) * 24 >= details.length} onClick={() => setPage(currentPage + 1)}>下一页</button></div>}
    </section>}
  </div>;
}
function Choice({ label: name, value, options, all, disabled, onChange }) {
  return <label className="f-field">{name}<select aria-label={name} disabled={disabled} value={value} onChange={e => onChange(e.target.value)}>{all && <option value="">{all}</option>}{options.map(o => <option key={o.key} value={o.key}>{o.zh}</option>)}</select></label>;
}
function Distribution({ title, rows, total, note, onSelect }) {
  return <section className="f-panel f-section f-distribution"><h2>{title}</h2>{rows.map(r => <button className="f-distribution-row" key={r.key} disabled={!r.count} onClick={() => onSelect(`${title} · ${r.zh}`, r.matches)}><span>{r.zh}</span><strong>{r.count} 款<small>{share(r.count, total)}</small></strong><div className="f-distribution-track"><i style={{ width: share(r.count, total) }} /></div></button>)}{note && <p className="f-help">{note}</p>}</section>;
}
