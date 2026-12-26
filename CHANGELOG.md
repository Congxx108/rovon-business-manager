# CHANGELOG

按时间倒序记录 ROVON 经营管理系统的核心功能迭代与数据库迁移里程碑。

## 2026-12-26 — 业务全链路打通、订单履约操作台重构与架构降熵归一（迁移 `20261226060000`）

- **增量数据库迁移（`20261226060000_system_unification.sql`）**：
  - **外币结算闭环**：`order_payments` 追加 `contract_waived` 字段，新增 `record_fx_contract_adjustment()` RPC 支持外币合同银行扣费/零头原币核销（支持纯 0 RMB 核销），`save_order_workspace()` 支持在编辑页微调既有外币合同总额。
  - **双人扁平化特批**：更新 `confirm_order_shipment()`，老板与助理均可逐批勾选特批并填写原因放行未结清订单（保留 `override_by` / `override_reason` / `override_at` 审计留痕）。
  - **样品财务与抵扣闭环**：`customer_samples.fee_status` 新增 `'已退样费'`，修正退款/取消样品卡死 `'待收样费'` 与 `fulfillment_queue()` 误计数问题；`post_sample_credit()` 支持外币合同按 `contract_due` 校验并允许未发货有效大货单与已取消单释放抵扣；`sample_workspace` 补充 `customer_contact` 与 `shipping_status`。
  - **生产单支持 OEM 客户自有 Logo 与透明脱敏**：`production_tasks` 新增 `oem_brand_logo`，新增 `production_sheet_inspection` 视图与 `issue_production_sheet_v2()`（硬阻断价格/金额与联系方式外泄，对正文命中的客户名/国家精确透出词条并允许勾选「确认允许 OEM 品牌标」后下发）；新增 `delete_production_task()` 允许删除未下发无验货空任务；`production_board` 通过 `UNION ALL` 持续暴露部分未排齐生产单并补充付款/发货就绪态。
  - **单据外发不降级与全链路检索**：新增 `append_trade_document_send_log()`（记录外发不再将已出具单据降回草稿）与 `delete_draft_trade_document()`（安全删除空白未出具草稿）；`order_list_page()` 扩展检索批次号、物流单号、柜号与仓库；授予 `service_role` 删除 `staff_roles` 权限。
- **P0/P1 核心堵点修复（Phase A）**：
  - 修复从已发批次派生 CI/PL 丢弃原 PI 单价/描述/银行/条款的问题，同步带入批次箱数、毛重、CBM、柜号、物流方式、单号与货代仓，多批选择器保留 `&copy=` 参数；新增「样品 PI」（`?sample=&purpose=sample`）与大货 PI 抵扣行（`discount` / `discount_label`）；作废空白草稿隐藏 PDF 按钮并返回清晰 400。
  - `/api/exchange-rates` 停止截断 8 个币种，完整返回全量 ISO 汇率（含 `SAR`、`TZS`、`XOF`、`XAF` 等）。
  - 修复尾货路由漏传合并设置、画册分享页 5 处 `activeCopyWaCode` 错引用与 `?line=clearance` 跳转未自动展开尾货制作台、混含尾货分享 PDF 422 崩溃、空摘要新建潜客误跳 `已发画册`、取消订单勾选未写 `已取消/退款`、订单与客户 CSV 导出忽略当前筛选条件；侧栏「在线画册与分享」新增未读 `#INQ` 角标。
- **订单履约操作台与跨模块打通（Phase B）**：
  - 重构 `/orders/[id]/edit` 为 5 页签「订单履约操作台」（`OrderDetailTabs`：`履约与出货` / `收款台账` / `成本与利润` / `单据与附件` / `修改订单与明细`），常驻双币余额摘要头，取消单保留只读收款记录；统一分批出货组件 `ShipmentCreateForm`（一键填满可发数、行内底单上传 + AI OCR、自动带入常用货代仓、统一 `SHIPPING_METHOD_OPTIONS`）；`OrderNextAction` 生产中优先提示「跟进生产」。
  - 工厂产品库/规格新增可选内部字段 `costCny`（参考成本）、`pcsPerCarton`（默认装箱数，透传装柜估算器）、`hsCode`（自动带入外贸单据）；成本编辑器自动推荐历史核定成本或产品底价、提示生产工厂/返工与减免汇损净实收；`/orders/costs` 支持按月下钻待补成本订单。
  - `#INQ` 询盘完整传递目的地/颜色拆分/`oem -> production`，新增「一键转样品单」；客户详情页彻底统一采用 `SamplePanel`。
- **架构降熵、视觉归一与细节收口（Phase C）**：
  - 彻底删除死代码 `customer-samples-panel.tsx` 及 `/api/customers/[id]/samples*` 路由；统一 `SamplePanel` 与 `FulfillmentQueue` 为 ROVON 视觉规范；订单列表收拢为单例 `OrderQuickDrawer`（补充批次出货、生产阶段、交期倒计时与双币摘要）；客户速览抽屉补齐按订单关联的外贸单据。
  - 对客尾货展厅显示实时库存 `In Stock: N pcs` / `Sold Out` 并按库存上限限制加购，询盘抽屉增加买家选填称呼/WhatsApp；「在线画册与分享」支持直接编辑既有客户专属链接；「系统设置」新增团队成员配置卡片（`StaffRolesCard`）；「品牌与模板设置」将高频汇率/WA/展厅照片前置、折叠重型 PDF 样式编辑器；修复客户看板筛选条冗余与「到期跟进」计数口径、清理数据检查页底部重复块、时间轴去重样品事件并纳入单据外发记录、`WaTemplatePicker` 支持原币尾款文案。
- **回归验证**：新增 `scripts/system-unification-cases.mjs` 并并入 `npm run test:fulfillment`；`tsc --noEmit`、`eslint`（源码 0 错误 0 警告）、14 套自动化回归测试与 `next build` 全绿通过。

## 2026-12-26 — 系统级客户端 SWR 缓存与高频切换 0ms 提速（无数据库迁移）

- **全局 SWR 缓存底座 (`AppSWRProvider`)**：在 `src/app/(admin)/layout.tsx` 接入统一 SWR 配置（`keepPreviousData` + 后台静默刷新 + 按前缀精准失效），所有表单/抽屉/看板写操作完成后自动同步刷新相关内存缓存，避免脏数据。
- **样品管理 (`/samples`) 与生产跟单 (`/production`) 0ms 本地筛选**：新增 `SamplesWorkspace` / `ProductionWorkspace` 与 `GET /api/samples?mode=list`、`GET /api/production`，活跃单量 ≤500 条时由前端 `useMemo` 即时计算状态 Tab 计数、多条件筛选、关键词检索与分页并同步浏览器 URL（超 500 条自动回退服务端分页），切换状态与筛选真正 0ms 响应。
- **商品与获客 6 个子页签共享 `CatalogDataProvider`**：将工厂产品、尾货、品牌设置、品类材质、展厅排序与动销配置统一收敛至 `src/app/(admin)/catalog/layout.tsx` 首屏预取并通过 SWR 跨页签共享，后台静默预热画册分享/询盘数据（`/api/catalog/factory/bootstrap`），在产品库 / 尾货专区 / 在线画册与分享 / 产品结构与动销 / 品类与材质 / 品牌与模板设置之间来回切换实现零重复查库与 0ms 秒切，任一页签修改即刻全模块同步。
- **订单管理 (`/orders`) 与客户管理 (`/customers`) SWR 筛选缓存**：新增 `GET /api/orders`、`OrdersWorkspace` 与 `GET /api/customers`，按状态 Tab、筛选条件、视图模式（列表/商机看板）与页码做 SWR 内存缓存并支持悬停预热，切回「全部」「待收尾款」「有未结尾款」「商机看板」等高频视图时先 0ms 展示缓存并后台静默刷新。
- **全仓代码优雅性收口与速览并发提速**：删除 916 行历史遗留孤立组件 `CatalogPresetsShares.jsx` 及 5 个默认脚手架 SVG；将 `/samples` 与 `/production` 的本地筛选与服务端分页回退统一收敛至单组件渲染（净减 ~1,300 行）；统一 `escapeLike` 至 `src/lib/format.ts`；修复画册 7 个 `.jsx` 编辑器全部 React 19 Hook 规范问题并清理 `eslint.config.mjs` 历史豁免，达成全仓 0 TypeScript 错误、0 ESLint 警告；并将订单/客户速览抽屉接口（`/api/orders/[id]/quick`、`/api/customers/[id]/quick`）独立子查询提前与主查询并发。

