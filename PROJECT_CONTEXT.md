# ROVON 经营管理系统 — 项目上下文（架构与技术真相源）

> 最后同步 2026-12-26
> 本文件记录系统当前的技术架构、路由与代码地图、数据库结构与核心计算口径。历史发布记录见 [CHANGELOG.md](CHANGELOG.md)，维护纪律见 [AGENT.md](AGENT.md)。

## 1. 技术栈与运行模式

- **框架与库**：Next.js 16.2.9 (App Router / Turbopack)、React 19.2.4、TypeScript 5、Tailwind CSS 4、SWR、Recharts 3、lucide-react、pdf-lib + `@pdf-lib/fontkit`、sharp。
- **认证与数据**：Supabase Auth（邮箱密码登录，`src/proxy.ts` 路由保护，放行 `/login`、`/c/[token]` 与 `/api/share/*`）；页面级使用 `requireUser()`，JSON/导出接口统一使用 `requireApiUser()` 返回 `401`；服务端统一通过 `getSupabaseAdminClient()`（`SUPABASE_SERVICE_ROLE_KEY`）读写 RLS 表。
- **产品手册数据源**：`CATALOG_DATA_SOURCE=unified`（生产默认，复用经营库与全站统一 Supabase 登录态，不再执行 `catalog_staff` 二次白名单校验）；本机隔离测试可用 `local` + `CATALOG_LOCAL_ROOT`。
- **画册外链配置**。生产通过 `CATALOG_PUBLIC_ORIGIN=https://catalog.rovonglobal.com` 生成对客地址，由后台服务端页面将校验后的 HTTPS 站点地址传入工作台。变量缺省时使用后台当前域名。两个正式域名共用项目、画册路由和数据。
- **可选 AI 配置**：`AI_OCR_API_KEY`（或 `AI_HELPER_API_KEY` / `OPENAI_API_KEY`）、`AI_OCR_API_URL`、`AI_OCR_MODEL`。未配置时文本拆分走规则引擎、底单功能仅留档。

## 2. 路由与代码地图

### 2.1 经营管理与履约中心（`/dashboard`、`/customers`、`/samples`、`/orders`、`/production`、`/settings`）

| 模块 | 路由 | 关键文件 |
| --- | --- | --- |
| 全局壳与导航 | `/`、`/login` | `src/proxy.ts`、`src/lib/auth.ts`、`src/lib/auth-header.ts`、`src/lib/cache-tags.ts`、`src/app/(admin)/layout.tsx`（唯一持久 `AppShell` + `AppSWRProvider`）、`src/components/swr-provider.tsx`、`src/components/status-tabs.tsx`、`src/components/app-shell.tsx`、`src/components/nav-client.tsx`（侧栏按业务履约流排序并支持样品/订单/阻塞预警角标） |
| 工作台（Dashboard） | `/dashboard` | `src/app/(admin)/dashboard/page.tsx`、`dashboard-action-queue.tsx`、`dashboard-charts.tsx`、`src/components/fulfillment-queue.tsx`、`src/lib/data.ts` |
| 客户与跟进 | `/customers`、`/customers/[id]`、`/customers/[id]/edit`、`/api/customers`、`/api/customers/[id]/quick`、`/api/customers/[id]/crm`、`/api/customers/search`、`/api/customers/export` | `src/app/(admin)/customers/actions.ts`、`src/components/customers-workspace.tsx`（按筛选/视图条件 SWR 内存缓存 + 悬停预热）、`src/components/buyer-intent-radar.tsx`、`src/components/customer-pipeline-board.tsx`、`src/components/customer-stage-control.tsx`、`src/components/customer-crm-fields.tsx`、`src/components/customer-contacts-editor.tsx`、`src/components/wa-template-picker.tsx`、`src/components/customer-quick-drawer.tsx`、`src/components/new-prospect-form.tsx`、`src/components/customer-followup-panel.tsx`、`src/components/customer-panoramic-tabs.tsx`、`src/components/duplicate-customers-card.tsx`、`src/lib/followups.ts`、`src/lib/crm.ts`、`src/lib/crm-timeline.ts`、`src/lib/wa-templates.ts`、`src/lib/country-detection.ts` |
| 样品管理 | `/samples`、`/api/samples` | `src/app/(admin)/samples/page.tsx`、`src/components/samples-workspace.tsx`（≤500 条本地 `useMemo` 0ms 切 Tab/搜索 + SWR 后台刷新，超限自动回退服务端分页）、`src/components/sample-create-trigger.tsx`、`src/components/sample-panel.tsx`（统一承载 `/samples` 与 `/customers/[id]` 样品页签）、`src/components/sample-form.tsx`、`src/lib/samples.ts`、`src/lib/sample-server.ts` |
| 订单、收发与盈利复盘 | `/orders`、`/orders/new`、`/orders/[id]/edit`、`/orders/costs`、`/orders/import`、`/api/orders`、`/api/orders/export`、`/api/orders/[id]/quick`、`/api/orders/shipments`、`/api/orders/delivery` | `src/app/(admin)/orders/actions.ts`、`src/app/(admin)/orders/costs/*`、`src/components/orders-workspace.tsx`（SWR 缓存 + 单例 `OrderQuickDrawer`）、`src/components/order-detail-tabs.tsx`（5 页签订单履约操作台）、`src/components/shipment-create-form.tsx`、`src/components/shipment-panel.tsx`、`src/components/order-form-shell.tsx`、`src/components/order-quick-drawer.tsx`、`src/components/order-row-controls.tsx`、`src/components/slide-over-drawer.tsx`、`src/components/order-form-controls.tsx`、`src/components/record-payment-form.tsx`、`src/components/mark-shipped-form.tsx`、`src/components/order-attachments-panel.tsx`、`src/lib/payment.ts`、`src/lib/shipping.ts`、`src/lib/shipments.ts`、`src/lib/shipment-server.ts`、`src/lib/fulfillment.ts`、`src/lib/order-costs.ts` |
| 生产跟单与通知单 | `/production`、`/api/production`、`/api/production/sheet` | `src/app/(admin)/production/page.tsx`、`src/components/production-workspace.tsx`（≤500 条本地 `useMemo` 0ms 切 Tab/筛选 + SWR 后台刷新，超限自动回退服务端分页）、`src/components/production-editor.tsx`、`src/lib/production/model.ts`、`src/lib/production/card.ts`、`src/lib/production/pdf.ts`、`src/lib/production-server.ts` |
| 订单附件与 AI | `/api/orders/[id]/attachments`、`/api/ai/parse-text`、`/api/ai/ocr-waybill` | `src/lib/ai-helpers.ts`、`src/lib/parse-text-client.ts`、`src/components/text-parse-helper.tsx` |
| 系统设置与数据维护 | `/settings`、`/data-check`、`/data-cleanup`、`/api/settings/staff-roles` | `src/app/(admin)/settings/page.tsx`、`src/components/staff-roles-card.tsx`、`src/app/(admin)/data-check/page.tsx`、`src/lib/customer-dedup.ts`、`src/app/(admin)/data-cleanup/` |

