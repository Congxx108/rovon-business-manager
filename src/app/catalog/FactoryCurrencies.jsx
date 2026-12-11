'use client';
import { Plus, ArrowLeftRight } from 'lucide-react';
import { ROUNDING_OPTIONS, currencyRateAvailable, currencyRuleLabel } from '@/lib/catalog/factoryCurrencies';

export function CurrencyPlanSummary({ plan }) {
  return <div className="f-currency-summary">{[plan.primary, plan.secondary].map((c, i) => <p key={c.code}><strong>{i === 0 ? '主价格' : '副价格'}：{c.code}</strong> · 1 {c.code}＝{c.rate} CNY · {currencyRuleLabel(c)}{c.adjusted ? '（已自动细化）' : ''}</p>)}<small>报价直接从人民币换算；每件取整误差不超过人民币 0.50 元，同一批手册统一精度。</small></div>;
}
export function FactoryCurrencySelection({ currencies, value, onChange, plan, error, busy }) {
  return <section className="f-currency-selection" aria-label="导出货币">
    <div className="f-grid f-export-options">{[['primary', '主货币'], ['secondary', '副货币']].map(([key, title]) => <label className="f-field" key={key}>{title}<select aria-label={title} disabled={busy} value={value[key]} onChange={e => onChange({ ...value, [key]: e.target.value })}>{!currencies.some(c => c.code === value[key]) && <option value={value[key]}>{value[key]}（已移除）</option>}{currencies.filter(c => c.enabled || c.code === value[key]).map(c => <option key={c.code} value={c.code} disabled={!currencyRateAvailable(c) || c.code === value[key === 'primary' ? 'secondary' : 'primary']}>{c.code} · {c.name}{!currencyRateAvailable(c) ? '（请先填写并保存汇率）' : ''}</option>)}</select></label>)}</div>
    <button type="button" className="f-button" disabled={busy} onClick={() => onChange({ primary: value.secondary, secondary: value.primary })}><ArrowLeftRight size={15} />交换主副货币</button>
    {error ? <p role="alert" className="text-red-700">{error}</p> : plan && <CurrencyPlanSummary plan={plan} />}
  </section>;
}
export default function FactoryCurrenciesEditor({ currencies, onChange, busy }) {
  const update = (i, changes) => onChange(currencies.map((c, j) => j === i ? { ...c, ...changes } : c));
  return <section className="f-panel f-section" aria-label="工厂币种与汇率"><h2>工厂币种与汇率</h2>
    <p className="f-help">统一填写「1 单位该货币＝多少人民币」。新币种不预设汇率；填写后保存即可用于导出。汇率保留精度，报价显示按各自规则取整。</p>
    <div className="f-currency-rows">{currencies.map((c, i) => { const isBase = c.code === 'CNY' && i === currencies.findIndex(row => row.code === 'CNY'); return <div className="f-currency-row" key={i}>
      <label className="f-field">币种代码<input aria-label={`币种代码 ${i + 1}`} value={c.code} maxLength={3} disabled={busy || isBase} placeholder="VND" onChange={e => update(i, { code: e.target.value.toUpperCase() })} /></label>
      <label className="f-field">币种名称<input aria-label={`币种名称 ${i + 1}`} value={c.name} maxLength={48} disabled={busy} onChange={e => update(i, { name: e.target.value })} /></label>
      <label className="f-field">1 {c.code || '外币'}＝人民币<input aria-label={`${c.code || '新币种'} 汇率`} type="text" inputMode="decimal" value={c.rate} maxLength={48} disabled={busy || isBase} placeholder="填写人民币金额" onChange={e => update(i, { rate: e.target.value })} /></label>
      <label className="f-field">报价显示规则<select aria-label={`${c.code || '新币种'} 报价显示规则`} disabled={busy} value={c.rounding} onChange={e => update(i, { rounding: e.target.value })}>{ROUNDING_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
      <div className="f-currency-actions"><label><input aria-label={`启用 ${c.code || '新币种'}`} type="checkbox" checked={c.enabled} disabled={busy || isBase} onChange={e => update(i, { enabled: e.target.checked })} />启用</label>{!isBase && <button type="button" className="f-button" disabled={busy} onClick={() => onChange(currencies.filter((_, j) => j !== i))}>移除</button>}</div>
    </div>; })}</div>
    <button type="button" className="f-button" disabled={busy || currencies.length >= 50} onClick={() => onChange([...currencies, { code: '', name: '', rate: '', rounding: 'auto', enabled: true }])}><Plus size={15} />新增币种</button>
    <p className="f-help">自动取整根据汇率选择整数、十位、百位、千位、万位等，必要时保留小数。指定单位超过人民币 0.50 元／件的误差上限时自动细化，生成前显示实际规则。全部修改通过右下角悬浮的「保存设置」一次保存。</p>
  </section>;
}