## 2026-12-26 — 侧边栏业务流重排与样品管理 / 生产跟单版面升级（无数据库迁移）

- **侧边栏信息架构对齐**：将「销售与履约」调整为真实履约业务顺序（`客户管理 → 样品管理 → 订单管理 → 生产跟单 → 外贸单据 → 装柜估算`），移除单一项的「系统与设置」折叠组并将「系统设置」固定在底部用户信息区上方，同时为「样品管理」与「生产跟单」补齐待办/阻塞实时角标。
- **「样品管理」页面重构 (`/samples`)**：移除通栏原生 `<details>` 展开条，改为 `PageHeader` 右上角主按钮 `+ 为客户新增样品` + Portal 居中实时选客弹窗；统一 7 个状态 Tab 的全站深蓝/语义色与实时数量角标；补齐多字段搜索 `FilterBar`、6 列标准表格（`flex` 缩略图、状态 `Badge`、逾承诺寄样日标红）、引导空状态与卡片内统一分页栏。
- **「生产跟单」页面重构 (`/production`)**：补齐标准 `PageHeader` 与副标题/快捷入口；新增 6 个带实时计数的生产状态快捷 Tab（全部任务 / 待排产 / 生产中 / 阻塞/缺料 / 临期/逾期 / 已完工）；修复原筛选栏控件垂直错位并改用标准 `FilterBar` 与 `Button`；表格升级复用全站样式与 `Badge`，结构化展示款号进度与阻塞/缺料标签并优化窄屏适配。
- **全站路由、速览与交互提速**：补齐 `/samples`、`/production`、`/catalog`、`/settings` 的 `loading.tsx` 骨架屏实现侧栏 0ms 即时切页；抽离公共 `<StatusTabs>`（订单/样品/生产共用）并采用 100ms 悬停防抖预取、点击 0ms 乐观高亮；样品与生产 Tab 计数合并为单次轻查询并同侧栏预警角标及 `/catalog/*` 目录读取统一接入 `unstable_cache`；订单/客户速览抽屉支持悬停/按下提前请求（2 秒单次消费）；订单与外贸单据按依赖并行读取；内部跳转统一改为 `<Link prefetch={false}>` 并缩短抽屉/弹窗动画；工厂产品库与画册选款支持增量更新已选计数（附 `npm run test:picker-selection`）。
- **文档精简收口**：清理已落地的规划文档及阶段性零散小说明，将核心规则统一收敛至根目录 4 份核心文档（`README.md`、`PROJECT_CONTEXT.md`、`AGENT.md`、`CHANGELOG.md`）及 `docs/` 核心域规范。

## 2026-12-26 — 工厂履约全链路 Phase 1–4 与外币合同结清上线

- **Phase 1 样品改版、样费抵扣与交期预警（`20261226010000_sample_fulfillment.sql`）**：新增 `staff_roles`、`sample_revisions`、`sample_credits` 与 `sample_workspace` / `sample_funds` 视图，上线独立 `/samples` 工作台与工作台顶部 `FulfillmentQueue`（样品待办与交期预警）；支持多版本改版、私有桶样图/确认件留档、样费收退及大货抵扣/折价/冲销流水，样品 PI 禁止直接转大货单。
- **Phase 2 生产跟单与脱敏生产通知单（`20261226020000_production.sql`）**：新增 `production_tasks` / `production_task_items` / `production_task_versions` / `production_sheets` 与 `production_board` 视图，上线 `/production` 看板与按自有/外协工厂拆单排产、关键物料缺料标注、验货合格/返工重算 `ready_qty`、屏蔽客户与价格的生产通知单 PDF 版本下发及 WhatsApp 验货放行摘要。
- **Phase 3 分批出货、老板特批与批次单据（`20261226030000_shipments.sql`）**：新增 `order_shipments` 与 `order_shipment_items`，支持多批出货记录、历史部分发货期初核对、老板（`owner`）逐批例外特批放行（不冲减欠款）、批次冲销与实际交付日确认。
- **Phase 4 直接成本与盈利复盘（`20261226040000_order_costs.sql`）**：新增订单与明细直接成本记录及 `/orders/costs` 按月/款号盈利复盘视图。
- **外币合同结清、批次单据与返单增强（`20261226050000_factory_settlement.sql`）**：外币 PI 转单默认按合同原币结清控放货（跨币种收款支持填写约定折抵原币，样费按比例折抵，人民币统计口径不变）；派生 CI / 装箱单支持按实发批次锁定数量及显式整单合开；支持旧大货 PI「复制为新 PI」返单与询盘成交同步。新增 `npm run test:fulfillment` 全链路 PGlite 回归测试。

## 2026-12-25 — 客户管理体系全面升级（第一至三步全部落地）

- **第一步：动态跟进引擎、多联系人/货代仓与 `#INQ` 双向打通（`20261225090000_crm_step1_live_metrics_contacts_inquiries.sql`）**
  - 新增 `public.customers_live` 视图与实时计算函数：按香港当日动态重算沉默天数与跟进优先级；标记「不再跟进」时自动清空到期提醒并移出工作台/客户页推荐队列；已复购客户展示历史平均复购周期并在超周期时提示。
  - 新增 `secondary_contacts`（最多 15 条角色/渠道/号码）与 `shipping_warehouse`（常用国内货代仓与唛头），编辑页支持安全修改主联系方式（`update_customer_profile()` 改号前自动锚定未绑定的历史订单、单据、分享与询盘归属，号码冲突时提示合并）。
  - 新增 `customer_list_page()` 支撑全字段搜索（含抬头、副联系人、货代仓、备注）与多维排序；展厅 `#INQ` 询盘台支持一键建档意向客户或关联已有客户，并在客户全景「单据·询盘·画册·已购」与速览抽屉双向展示。
- **第二步：买家意图雷达、轻量商机漏斗、标签/来源/WA 主号与客户级风控（`20261225120000_crm_step2_pipeline_radar_tags_risk.sql`）**
  - **🔥 近 72h 买家意图雷达**：新增 `get_buyer_intent_radar()` RPC，在工作台与客户管理页自动浮现刚打开画册、点看款式、点 WA 或提交 `#INQ` 但尚未下新单的高意向客户，展示热点款号并支持一键速览跟进、做 PI 与 WA 直聊。
  - **轻量商机漏斗与看板**：新增 `pipeline_stage`（`新线索 → 已发画册 → 报价/已发PI → 寄样/确认细节 → 待付定金 → 已成交 / 暂缓/丢单`）与 `lost_reason`；发专属画册/关联 `#INQ`/建 PI/下单由数据库触发器只向前自动推进；客户管理页支持「列表 / 商机看板」切换，详情页与速览抽屉支持 1 键改阶段（`PATCH /api/customers/[id]/crm`）。
  - **客户画像与定向筛客**：新增 `tags text[]`（GIN 索引，常用外贸箱包标签一键点选 + 自定义）、`lead_source` 与 `wa_channel`（WA1–WA4），支持列表多维筛选、全文搜索、CSV 导出与重复客户合并保留。
  - **客户级财务与履约风控**：`customers_live` 实时汇总 `unpaid_balance_rmb`、`shipped_unpaid_rmb`、`shipped_unpaid_count`、`pending_ship_count` 与 `avg_order_value_rmb`，客户列表新增「有未结尾款」Tab 与「按未结尾款最高」排序，行内、详情页与速览抽屉同步预警。
