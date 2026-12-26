# ROVON 经营管理系统

面向箱包外贸工厂（老板与助理协作）的经营管理系统，将产品库、定制目录与客户在线画册、外贸单据、订单与分笔收款、发货履约、客户全景跟进和经营看板整合在同一后台。[正式系统](https://rovon-business-manager.vercel.app/)

## 工厂订单操作

[样品与交期](docs/PHASE1_SAMPLE_OPERATIONS.md) · [生产跟单](docs/PHASE2_PRODUCTION.md) · [分批发货](docs/PHASE3_SHIPMENTS.md) · [直接成本](docs/PHASE4_COSTS.md) · [外币放货、批次单据与返单](docs/FACTORY_SETTLEMENT.md)

## 核心模块

- **工作台总览** (`/dashboard`)：上半区聚焦今日实时待办（已发未清、待收尾款、可安排发货、到期跟进、近 72h 买家看款意图雷达及 Tab 切换紧凑处理队列）；下半区按所选周期展示销售额、订单数、销量、均单额、趋势与国家排行。
- **商品与获客** (`/catalog/products`、`/catalog/clearance`、`/catalog/shares`、`/catalog/analytics`)：维护工厂产品库（`businessLine = 'factory'`）、尾货专区（`businessLine = 'clearance'`，极速批量传图、独立流水号）、在线画册与防扩散分享、展厅回流询盘（`#INQ-XXXX` 一键转 PI / 录订单），以及产品结构、款号动销与高询盘低转化预警。工厂款与尾货共用统一 `/c/[token]` 四语移动端在线展厅与 WhatsApp 选品车。[操作说明](docs/PRODUCT_CATALOG.md)
- **订单管理** (`/orders`)：月度短编号 (`R2610-001`)、订单右侧速览抽屉、[按货号或看图批量录单](docs/PRODUCT_CATALOG.md#订单与单据选款)、工厂与尾货混单、单价或整批计价、WhatsApp 客户文本一键填表、跨币种分笔收款台账、发货状态与底单留档（可选 AI 识单号）、CSV 导入导出、安全取消/退款。[订单编号与导入](docs/ORDER_NUMBERING.md)
- **外贸单据与装柜估算** (`/trade-documents`、`/trade-documents/calculator`)：独立或关联制作 PI / CI / 装箱单（选款自动带图带价、支持从展厅 `#INQ` 询盘一键带入、PI 交期/定制打样确认、一键转正式订单、共用币种账户、常用箱规模板、市场参考汇率、PDF 版本固化）与售前装柜/拼箱 CBM 估算器。[单据规范](docs/TRADE_DOCUMENTS.md)
- **客户管理** (`/customers`)：由有效订单自动汇总统计，同时支持高意向未成单客户建档（首单自动合并转正，支持粘贴 WhatsApp 聊天一键建档/记跟进）；具备动态沉默天数与实时跟进优先级（自动排除「不再跟进」）、近 72h 买家意图雷达、列表/商机看板双视图（发画册/建 PI/寄样/下单自动向前推进）、多联系人与常用货代仓、标签/获客来源/WA1–WA4 主号定向筛选、客户级尾款与待发风控预警、展厅 `#INQ` 询盘双向关联、轻量样品/OEM打样追踪（寄出自动 7–10 天回访提醒）、多语种（EN/FR/ES/AR）WhatsApp 话术一键发送、速览抽屉与全景活动时间轴。
- **系统设置与数据维护** (`/settings`、`/data-check`、`/data-cleanup`)：统一收口品牌展厅与汇率、品类与货号规则、单据银行与箱规模板、订单/客户/发货全量健康检查、疑似重复客户一键事务合并、客户统计兜底重算与测试数据清理。

> 每日潜客统计已迁移至 SaleSmartly 统一查看；2026-01-06 至 2026-11-24 的 222 条历史记录备份在本地 `每日潜客备份/ROVON_daily_leads_2026-12-11.csv`（不入 Git）。

## 本地运行

1. 安装依赖并配置环境变量：

```bash
npm install
copy .env.example .env.local
```

2. 在 `.env.local` 填入必需项：

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
CATALOG_DATA_SOURCE=unified
```

- `NEXT_PUBLIC_SUPABASE_ANON_KEY` 负责登录会话；服务端统一使用 `SUPABASE_SERVICE_ROLE_KEY` 读写 RLS 表，密钥禁止暴露到客户端或提交 Git。
- Cloudflare R2 公开商品图床（可选，生产已启用；留空则自动回退 Supabase Storage）：`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET=rovon-media`、`R2_PUBLIC_BASE_URL=https://media.rovonglobal.com`、`NEXT_PUBLIC_R2_PUBLIC_BASE_URL=https://media.rovonglobal.com`。
- 本地调试产品手册时可改用 `CATALOG_DATA_SOURCE=local` 并设置 `CATALOG_LOCAL_ROOT=<工作区外目录>`。
- 可选 AI 增强（未配置时核心业务按确定性规则运行）：`AI_OCR_API_KEY`、`AI_OCR_API_URL`、`AI_OCR_MODEL`。

3. 启动开发服务并访问 `http://localhost:3000/dashboard`：

```bash
npm run dev
```

## 数据库迁移

当前版本依赖 `20261225090000_crm_step1_live_metrics_contacts_inquiries.sql`、`20261225120000_crm_step2_pipeline_radar_tags_risk.sql`、`20261225150000_crm_step3_samples_and_timeline.sql` 与 `20261225180000_crm_polish_alignment.sql`（均为纯增量向后兼容迁移）。先部署数据库变更，再发布应用。新环境按文件名顺序执行 `supabase/migrations/` 下全部 SQL，已有环境核对迁移记录后仅补缺失项。

按文件名顺序在目标 Supabase 项目执行 `supabase/migrations/` 下的全部 SQL（Vercel 部署不会自动执行数据库迁移）：

```bash
npx supabase login
npx supabase link --project-ref your-project-ref
npx supabase db push
```

也可在 Supabase Dashboard → SQL Editor 中按序执行。完整迁移列表与表结构见 [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md)。

已有库升级时，按顺序应用尚未执行的迁移。已登记分笔台账的订单会按现有台账重算收款状态；无分笔记录的旧订单保留原付款汇总。历史疑似重复客户保留各自档案，供人工核对。

2026-12-12 全链路升级依次应用目录分享、分笔台账、客户跟进和附件基础四项迁移，再应用收发款保护至事务导入六项迁移。随后应用 `20261212160000_catalog_preset_publications.sql`，为常用预设增加长期发布能力，现有预设可按需发布。以目标库的迁移记录和实际表结构确认待执行项。生产早期手工建表的迁移记录可能不齐，应核对存量结构后再执行。[迁移清单](PROJECT_CONTEXT.md#34-迁移文件列表supabasemigrations)

## 构建与测试

```bash
npx tsc --noEmit
npm run lint
npm run build
npm run test:share-preview
```

专项回归脚本（`test:trade-documents`、`test:order-numbering`、`test:factory*`、`test:r2-storage`、`test:batch2`、`test:batch3`、`test:batch4`、`test:business-integrity`、`test:p0-p1`、`test:p3-loop`、`test:crm-step1`、`test:crm-step2`、`test:crm-step3`）见 `package.json`。

## 生产部署与账号

- 推送 `main` 触发 Vercel 项目 `rovon-business-manager` 自动构建部署；需在 Vercel 配置 `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`CATALOG_DATA_SOURCE=unified`、Cloudflare R2 变量（`R2_*` 与 `NEXT_PUBLIC_R2_PUBLIC_BASE_URL`）及可选 AI 变量。
- 公开商品图托管在 Cloudflare R2（`rovon-media` 桶，自定义域名 `https://media.rovonglobal.com`，已配置 CORS 与 `immutable` 缓存头），`rovonglobal.com` DNS 托管在 Cloudflare 免费版（Vercel 相关 A/CNAME 保持灰云仅 DNS）；私有单据 PDF 与订单水单留在 Supabase `trade-document-files` 私有桶。
- 正式对客画册使用 `https://catalog.rovonglobal.com/c/<token>`。Vercel 项目已绑定该子域，Production 配置为 `CATALOG_PUBLIC_ORIGIN=https://catalog.rovonglobal.com`。重建环境时先绑定并验证 DNS、HTTPS，再设置变量并部署。旧域名下相同的 `/c/…` 路径继续由同一应用处理。在本地留空该变量，分享链接使用打开后台时的站点地址。[上线记录](CHANGELOG.md#2026-12-12--工厂展厅和预设长期手册)
- 生产发布先完成 Supabase 迁移，再推送 `main`。部署完成后核对正式域名、登录保护、看板汇总和产品手册入口，确认无效对客画册链接显示失效提示。收款、发货、附件和外贸单据的写入回归用隔离数据验证。
- 首次发客前，在「品牌与模板设置」保存带国家区号的业务 WhatsApp 号码，按需上传 Cason 头像和工厂现场照。在「常用手册预设」预览并发布一份手册，复制正式链接，在手机上核对选品清单和 WhatsApp 对话是否正确带入货号与数量。[画册操作与验收](docs/PRODUCT_CATALOG.md#配置展厅与验证询价)
- 变更分享卡片后，从品牌域名核对画册 HTML 的 Open Graph 字段和 JPEG 可访问性，再用一条新测试链接检查 WhatsApp 实际聊天预览。[链接预览验收](docs/PRODUCT_CATALOG.md#whatsapp-链接预览)
- 账号在 Supabase Dashboard → Authentication → Users 创建，全站统一使用 Supabase Auth 登录态即可访问全部后台与产品手册模块（已移除 `catalog_staff` 二次白名单）。
- 每周从 `/orders` 和 `/customers` 导出 UTF-8 CSV 留底，批量导入或数据维护前先备份。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | 系统架构、路由与代码地图、数据库表/函数/迁移、业务计算口径 |
| [AGENT.md](AGENT.md) | AI 与维护者交接规范、业务边界、开发与 UI 约束、排障速查 |
| [docs/PRODUCT_CATALOG.md](docs/PRODUCT_CATALOG.md) | 产品录入、预设长期手册、客户专属画册、Cason 展厅配置、WhatsApp 询价与动销复盘 |
| [docs/TRADE_DOCUMENTS.md](docs/TRADE_DOCUMENTS.md) | PI/CI/装箱单、箱规模板、装柜 CBM 估算与 PDF 模板边界 |
| [docs/ORDER_NUMBERING.md](docs/ORDER_NUMBERING.md) | 订单月度短编号、别名、CSV 导入与列表列宽规则 |
| [docs/CATALOG_INTEGRATION.md](docs/CATALOG_INTEGRATION.md) | 2026-12-11 手册并库历史迁移与回退记录 |
| [docs/FUNCTIONAL_ROADMAP_SUGGESTIONS.md](docs/FUNCTIONAL_ROADMAP_SUGGESTIONS.md) | 功能演进落地状态与后续可选方向 |
| [CHANGELOG.md](CHANGELOG.md) | 按时间倒序的变更记录 |
