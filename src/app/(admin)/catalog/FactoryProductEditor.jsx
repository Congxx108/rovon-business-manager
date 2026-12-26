'use client';
import { useState } from 'react';
import { Plus, Tag, X, ImagePlus } from 'lucide-react';
import { FACTORY_GENDERS, factoryGender, FEATURES, MAX_PRODUCT_TAGS, MAX_TAG_LENGTH, emptyVariant, productTags, usd } from '@/lib/catalog/factoryCatalog';
import { FEATURE_PATHS } from '@/lib/catalog/factoryFeatureIcons';
import { taxonomyOf, entryOptions } from '@/lib/catalog/factoryTaxonomy';
import { FACTORY_SPEC_TYPES, factoryNumberingEnabled, factoryOrderCode, factorySpecType, factorySpecsLocked, inferFactorySpecs, skuCatalogText, validFactorySpecs } from '@/lib/catalog/factorySku';
import { factoryImageSrc as imageSrc } from '@/lib/catalog/catalogAssetUrl';
const SPEC_CHOICES = [{ key: '', zh: '单规格' }, ...Object.entries(FACTORY_SPEC_TYPES).map(([key, type]) => ({ key, zh: type.zh }))];
const SPEC_MEASUREMENTS = [
  { key: 'l', label: 'L 长度（cm）' },
  { key: 'h', label: 'H 高度（cm）' },
  { key: 'w', label: 'W 宽度（cm）' },
  { key: 'weightKg', label: '重量（kg）', step: '0.001' }
];
const specHasValues = v => [v.l, v.h, v.w, v.weightKg, v.priceCny, v.image].some(value => value != null && value !== '');
function safeUsd(value, rate) { try { return usd(value, rate); } catch { return '汇率无效'; } }
/** @param {any} props */
export default function FactoryProductEditor({ draft, creatingProduct, settings, existingTags = [], dirty, busy, error, editorRef, closeEditor, change, variant, upload, save, moveColor }) {
  const [tagInput, setTagInput] = useState('');
  const currentTags = productTags(draft);
  function addTagsFromInput(raw) {
    const pieces = String(raw || '').split(/[,，、\n]/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!pieces.length) return;
    const next = [...currentTags];
    for (const p of pieces) {
      const clean = p.slice(0, MAX_TAG_LENGTH);
      if (clean && !next.includes(clean) && next.length < MAX_PRODUCT_TAGS) next.push(clean);
    }
    change('tags', next);
    setTagInput('');
  }
  function removeTag(tag) {
    change('tags', currentTags.filter(t => t !== tag));
  }
  const suggestedTags = (existingTags || []).filter(item => !currentTags.includes(item.tag)).slice(0, 16);
  const registry = taxonomyOf(settings);
  const FACTORY_CATEGORIES = entryOptions(registry.categories, draft.id ? draft.category : null), MATERIALS = entryOptions(registry.materials, draft.id ? draft.material : null);
  const numbering = factoryNumberingEnabled(registry), category = FACTORY_CATEGORIES.find(c => c.key === draft.category);
  const dual = draft.variants.length === 2, spec = factorySpecType(draft.variantType);
  const specsLocked = factorySpecsLocked(draft);
  const displaySku = numbering && draft.numbered ? skuCatalogText(draft, category) : '';
  const skuStatus = specsLocked ? '正式货号' : '已预留';
  const legacySku = numbering ? draft.legacySku || (!draft.numbered ? draft.sku : '') : '';
  const canIssue = !draft.numbered && category?.active && category?.skuActiveRange && MATERIALS.some(m => m.key === draft.material);
  function bindSpecs(type, rows, first = 0) {
    const mapped = rows.map((row, i) => {
      const next = { ...row };
      if (first) next.suffix = i === 0 ? first : 3 - first;
      else delete next.suffix;
      return next;
    });
    change('variantType', type);
    change('variants', first === 2 ? mapped.reverse() : mapped);
  }
  function changeSpecType(type) {
    if (!type) {
      const second = draft.variants[1];
      if (second && (second.name || specHasValues(second)) && !window.confirm('切换为单规格会保留第一张规格卡及其资料。确认移除第二张规格卡？')) return;
      bindSpecs('', [draft.variants[0]]);
      return;
    }
    const rows = dual ? draft.variants : [draft.variants[0], emptyVariant()];
    const inferred = inferFactorySpecs(rows);
    const containsData = rows.some(v => specHasValues(v) || (!draft.variantType && v.name));
    bindSpecs(type, rows, inferred?.variantType === type ? inferred.suffixes[0] : containsData ? 0 : 1);
  }
  return <div className="f-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeEditor(); }}><section ref={editorRef} role="dialog" aria-modal="true" aria-labelledby="editor-title" className="f-editor f-product-editor">
      <div className="f-editor-heading"><div>
        <h2 id="editor-title">{creatingProduct ? '新增产品' : '编辑产品'}</h2>
        <p>{dirty ? '有未保存修改' : '逐款维护 · 尺寸单位 cm'}</p>
      </div><button className="f-button" aria-label="关闭编辑面板" onClick={closeEditor} disabled={busy}><X size={18} /></button></div>
      <fieldset disabled={busy} className="f-editor-body"><div className="f-editor-top"><div className="f-editor-images"><h3>1　产品图片</h3>
        <div className="f-gallery">
          {draft.images.map((url, index) => <div key={url}>
            <img src={imageSrc(url)} alt={`产品图片 ${index + 1}`} />
            <button className={'f-button ' + (draft.mainImage === url ? 'primary' : '')} onClick={() => change('mainImage', url)}>{draft.mainImage === url ? '当前主图' : '设为主图'}</button>
            {index > 0 && <button type="button" className="f-button" aria-label={`将图片 ${index + 1} 前移`} onClick={() => {
              const images = [...draft.images];
              [images[index - 1], images[index]] = [images[index], images[index - 1]];
              change('images', images);
            }}>前移</button>}
            <button className="f-button" onClick={() => {
              change('images', draft.images.filter(x => x !== url));
              change('variants', draft.variants.map(v => v.image === url ? { ...v, image: '' } : v));
              if (draft.mainImage === url) change('mainImage', draft.images.find(x => x !== url) || '');
            }}>移除此图</button>
          </div>)}
          {draft.images.length < 8 && <label className="f-upload">
            <ImagePlus size={28} /><span>添加产品图片</span><small>可多选，最多补 {8 - draft.images.length} 张</small>
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={event => {
              const files = Array.from(event.target.files || []);
              event.target.value = '';
              void upload(files);
            }} />
          </label>}
        </div>
        <label className="f-field">图片留白调整<input type="range" min="0.65" max="1" step="0.05" value={draft.imageScale} onChange={e => change('imageScale', Number(e.target.value))} /><small>完整显示，缩小增加留白，不裁切图片。</small></label>
        </div><div className="f-editor-basics"><h3>2　固定货号与归类</h3>
        <div className="f-editor-identifiers">
          {numbering ? <div className="f-field">
            <label htmlFor="editor-product-sku">货号</label>
            <output id="editor-product-sku" tabIndex={-1} data-editor-sku className={`f-editor-sku-box${displaySku ? ' has-sku' : ''}`}>
              <strong>{displaySku || '待发号'}</strong>
              {displaySku && <small>{skuStatus}</small>}
            </output>
          </div> : <Field label="真实货号 SKU" value={draft.sku} maxLength={32} onChange={v => change('sku', v)} />}
          <Field label="产品名称" value={draft.title} onChange={v => change('title', v)} />
        </div>
        <div className="f-editor-classification">
          <Select label="产品品类" value={draft.category} onChange={v => change('category', v)} disabled={draft.numbered === true} options={FACTORY_CATEGORIES} />
          <Select label="材质" value={draft.material} onChange={v => change('material', v)} options={MATERIALS} /><Select label="款式适用" value={factoryGender(draft)} onChange={v => change('gender', v)} options={FACTORY_GENDERS} />
          <Field label="报关 HS 编码（选填，制单自动带出）" value={draft.hsCode || ''} maxLength={24} onChange={v => change('hsCode', v)} />
        </div>
        {legacySku && <p className="f-help">旧货号 {legacySku}</p>}
        {numbering && <p className="f-help">{draft.numbered
          ? (specsLocked ? '正式货号、品类和下单规格已锁定。' : '首次上架时，预留号和下单规格正式生效。')
          : (!category?.active || !category?.skuActiveRange ? '请在品类与材质管理配置该品类的发号段。' : `${category.skuPrefix} 使用 ${category.skuActiveRange} 号段。在面板底部点击「确认发号」。`)}</p>}
        </div></div>
        <h3>3　规格与报价</h3>
        {numbering && <>
          <fieldset className="f-spec-choices" disabled={specsLocked}>
            <legend>规格类型</legend>
            <div className="f-actions">{SPEC_CHOICES.map(({ key, zh }) => {
              const selected = key ? dual && draft.variantType === key : !dual;
              return <label key={zh} className={`f-spec-choice${selected ? ' selected' : ''}`}>
                <input type="radio" name="factory-spec-type" checked={selected} onChange={() => changeSpecType(key)} />{zh}
              </label>;
            })}</div>
          </fieldset>
          {dual && spec && !specsLocked && !validFactorySpecs(draft) && <div className="f-spec-remap">
            <Select label="第一条原规格对应" value="" onChange={value => { if (value) bindSpecs(draft.variantType, draft.variants, Number(value)); }} all="请核对已有尺寸与报价" options={spec.names.map((name, i) => ({ key: String(i + 1), zh: `-${i + 1} ${spec.labels[i]} ${name}` }))} />
          </div>}
        </>}
        {draft.variants.map((v, i) => <div className="f-variant" key={v.suffix || `draft-${i}`}>
          <div className="f-title">
            <strong>{spec && v.suffix ? `-${v.suffix} ${spec.labels[v.suffix - 1]} ${spec.names[v.suffix - 1]}` : dual ? `原规格 ${i + 1}` : '单规格'}{specsLocked && ` · ${factoryOrderCode(draft, v)}`}</strong>
            {i === 1 && !numbering && <button type="button" className="f-button" onClick={() => changeSpecType('')}>删除第二规格</button>}
          </div>
          {(!numbering || (dual && !v.suffix)) && <div className="f-variant-name"><Field label={dual ? '英文规格名' : '尺寸名称（可留空）'} value={v.name} maxLength={12} onChange={val => variant(i, 'name', val)} /></div>}
          <div className="f-variant-values">
            {SPEC_MEASUREMENTS.map(({ key, label, step }) =>
              <Field key={key} label={label} type="number" step={step} value={v[key]} onChange={val => variant(i, key, val)} />
            )}
            <Field label="人民币单价 CNY / pc" type="number" value={v.priceCny} onChange={val => variant(i, 'priceCny', val)} />
            <Field label="参考成本 CNY（内部核算）" type="number" step="0.01" value={v.costCny ?? ''} onChange={val => variant(i, 'costCny', val)} />
            <Field label="默认装箱件数 pcs / 箱" type="number" step="1" value={v.pcsPerCarton ?? ''} onChange={val => variant(i, 'pcsPerCarton', val)} />
            <label className="f-field">美元单价 USD / pc
              <output className={`f-variant-quote${Number(v.priceCny) > 0 ? ' has-price' : ''}`}>{Number(v.priceCny) > 0 ? safeUsd(v.priceCny, settings?.exchangeRate) : '待填写人民币'}</output>
            </label>
          </div>
          {draft.images.length > 1 && <Select label="可选规格图片（标准卡片仍使用主图）" value={v.image || ''} onChange={val => variant(i, 'image', val)} all="共用主图" options={draft.images.map((url, j) => ({ key: url, zh: `图片 ${j + 1}` }))} />}
        </div>)}
        {!dual && !numbering && <button type="button" className="f-button" onClick={() => change('variants', [...draft.variants, emptyVariant()])}><Plus size={15} />添加第二规格</button>}
        {dual && specsLocked && <div className="f-actions f-spec-order"><button type="button" className="f-button" onClick={() => change('variants', [...draft.variants].reverse())}>交换手册展示顺序</button></div>}
        <h3>4　实际可供颜色</h3><div className="f-color-options">{settings?.colors.map(c => <label key={c.key}><input type="checkbox" checked={draft.colors.includes(c.key)} onChange={e => change('colors', e.target.checked ? [...draft.colors, c.key] : draft.colors.filter(x => x !== c.key))} /><span className="f-dot" style={{ background: c.hex }} />{c.zh} <small>{c.en}</small></label>)}</div><div className="f-color-order">{draft.colors.map((key, i) => <span key={key}>{settings.colors.find(c => c.key === key)?.en}<button aria-label={`${key} 前移`} disabled={i === 0} onClick={() => moveColor(i, -1)}>↑</button><button aria-label={`${key} 后移`} disabled={i === draft.colors.length - 1} onClick={() => moveColor(i, 1)}>↓</button></span>)}</div>
        <h3>5　功能特点（可选，最多一条）</h3><div className="f-field"><span>常用特点 / 图标</span><div className="f-feature-options">{FEATURES.filter(f => !f.legacy || f.key === draft.feature.icon).map(f => <button type="button" key={f.key} className={'f-button f-feature-option ' + (draft.feature.icon === f.key ? 'selected' : '')} aria-pressed={draft.feature.icon === f.key} onClick={() => change('feature', { icon: f.key, text: f.en })}><svg viewBox="-1 -4 28 32" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d={FEATURE_PATHS[f.key]} /></svg>{f.zh}</button>)}</div></div><Field label="简短英文功能（最多 40 字符）" value={draft.feature.text} maxLength={40} onChange={v => change('feature', { ...draft.feature, text: v })} /><p className="f-help">只选择实际具备的功能，防泼水不等同于防水；留空时不输出图标与文字。</p>
        <h3>6　目录状态与商业标签</h3>
        <div className="flex flex-col gap-2">
          <label><input type="checkbox" checked={draft.listed} onChange={e => change('listed', e.target.checked)} /> 纳入产品目录（可随时下架，资料保留）</label>
          <label><input type="checkbox" checked={draft.isBestSeller === true} onChange={e => change('isBestSeller', e.target.checked)} /> 设为 Best Seller（在客户画册展示主推角标）</label>
        </div>
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Tag size={13} className="text-indigo-600" />
              商业货盘标签（仅内部画册选品用，客户不可见）
            </span>
            <span className="text-[11px] text-slate-400 tabular-nums">{currentTags.length} / {MAX_PRODUCT_TAGS}</span>
          </div>
          {currentTags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {currentTags.map(tag => (
                <span key={tag} className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-900">
                  {tag}
                  <button type="button" aria-label={`移除标签 ${tag}`} onClick={() => removeTag(tag)} className="text-indigo-500 hover:text-indigo-900">
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="mt-2.5 flex gap-2">
            <input
              type="text"
              maxLength={MAX_TAG_LENGTH * 2}
              placeholder="输入标签后按回车，如：非洲跑量、广交会新品、欧美商超"
              value={tagInput}
              onChange={e => setTagInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTagsFromInput(tagInput);
                }
              }}
              className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
            />
            <button
              type="button"
              disabled={!tagInput.trim() || currentTags.length >= MAX_PRODUCT_TAGS}
              onClick={() => addTagsFromInput(tagInput)}
              className="f-button f-button-sm"
            >
              <Plus size={13} />添加
            </button>
          </div>
          {suggestedTags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500">已有标签：</span>
              {suggestedTags.map(item => (
                <button
                  key={item.tag}
                  type="button"
                  disabled={currentTags.length >= MAX_PRODUCT_TAGS}
                  onClick={() => addTagsFromInput(item.tag)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-900"
                >
                  + {item.tag}
                </button>
              ))}
            </div>
          )}
        </div>
      </fieldset><div className="f-editor-footer">
        <p>保存后的目录状态：<strong>{draft.listed ? '上架' : '未上架'}</strong></p>
        <div className={`f-actions${numbering && !draft.numbered ? ' f-issue-actions' : ''}`}>
          <button className="f-button" disabled={busy} onClick={() => save(numbering && !draft.id ? 'keep' : 'save')}>保存</button>
          <button className="f-button" disabled={busy} onClick={() => save('list')}>保存并上架</button>
          <button className="f-button" disabled={busy} onClick={() => save('next')}>保存并录入下一款</button>
          {numbering && !draft.numbered && <button type="button" className="f-button primary" disabled={busy || !canIssue} onClick={() => save('issue')}>确认发号</button>}
        </div>
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </div>
    </section></div>;
}
function Field({ label, value, onChange, type = 'text', maxLength, step }) { return <label className="f-field">{label}<input type={type} inputMode={type === 'number' ? 'decimal' : undefined} value={value ?? ''} step={type === 'number' ? (step || '0.01') : undefined} min={type === 'number' ? '0' : undefined} maxLength={maxLength} onChange={e => onChange(e.target.value)} /></label>; }
function Select({ label, value, onChange, options, all, disabled }) { return <label className="f-field">{label}<select aria-label={label} disabled={disabled} value={value} onChange={e => onChange(e.target.value)}>{all && <option value="">{all}</option>}{options.map(x => <option value={x.key} key={x.key}>{x.zh}</option>)}</select></label>; }