- **第三步：全景活动时间轴、轻量样品/打样追踪、WhatsApp 聊天粘贴解析与多语种话术模板（`20261225150000_crm_step3_samples_and_timeline.sql`）**
  - **统一全景活动时间轴**：扩展 `customer_workspace()` 单 RTT 返回 `samples` 与 `payments`，新增纯函数 `buildCustomerActivityTimeline()`，将人工跟进、画册浏览、`#INQ` 选品单、外贸单据（PI/CI/PL）、成交订单、分笔收款、发货与样品记录无冗余归并到客户详情「全景活动轴」，支持按分类一键筛选。
  - **轻量化样品 / OEM 打样追踪**：新增 `public.customer_samples` 表（RLS 仅 `service_role`）、`/api/customers/[id]/samples` CRUD 接口、`save_customer_sample()` 原子 RPC 与客户详情「样品与打样」独立 Tab；独立管理现货样/OEM打样/色卡且不污染大货订单营收统计，新建活跃样品自动推进商机至 `寄样/确认细节`，状态进入 `已寄出` 时自动设定 7–10 天回访提醒（不覆盖更早提醒、不激活「不再跟进」客户），客户合并同步迁移样品记录。
  - **WhatsApp 聊天粘贴一键建档 / 记跟进**：增强 `parseCustomerTextDeterministic()` 与 `/api/ai/parse-text`（无 AI Key 时纯规则稳定可用，配置 Key 时自动 AI 增强），支持自动剥离 WhatsApp 聊天时间戳与发送人头，在「新增意向客户」与「全景活动轴」一键提取姓名、号码、国家、款号、商机阶段、建议下次提醒日与中文沟通摘要。
  - **多语种 WhatsApp 跟进话术模板**：新增 `src/lib/wa-templates.ts` 与 `WaTemplatePicker` 组件（接入客户详情页头与速览抽屉），按客户国家自动推荐 `EN / FR / ES / AR`（含阿语 RTL），覆盖发画册、看完画册跟进、PI 催确认、寄样回访、催尾款、老客复购 6 大场景，自动注入画册链接、常看款号、PI 单号、样品单号与未结余额，支持微调、一键复制与 `wa.me` 直发。
- **收口精简与全链路打通（`20261225180000_crm_polish_alignment.sql`）**
  - **跟进与商机阶段双向对齐**：升级 `save_customer_followup()`，追加人工跟进按动作类型自动向前推进商机阶段，标记「不再跟进」自动归入 `暂缓/丢单` 并清提醒；升级 `update_customer_crm_fields()`，移入 `暂缓/丢单` 自动清空待办提醒、重新激活出 `暂缓/丢单` 时同步唤醒「不再跟进」优先级。
  - **全链路复用新字段**：画册分享页（`/catalog/shares?customer=`）自动匹配客户 `wa_channel`（WA1–WA4 主沟通号）防串号；新建订单（`searchOrderCustomers`）与新建外贸单据（`TradeCustomerCombobox` 接入 `/api/customers/search` 服务端实时搜索）均升级为全字段检索（含副联系人、公司抬头与货代仓），新建订单发货区直接提示客户常用货代/仓库并支持一键填入发货备注。
  - **列表首屏瘦身与历史遗留清理**：移除 `/customers` 冗余的「7 天内到期提醒条」与独立「近 5 日已跟进」旧子表（合并为 `last_follow_desc` 排序并兼容旧 `?recent=1` 书签，每页减少 2 次多余查询）；次级筛选收纳为带计数胶囊的「更多筛选」；客户编辑页不再允许绕开时间线直接覆写历史跟进日期/结果；`/data-check` 修正意向客户误报黄灯问题并将副联系人号码纳入判重，合并反馈补齐询盘与样品迁移数；收敛 3 处重复的 `/api/ai/parse-text` 请求逻辑至 `src/lib/parse-text-client.ts`。
- **验证**：新增 `test:crm-step1`、`test:crm-step2` 与 `test:crm-step3` PGlite 真实迁移及应用层回归测试，全量核心测试、`tsc --noEmit`、`eslint` 与 `next build` 均通过。

## 2026-12-25 — 外贸单据左右分屏实时预览、纯只读 PDF 预览与多卖方抬头（无数据库迁移）

- **左右分屏 0ms 实时纸面预览（保留 ROVON 原单据视觉）**：宽屏默认开启左右分栏，右侧 1:1 实时渲染 ROVON PI / CI / 装箱单纸面（含原版几何 Logo），支持点击右侧任意区块自动定位并展开左侧对应输入项；左侧表单按高密度多列重排，分屏下商品明细自动切换零横滚紧凑卡片，操作底栏收口至左侧列底部吸底不遮挡预览。
- **纯只读无副作用 PDF 预览**：新增 `POST /api/trade-documents/preview` 接口，在编辑器内切换「PDF 预览」时纯内存渲染真实 `pdf-lib` 成品，不写库、不占流水号；仅明确点击「保存草稿」或「确认出具 PDF」时入库，有未保存修改时下载按钮自动防呆。
- **多卖方抬头、老客户直选与发客摘要**：`/trade-documents/settings` 支持维护多套卖方公司抬头档案（JSONB 可选字段，完全向后兼容）；编辑页内可直接搜索选择老客户一键带入抬头/地址/条款/币种与银行，顶部胶囊支持切换/派生 `PI / CI / 装箱单`，新增「发客摘要」一键复制英文 WhatsApp/邮件消息并登记外发记录。
- **PDF 细节修复**：在 `renderTradePdf` 中按原矢量坐标无缝补齐 `pi-base.pdf` 第 4 行 PHOTO 格缺失的左右竖线与底边断线。详见[外贸单据规范](docs/TRADE_DOCUMENTS.md)。

## 2026-12-19 — 按货号录单与尾货品类

