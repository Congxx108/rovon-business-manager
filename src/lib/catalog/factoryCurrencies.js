// Factory-only currencies. Decimal fractions and half-up rounding use integers,
// so the CNY 0.50 boundary is checked without floating-point approximation.
export const DEFAULT_CURRENCY_SELECTION = { primary: 'USD', secondary: 'CNY' };
export const ROUNDING_OPTIONS = [
  { value: 'decimals', label: '两位小数' }, { value: 'integer', label: '整数' },
  { value: 'auto', label: '自动取整（误差 ≤ ¥0.50 / 件）' },
  ...Array.from({ length: 12 }, (_, i) => ({ value: `step:${i + 1}`, label: `按 ${(10 ** (i + 1)).toLocaleString('en-US')} 取整` }))
];
const initial = [
  ['CNY', '人民币', 'decimals'], ['USD', '美元', 'decimals'],
  ['SAR', '沙特里亚尔', 'decimals'], ['AED', '阿联酋迪拉姆', 'decimals'],
  ['GHS', '加纳塞地', 'decimals'], ['TZS', '坦桑尼亚先令', 'auto'], ['NGN', '尼日利亚奈拉', 'auto']
];
const power = n => 10n ** BigInt(n);
function decimal(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > 48) throw new Error('请输入有效数字。');
  const match = /^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(raw);
  if (!match) throw new Error('请输入有效的正数。');
  const scale = (match[2] || '').length - Number(match[3] || 0);
  if (!Number.isInteger(scale) || Math.abs(scale) > 24) throw new Error('数字精度超出范围。');
  return { n: BigInt(match[1] + (match[2] || '')) * (scale < 0 ? power(-scale) : 1n), d: scale > 0 ? power(scale) : 1n };
}
function canonical(value) {
  const { n, d } = decimal(value), places = d.toString().length - 1;
  if (!places) return n.toString();
  const digits = n.toString().padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`.replace(/\.?0+$/, '');
}
function validRate(value) {
  const rate = decimal(value);
  if (rate.n <= 0n || rate.n * power(12) < rate.d || rate.n > rate.d * power(12)) throw new Error('汇率须在 0.000000000001 至 1,000,000,000,000 之间。');
  return rate;
}
export function currencyRateAvailable(currency) {
  try { validRate(currency.rate); return currency.enabled === true; } catch { return false; }
}
export function normalizeCurrencies(settings = {}) {
  if (Array.isArray(settings.currencies)) return settings.currencies.map(c => ({ ...c }));
  return initial.map(([code, name, rounding]) => ({ code, name, rounding, enabled: true, rate: code === 'CNY' ? '1' : code === 'USD' ? String(settings.exchangeRate ?? '') : '' }));
}
export function validateCurrencies(settings, previous = {}) {
  if (settings.currencies !== undefined && !Array.isArray(settings.currencies)) throw new Error('币种列表格式无效。');
  let currencies = settings.currencies === undefined && Array.isArray(previous.currencies) ? normalizeCurrencies(previous) : normalizeCurrencies(settings);
  // An old caller may still edit exchangeRate. Honor it only when USD's new
  // field was not edited, keeping both old callers and the new editor compatible.
  const priorUsd = normalizeCurrencies(previous).find(c => c.code === 'USD');
  if (settings.exchangeRate !== undefined && settings.exchangeRate !== previous.exchangeRate) {
    currencies = currencies.map(c => c.code === 'USD' && (!settings.currencies || c.rate === priorUsd?.rate) ? { ...c, rate: String(settings.exchangeRate ?? '') } : c);
  }
  if (!currencies.length || currencies.length > 50) throw new Error('币种列表需要 1 至 50 个币种。');
  currencies = currencies.map(c => {
    const code = String(c.code || '').trim().toUpperCase(), name = String(c.name || '').trim();
    if (!/^[A-Z]{3}$/.test(code)) throw new Error('币种代码须为 3 个英文字母，例如 VND。');
    if (!name || name.length > 48 || /[\x00-\x1f]/.test(name)) throw new Error(`${code}：请填写 48 字以内的币种名称。`);
    if (typeof c.enabled !== 'boolean' || !ROUNDING_OPTIONS.some(o => o.value === c.rounding)) throw new Error(`${code}：启用状态或报价规则无效。`);
    const raw = String(c.rate ?? '').trim();
    if (code === 'CNY' && (!c.enabled || raw !== '1')) throw new Error('人民币必须启用，基准汇率固定为 1。');
    let rate = '';
    if (raw) { try { validRate(raw); rate = canonical(raw); } catch (e) { throw new Error(`${code} 汇率：${e.message}`); } }
    return { code, name, enabled: c.enabled, rate, rounding: c.rounding };
  });
  if (new Set(currencies.map(c => c.code)).size !== currencies.length) throw new Error('币种代码不能重复。');
  if (!currencies.some(c => c.code === 'CNY')) throw new Error('不能移除人民币基准币种。');
  return currencies;
}
export function normalizeCurrencySelection(input = DEFAULT_CURRENCY_SELECTION) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('请选择有效的主副货币。');
  const { primary, secondary } = input;
  if (![primary, secondary].every(c => typeof c === 'string' && /^[A-Z]{3}$/.test(c))) throw new Error('请选择有效的主副货币。');
  if (primary === secondary) throw new Error('主货币和副货币不能相同。');
  return { primary, secondary };
}
const quantum = exponent => exponent >= 0 ? { n: power(exponent), d: 1n } : { n: 1n, d: power(-exponent) };
function units(cny, rate, exponent) {
  const amount = decimal(cny), q = quantum(exponent);
  const n = amount.n * rate.d * q.d, d = amount.d * rate.n * q.n;
  return (2n * n + d) / (2n * d);
}
export function resolveCurrencyPlan(settings, selection, items = []) {
  const chosen = normalizeCurrencySelection(selection), currencies = normalizeCurrencies(settings);
  const prices = items.flatMap(p => p.variants || []).map(v => v.priceCny).filter(v => v !== null && v !== '' && Number(v) > 0 && Number.isFinite(Number(v)));
  const resolve = code => {
    const currency = currencies.find(c => c.code === code);
    if (!currency || currency.enabled !== true) throw new Error(`${code} 未启用，请在品牌设置中启用或更换币种。`);
    let rate;
    try { rate = validRate(currency.rate); } catch { throw new Error(`${code} 汇率未填写或无效，请先保存有效汇率。`); }
    if (!ROUNDING_OPTIONS.some(o => o.value === currency.rounding)) throw new Error(`${code} 报价规则无效。`);
    const start = currency.rounding === 'auto' ? 12 : currency.rounding === 'decimals' ? -2 : currency.rounding === 'integer' ? 0 : Number(currency.rounding.slice(5));
    let exponent = start;
    for (; exponent >= -12; exponent--) {
      const q = quantum(exponent);
      // q * rate / 2 <= CNY 0.50, and no selected price may become zero.
      if (q.n * rate.n <= q.d * rate.d && prices.every(p => units(p, rate, exponent) > 0n)) break;
    }
    if (exponent < -12) throw new Error(`${code} 无法在有效精度内显示报价，请核对汇率和人民币价格。`);
    const q = quantum(exponent);
    return { ...currency, exponent, adjusted: currency.rounding !== 'auto' && exponent !== start, maxErrorCny: Number(q.n * rate.n) / Number(2n * q.d * rate.d) };
  };
  return { primary: resolve(chosen.primary), secondary: resolve(chosen.secondary) };
}
export function formatCurrencyPrice(cny, currency) {
  const rate = validRate(currency.rate), amount = decimal(cny);
  if (amount.n <= 0n) throw new Error('人民币报价必须大于 0。');
  const exponent = currency.exponent;
  if (!Number.isInteger(exponent) || exponent < -12 || exponent > 12) throw new Error('报价精度无效。');
  const q = quantum(exponent), rounded = units(cny, rate, exponent);
  if (!rounded) throw new Error('有效报价不能显示为零，请采用更细精度。');
  const difference = rounded * q.n * rate.n * amount.d - amount.n * q.d * rate.d;
  if (2n * (difference < 0n ? -difference : difference) > q.d * rate.d * amount.d) throw new Error('报价取整误差超过人民币 0.50 元／件。');
  let raw;
  if (exponent >= 0) raw = (rounded * q.n).toString();
  else { const digits = rounded.toString().padStart(-exponent + 1, '0'); raw = `${digits.slice(0, exponent)}.${digits.slice(exponent)}`; }
  if (raw.split('.')[0].length > 21) throw new Error('价格超出可显示范围，请核对汇率或人民币报价。');
  const [integer, fraction] = raw.split('.');
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction === undefined ? '' : `.${fraction}`);
}
export function currencyRuleLabel(currency) {
  return currency.exponent < 0 ? `保留 ${-currency.exponent} 位小数` : currency.exponent === 0 ? '整数' : `按 ${(10 ** currency.exponent).toLocaleString('en-US')} 取整`;
}
export function currencyDescriptionLines(plan, date, includeSecondary = true) {
  const selected = includeSecondary ? [plan.primary, plan.secondary] : [plan.primary];
  return [`Version: ${date} | Main: ${plan.primary.code}${includeSecondary ? ` / Secondary: ${plan.secondary.code}` : ''}`,
    `Rates: ${selected.filter(c => c.code !== 'CNY').map(c => `1 ${c.code} = CNY ${c.rate}`).join('; ') || 'CNY base price'}`,
    `Rounding: ${selected.map(c => `${c.code} ${c.exponent < 0 ? `${-c.exponent} decimals` : `nearest ${(10 ** c.exponent).toLocaleString('en-US')}`}`).join('; ')}.`,
    'Converted directly from CNY; rounding difference <= CNY 0.50 / pc. Shipping excluded.'];
}