### 2.2 外贸单据与装柜估算（`/trade-documents`）

| 功能 | 路由 | 关键文件 |
| --- | --- | --- |
| 单据列表/新建/编辑 | `/trade-documents`、`/trade-documents/new`、`/trade-documents/[id]` | `src/components/trade-document-editor.tsx`、`src/components/trade-document-items-table.tsx`、`src/components/trade-document-form-parts.tsx`、`src/components/order-combobox.tsx`、`src/lib/trade-documents/model.ts`、`src/lib/trade-documents/order-linkage.ts`、`src/lib/trade-documents/pdf.ts`、`src/lib/trade-documents/server.ts` |
| 单据与箱规设置 | `/trade-documents/settings` | `src/components/trade-settings-editor.tsx`、`src/app/api/trade-documents/settings/route.ts` |
| 装柜 / 拼箱 CBM 估算 | `/trade-documents/calculator` | `src/components/packing-calculator.tsx`、`src/lib/packing-estimator.ts` |
| 单据 API 与汇率 | `/api/trade-documents/*`（含 `[id]/send-log`、`[id]/delete`）、`/api/exchange-rates` | `src/app/api/trade-documents/assets/route.ts`、`src/app/api/trade-documents/[id]/send-log/route.ts`、`src/app/api/trade-documents/[id]/delete/route.ts`、`src/components/exchange-rate-strip.tsx` |

### 2.3 产品库、手册与防扩散分享（`/catalog`、`/c/[token]`）

| 功能 | 路由 / 入口 | 关键文件 |
| --- | --- | --- |
| 独立子路由工作台 | `/catalog/products`、`/catalog/clearance`、`/catalog/shares`、`/catalog/analytics`、`/catalog/taxonomy`、`/catalog/settings`（`/catalog?module=*` 自动服务端重定向兼容旧书签） | `src/app/(admin)/catalog/layout.tsx`、`CatalogDataProvider.tsx`、`/api/catalog/factory/bootstrap`、`page.tsx`、`catalog-client-helpers.ts` 及各子路由 `page.tsx` + `*Client.tsx`（布局层统一首屏预取并通过 SWR 跨页签共享商品与配置，切换 0ms 且后台静默刷新） |
| 工厂产品、货号与分类 | `/api/catalog/factory/*`、`/api/catalog/factory/products/export` | `src/lib/catalog/factoryCatalog.js`、`factorySku.js`、`factoryRepository.js`、`factoryTaxonomy.js`、`factoryCsvExport.js`、`localStore.js`、`browserImage.js`、`catalogAssetUrl.js`、`r2Storage.js` |
| 目录预设、客户分享与展厅询盘 | `/catalog/shares`、`/api/catalog/factory/presets*`、`/api/catalog/factory/shares*`、`/api/catalog/factory/inquiries*` | `src/app/(admin)/catalog/shares/`（`CatalogSharesClient.tsx`、`CatalogComposerWorkspace.tsx`、`catalog-share-utils.ts`）、共用挑款器（`catalog-picker-utils.ts`、`CatalogFilterBar.tsx`、`CatalogVisualPicker.tsx`）、`CatalogInquiriesPanel.tsx`、`src/lib/catalog/catalogPresetRepository.js`、`catalogShareRepository.js`、`catalogInquiryRepository.js`、`catalogShareResolver.js`、`shareSecurity.js` |
| 预设长期发布 | `/api/catalog/factory/presets/[id]/publication` | `GET` 预览草稿，`POST` 首次发布或更新，`PATCH` 暂停或恢复。代码见 `src/app/api/catalog/factory/presets/[id]/publication/route.js` |
| 对客在线画册 | `/c/[token]`、`/api/share/[token]/*` | `src/app/c/layout.tsx`、`showroom.css`、`src/app/c/[token]/page.tsx`、`ShareCatalogClient.jsx`、`ShowroomDrawers.jsx`、`ShowroomShared.jsx`、`showroomUtils.js`、`FactoryProofModal.jsx`、`shortlistImage.js`、`showroomI18n.js`、分享 API 的 `unlock`、`image`、`brand/[slot]`、`event`、`inquiry`、`pdf` |
| WhatsApp 链接预览 | `/c/[token]`、`/showroom/rovon-wholesale-catalog-v1.jpg` | `page.tsx` 生成品牌 Open Graph 字段，静态 JPEG 位于 `public/showroom/`，`src/proxy.ts` 与根布局设置首份 HTML 的语言 |
| 结构统计与款号动销 | `/catalog/analytics`、`/api/catalog/factory/sales-insights` | `src/app/(admin)/catalog/FactoryAnalytics.jsx`、`src/lib/catalog/factoryAnalytics.js`、`src/lib/sku-analytics.ts`（含高询盘低转化预警） |
| 报价与 PDF | `/api/catalog/factory/pdf` | `src/lib/catalog/factoryCurrencies.js`、`factoryPdf.js`、`factoryBody.js` |
| 经营选款联动 | `/api/catalog/order-options` | `src/lib/catalog/sales-selection.ts`、`sales-selection-server.ts`、`src/components/catalog-picker.tsx` |

## 3. 数据库结构、存储与迁移

### 3.1 主要数据表

- **订单、生产、发货与成本**：`orders`（含生成列 `sales_amount_effective_rmb`、交期/履约模式与外币合同结清字段）、`order_items`（含可选 `catalog_snapshot`、`supply_mode`、`ready_qty`）、`order_number_counters`、`order_number_aliases`、`order_payments`（分笔/跨币种收款台账，含外币折抵原币 `contract_applied` 与原币银行扣费/减免核销 `contract_waived`）、`order_attachments`（水单/底单/装箱实拍/工艺图/验货实拍元数据）、`order_shipments` & `order_shipment_items`（分批出货记录与特批留痕）、`order_costs` & `order_item_costs`（订单与明细直接成本）、`production_tasks`（含 `oem_brand_logo`） / `production_task_items` / `production_task_versions` / `production_sheets` / `production_sheet_inspection` 与 `production_board` 视图、`staff_roles`（团队成员角色标识与审计留痕配置，双人扁平化协作均具特批放行权限）。
- **客户与样品**：`customers`（自动统计 + 人工跟进 + 默认单据抬头/地址/币种 + 副联系人 `secondary_contacts` + 常用货代仓 `shipping_warehouse` + 商机阶段 `pipeline_stage` / 丢单原因 `lost_reason` / 获客来源 `lead_source` / 主沟通号 `wa_channel` / 标签 `tags text[]`）、`customers_live` 动态视图（实时沉默天数、实时优先级、排除「不再跟进」、实时未结尾款/已发未结/待发单数/客均单额）、`customer_followups`（追加式结构化跟进时间线）、`customer_samples`、`sample_revisions`（多版本打样记录与私有附件）、`sample_credits`（样费实收/退款/大货抵扣/折价/冲销流水）及 `sample_workspace` / `sample_funds` 视图。
- **外贸单据**：`trade_documents`、`trade_document_versions`（不可变出具快照与 PDF SHA-256）、`trade_document_settings`（公司、共用银行账户、条款、常用箱规模板）。
- **产品与手册**：`factory_products`（含 `business_line` 区分 `factory` 常规工厂款与 `clearance` 尾货现货）、`factory_sku_ledger`、`catalog_settings`（`factory:taxonomy` / `factory:global` / `factory:order` / `factory:analytics`）、`products`（历史尾货表，已幂等迁入 `factory_products` 并保留原表回滚安全）、`catalog_staff`（历史表，已不再做二次拦截）、`catalog_presets`、`catalog_share_links`、`catalog_share_views`、`catalog_inquiries`（对客展厅 `#INQ-XXXX` 选品单快照与 PI/订单状态关联）。