- 新增、编辑订单支持货号搜索、批量粘贴、跨货源看图选款、换款、复制和无货号录入。单价计费和整批计费分别保留成交单价或精确行总额，PI 转单沿用原报价。旧品类仅在历史明细保留。
- 尾货独立管理品类，默认女包。产品库和尾货卡片与订单共用状态标签。动销支持查下单号的成交客户，客户已购款号按不同订单计数。
- 发布前执行 `20261219003158_order_line_pricing_and_source.sql`。四个可空字段随订单事务保存，不更新历史记录。操作见[订单与单据选款](docs/PRODUCT_CATALOG.md#订单与单据选款)。

## 2026-12-18 — 工作台与列表细节优化 P0–P2（无数据库迁移）

- 已取消或退款订单停止显示发货天数和当前应收提醒，取消单不再进入发货资料异常检查。保留原单金额、收款记录、物流和既有单据，收起新建关联单据入口。有效待发单仅显示下单天数，不根据等待天数判定超期。
- 白色侧栏使用墨蓝竖线，ROVON 与「经营管理系统」分两行左对齐。桌面订单号和日期居中，悬停或键盘聚焦时显示操作反馈。工作台销售数字与折线为黑色，数量柱图保留原蓝色，两图同步定位月份或日期。
- 订单、客户、单据列表支持筛选进度及在同一标签页从详情返回时定位原行。优化复制反馈、速览退出和产品保存高亮。工作台仍默认进入待发货订单。
- 切换业绩周期、应用自定义范围或重置时保留当前待办队列。取消单保存后不再提醒补录物流。`test:workflows` 覆盖队列切换、取消、部分发货、真实发货日期、缺失日期及跨日计时。

## 2026-12-18 — 后台视觉与动效第一阶段（无数据库迁移）

- 后台共用白色侧栏、ROVON 字标、浅蓝选中状态、白色面板、状态标记、按钮反馈及分场景加载占位，手机保留两行横向导航。外部画册、PDF、业务规则和数据权限不变。
- 工作台将四项待办并排展示，已结清待发排在首位，默认展示所有待发订单，区分可发货笔数和全部待发笔数。待办切换、订单和客户速览、收发货弹窗、订单保存反馈与图表支持减少动态效果。
- 客户列表和待办按内容宽度调整布局。发货或登记收款后，依据服务器返回的列表高亮更新行或让后续行补位。

## 2026-12-18 — 第一轮操作体验优化（无数据库迁移）

- 工作台依次显示待发货订单、待收尾款、需跟进客户。默认打开待发货，已发未结清风险可从任一队列进入。跟进区分今日及逾期、未来 7 天和建议联系。
- 订单状态切换、筛选、分页、收款、发货及编辑返回共用地址规则，兼容旧工作台组合链接。列表上的状态数字为全部订单计数，下方显示当前匹配数。工作台和订单列表速览可直接打开对应确认表单。
- 窄屏收起高级筛选，手机订单和收发货队列分行显示。客户及订单速览使用原生模态对话框，支持焦点恢复和分层关闭。
- 询盘报价跟进和 PI 文档状态分开展示，原记录和已出具版本不变。新增 `npm run test:workflows` 检查链接、状态和关联读取降级。

## 2026-12-17 — 全站后台表格排版节奏统一、客户与工作台连通收口、工具页表格化升级

- **全站综合列表「列宽与对齐节奏」统一（零数据库迁移）**：
  - 修正 `/orders`、`/trade-documents`、`/customers`、`/customers/[id]`、`/dashboard` 与 `/data-check` 综合台账表中因「左对齐列与右对齐数值列交替」导致的宽空白与相邻列紧贴碰撞问题：所有数据列统一左对齐 + `tabular-nums` + 均衡百分比列宽，仅最右侧操作列右对齐，跨模块视觉节奏完全一致。
- **客户管理、客户详情、编辑页与速览抽屉全面收口**：
  - 重构 `/customers` 主表为 8 列「左识右操」紧凑双行表（彻底移除左侧 `228px` 固定操作列与 `1756px` 横滚），将「近5日已跟进客户」收进顶部状态 Tab，到期提醒瘦身为单行可点速览条，右侧「速览 + `⋯` 更多菜单」直达 WhatsApp、新建订单、制作 PI 与专属画册。
  - 优化 `/customers/[id]` 顶部信息区为紧凑 KPI 条 + 双栏键值摘要，大幅抬升全景 Tab 首屏位置；「历史订单」Tab 同步瘦身为均衡表格并接入 `OrderQuickTrigger` 与 `OrderDocsCell`；外贸单据补齐直达 PDF 预览、CI/装箱单入口与 `source_pi_id` 已转单判定；旧 `/catalog?module=catalog` 链接全部直连 `/catalog/shares`。
  - 精简 `/customers/[id]/edit` 顶部 10 格只读大盒为单行统计条，默认单据币种/贸易条款/付款条款接入标准候选列表，并补齐「返回客户详情」按钮。
  - 升级 `CustomerQuickDrawer` 与 `/api/customers/[id]/quick`：外贸单据展示状态/版本徽标与 PDF 直达按钮，修复快捷跟进表单控件垂直错位。
- **工作台、装柜估算、单据设置与周边页面打磨**：
  - `/dashboard` 待办队列接入 `OrderQuickTrigger` 与 `CustomerQuickDrawer`，支持不离开工作台直接查看订单明细/单据及登记客户跟进，统一队列按钮样式。
  - `/trade-documents/calculator` 与 `/trade-documents/settings` 彻底淘汰堆叠大卡片：装柜箱型明细与常用箱规模板全面升级为高密度表格（实时 CBM/毛重计算与行复制）；银行配置改为「左侧账户列表 + 右侧标准表单」（短字段恢复 `<input>`，仅地址/备注用 `<textarea>`），新增未保存状态提示与移除确认。
  - `CatalogInquiriesPanel` 接入客户与订单速览抽屉，已生成 PI 时主次按钮自动翻转防重复建单；`/orders/import` 升级为拖拽 CSV 上传框并清理旧文案；`/data-check` 修正 Top 10 表头错位、支持点击客户详情及体检指标下钻排查。
- **同步文档与验证**：同步更新 `AGENT.md`、`CHANGELOG.md`；通过 `tsc --noEmit`、`eslint`（0 错误）、核心回归测试与干净 `next build`。

## 2026-12-17 — 订单管理 × 外贸单据双向深度连通与单据商品明细表格化重构

- **订单管理列表「左识右操」重构与状态视图 Tab 化（零数据库迁移）**：
  - 重排 `/orders` 表格为 9 列双行紧凑结构（总宽从 `2152px` 压缩至 `1338px`，常规 1080p 桌面端无需横向滚动）：左侧固定「订单编号 / 下单日期」（点击直接唤起速览抽屉），合并客户/联系方式（含悬浮一键复制）、国家/品类、金额/数量、发货状态/等待天数与物流单号一键复制；右侧固定精简「操作」列（仅按需展示 1 个主流程按钮「收尾款」或「标记发货」+「编辑」+ Portal 下拉更多菜单）。
  - 表格上方新增实时计数的快捷状态分段 Tab（`全部订单` / `待收尾款` / `待发货` / `已结清待发` / 按需显示 `已发未结清`，由 `getOrderStatusTabCounts()` 缓存支撑），消除旧筛选栏「待发货订单」常亮橙色误导。
- **订单管理 ↔ 外贸单据双向闭环与智能派生**：
  - 新增 `src/lib/trade-documents/order-linkage.ts` 与 `readTradeDocsForOrders()` / `readLinkedOrdersForDocs()` 单次批量查询：订单列表新增「外贸单据」状态胶囊列（直接展示 `PI / CI / PL` 已出具/草稿状态，点击直达编辑）与 Portal 快速制单浮层。
  - 修复 `GET /api/orders/[id]/quick` 漏查 `orders.source_pi_id` 的问题；在 `OrderQuickDrawer` 与订单编辑页（`/orders/[id]/edit`）嵌入常驻三段式「外贸单据链（PI → CI → 装箱单）」，支持直达 PDF 预览及**智能派生**（已有未作废 PI 时新建 CI/装箱单自动继承 PI 品名、单价与商品图；已有 CI 时新建装箱单优先继承 CI 与发票号）。
  - 补全从订单新建单据（`/trade-documents/new?order=...`）的数据带入：自动继承关联客户默认抬头/地址/币种/贸易条款与匹配银行账户，按订单金额与汇率/产品库参考价预填单价，并自动后台导入产品库商品图。
  - 重构外贸单据列表（`/trade-documents`）：同样改为「左识右操」，「关联订单」列展示真实订单号并支持就地点击打开订单速览抽屉，操作区直出 PDF 预览与独立 PI「转订单」入口；带 `?order=` 筛选时顶部展示完整订单上下文横幅与一键制单条。
- **单据「商品明细」高密度表格化改造与编辑体验精修**：
  - 新增 `TradeDocumentItemsTable` 彻底取代松散的 3 层堆叠大卡片与原生 `<input type="file">`：PI/CI 改为高密度电子表格式行（`48×48` 点击/拖拽上传图片槽、单行自适应描述输入、实时「行小计」、顶部与底部「从产品库批量选款」（默认开启多选）、行复制与上下排序、表格底部对齐汇总）；装箱单采用按装箱组左侧色条关联的紧凑双层行。
  - 升级 `TradeDocumentEditor`：顶部重构为工作流状态带（关联订单速览 + 下游派生按钮 + PDF 预览开关），宽屏支持右侧粘性分屏 PDF 预览（窄屏自动切换右侧滑出抽屉并支持历史版本切换）；底栏按钮主次分明并将「作废单据」与「确认出具 PDF」隔离防误触；关联订单升级为可搜索 `OrderCombobox`；新增未保存离开保护（`beforeunload` + 返回确认）。
  - 同步升级订单表单 `OrderItemsInput`，增加顶部「从产品库批量选款」入口与行均价提示，统一全站选款体验。
- **验证与回归**：在 `test:trade-documents` 补充 `buildOrderDocChain` 智能派生回归测试；`tsc --noEmit`、`eslint`（0 错误）、`test:trade-documents`、`test:p3-loop`、`test:p0-p1` 与 `next build` 全量通过。

## 2026-12-17 — 在线画册与分享架构重构、V2 动态选品引擎与商业货盘标签体系

- **V2 画册选品引擎（零数据库迁移，100% 兼容旧链接）**：
  - 在 `factoryCatalog.js`、`factoryTaxonomy.js`、`catalogShareResolver.js`、`factoryExport.js`、`factoryPdf.js` 引入 `CatalogScopeV2`（`filters.version === 2`，直接复用现有 JSONB 列）：① 品类 / 材质 / 款式适用 / 商业标签以 `null` 表示「不限」，后续新增分类自动收录新品，停用/删分类时宽容降级不崩链接；② 支持品类多选、**价位档位多选（`priceBands`，与「产品结构与动销」`factory:analytics` 价格段动态打通）与同规则内分品类独立设价（`categoryPrices`，每个品类可自由组合档位多选或手输精确 CNY 区间）**，以及多组规则并集（`rules[]`）；③ 支持在动态规则上叠加 `includeIds` / `excludeIds` 单款加选与排除；④ 新增「仅主推款」「近 30/60/90/180 天新品」「尾货仅看有库存」及画册级默认排序（`sortBy`）；⑤ 统一 `isShowroomEligible()` 门禁确保后台预览与展厅款数一致。
- **「在线画册与分享」重构为「3-Tab 管理台 ⇄ 单一全宽制作台」**：
  - 管理台默认展示 **长期公开画册** 卡片墙（实时款数、品类分布、规则摘要与浏览/询盘，页头精简为「调整展厅排序」与「制作画册」），并列 **客户专属链接** 与 **展厅回流询盘 `#INQ`**（带未处理红点）两个一级 Tab。
  - 将长期公开画册、客户专属链接与导出实体 PDF 合并为同一个页内全宽双栏制作台（`CatalogComposerWorkspace.tsx`），彻底消除 3 种割裂弹窗及“调整选品与币种”二次弹窗跳转：顶部 3 选 1 自由切换输出方式且完整保留当前选品与币种；左侧内联完成输出配置、快捷载入已有画册、多维实时计数芯片筛选（单品类常驻区间输入、多品类自动展开分品类档位+手输混合矩阵、全部品类默认单行可按需展开）与单行币种/排序；右侧吸顶全高展示每页 24 款分页商品清单、已生成客户专属链接话术或宽屏 PDF 预览。
- **商业货盘标签体系（Phase 2，零数据库迁移）**：
  - `factory_products.data.tags` 支持单款最多 16 个内部商业标签；新增 `PATCH /api/catalog/factory/products`（`action: 'tags'`）支持单次最高 500 款批量增删标签；产品库支持单款编辑、列表徽章展示、按标签筛选与批量打标弹窗；画册编辑器接入商业标签多选 Chips 筛选；对客展厅 `/c/[token]` 严格隔离不透出内部标签。
- **共用跨品类可视挑款台与工厂产品库筛选栏统一瘦身**：
  - 抽离共用挑款引擎与组件（`catalog-picker-utils.ts`、`CatalogFilterBar.tsx`、`CatalogVisualPicker.tsx`），并移除旧版遗留 `FactoryFilters.jsx`。
  - **画册制作台「手工自选清单」**升级为跨品类可视挑款台：支持常规/尾货切换、品类胶囊带实时件数与已选数、材质/动销档位多选/手输 CNY 区间/适用/标签/仅主推/隐藏已选/排序、批量粘贴多货号搜索、3 列大图网格（含原图放大）⇄ 紧凑列表切换与一键全选当前筛出；右栏「额外加选单款」同步支持品类/材质筛选与多货号粘贴。
  - **工厂产品库（`/catalog/products`）**保留原表格台账形态，顶部旧版 5 行筛选瘦身为极简筛选条（搜索前置支持多货号粘贴、状态胶囊、仅主推、动销档位多选、自定义区间与排序）；点击「自选出册」时自动解锁「隐藏已选」、品类已挑角标与「表格 ⇄ 4 列大图网格」切换。
- **回归验证**：新增 `npm run test:factory-filters-v2` 并通过全量 6 套产品手册专项测试、ESLint（0 错误）、`tsc --noEmit` 与 `next build`。

## 2026-12-17 — 工厂产品库纯文字 CSV 导出

- 新增 `GET /api/catalog/factory/products/export` 与 `src/lib/catalog/factoryCsvExport.js`，并在 `/catalog/products` 顶部增加「导出表格」按钮，按操作优先级输出 26 列纯文字字段（UTF-8 BOM、无图片链接、含按当前汇率换算的 USD 参考价），无需数据库迁移或新增环境变量。

## 2026-12-16 — 选款、画册和经营操作提速

- 订单与单据可连续多选，当前表单复用选项并支持刷新。保存仅批量核对变更款，保留旧快照。规格不匹配时提示手工核对。
- 修复尾货文件列表被清空、保存方法不匹配和刷新丢失尾货。压缩后按体积分组上传，每批最多 20 款，部分失败可重试。
- 保留导航结构，切换时直接反馈，产品表分批渲染。工作台并行拉取首批待办，订单列表与客户详情各使用一次主查询。分类按请求复用，写入校验读取最新版本。
- 询盘编号可查历史，预警不再受销售榜前 30 名限制，同一订单多规格按款去重，展示成交关联覆盖情况。限次画册使用条件更新。
- 部署前执行增量迁移 `20261216050000_catalog_operations.sql`，不需要新增环境变量。验证覆盖订单重试、事务回滚、权限、限次、尾货批量重试及销售榜外商品。

## 2026-12-15 — Phase 1A：公开商品图床迁至 Cloudflare R2 CDN、画册直连加速与渐进渲染

- **Cloudflare R2 公开图床与零依赖 S3v4 管线**（`8f6d296`、`9434589`）：
  - 新增 `src/lib/catalog/r2Storage.js`（零第三方依赖 AWS SigV4 上传/HEAD/删除，默认写入 `Cache-Control: public, max-age=31536000, immutable`）；`factoryRepository.js` 升级为 Supabase 与 R2 **双读单写**，配置 `R2_*` 环境变量后新图自动并行写入原图 + `_t.jpg`（520px）+ `_f.jpg`（1200px）至 R2，删款同步清理三规格；私有单据 PDF 与订单水单（`trade-document-files`）保留在 Supabase 私有桶。
  - 新增幂等迁移脚本 `scripts/catalog/migrate-images-to-r2.mjs` 与契约回归 `npm run test:r2-storage`；线上已开通 Cloudflare R2 桶 `rovon-media`（APAC + CORS）、将 `rovonglobal.com` DNS 平滑迁至 Cloudflare 免费版并绑定自定义域名 `https://media.rovonglobal.com`，完成全部 **849 个存量文件 + 78 张尾货补齐 156 个 `_t/_f` 规格图**（共 1,005 对象）同步与 **304 / 304 款** `factory_products` 无停机切流（保留 Supabase 历史桶以便随时回滚）。
- **对客画册直连 R2 CDN 与 1,000 款规模提速**：
  - `catalogShareResolver.js` 与 `/c/[token]` 前端在通过访问校验后直接下发入选款式的 `mediaBaseUrl` + `imageKeys`，产品卡片、详情抽屉、选品车与 Canvas 长图导出直连 `media.rovonglobal.com` 边缘缓存（消除 Vercel 函数代理与 DB 查图开销；未迁旧图与本地测试自动回退 `/api/share/[token]/image`）；画册网格新增 48 款分批渐进渲染（`IntersectionObserver` 自动加载）。
  - `catalogAssetUrl.js` 及后台列表组件（产品库、尾货专区、选款器、动销分析、排序与询盘面板）直连 CDN 并默认加载 24 KB `_t.jpg` 缩略图。

## 2026-12-14 — P3 生产迁移上线、SQL 需求聚合下推与旧版尾货后端彻底清理

- **生产库迁移落地**：生产库已应用迁移 #30（`20261214150000_catalog_inquiries.sql`）与迁移 #31（`20261214160000_showroom_sku_demand_rpc.sql`），展厅 `#INQ-XXXX` 选品单正式落库并启用数据库级需求聚合。
- **P3 性能与安全收口**：
  - 新增 `get_showroom_sku_demand()` 单 RTT SQL RPC 与 `catalog_share_views_product_click_idx` 部分索引，取代 Node 侧拉取 5,000 行浏览明细 + 500 条 JSONB 询盘的内存聚合（保留优雅降级）。
  - 新增 `readFactoryProductsByIds()` 与 `resolveShareProductsByIds()`，`POST /api/share/[token]/inquiry` 仅按提交的款号 ID 定点校验并新增按 IP+Token 的 5 分钟滑动窗口防刷限流（429）。
  - `listCatalogInquiries({ search })` 识别 `#INQ-XXXX` 精确编号直接命中 `short_code` 唯一索引（消除仅搜最近 80 条的盲区）；`getOrdersForCustomer(customer, limit)` 支持按需截断，客户速览抽屉不再拉取全量历史订单。
  - `/api/catalog/factory/inquiries/*` 统一收敛至 `withCatalogAuth()`。
- **彻底清理旧版尾货后端死代码（-1,830+ 行）**：移除 `pdfCatalog.js`、`productsRepository.js`、`localProducts.js`、`localSettings.js`、`settingsRepository.js`、`templateRepository.js`、`catalogThemes.js` 以及废弃路由 `/api/catalog/{products,settings,templates,session}`，完成旧尾货前后端全量退场。

## 2026-12-14 — P3 高杠杆业务闭环（展厅询盘快照 #INQ、高询盘低转化预警与列表速览抽屉）

- **展厅选品单快照 `#INQ-XXXX` → 一键转 PI / 订单**：
  - 新增纯增量迁移 `20261214150000_catalog_inquiries.sql`：创建 `public.catalog_inquiries`（启用 RLS 且仅授予 `service_role`）持久化海外买家在 `/c/[token]` 的选品车快照，并同步扩展 `merge_customers()` 在合并重复客户时自动改绑关联询盘。
  - 新增公开接口 `POST /api/share/[token]/inquiry`（严格沿用分享链接访问校验与产品范围校验，服务端权威计算参考价且公网仅返回 `#INQ-XXXX` 短码，绝不外泄内部产品名称或后台字段）；对客展厅在选品车变更时预生成 `#INQ-XXXX` 并同步写入 WhatsApp 询价文本、复制清单与导出 PNG 长图头部，点击发 WhatsApp / 复制 / 导出时通过 `keepalive: true` 无感上报，零弹窗拦截且优雅降级。
  - 在 `/catalog/shares` 上线「展厅回流询盘（#INQ 选品单）」面板（`CatalogInquiriesPanel`）与后台 API `/api/catalog/factory/inquiries/*`，支持按 `#INQ-XXXX`/款号/客户/目的国搜索与状态流转（新询盘 / 已报 PI / 已转订单 / 已归档），提供「一键生成 PI」（`/trade-documents/new?type=pi&fromInquiry=<id>`）与「一键录订单」（`/orders/new?fromInquiry=<id>`），自动带入款号快照、数量、颜色偏好、现货/OEM、目的地与参考价，保存 PI 或订单后自动回写询盘状态与关联链接。
- **高询盘低转化款号预警（`/catalog/analytics`）**：
  - 扩展 `src/lib/sku-analytics.ts`（`buildShowroomConversionInsights`）与 `/api/catalog/factory/sales-insights`，将 `catalog_inquiries` 询盘次数/意向件数、`catalog_share_views` 展厅点击次数与真实订单成交明细交叉比对。
  - 在「产品结构与动销」新增「高询盘低转化预警」标签页与 KPI 卡片，自动标记「高询盘零成交 · 核查报价/MOQ」「询盘转化偏低」「高浏览未加购」款式并支持一键「查看 / 调价」。
- **客户与订单右侧速览抽屉（Slide-Over Drawer）**：
  - 新增统一 `SlideOverDrawer` 原语（Portal 至 `document.body`、`z-[120]`、Esc/遮罩关闭），新增 `GET/POST /api/customers/[id]/quick` 与 `GET /api/orders/[id]/quick`（严格使用 `requireApiUser()` 返回 401 JSON）。
  - `/customers` 列表新增「速览」按钮，支持在不离开列表和筛选条件的情况下预览客户核心 KPI、近期订单/单据/跟进记录，并**直接在抽屉内快速登记跟进与下次提醒日期**；`/orders` 列表点击订单号即可弹出订单速览抽屉，直接查看余额拆分、商品款号明细、收款流水、物流单号与关联单据。
- **自动化回归**：新增 `npm run test:p3-loop`（PGlite 真实迁移 + RLS + `merge_customers` 询盘改绑 + 分享范围防越权 + 幂等上报 + 高询盘低转化诊断）。

## 2026-12-14 — P2 单内核架构统一（统一壳层、真实子路由拆分与全局领域真相源）

- **唯一持久后台壳层 `(admin)` 路由组**：将 `dashboard`、`orders`、`customers`、`trade-documents`、`settings`、`data-check`、`data-cleanup`、`catalog` 统一迁入 `src/app/(admin)/`，由 `src/app/(admin)/layout.tsx` 挂载唯一 `AppShell`；移除 4 个重复 `layout.tsx` 与 3 处页面内联 `AppShell`，跨模块切换侧边栏不再重挂载。
- **彻底拆分 `/catalog` 为 6 个真实 App Router 子路由**：将 75KB 巨石单页 `CatalogWorkspace.jsx` 与 `CatalogNavigationProvider`（`replaceState` 拦截）彻底移除，拆分为 `/catalog/products`、`/catalog/clearance`、`/catalog/shares`、`/catalog/analytics`、`/catalog/taxonomy`、`/catalog/settings` 6 个独立路由（按页按需服务端预取，全站导航回归原生 `<Link>` 与正常浏览器前进/后退）；`/catalog?module=*` 保留服务端自动重定向兼容旧书签与外链。
- **全局领域真相源收口与状态流净化**：
  - **全局汇率联动**：在「品牌与模板设置」币种表新增「一键填入今日市场参考汇率」（直连 `/api/exchange-rates`），并修复 PI 转订单缺失币种汇率时静默归零的问题（改为清晰提示）。
  - **动态订单品类**：新增 `orderProductLineOptions()`，订单明细下拉自动读取工厂动态启用品类与「尾货专区」（保留历史老品类兼容），选款与 PI 转单直接回填精确品类，移除 `.includes("书包")` 硬猜。
  - **消除 `window` 全局事件总线**：`OrderFormShell` 提供强类型 `OrderFormContext` 串联文本拆分、客户联想与国家建议币种；`auth-header.ts` 支持独立 `AUTH_HEADER_SECRET` 环境变量（向后兼容回退）；清理 `catalog.css` 残留死样式。
- **零数据库迁移 & 全量回归通过**：本阶段无需执行 SQL 迁移，`tsc --noEmit`、`eslint`（0 错误）、`next build`（编译时间 11.2s）及全部 20 套自动化测试（含 `test:share-preview` 与 `test:p0-p1`）100% 通过。

## 2026-12-14 — P0+P1 架构瘦身、尾货统一引擎、工作台重排与重复客户一键合并

- **尾货专区统一底层引擎与旧模块退役**：新增迁移 `20261214120000_clearance_business_line_and_customer_merge.sql`，为 `factory_products` 增加 `business_line`（`'factory' | 'clearance'`）并幂等迁入 `public.products` 活跃尾货（保留原表安全回滚）；工厂品类触发器仅约束常规工厂款。新增轻量极速批量传图工作台 `ClearanceCatalog.jsx`（跳过工厂永久 SKU 台账，自动分配 `ROVON-NNN` 流水号与可选现货件数），直接共用统一图片 CDN、`/c/[token]` 四语在线展厅、防扩散分享与订单/PI 选款，常规工厂库/画册/结构统计默认隔离 `factory`；退役 83KB `LegacyCatalog.jsx` 与 `LegacyCatalogFields.jsx`（旧 `?module=legacy` 自动映射至 `clearance`）。
- **高频业务体验与数据隐患修复（P0）**：
  - 订单列表对齐「尾款结清才发货」铁律：未结清定金单优先展示「收尾款」，已结清待发展示「标记已发货」；表格从 16 列瘦身至 13 列（合并物流信息、内联取消/退款徽标）并补齐 `count: "exact"` 精确总条数分页。
  - 新建/编辑订单接入 `useActionState`（`OrderFormShell`），校验或保存报错时原位保留全部已填客户、明细与物流字段，不再跳转清空。
  - 修复 `getDataCheckData()` 未使用 `readAllPages` 导致 1,000 行静默截断的问题；6 个 JSON/导出 API 路由改为 `requireApiUser()`，未登录统一返回 HTTP `401` JSON 而非 HTML 重定向。
- **极简鉴权、工作台重构、统一设置中心与一键合并客户（P1）**：
  - 精简为全站统一 Supabase 登录态，移除 `catalog_staff` 二次白名单查询与 `SessionRecovery.jsx` 独立弹窗。
  - 重构 `/dashboard` 为「上半区实时待办（4 状态卡 + Tab 切换紧凑处理队列：待收尾款 / 待发货 / 需跟进）」+「下半区周期经营表现（内嵌周期切换与折叠式自定义日期 + 4 KPI + 图表）」，消除 14 卡堆叠与时间作用域交错。
  - 侧边栏按工作流重组：提升「装柜估算」至「销售与履约」，新增统一设置中心 `/settings`（收口品牌展厅、品类货号、单据银行箱规、数据检查、测试清理与「重算全部客户统计」），移除 `/customers` 页头重算按钮。
  - 新增 `merge_customers(uuid, uuid)` 事务 RPC 与 `DuplicateCustomersCard` 交互组件，支持在疑似重复客户排查中选定主档案并一键事务归并订单、单据、跟进与画册分享。
- **回归测试**：新增 `npm run test:p0-p1`（PGlite 真实迁移 + 尾货业务线与展厅验证），全部既有 18 套测试、`tsc --noEmit`、`eslint`、`next build` 与 `test:share-preview` 全绿通过。

## 2026-12-14 — 对客画册体验精修、内部名称隔离、多 WhatsApp 白名单分流与询价清单重排

- **对外信息边界与视觉精修** (`58c1b26`)：在 `catalogShareResolver.js` 彻底剔除对外 `title` 并阻断回退，对客画册全站统一以货号展示；2 列卡片改为货号独占单行、材质下置、尺寸与价格分层，双规格款内嵌 `[ Small | Large ]` 胶囊切换器拉齐卡片高度；全页（含导出 PNG）升级为柔和分层圆角体系、胶囊筛选条（含横向滚动渐隐）与圆点色块；清理多规格重复 `-1/-2` 后缀与重量断行，补齐抽屉/弹窗 iPhone 底部安全区。
- **多业务 WhatsApp 号码白名单分流** (`58c1b26`)：新增单一纯模块 `src/lib/catalog/whatsappChannels.js`（零数据库迁移，持久化于 `factory:global`）；后台「品牌与模板设置」支持维护多个 WA 号码、默认主号、默认取后 4 位的 `?wa=` 尾标，且换号保存时自动保留旧尾标别名兼容老链接；「常用手册预设 / 客户分享链接」顶部提供一键切换归属 WA 复制链接；服务端按 `?wa=` 白名单仅下发命中的单个号码并在事件 `meta.waCode` 埋点，裸链接或非法参数统一回退默认主号。
- **Inquiry List 优先级重构与 WhatsApp 报单文案精简**：收紧顶栏与底部结算区高度以突出选款列表，单款卡片改为「货号 + 行小计 / 单行单价 + 数量」清晰层级并修复深色选中态色块对比度；供货模式改为单行分段开关、目的地/货代默认折叠选填，强化主按钮视觉层级；WhatsApp 询价文案改用原生 `*加粗*` 与每款单行紧凑排版，默认混色自动省略（仅列明指定颜色），重量/体积与 `#shortCode` 收拢至文末。

## 2026-12-13 — 全链路性能优化、持久化布局与代码结构去重

- **数据库单 RTT 聚合与增量刷新**：生产库已应用迁移 `20261213100000_performance_rpcs_and_incremental_refresh.sql`（3 个部分/表达式索引 + 4 个 `service_role` 专用 RPC）；订单列表移除 `getOrders({}, 10000)` 全表拉取并改为按需流式导出 `/api/orders/export`；单笔订单保存改为按受影响客户增量刷新统计；客户总览与待发货计数接入 `unstable_cache` 与写后 Tag 失效。
- **画册图片预生成与缓存体系**：工厂商品图上传时并行预生成 `_t.jpg`（520px）与 `_f.jpg`（1200px）变体并批量回填存量图片（`scripts/catalog/backfill-thumbnails.mjs`）；读取侧接入有界 LRU 缓存；后台 8 处组件直连 Supabase Storage CDN；公开常驻画册的图片与品牌素材启用 Edge 缓存；单品校验改为 O(1) 主键读取；无次限分享页浏览计数下沉至 Next.js `after()` 异步记录。
- **鉴权、工作台首屏与 PDF 加速**：`src/proxy.ts` 改为本地 JWKS 验签并经 HMAC-SHA256 防伪造头（`src/lib/auth-header.ts`）透传给 `getCurrentUser()`；`/catalog` 服务端单轮并行预取全部 8 组初始数据消除客户端瀑布流；字体、纹理与贸易单据底板加入模块级缓存，分享 PDF 加入内容哈希 LRU 缓存。
- **持久化布局与结构模块化**：新增 `orders` / `customers` / `trade-documents` 持久布局与感知路径宽度的 `ShellMain`；提炼 `localStore.js`、`withCatalogAuth()`、`browserImage.js` 与 `parseOrderSubmission()` 消除多处重复样板；将 `ShareCatalogClient.jsx`、`trade-document-editor.tsx` 与 `LegacyCatalog.jsx` 拆分为职责清晰的子模块。

## 2026-12-13 — 对客画册视觉耦合官网与批发询盘升级

- **视觉体系耦合 `rovonglobal.com`** (`acfeafa`)：为 `/c/[token]` 独立引入哑光曜石黑 / 暖建筑石白 / 香槟金配色、`Instrument Serif` + `Archivo` + `IBM Plex Mono` 字体体系及零圆角锐利建筑排版；升级顶部 `CASON / ROVON` 品牌展厅头、嵌入式暖石白商品陈列区、侧滑规格抽屉、询价清单抽屉、曜石黑密码门与失效提示页，经营后台保持隔离不变。
- **首屏信任与批发转化升级**：首屏前置工厂实证条与实证弹窗（车间实拍、4 项核心产能指标、广州/义乌货代发运说明与视频看厂入口）；新增 `EN / FR / ES / AR` 轻量多语外壳（含阿语 RTL）、价格排序、自动价格段、只看已选、双列满幅减法卡与单列大图切换；新增混批 MOQ 进度条与 `20 / 50 / 100` 快捷档位、详情页单款直询视频/现货、颜色偏好与现货/OEM/目的地勾选、预估净重与折叠体积参考，以及前端 Canvas 选品报价长图 PNG 导出。
- **后台自主设定主推款**：工厂产品库列表新增一键「设为主推 / 取消主推」，编辑页新增 `Best Seller` 复选框（存放在 `factory_products.data` JSONB，无需数据库迁移），对客画册卡片与详情页同步展示主推角标。

## 2026-12-13 — 对客画册 WhatsApp 分享预览

- 画册增加英文 Open Graph 标题、简介和 `Direct Bag Factory` 分享图。沿用官网暗色风格，使用 Cason 在车间检查包袋的实拍。对客页面首份 HTML 使用 `lang="en"`，经营后台继续使用 `zh-CN`。
- 识别到的 WhatsApp／Meta 抓取和 `HEAD` 不占用浏览额度。普通访客成功打开画册时，浏览事件以追加方式写入，符合生产数据库的写入权限，恢复查看次数统计。回归覆盖元数据、图片、语言声明、画册权限及计数写入。[验收步骤](docs/PRODUCT_CATALOG.md#whatsapp-链接预览)

## 2026-12-12 — 工厂展厅和预设长期手册

- **正式发布**。生产库已应用 `20261212160000_catalog_preset_publications.sql`，保留既有产品与预设。版本 `45f1da0` 已上线，品牌子域完成 HTTPS 验证。新复制的链接通过 Production 的 `CATALOG_PUBLIC_ORIGIN` 使用 `catalog.rovonglobal.com`，原 Vercel 地址与品牌子域继续处理同一套画册路由。[正式部署](https://vercel.com/casoncong-s-projects/rovon-business-manager/75xJsiAAJofKa2Spc252eYgtDHCk)
- **长期手册**。常用预设支持预览发布、复制固定链接、暂停恢复及更新原地址。预设草稿保存和对客发布是两步，专属报价仍可用客户画册。
- **展厅与询价**。首屏展示 Cason、工厂信息和可配置实拍照。商品卡可直接切前 5 张，后台可多选上传和调整顺序。WhatsApp 有号码时带入选品对话，号码为空时显示复制清单。
- **验收与交接**。线上复测通过 HTTPS、后台登录保护、无效链接提示及无效链接的照片、商品图和 PDF 拦截。发布、更新、暂停和恢复，以及选品到询价的操作已用隔离样例验证。首本正式长期册和真实号码的 iPhone 跳转由首次发客验收。[发客操作说明](docs/PRODUCT_CATALOG.md)

## 2026-12-12 — 外贸工厂全链路升级（第 1–4 批）

- **发布验收修正**。客户画册默认固定款号，支持随筛选更新或在有效期内锁报价。范围失效的链接需重建。客户页面与 PDF 使用同一套分享报价。
- **线上画册修复**。只有处理材质图片时才加载图片处理库，避免 Vercel 缺少原生依赖时对客画册报错。订单附件和底单识别接口显式打包图片处理依赖。
- **收款和履约**。分笔到账、尾款减免与余额在数据库内一起保存。尾款结清前禁止从订单编辑、快速发货或 CSV 导入切换为部分发货或已发货。大附件可直传私有暂存桶，底单留档后可按需识别。
- **客户和单据**。规范化电话号码匹配。补录旧跟进只追加历史，保留当前待办和长期备注。PI 转单记录来源和版本，重复提交返回已有订单。装柜阈值按未舍入数值判定，错误箱规须核对后才能交接。
- **工作台和统计**。产品手册首屏提供出册和发客入口。Dashboard 首屏显示已发未清、待收、可发货和到期跟进。客户列表服务端分页，统一库看板和款号动销在数据库中汇总。
- **第 1 批（目录预设与防扩散在线画册）**：新增 `catalog_presets`、`catalog_share_links`、`catalog_share_views`（迁移 `20261212110000_catalog_presets_and_shares.sql`）；支持保存筛选/自选预设、签发免登录客户专属画册 `/c/[token]`（43 位随机 Token、可选 `scrypt` 密码、有效期/查看上限/作废、全屏水印、默认 USD+CNY 双币种、WhatsApp 选品车回流、默认关闭下载可按链接开启带水印 PDF）。
- **第 2 批（跨币种尾款追踪与看图选款）**：新增 `order_payments` 分笔收款台账（迁移 `20261212120000_order_payments_ledger.sql`），Dashboard 与订单列表增加「待收尾款」风险区并高亮「已发货 · 未清」高危订单；`CatalogPicker` 升级 `48×48` 缩略图与品类/材质筛选，PI/CI 选款自动导入产品主图与折算参考外币单价。
- **第 3 批（意向客户、跟进时间线与客户全景档案）**：新增 `customer_followups` 与客户默认单据字段（迁移 `20261212130000_customer_prospects_and_followups.sql`），支持零订单意向客户建档（首单按 `customer_key` 原地转正）、追加式跟进时间线与到期/逾期提醒、`/customers/[id]` 全景档案（整合历史报价/单据/分享/已购款号与 WhatsApp 直达），PI 新增可折叠工厂交期/定制/打样区及「一键转为正式订单」。
- **第 4 批（装柜估算、订单附件、轻量 AI 与动销体检）**：新增 `order_attachments`（迁移 `20261212140000_order_attachments.sql`）；单据设置新增常用箱规模板，上线「装柜 / 拼箱 CBM 估算」(`/trade-documents/calculator`) 与市场参考汇率条；订单编辑页支持水单/底单/装箱实拍留档；新增 WhatsApp 客户文本规则/AI 拆解与可选底单 OCR；「工厂产品结构统计」新增真实订单款号动销与 60 天零成交滞销复盘；「数据检查」新增疑似重复客户排查。
- **视觉升级包**：
  - 客户公开画册 `/c/[token]` 升级为品牌展厅感 Hero 头部、克制画册卡片与低干扰 12 格斜向水印；详情弹层新增移动端左右滑动切图与键盘切图；选品车基于 `localStorage` 按 `shortCode` 隔离持久化，并实时汇总主副币种预估总货值至底部悬浮询价条与询价清单。
  - 统一 `src/app/catalog/catalog.css` 及预设、分享台账、款号动销面板的页头、卡片、表格头、按钮与状态徽章 Token（4 列动销 KPI 栅格、紧凑行内按钮、语义徽章），与经营后台 Tailwind 界面融为一体。
  - 客户全景页 `/customers/[id]` 下半区收口为 4 个即时切换 Tab（跟进时间线 / 历史报价与成交价 / 历史订单 / 单据·画册·已购款号），支持计数徽章与 `?tab=` 地址同步。
- **说明文档对齐**：重构 `README.md`、`AGENT.md`、`PROJECT_CONTEXT.md` 及 `docs/*`，消除跨文档重复与防御性流水账。

## 2026-12-11 — 产品手册并库与潜客统计迁移

- **产品手册并入经营系统** (`e7acf32`、`c85eb0a`)：工厂产品库、尾货女包、货号台账与手册设置并入经营系统数据库与侧栏导航（迁移 `20261211082902` / `082907` / `083521`），迁入 226 款工厂品、227 条货号台账、108 条尾货记录与 338 个资源文件；订单与外贸单据支持选用工厂规格并固化快照；旧独立站点跳转至新入口。
- **下线每日潜客统计**：WA1～WA4 与社媒潜客统一由 SaleSmartly 统计；移除系统内潜客页面、图表与导入导出，归档 222 条历史记录至本地 CSV，并通过 `20261211053845_drop_retired_daily_leads.sql` 删除 `daily_leads` 表及函数。

## 2026-10-15 — 订单支持物流单号搜索 (`6b64333`)

- 订单搜索框扩展支持 `tracking_no`（完整/部分匹配、不区分大小写、保留前导零、支持同号多单），空结果时支持保留关键词清除其他筛选快速重查。

## 2026-10-13 — 订单预计编号、列宽间距与币种显示统一 (`d337f21`、`3ea9234`、`5bfe49b`)

- 新增订单页按订单日期只读预览下一个预计编号（不占号），保存时由数据库原子分配；同步优化订单列表 16 列列宽与分组留白。
- 订单表单与列表中将历史币种显示文字 `Cedis` / `Naira` 统一展示为 `GHS` / `NGN`（保留底层值与 CSV 兼容）。

## 2026-10-12 — 月度短订单编号 (`e0e8264`)

- 启用 `R2610-001` 月度流水短号（迁移 `20261012102757` 与 `20261012104117`），转换全部 288 条历史订单并永久保留新旧号映射 `order_number_aliases`，兼容旧号搜索与 CSV 导入。

## 2026-10-10 — 列表宽屏排版、表单栅格优化与恢复新增发货区 (`7ce1ad3`、`6dfdfd5`、`3a27065`、`af433c0`、`ca5fb63`)

- 订单列表与客户列表启用宽屏布局，统一桌面 68px / 手机 114px 行高与固定左侧操作列。
- 整理高频业务表格列宽与表单响应式栅格；在新增订单页恢复完整 6 项发货字段（默认未发货，允许提前录入物流资料）。

## 2026-10-08 — 外贸单据模块 (`b965e43`、`849bf39`、`fc40d79`)

- 上线独立外贸单据模块 `/trade-documents`（迁移 `20261008033128_optional_trade_documents.sql`），支持 PI / CI / 装箱单制作、原表矢量底版 PDF 生成、混箱去重计算、不可变历史版本与作废。
- 补齐付款/贸易条款下拉与紧凑录入布局；合并 PI/CI 共用币种银行账户（保留历史单据副本与旧标识兼容）。

## 2026-09-17 ~ 09-18 — 发货弹窗预填与潜客口径迭代

- 修复 Dashboard 与订单列表共用 `MarkShippedForm` 自动预填已有物流字段。
- 迭代潜客表 WhatsApp3/4 字段与统计口径（迁移 `20260917070334`、`20260918025512`；该模块已于 2026-12-11 下线）。

## 2026-06 ~ 07 — 核心经营闭环上线 (`0cdb9ed` ~ `1ad3af5`)

- 完成登录保护、订单多明细与定金/多币种付款详情、客户自动汇总与跟进编辑、发货 Modal Portal 化、Dashboard 多时间粒度图表、数据检查与测试数据清理。
