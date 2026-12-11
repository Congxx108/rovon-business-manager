'use client';
import { useEffect, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { MATERIAL_TYPEFACES, TEXT_ROLES, LAYOUT_FIELDS, THEME_FIELDS, defaultMaterialTheme, DEFAULT_TYPOGRAPHY, DEFAULT_LAYOUT } from '@/lib/catalog/factoryAppearance';

import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';

export default function AppearanceEditor({settings,onChange,busy,dirty,fontStatus,templateCategory,onTemplateCategory,upload,clearTemplate,onPreview}){
  const { categories: FACTORY_CATEGORIES, materials: MATERIALS } = taxonomyOf(settings);
  const [material,setMaterial]=useState('coated_oxford');
  const selectedMaterial = MATERIALS.find(m => m.key === material) || MATERIALS[0];
  useEffect(() => { if (selectedMaterial.key !== material) setMaterial(selectedMaterial.key); }, [material, selectedMaterial.key]);
  const theme=settings.materialThemes[selectedMaterial.key],category=FACTORY_CATEGORIES.find(c=>c.key===templateCategory) || FACTORY_CATEGORIES[0];
  const updateTheme=(key,value)=>onChange('materialThemes',{...settings.materialThemes,[material]:{...theme,[key]:value}});
  const selectedFont=fontStatus.find(f=>f.key===settings.typography.font);
  return <div className="f-appearance">
    <div className="f-panel f-section"><h2>工厂货手册外观</h2><p className="f-help">字体、材质配色和布局作用于正文。自动目录保留采购说明层级，整页模板保持原样。编辑后保存并生成实际 PDF 检查。</p><button className="f-button primary" disabled={busy} onClick={()=>onPreview(templateCategory)}>保存并预览{category.zh}手册</button></div>
    <div className="f-actions"><a className="f-button" href="#factory-fonts">字体字号</a><a className="f-button" href="#factory-themes">材质配色</a><a className="f-button" href="#factory-layout">正文布局</a><a className="f-button" href="#factory-templates">三张整页模板</a></div>
    <details id="factory-fonts" className="f-panel f-section" open><summary>基础字体与文字层级 · 全部工厂品类</summary>
      <fieldset disabled={busy} className="f-appearance-fields">
        <p className="f-help">统一正文：Lato 400；主价格默认 Lato 700。材质标题与货号使用已确认的真实字体文件，自动按材质应用。品类标题字号为上限，长标题在固定页眉内单行适配；其他文字按设置字号绘制。字号单位 pt；主价格字号须大于副价格，样式跟随导出时的主副货币位置。</p>
        <div className="f-role-grid">{MATERIALS.map(m=><div className="f-role f-typeface" key={m.key}><strong>{m.zh}</strong><span>标题：{(MATERIAL_TYPEFACES[m.fontPreset]?.heading || 'Lato 400')}</span><span>货号：{(MATERIAL_TYPEFACES[m.fontPreset]?.sku || 'Lato 700')}</span></div>)}</div>
        {selectedFont?.available===false && <div role="alert" className="f-alert">确认稿字体资源缺失，请恢复项目 assets/fonts 中的交接包字体文件；导出不会自动替换字体。</div>}
        <div className="f-role-grid">{Object.entries(TEXT_ROLES).map(([key,[name,def,weight,min,max]])=><div className="f-role" key={key}><strong>{name}</strong><label>字号<input aria-label={name+'字号'} type="number" min={min} max={max} step="0.5" value={settings.typography.roles[key].size} onChange={e=>onChange('typography',{...settings.typography,roles:{...settings.typography.roles,[key]:{...settings.typography.roles[key],size:e.target.value}}})}/></label>{['category','sku'].includes(key)?<label>字重<span>按材质固定</span></label>:<label>字重<select disabled={busy} aria-label={name+'字重'} value={settings.typography.roles[key].weight} onChange={e=>onChange('typography',{...settings.typography,roles:{...settings.typography.roles,[key]:{...settings.typography.roles[key],weight:e.target.value}}})}><option value="regular">常规</option><option value="bold">加粗</option></select></label>}<small>默认 {def} pt / {['category','sku'].includes(key)?'按材质字体':weight==='bold'?'加粗':'常规'}</small></div>)}</div>
        <button className="f-button" onClick={()=>onChange('typography',structuredClone(DEFAULT_TYPOGRAPHY))}>恢复默认字体与字号</button>
      </fieldset>
    </details>
    <details id="factory-themes" className="f-panel f-section" open><summary>材质完整主题 · 各品类共用</summary><fieldset disabled={busy} className="f-appearance-fields">
      <div className="f-material-tabs" role="group" aria-label="正在编辑的材质">{MATERIALS.map(m=><button className={'f-button '+(m.key===material?'primary':'')} key={m.key} onClick={()=>setMaterial(m.key)}>{m.zh} / {m.en}</button>)}</div>
      <div className="f-theme-swatch" style={{background:'#FFFFFF',color:theme.text,borderColor:theme.divider}}><span style={{background:'#FFFFFF',color:theme.headerText}}>{selectedMaterial.en}</span><strong style={{color:theme.accent}}>SKU</strong><small style={{color:theme.secondary}}>Material · Size · Color</small><b style={{color:theme.usd}}>主价格</b><small style={{color:theme.cny}}>副价格</small></div>
      <div className="f-theme-grid">{Object.entries(THEME_FIELDS).map(([key,name])=><label className="f-field" key={key}>{name}<div className="f-hex"><input aria-label={name+'选择器'} type="color" value={/^#[\da-f]{6}$/i.test(theme[key])?theme[key]:'#FFFFFF'} onChange={e=>updateTheme(key,e.target.value)}/><input aria-label={name+' HEX'} maxLength={7} value={theme[key]} onChange={e=>updateTheme(key,e.target.value)} pattern="#[0-9a-fA-F]{6}"/></div></label>)}</div>
      <div className="f-actions"><button className="f-button" onClick={()=>onChange('materialThemes',{...settings.materialThemes,[material]:defaultMaterialTheme(material)})}>恢复此材质默认主题</button><button className="f-button" onClick={()=>onChange('materialThemes',Object.fromEntries(MATERIALS.map(m => [m.key,defaultMaterialTheme(m.key)])))}>恢复全部默认主题</button></div>
    </fieldset></details>
    <details id="factory-layout" className="f-panel f-section"><summary>正文布局细节 · 3:4 / 默认每页四款</summary><fieldset disabled={busy} className="f-appearance-fields"><p className="f-help">行距为倍数，其余单位 pt。白底主图等比、顶部对齐；正文无卡框或色块。长信息按同一行两款对齐扩展，空间不足时续页，保持字号与全部内容。</p><div className="f-layout-grid">{Object.entries(LAYOUT_FIELDS).map(([key,[name,def,min,max]])=><label className="f-field" key={key}>{name}<input aria-label={name} type="number" min={min} max={max} step={key==='lineHeight'?0.01:key.includes('Stroke')||key.includes('Width')?0.1:1} value={settings.layout[key]} onChange={e=>onChange('layout',{...settings.layout,[key]:e.target.value})}/><small>默认 {Number(def.toFixed(3))} · 范围 {min}–{max}</small></label>)}</div><button className="f-button" onClick={()=>onChange('layout',structuredClone(DEFAULT_LAYOUT))}>恢复默认正文布局</button></fieldset></details>
    <div id="factory-templates" className="f-panel f-section"><h2>品类三张整页模板</h2><label className="f-field">模板对应品类<select aria-label="模板对应品类" value={templateCategory} disabled={busy} onChange={e=>onTemplateCategory(e.target.value)}>{FACTORY_CATEGORIES.map(c=><option key={c.key} value={c.key}>{c.zh}</option>)}</select></label>
      <p className="f-help">正在编辑：{category.zh}。切换这里不会改变产品手册的导出品类。建议 3:4、1200×1600 或以上；20MB 内 JPG/PNG/WebP。不同比例完整居中，无图对应页真正空白；三页始终不叠加任何程序文字。</p>
      <label className="f-toc-option"><input type="checkbox" aria-label="当前品类自动目录" disabled={busy} checked={settings.categoryOptions[templateCategory].autoContents} onChange={e=>onChange('categoryOptions',{...settings.categoryOptions,[templateCategory]:{...settings.categoryOptions[templateCategory],autoContents:e.target.checked}})}/> 为{category.zh}生成独立目录与采购说明页（位于第 2 页之后）</label>
      <div className="f-template-grid">{[['cover','封面（整页）','第 1 页'],['about','产品手册介绍页（整页）','第 2 页'],['backCover','结尾页（整页）','最后一页']].map(([slot,name,position])=>{
        const url=settings.templates?.[templateCategory]?.[slot],info=settings.templateInfo?.[templateCategory]?.[slot];
        return <div className="f-template-slot" key={templateCategory+slot}><h3>{name}</h3><small>{position}</small>{url?<a href={'/api/catalog/factory/images?url='+encodeURIComponent(url)} target="_blank" rel="noreferrer"><img className="f-template" src={'/api/catalog/factory/images?url='+encodeURIComponent(url)} alt={category.zh+name}/></a>:<div className="f-template-blank">空白页</div>}
          {info&&<p className="f-help">{info.width} × {info.height} · {info.format.toUpperCase()}{Math.abs(info.width/info.height-.75)>.01?' · 等比居中，边缘留白':''}{info.height<1600?' · 分辨率偏低，建议换用更清晰原图':''}</p>}
          <label className="f-button"><ImagePlus size={16}/>{url?'替换':'上传'}{name}<input aria-label={'上传'+name} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy||dirty} onChange={e=>{upload(e.target.files[0],slot);e.target.value='';}}/></label>
          {url&&<button className="f-button" disabled={busy||dirty} onClick={()=>clearTemplate(slot)}>清除{name}</button>}
        </div>;
      })}</div>
      {dirty&&<p className="f-help">外观修改尚未保存。请先保存，再上传或清除整页模板，以保留当前修改。</p>}
      <button className="f-button" disabled={busy} onClick={()=>onPreview(templateCategory)}>保存并预览此品类的实际 PDF</button>
    </div>
  </div>;
}