### 3.2 关键数据库函数

- `public.refresh_customers_from_orders()`：汇总有效订单更新客户统计，保留零订单意向客户并在首单时按 `customer_key` 原地转正。
- `public.customer_match_key(contact, name, country)`：统一匹配键（优先 `contact`，否则 `name + country`）。
- `public.set_customer_derived_fields()`：计算复购状态、客户价值等级、复购潜力、跟进优先级（`total_orders = 0` 归为 `意向未成单` / `意向跟进`；标记「不再跟进」则优先级锁定为 `不再跟进`）以及商机阶段自洽（成单客户锁定 `已成交` 并清空 `lost_reason`）。
- `public.customers_live` 视图与 `public.customer_list_page(jsonb, text, integer, integer)`：仅 `service_role` 可读/调用。按香港当日实时重算沉默天数与跟进优先级，聚合客户级未结尾款/已发未结/待发单数/客均单额，支撑客户列表全字段检索（含副联系人、货代仓、抬头、标签）、多维筛选（阶段/标签/来源/WA 主号/尾款风险）与 8 种排序（含 `unpaid_desc` 与 `last_follow_desc`）。
- `public.update_customer_profile(...)` 与 `public.update_customer_crm_fields(...)`：仅 `service_role` 调用。前者支持安全修改主联系方式（改号前先将按旧键匹配的未绑定历史订单/单据/分享/询盘锚定到 `customer_id`，冲突时提示去合并）；后者原子更新商机阶段、丢单原因、获客来源、主沟通号与标签（并校验未成单客户不可手改 `已成交`；移入 `暂缓/丢单` 自动清空 `next_follow_date`，手动重新激活出 `暂缓/丢单` 时同步唤醒「不再跟进」状态）。
- `public.advance_customer_pipeline_stage(uuid, text)` 与画册分享 / PI / `#INQ` / 样品 / 人工跟进联动：发专属画册或关联 `#INQ` 自动推进至 `已发画册`，建非作废 PI 自动推进至 `报价/已发PI`，新建活跃样品记录自动推进至 `寄样/确认细节`，追加人工跟进按动作类型自动前向推进（标记「不再跟进」则同步归入 `暂缓/丢单` 并清提醒），只向前推进不倒退、不覆盖 `暂缓/丢单`；下单由统计刷新直接转 `已成交`。
- `public.save_customer_sample(...)`：仅 `service_role` 调用。事务内创建或更新 `customer_samples`；样品状态首次进入 `已寄出` 时按配置（默认 7 天）自动为客户设置 `next_follow_date`（不覆盖更早的已有提醒，且忽略「不再跟进」客户）。
- `public.get_buyer_intent_radar(integer, integer)`：仅 `service_role` 调用。汇总近 72h 打开画册、点看款式、点 WA 询价或提交 `#INQ` 但尚未下新单的高意向客户，排除「不再跟进」与「暂缓/丢单」，按热度排序返回热点款号与距今小时数。
- `public.save_order_workspace(...)` 是新建和编辑订单的入口。底层调用 `save_order_with_catalog_items()` 保存订单头、月度编号与货号明细，按需通过 `save_order_with_business_links()` 关联客户或 PI。客户统计和来源询盘关联在同一事务内提交。同一新增表单的 `submission_id` 只生成一张订单。
- `public.apply_factory_sku_plan(...)`：事务内应用存量货号补号计划。
- `public.publish_catalog_preset_link(...)` 仅由 `service_role` 调用。按预览时的预设版本校验并原子发布，一个预设只占用一条长期链接。再次发布更新标题、范围和币种，沿用原 Token、暂停状态及浏览记录。
- `public.get_order_filter_options()` / `public.get_repeat_order_ids(uuid[])` / `public.get_customer_overview_stats(date)` / `public.refresh_customer_stats_for_keys(text[], uuid[])` / `public.get_showroom_sku_demand()`：仅由 `service_role` 调用的单 RTT 聚合与按受影响客户增量刷新统计函数（均保留应用层降级兼容）。
- `public.merge_customers(p_source_id uuid, p_target_id uuid)`：仅由 `service_role` 调用。事务内按 ID 顺序加锁，原子将源客户的订单（含未绑外键但匹配 `customer_key` 的历史订单）、外贸单据、跟进时间线、画册分享、展厅 `#INQ` 询盘与样品记录 `customer_samples` 归并至目标主档案，保留并去重副联系人（源主号不同时自动归档为「原合并号码」）、合并货代仓/备注/默认单据/标签并集、保留来源与 WA 主号及更高商机阶段，删除重复档案并增量重算目标客户统计。
- **工厂履约全链路与业务归一函数（均仅 `service_role` 可调用）**：`save_sample_revision()`（多版本打样与并发 `updated_at` 保护）、`fulfillment_queue(date)`（工作台样品待办、排除已取消样品待收样费、生产阻塞/完工就绪计数与交期预警聚合）、`save_production_task()` / `delete_production_task()`（按订单加锁拆厂排产、安全删除未下发无验货空任务与重算明细 `ready_qty`）、`issue_production_sheet_v2()`（基于 `production_sheet_inspection` 区分价格/联系方式硬阻断与 OEM 品牌标软提示，支持 `oem_brand_logo` 显式字段与人工确认覆盖后固化快照）、`confirm_order_shipment()` / `void_order_shipment()` / `refresh_shipment_totals()`（分批出货、期初核对、双人扁平化逐批特批放行留痕与冲销）、`record_fx_contract_adjustment()`（外币合同原币银行扣费/零头减免核销，含纯 0 RMB 原币核销）、`append_trade_document_send_log()` / `delete_draft_trade_document()`（无降级记录外贸单据外发留痕与安全删除空白草稿）。

