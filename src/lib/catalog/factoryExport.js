import { normalizeFactoryFilters, catalogTargets, catalogIssues, selectCatalogProducts, isClearanceProduct, isV2Filters } from '@/lib/catalog/factoryCatalog';
import { resolveCurrencyPlan } from '@/lib/catalog/factoryCurrencies';

// One authoritative snapshot for a single or multi-category export. All selected
// products across every target are checked before the first PDF is generated.
export function prepareFactoryExport(products, settings, input, allowOmissions = false, currencies) {
  const tolerant = isV2Filters(input);
  const filters = normalizeFactoryFilters(input, settings, { tolerant });
  const targets = catalogTargets(products, filters, settings, { tolerant }).filter(c => c.key !== 'clearance');
  if (!targets.length) throw Object.assign(new Error('当前筛选没有匹配的已上架产品，未生成手册。'), { status: 422 });
  const factoryMatched = selectCatalogProducts(products, filters, settings, { tolerant }).filter(p => !isClearanceProduct(p));
  const currencyPlan = resolveCurrencyPlan(settings, currencies, factoryMatched);
  const errors = [], warnings = [];
  for (const c of targets) {
    const issues = catalogIssues(products, c.key, settings, filters, currencies);
    for (const [key, list] of [['errors', errors], ['warnings', warnings]]) list.push(...issues[key].map(x => ({ ...x, category: c.key, message: `${c.zh}：${x.message}` })));
  }
  if (errors.length || (warnings.length && allowOmissions !== true)) throw Object.assign(new Error('请检查本次入选产品资料。'), { status: 422, errors, warnings });
  return { filters, targets, currencyPlan };
}
