# AGENT.md — ROVON 维护与协作规范

> 本文件面向接手维护本仓库的开发者与 AI Agent，只记录**业务边界、工程铁律、UI 约定与高频踩坑**。
> 系统运行方式见 [README.md](README.md)，完整架构/表结构/计算口径见 [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md)。

## 1. 业务定位与边界

- **使用对象**：中国白沟箱包外贸工厂老板 + 助理（精干团队，无多级权限或审批流）。
- **经营主线**：按「品类 × 材质 × 价位」组合向客户发册（展示统一工厂批发价、支持多币种，谈单再优惠）→ 意向客户/PI 报价与打样跟踪 → 付款成单（定金/尾款可跨币种，**尾款结清才发货**）→ 拼箱/整柜装箱与履约留档 → 老客复购与款号动销复盘。
- **架构原则**：坚持 Next.js + Supabase + Vercel 零运维架构。AI 能力仅作为可开关单点工具（文本拆分、底单 OCR），核心业务 100% 确定性运行。
- **明确不做**：库存/进销存、仓库配货、物流 API 自动查轨迹、公海池/多业务员数据隔离/审批流/考试提成、自建 WhatsApp 协议插件（泛潜客由 SaleSmartly 承接）、微信小程序。

## 2. 数据与统计铁律

1. **禁止物理删除真实订单**：统一使用 `is_refund_or_cancelled = true` 标记取消/退款；测试数据仅通过 `/data-cleanup` 预览确认后清理。
2. **销售口径统一用人民币有效额**：所有经营统计基于 `orders.sales_amount_effective_rmb`（取消/退款为 0，否则等于 `sales_amount_rmb`）和 `orders.quantity`，不受定金比例或发货状态影响。
3. **订单明细与单据快照解耦**：
   - `order_items.catalog_snapshot` 与 `trade_documents.data.items[].catalog_snapshot` 固化成交/报价时的货号、规格与参考价；产品后续改价、下架或删除时历史单据与订单不受影响。
   - 外贸单据的创建、出具、修订、作废独立于订单统计。PI 转单在确认保存时建立订单与来源快照的关联，重复提交返回已有订单。
4. **客户自动统计与人工字段分离**：
   - 订单变更后由 `refresh_customers_from_orders()` 刷新统计；修改客户人工跟进字段时不要顺带调用全量刷新。
   - 意向未成单客户（`total_orders = 0`）与成交客户共用 `customers` 表，按 `customer_key`（优先联系方式，次选姓名+国家）在首单时原地合并转正。
5. **纯增量数据库迁移**：
   - 所有库结构改动必须新增 `supabase/migrations/*.sql`，启用 RLS 且仅授予 `service_role`；说明对存量数据的影响。
   - 对新增子表/可选列，读取逻辑应对「迁移尚未应用」的场景优雅降级，避免线上未同步迁移时整页报错。
   - 每次新增迁移后，必须明确提醒用户在 Supabase 执行最新 SQL（Vercel 不会自动跑迁移）。
6. **防外流与密钥安全**：
   - 客户公开画册 `/c/[token]` 仅允许访问当前链接范围内的压缩图片与报价，禁止暴露未入选款式或后台路径。
   - 严禁提交 `.env.local`、真实业务 CSV、备份文件、含真实账号的模板原件。

## 3. UI 与交互约定

- **视觉基调**：浅色专业后台（墨蓝 / slate / 冷灰），正文 `14px`，柔和边框、轻阴影、150–250ms CSS 过渡，不引入重型动画库。
- **高频表单**：桌面端 2–3 列紧凑栅格，不拖成长单列；新增订单必须保留完整 6 项发货字段（默认未发货，允许提前录入物流资料）。
- **宽表格规范**：横向滚动容器，操作列固定在最左侧（低 z-index 仅用于表内）；短表头 `whitespace-nowrap`，长表头按语义换行，禁止 2–4 字竖排；数字右对齐，长文本 `truncate` + `title`。
- **弹层规范**：
  - 弹窗（标记已发货、登记收款、新增意向客户等）一律使用 `createPortal(..., document.body)`，统一高层级（如 `z-[120]`），禁止在表格行内展开表单。
  - 自动匹配下拉必须通过 Portal 或独立定位浮层渲染，避免被卡片 `overflow` 裁切或撑开布局。
- **视觉设计规范**：产品工作台、主图处理与工厂 PDF 版式细节见 `docs/design/` 目录。

## 4. 高频踩坑速查

| 现象 | 根因与处理 |
| --- | --- |
| Windows PowerShell 运行 `npm` 报错 | 执行策略拦截 `npm.ps1`，改用 `npm.cmd` 和 `npx.cmd`。 |
| 页面提示未配置 / 报 `does not exist` | 核对 `.env.local` / Vercel 环境变量拼写（`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`），修改后重启服务；确认最新 SQL 迁移已在当前 Supabase 项目执行。 |
| 弹窗被固定操作列遮挡或被表格裁切 | Modal 必须 Portal 到 `document.body`，sticky 列保持低 z-index。 |
| CSV 导入号码变成科学计数法或乱码 | 导入器已兼容 UTF-8 / GBK / GB18030 与常见表头别名；若 Excel 导出时已损失数字精度无法还原，须在源文件改文本格式后重导。 |
| 本地预览切换构建报 `.next` 占用 | Windows 下运行 `next build` 前先停止本地 `next start` 进程。 |

## 5. 交付检查清单

1. 改动前读代码确认上下文；不改无关模块。
2. 运行 `npx tsc --noEmit`、`npm run lint`、相关 `npm run test:*` 与 `npm run build`。
3. 如涉及页面交互改动，本地预览验证且不向真实库写入测试数据。
4. 确认 `git status` 不含敏感文件或临时产物。
5. 汇报必须包含：修改的文件、改动点、验证方式，以及迁移/环境变量等上线注意事项。