### 3.3 媒体与存储（Cloudflare R2 + Supabase Storage）

- **Cloudflare R2（`R2_BUCKET=rovon-media`，`media.rovonglobal.com`，可选启用）**：托管公开商品图（原图 + `_t.jpg` + `_f.jpg`，带 `public, max-age=31536000, immutable` 缓存头与 CORS）。代码层采用双读单写策略：配置 `R2_*` 变量后新上传直写 R2、存量通过 `scripts/catalog/migrate-images-to-r2.mjs` 幂等迁移；未配置时无缝回退 Supabase `catalog-product-images`。
- `catalog-product-images`（Supabase Storage）：历史商品图与未启用 R2 时的回退桶。
- `catalog-template-assets` / `catalog-template-staging`：手册整页模板及 >4 MiB 大图限时中转桶（处理后清理，上限 20 MiB）。
- `trade-document-files`（私有，服务端签发短时链接）：外贸单据商品图 (`images/`)、PDF 版本、订单凭证/工艺图/验货实拍附件 (`order-attachments/<order_id>/`) 及样品附件 (`sample-attachments/<sample_id>/`，单文件 ≤4 MiB，60s 签名)。
- `order-attachment-staging`（私有，单文件上限 8 MiB）。订单附件超过 4 MiB 时直传暂存桶。服务端复核文件类型和大小，保存附件记录后移除暂存对象。底单 OCR 读取已留档图片。

### 3.4 迁移文件列表（`supabase/migrations/`）

1. `20260627052249_init_rovon_core.sql` — 核心订单与客户表
2. `20260627054338_phase2_core_business_loop.sql` — 客户统计刷新与衍生字段函数
3. `20260628090000_add_order_shipping_fields.sql` — 发货六字段
4. `20260628093000_add_daily_lead_manual_increase_overrides.sql` —（历史潜客表，已于 2026-12-11 移除）
5. `20260628120000_add_order_items_and_deposit.sql` — 订单明细与定金字段
6. `20260628123000_add_order_payment_details.sql` — 支付货币、RMB 收款方式与付款备注
7. `20260917070334_add_daily_leads_whatsapp3.sql` —（历史潜客表）
8. `20260918025512_add_whatsapp4_whatsapp_only_leads.sql` —（历史潜客表）
9. `20261008033128_optional_trade_documents.sql` — 外贸单据三表与存储桶
10. `20261012102757_monthly_order_numbers.sql` — 月度短号兼容结构
11. `20261012104117_activate_monthly_order_numbers.sql` — 历史短号转换与激活
12. `20261211053845_drop_retired_daily_leads.sql` — 移除已下线潜客表与函数
13. `20261211082902_integrate_catalog_data.sql` — 并入产品库与手册数据表
14. `20261211082907_save_catalog_order_lines.sql` — `order_items.catalog_snapshot` 与原子保存 RPC
15. `20261211083521_stage_catalog_template_uploads.sql` — 模板大文件暂存桶
16. `20261212021648_allow_native_catalog_staff.sql` — 原生经营账号手册成员授权
17. `20261212110000_catalog_presets_and_shares.sql` — 目录预设与客户分享链接/浏览回流
18. `20261212120000_order_payments_ledger.sql` — 订单分笔/跨币种收款台账
19. `20261212130000_customer_prospects_and_followups.sql` — 意向客户状态、默认单据字段与跟进时间线
20. `20261212140000_order_attachments.sql` — 订单凭证附件表
21. `20261212150000_guard_order_payments_and_shipping.sql` — 收款、减免、余额和发货校验
22. `20261212151000_customer_followup_consistency.sql` — 跟进时间线与提醒的事务更新
23. `20261212152000_link_customers_and_pi_orders.sql` — 联系方式匹配、客户关联、PI 转单与分享报价快照
24. `20261212153000_stage_order_attachments.sql` — 大附件私有暂存桶
25. `20261212154000_business_dashboard_summary.sql` — 看板和款号动销数据库汇总
26. `20261212155000_import_orders_atomically.sql` — CSV 订单与明细事务导入
27. `20261212160000_catalog_preset_publications.sql` — 预设长期链接、发布版本、唯一约束与受限发布函数。增量升级，既有画册和预设保留。
28. `20261213100000_performance_rpcs_and_incremental_refresh.sql` — 订单/客户性能索引与 4 个单 RTT 聚合/增量刷新 RPC（`get_order_filter_options`、`get_repeat_order_ids`、`get_customer_overview_stats`、`refresh_customer_stats_for_keys`），纯增量且仅授权 `service_role`。
29. `20261214120000_clearance_business_line_and_customer_merge.sql` — 为 `factory_products` 新增 `business_line`（`'factory' | 'clearance'`）与索引、放宽触发器仅约束常规工厂款、幂等复制 `public.products` 活跃尾货至统一引擎，并新增 `service_role` 专用事务函数 `merge_customers(uuid, uuid)`。
30. `20261214150000_catalog_inquiries.sql` — 新增 `public.catalog_inquiries` 表（启用 RLS 且仅授予 `service_role`）持久化 `/c/[token]` 展厅 `#INQ-XXXX` 选品单快照与 PI/订单转化状态，并扩展 `merge_customers()` 同步改绑客户关联询盘。
31. `20261214160000_showroom_sku_demand_rpc.sql` — 新增 `catalog_share_views_product_click_idx` 部分索引与 `service_role` 专用聚合 RPC `get_showroom_sku_demand()`，将展厅询盘/点击需求统计下推数据库单 RTT 完成。
32. `20261214160100_catalog_publication_conflict_status.sql` — 发布冲突使用 PT409，保留 HTTP 409。
33. `20261216050000_catalog_operations.sql` — 新增订单提交标识和非空唯一索引。七个函数只供服务端调用。订单列表使用 order_list_page，客户详情使用 customer_workspace，动销使用 catalog_sales_dashboard。save_order_workspace 在订单事务内更新客户统计及询盘，save_inquiry_pi 同步 PI 关联。insert_clearance_batch 按图片请求编号去重，record_catalog_view 原子核销查看次数并记事件。部署应用前先完成迁移，旧记录不回填。
34. `20261219003158_order_line_pricing_and_source.sql` — order_items 追加可空的 business_line、manual_code、item_description、unit_price_rmb。单价为空时以原始行总额为准。save_order_with_catalog_items 在原事务内写入这些字段，保护新明细不被汇总 CSV 覆盖，不回填旧行。
35. `20261225090000_crm_step1_live_metrics_contacts_inquiries.sql` — 客户表追加 `secondary_contacts` 与 `shipping_warehouse`，新增 `customers_live` 动态视图（按香港当日实时计算沉默天数与跟进优先级，排除「不再跟进」）、`customer_list_page`（全字段搜索与多维排序）与 `update_customer_profile`（修改主联系方式前自动锚定历史订单/单据/分享/询盘归属），扩展 `customer_workspace` 返回关联 `#INQ` 展厅询盘并升级 `merge_customers` 保留副联系人与货代仓。
36. `20261225120000_crm_step2_pipeline_radar_tags_risk.sql` — 客户表追加 `pipeline_stage`、`lost_reason`、`lead_source`、`wa_channel`、`tags`（`text[]` + GIN 索引），新增画册分享/PI/`#INQ`/订单四路只向前自动推进商机阶段触发器；扩展 `customers_live` 动态聚合客户级未结尾款/已发未结/待发货单数/客均订单额；新增 `get_buyer_intent_radar()`（近 72h 画册浏览与 `#INQ` 高意向买家雷达）与 `update_customer_crm_fields()` 原子更新 RPC；同步升级 `get_customer_overview_stats`、`customer_list_page` 与 `merge_customers`。
37. `20261225150000_crm_step3_samples_and_timeline.sql` — 新增 `public.customer_samples` 轻量化样品/OEM打样追踪表（启用 RLS 仅 `service_role` 可读写）、活跃样品自动推进 `寄样/确认细节` 触发器与 `save_customer_sample()` 原子 RPC（寄出自动设定 7–10 天回访提醒，不覆盖更早提醒、不激活「不再跟进」客户）；扩展 `customer_workspace(uuid)` 单 RTT 返回 `samples` 与 `payments` 供全景活动时间轴归并；升级 `merge_customers()` 同步迁移样品记录。
38. `20261225180000_crm_polish_alignment.sql` — 对齐 `save_customer_followup()` 与 `update_customer_crm_fields()` 的商机阶段及提醒语义（人工跟进按动作自动向前推进商机阶段、标记「不再跟进」自动转入 `暂缓/丢单` 并清提醒；移入 `暂缓/丢单` 自动清空 `next_follow_date`，重新激活时同步唤醒 `follow_priority`）；`customer_list_page()` 增加 `last_follow_desc` 排序以统一替代旧版独立「近 5 日已跟进」子表。
39. `20261226010000_sample_fulfillment.sql` — 新增 `staff_roles`、`sample_revisions`、`sample_credits` 与 `sample_workspace` / `sample_funds` 视图，新增 `save_sample_revision()` 与 `fulfillment_queue()`，支持多版本打样、样品附件、样费收退与大货抵扣流水、承诺交期与实际交付日跟踪。
40. `20261226020000_production.sql` — 新增 `production_tasks`、`production_task_items`、`production_task_versions`、`production_sheets` 与 `production_board` 视图，新增 `save_production_task()` 与 `issue_production_sheet()`，支持按自有/外协工厂拆单排产、缺料阻塞、验货合格/返工重算 `ready_qty` 与脱敏生产通知单 PDF 版本固化。
41. `20261226030000_shipments.sql` — 新增 `order_shipments` 与 `order_shipment_items`，新增 `confirm_order_shipment()`、`void_order_shipment()`、`refresh_shipment_totals()`，支持分批出货、历史部分发货期初核对、老板 `owner` 单批例外特批放行、批次冲销与批次关联 CI/PL 数量校验。
42. `20261226040000_order_costs.sql` — 新增订单与明细直接成本表，支持按人民币分录入行成本、卖方运费、加工费与其他直接费用，支撑 `/orders/costs` 按月/款号盈利复盘。
43. `20261226050000_factory_settlement.sql` — 支持外币合同按原币余额控放货（跨币种收款支持登记「本次折抵合同原币」，样费按比例折抵）、按发货批次派生 CI/PL（保留显式整单合开）与询盘/PI 返单防重联动。
44. `20261226060000_system_unification.sql` — 全链路业务打通与架构归一迁移：新增 `order_payments.contract_waived` 与 `record_fx_contract_adjustment()` 支持外币合同银行扣费/零头原币核销；`save_order_workspace()` 支持微调既有外币合同总额；`confirm_order_shipment()` 改为双人扁平化特批放行（填写原因留痕即可）；`customer_samples.fee_status` 增加 `'已退样费'` 并修正退款/取消样品状态及外币合同/未发货大货样费冲销；`sample_workspace` 补充 `customer_contact` 与 `shipping_status`；`fulfillment_queue()` 排除已取消样品待收样费并增加 `production_blocked` / `production_ready`；新增 `production_tasks.oem_brand_logo`、`delete_production_task()`、`production_sheet_inspection` 视图与 `issue_production_sheet_v2()`（允许印制客户自有 OEM Logo 同时硬阻断价格与联系方式外泄），`production_board` 纳入部分未排产订单与付款/就绪状态；新增 `append_trade_document_send_log()`（记外发不降级已出具单据）与 `delete_draft_trade_document()`；`order_list_page()` 扩展检索批次号/物流单号/柜号/仓库；授予 `service_role` 对 `staff_roles` 的删除权限。

## 4. 核心业务计算口径

### 4.1 Dashboard 与销售统计

- 周期配置由 `getDashboardData()` 统一解析：`default_12m` / `this_year` 按月；`this_month` / `last_30d` / `last_90d` 按天；`custom` 跨度 ≤ 90 天按天、> 90 天按月，图表标题随粒度自动切换。
- 首屏分为「今日实时待办」与「周期经营表现」两段：上半区展示 4 张核心状态卡与 Tab 切换紧凑处理队列（`待收尾款` / `待发货订单` / `需跟进客户`），始终按当前状态实时汇总；下半区集成周期切换与折叠式自定义日期范围，由 `business_dashboard_summary()` 按日或月、按国家聚合。

### 4.2 订单、样品、生产跟单、分批出货与盈利复盘

- **月度短编号与 CSV 导入**：格式为 `R` + 订单日期 `YYMM` + 3 位起月度流水号（如 `R2610-001`），由 `order_number_counters` 原子分配并固定不变；历史旧号保留在 `legacy_order_no` 与 `order_number_aliases`（可互搜、删单持续占号）。CSV 导入兼容 UTF-8 / GBK / GB18030 且由 `import_business_orders()` 事务防错；关联商品明细、生产模式或已发生样费抵扣的订单禁止被汇总 CSV 覆盖。
- **多明细汇总与收款结算**：`orders.quantity` 和 `orders.sales_amount_rmb` 等于 `order_items` 合计；单品类保留原类目，多品类汇总为 `混合`。`record_order_payment()` 锁定订单防重登记分笔到账与减免（减免不计入现金实收）。勾选「按外币合同结清后放货」的订单（外币 PI 转单默认勾选，含附加费）按合同原币余额校验放货，跨币种收款须填写约定「本次折抵合同原币」，并支持通过 `record_fx_contract_adjustment()` 登记银行扣费/零头原币核销（`contract_waived`，可纯 0 RMB 核销）及在订单编辑页微调合同总额；样费按订单人民币销售额与合同总额比例折抵；人民币销售统计与看板汇总仍统一按有效人民币成交额与实际到账口径。
- **样品管理与样费抵扣 (`/samples`)**：统一由 `SamplePanel` 承载 `/samples` 与客户详情「样品与打样」页签（旧版独立 `CustomerSamplesPanel` 与 `/api/customers/[id]/samples*` 已退役）。样品独立于大货营收统计；支持一键生成「样品 PI」、支持从展厅 `#INQ` 询盘一键转样品单；每次改版保留旧版物流与反馈，确认满意后可转大货 PI 或订单（样品 PI 禁止直接转大货单）。样费支持全额/部分退款（状态落入 `已退样费`，已取消样品不再卡死待收样费），实收净额在约定上限以内的部分可登记「抵扣货款」（减少订单应收、不增现金实收，并支持外币合同 `contract_due` 校验）或「报价已折价」（仅占用额度）；未发货有效大货单与已取消单均可逐笔释放额度。
- **生产跟单与通知单 (`/production`)**：订单在「交期与定制」启用「生产跟单」后进入看板；支持按自有/外协工厂拆单（部分未分配款式的订单仍持续在「待排产」可见）、删除未下发无验货空任务、标注关键物料缺料与预计到料日、累计登记合格与返工数（驱动 `order_items.ready_qty`）、列表直接展示付款/出货就绪态与「去分批出货」快捷入口。生产通知单 PDF 仅投影本厂工艺、包装、明确填写的 `oem_brand_logo`（支持印制客户自有品牌标）、勾选工艺图与样品依据，`production_sheet_inspection` 硬性阻断价格/金额与客户联系方式外泄，对正文命中的客户名/国家透出精确词条并允许勾选「确认允许 OEM 品牌标」后通过 `issue_production_sheet_v2()` 固化版本（已引用工艺图禁止删除）。
- **订单操作台、分批出货与实际交付**：`/orders/[id]/edit` 收口为 5 页签「订单履约操作台」（`履约与出货` / `收款台账` / `成本与利润` / `单据与附件` / `修改订单与明细`），顶部常驻双币余额摘要头。整单尾款结清后方可发货（现货可发 = 订购 − 已发，生产款可发 = 合格 − 已发）；分批出货内建「一键填满可发数」、常用货代仓自动回填与行内底单上传 + AI OCR；双人扁平化协作下，老板与助理均可逐批勾选特批并填原因放行（记录 `override_by` / `override_reason` / `override_at`，不冲减欠款，工作台「已发未结清」持续提示）。历史部分发货单先完成期初核对后再录新批；从订单/PI 派生 CI/PL 时完整合并原 PI 单价/描述/银行/条款与批次实发数量/箱重体积/物流信息（确需整单合开须显式确认）。交货代仓/装船订单在发齐后补填实际交付日，工厂交货/国际快递取发货日。
- **直接成本与盈利复盘 (`/orders/costs`)**：订单明细行成本、卖方运费、加工费及其他直接费用按人民币分保存；录入成本时自动推荐该款历史核定成本或产品库 `costCny` 底价并展示关联生产工厂/返工提示，同时展示减免与汇兑差异后的净实收。订单贡献 = 有效成交额 − 货品成本 − 卖方运费 − 加工费 − 其他直接费用（样品净收支仅旁注展示，不并入大货贡献）。盈利复盘按月汇总全部有效订单成交额并支持点击下钻当月待补成本订单清单，贡献合计仅统计成本完整的订单，款号毛利仅统计有单价成本的明细。
- **订单展示、回跳与表单体验**：履约状态先判断取消/退款，`src/lib/shipping.ts` 的 `shippingCaption` 仅对有效未发货和备货中订单计算下单天数。`list-feedback.tsx` 负责列表切换反馈（覆盖工作台/订单/单据/样品/生产跟单），`list-position.tsx` 仅在当前标签页内存保存列表位置。工作台及订单页共用 `OrderNextAction`，新建/编辑使用 `useActionState` 与 `OrderFormContext`（`OrderFormShell`），校验失败原位保留字段。`src/lib/country-detection.ts` 按国际区号与关键字自动识别国家与建议币种，不覆盖手动修改。

### 4.3 客户跟进、商机漏斗、意图雷达与去重

- **动态老化与「不再跟进」排除**：`customers_live` 视图与 `hydrateCustomerLiveMetrics()` 按香港当日实时计算沉默天数、跟进优先级与建议动作，不依赖静态列刷新；跟进结果标记「不再跟进」时自动清空到期提醒并移出工作台/客户页推荐与到期队列。已复购客户额外展示历史平均复购周期（超周期高亮提醒）。
- **买家意图雷达**：工作台与客户管理页顶部接入 `BuyerIntentRadar`（调用 `get_buyer_intent_radar(72)`），自动浮现近 72h 打开画册、点看款号或提交 `#INQ` 但尚未下新单的高意向客户（无信号时不占位）；展厅询盘台支持一键将匿名 `#INQ` 建档为意向客户或关联已有客户，并回流至客户全景与速览抽屉。
- **轻量商机漏斗与客户画像**：未成单意向客户沿 `新线索 → 已发画册 → 报价/已发PI → 寄样/确认细节 → 待付定金 → 已成交 / 暂缓/丢单` 推进，发画册/关联 `#INQ`/建 PI/下单由数据库触发器自动向前推进；客户管理页支持「列表 / 商机看板」双视图切换，并可维护多联系人（最多 15 条）、常用国内货代仓、获客来源、WA1–WA4 主沟通号与自定义标签（最多 12 个）用于精准筛客推新品。
- **客户级财务与履约风控**：`customers_live` 按有效订单实时汇总每位客户的 `unpaid_balance_rmb`、`shipped_unpaid_rmb`、`shipped_unpaid_count`、`pending_ship_count` 与 `avg_order_value_rmb`，在列表快捷 Tab（「有未结尾款」）、`unpaid_desc` 排序、详情 KPI 条与速览抽屉直接预警。
- **全景活动时间轴、样品追踪与高效发客** (`/customers/[id]` & `CustomerQuickDrawer`)：补录旧记录只增加历史；登记最新跟进时可另设或取消下次提醒，日期留空保留现有提醒。详情页通过 `CustomerPanoramicTabs` 收口为 5 个 Tab（`全景活动轴` / `样品与打样` / `历史报价与成交价` / `历史订单` / `单据·询盘·画册·已购`，支持 `?tab=` URL 同步）。`buildCustomerActivityTimeline()` 在应用层无冗余地将人工跟进、画册浏览、`#INQ` 询盘、外贸单据（含 `send_logs` 外发留痕）、订单、收款流水、发货与去重后的样品改版记录合并为可分类筛选的统一时间流；「样品与打样」Tab 直接复用统一的 `SamplePanel`；`WaTemplatePicker` 按客户国家自动推荐 `EN/FR/ES/AR` 语种并注入画册链接、PI 号、样品单号与原币/人民币尾款生成一键 WhatsApp 话术；新建意向客户与追加跟进内置「粘贴 WhatsApp 聊天一键解析」（复用 `/api/ai/parse-text`，无 AI Key 时按确定性规则稳定提取）。
- **匹配、安全改号、跨模块复用与重复排查**：自动匹配规范化电话格式并优先使用显式 `customer_id`，姓名和国家仅在联系方式缺失时联合匹配；编辑页修改主联系方式由 `update_customer_profile()` 先锚定历史关联再改键，避免订单/单据脱钩；新建订单（`searchOrderCustomers`）与外贸单据（`TradeCustomerCombobox` → `/api/customers/search`）均已复用 `customer_list_page` 全字段搜索（支持按副联系人、抬头、货代仓检索），新建订单自动提示客户常用货代/仓库并支持一键填入发货备注，画册分享页（`/catalog/shares?customer=`）自动匹配客户 `wa_channel` 主沟通号；数据检查页（全量分页扫描）同时将主/副联系人号码纳入判重，不再将意向未成单客户误报为缺少下单日期异常，并支持通过 `merge_customers()` 一键事务归并且完整汇报订单/单据/跟进/分享/询盘/样品迁移数量。

### 4.4 工厂产品、图像管线与动销

- 后台产品表每批渲染 40 款。分类读取在 React 服务端渲染期间按请求复用，写入前直接读最新版本。选款接口在单次请求内共享分类读取，保存时只批量核对新增或变更的规格。

- **图像与字体打包**：商品上传在浏览器由 `src/lib/catalog/browserImage.js` 压缩至最长边 ≤1600 px JPEG，服务端入库时并行预生成 `_t.jpg`（520px）与 `_f.jpg`（1200px）规格图（配置 Cloudflare R2 后直写 R2 并附带永久不可变缓存头，读取侧保留 Supabase 双读兼容与旧图懒回填，存量迁移脚本见 `scripts/catalog/migrate-images-to-r2.mjs`，存量缩略图回填脚本见 `scripts/catalog/backfill-thumbnails.mjs`）；经营后台列表通过 `catalogAssetUrl.js` 直连 CDN `_t.jpg` 缩略图，对客画册 `/c/[token]` 在完成访问校验后对已迁至 R2 的入选款直连 `media.rovonglobal.com` `_t.jpg`/`_f.jpg`（未迁旧图与本地测试自动回退 `/api/share/[token]/image`），列表采用 48 款分批渐进渲染。整页模板服务端缩放至 1800 × 2400 px；材质纹理生成 810 × 160 px PNG。`next.config.ts` 显式追踪 `assets/fonts`、`assets/textures`、`assets/trade-documents` 与 sharp 运行时文件（供工厂 PDF、分享水印 PDF、单据 PDF 使用，字体/纹理/底板均带模块级 Buffer 缓存）。
- **尾货业务线 (`businessLine = 'clearance'`)**：与常规工厂款共用 `factory_products` 表、图像预生成 `_t/_f` CDN、预设/分享展厅 `/c/[token]` 与 `CatalogPicker` 选款；业务层按 `businessLine` 隔离：尾货走极速批量传图 + 轻量 `ROVON-NNN` 流水号（不占用工厂永久 `factory_sku_ledger` 与品类材质校验），常规工厂产品库、工厂出册默认筛选与结构统计均默认仅统计 `factory`，发布尾货画册时可在「在线画册与分享」一键切换至「尾货专区」。
- **款号动销**：统一库调用一次 `catalog_sales_dashboard()`，内部复用 `factory_sales_insights_summary()` 和 `get_showroom_sku_demand()`。销售榜展示前 30 个规格，预警单独匹配有需求的商品并按订单去重。缺少新函数和隔离数据源时使用备用聚合逻辑。已彻底移除原旧版尾货独立后端（`pdfCatalog.js`、`productsRepository.js`、`settingsRepository.js`、`templateRepository.js`、`localProducts.js`、`localSettings.js`、`catalogThemes.js` 及 `/api/catalog/{products,settings,templates,session}`）。
- **批量导入脚本提示**：`scripts/catalog/import-factory-table.mjs` 仅适配旧独立源模式，统一库日常录入请直接通过「工厂产品库」完成。

### 4.5 在线画册、展厅与询价

- `catalog_presets` 保存长期画册定义，已发布版本存在 `catalog_share_links`（以 `published_preset_id` / `published_preset_updated_at` 关联）。`/catalog/shares` 采用「3-Tab 管理台（长期公开画册 / 客户专属链接 / 展厅回流询盘 `#INQ`）⇄ 页内全宽统一制作台（`CatalogComposerWorkspace`）」两态架构：长期画册、客户专属链接、导出实体 PDF 三种输出在制作台顶部 3 选 1 无缝切换，共用同一套内联选品与币种配置及右栏全高实时商品预览/生成结果区（零弹窗套弹窗），长期画册支持一步「保存并发布 / 保存并更新线上链接」并保持原 Token 与浏览记录不变。
- **V2 筛选引擎 (`filters.version === 2`)**：直接复用 `catalog_presets.filters` / `catalog_share_links.filters` JSONB 列（零数据库迁移，100% 兼容旧版 v1 预设与链接）。核心能力：① `categories` / `materials` / `genders` / `tags` 以 `null` 表示「不限」，新增分类自动收录新品，停用或删除旧分类时解析器宽容降级（不再导致公开链接报 `SHARE_SCOPE_UNAVAILABLE`）；② 支持多条 `rules[]` 求并集（取代旧版 `perCategory` 特例，支持分品类设价及常规+尾货合册）；③ 支持动态规则叠加 `includeIds` / `excludeIds` 单款微调；④ 支持 `onlyBestSellers`、`recentDays`、`inStockOnly`、`tags` 及画册级 `sortBy`（`catalog_order` / `best_seller_first` / `newest` / `price_asc` / `price_desc`）；⑤ 统一 `isShowroomEligible()` 作为后台预览与展厅展示的单一门禁真相源。
- 长期画册免客户登录，无到期时间、查看次数上限或密码，使用品牌水印并关闭 PDF 下载。专属画册可关联客户，独立管理口令、有效期、查看次数和 PDF；固定款号且有有效期的专属画册可以锁定报价。
- 展厅配置使用 `catalog_settings` 的 `factory:global`，包括 `whatsappChannels`（多业务 WhatsApp 号码白名单，含默认主号、默认取后 4 位的 `?wa=` 尾标与换号自动保留的旧尾标别名；自动同步默认主号至 `whatsapp` 兼容 PDF 与旧读取）、`showroomPhotos.owner/factory`。普通画册可在 `/api/share/[token]/brand/[slot]` 读取当前照片，接口沿用画册的口令、暂停、到期及访问次数校验。公开画册按 URL `?wa=尾标` 仅下发命中的单个号码，未带参数或非法参数统一回退默认主号，不泄露其余号码。商品卡优先主图，最多切换前 5 张，详情显示现有的全部图片。
- 对外画册严禁暴露内部「产品名称」（`title`），服务端 `buildPublicSharePayload` 剔除该字段且公开 `label` 不回退 `title`，全页统一展示货号。选品清单与偏好设置以浏览器本地存储保留，按站点与画册区分。对客画册 `/c/[token]` 耦合官网 `rovonglobal.com` 视觉体系（曜石黑/暖石白/香槟金、柔和分层圆角与胶囊筛选、`Instrument Serif` + `Archivo` + `IBM Plex Mono`），提供 `EN/FR/ES/AR` 界面切换（含阿语 RTL）、首屏工厂实证弹窗、排序/价格段/只看已选、双列（货号独占单行 + 双规格卡内切换器）与单列大图切换、混批 MOQ 进度条、单款直询、单品颜色偏好与现货/OEM/可折叠目的地勾选、基于规格重量的预估净重/折叠体积参考，以及前端 Canvas 选品报价长图 PNG 导出。WhatsApp 入口始终生成带原生加粗的精简英文货号询盘（默认混色省略、仅在指定颜色时列明，末尾附参考重量/体积、目的地与 `#shortCode`），并在事件 `meta.waCode` 记录命中尾标；无可用号码时提供复制清单。
- 工厂产品库支持在列表一键「设为主推 / 取消主推」或编辑页勾选 `isBestSeller`（持久化于 `factory_products.data` JSONB，无需数据库迁移），对客画册按该手动标记展示 `Best Seller` 角标；同时支持为产品维护内部「商业货盘标签」（`factory_products.data.tags`，单款最多 16 个、单标签 ≤24 字），提供单款编辑、列表按标签筛选及 `PATCH /api/catalog/factory/products`（`action: 'tags'`）单次最高 500 款批量增删标签；商业标签仅用于内部管理与 V2 画册选品，绝不透出至 `/c/[token]` 对客载荷。
- 画册 Open Graph 元数据使用公开品牌文案与照片，绝对地址沿生产品牌域名配置。识别到的 WhatsApp 和 Meta 预览客户端只得到品牌页面，不读画册数据、不写浏览事件。`HEAD` 在代理层返回无正文响应。通过访问校验且已生成画册内容后，`record_catalog_view()` 在同一事务内更新计数和写入浏览事件。限次链接必须先成功核销名额才返回画册，不限次链接可在响应后记录。

## 5. 回归测试索引

`package.json` 中的专项测试脚本（均可在无真实库写入的隔离环境运行）：

- `test:fulfillment` — PGlite 全量迁移隔离回归（含 `scripts/system-unification-cases.mjs`），覆盖工厂履约 Phase 1–4、外币合同结算与业务全链路归一：样品改版/并发锁/退费/样费抵扣与未发大货冲销、按厂拆单/删空任务/未排齐可见/OEM Logo 印制与硬脱敏检视/生产通知单快照、分批出货/期初核对/双人扁平特批/批次单据与冲销、订单直接成本与盈利复盘、外币原币结清放货与银行扣费原币核销、跨币种折抵、外发留痕不降草稿、草稿删除、批次号搜索与 CSV 防覆盖。
- `test:batch4` — 装柜/CBM 估算、箱规模板校验、WhatsApp 文本拆分、重复客户检测、款号动销/滞销统计
- `test:batch3` — 跟进到期分级、意向客户匹配键、WhatsApp 直链、PI 工厂定制字段
- `test:batch2` — 尾款余额与已发未清风控、单据外币建议单价换算
- `test:business-integrity` — 用隔离数据库验证收款重试、减免、发货、补录跟进、客户转正、重复转单、CSV 回滚和汇总
- `test:p0-p1` — 用 PGlite 真实执行全部迁移验证 `business_line` 尾货迁入、工厂品类触发器隔离与 `merge_customers` 事务归并，以及应用层 `ROVON-NNN` 自动发号、统计隔离与尾货展厅解析
- `test:p3-loop` — 访问限次、批量建款与重试、订单防重复提交与事务回滚、客户全景、销售榜外商品、多规格去重及函数权限。
- `test:crm-step1` — 客户动态沉默天数与实时优先级老化、「不再跟进」自动排除、主联系方式安全改号并锚定历史订单、副联系人与货代仓保存/合并/全字段检索、多维排序以及客户全景 `#INQ` 询盘联动。
- `test:crm-step2` — 商机阶段只向前自动推进触发器（画册分享/PI/`#INQ`/订单）、近 72h 买家意图雷达聚合与排除规则、客户级未结尾款/已发未结/待发货风控指标、标签/来源/WA 沟通号筛选与合并保留。
- `test:crm-step3` — 样品/打样生命周期、寄出自动推进 `寄样/确认细节` 与 7–10 天回访提醒（不覆盖更早提醒、不激活「不再跟进」、不降级已成交客户）、`customer_workspace` 单 RTT 返回 `samples` + `payments`、`merge_customers` 同步迁移样品，以及应用层全景时间轴归并、`EN/FR/ES/AR` WhatsApp 话术渲染与 WhatsApp 聊天粘贴解析。
- `test:factory-shares` — 预设发布、更新原地址、并发防重、暂停恢复、品牌照片访问、内部产品名防外流、多 WhatsApp 号码白名单分流与防劫持/旧尾标转接、专属分享权限、双币种和水印 PDF。数据库部分用隔离实例执行真实迁移并检查发布函数权限。
- `test:r2-storage` — Cloudflare R2 AWS SigV4 上传/HEAD/删除、双读校验、画册直连 CDN stem 映射、后台 `_t.jpg` 缩略图改写与删除联动。
- `test:share-preview` — 构建后启动隔离实例，通过实际 HTTP 响应验证 Open Graph 与 JPEG、两套语言声明、预览和 `HEAD` 零计数，以及正常访问、限次、密码、暂停和过期。
- `test:trade-documents` — 单据模型、共用银行、混箱计算、版本号并发、不可变版本与 PDF 生成
- `test:order-numbering` — 月度短号并发分配、预显示、旧号别名与 CSV 导入导出
- `test:factory-filters-v2` — V2 筛选引擎（`不限 = null` 自动收录新分类、删分类宽容降级、品类多选、多规则并集、单款加选/排除、爆款/新品/库存/排序）、批量商业打标 API、标签筛选与对客防泄漏、V2 PDF 导出。
- `test:factory*` — 工厂产品校验、货号、筛选、分品类定价、自选、排序、多币种、结构统计、分类、纹理、删除与 PDF 排版
