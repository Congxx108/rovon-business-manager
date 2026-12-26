# ROVON 经营管理系统

面向箱包外贸工厂（老板与助理协作）的经营管理系统，将产品库、定制目录与客户在线画册、客户跟进、打样与样费抵扣、订单与外币/分笔收款、工厂生产跟单、分批出货与外贸单据、直接成本复盘和经营看板整合在同一后台。[正式系统](https://rovon-business-manager.vercel.app/)

## 核心模块

- **工作台总览** (`/dashboard`)：上半区聚焦今日实时待办（样品待办与交期预警条、已结清待发、已发未结清、待收尾款、到期及逾期跟进、近 72h 买家看款意图雷达及 Tab 切换紧凑处理队列）；下半区按所选周期展示销售额、订单数、销量、均单额、趋势与国家排行。
- **客户管理** (`/customers`)：由有效订单自动汇总统计，同时支持高意向未成单客户建档（首单自动合并转正，支持粘贴 WhatsApp 聊天一键建档/记跟进）；具备动态沉默天数与实时跟进优先级（自动排除「不再跟进」）、近 72h 买家意图雷达、列表/商机看板双视图（发画册/建 PI/寄样/下单自动向前推进）、多联系人与常用货代仓、标签/获客来源/WA1–WA4 主号定向筛选、客户级尾款与待发风控预警、展厅 `#INQ` 询盘双向关联、多语种（EN/FR/ES/AR）WhatsApp 话术一键发送、速览抽屉与全景活动时间轴。
- **样品管理** (`/samples`)：独立样品工作台（并作为客户详情页「样品与打样」唯一数据源），支持 7 个状态快捷视图计数、多字段检索与弹窗选客建样；覆盖多版本改版记录、私有桶样图/确认资料附件、一键生成「样品 PI」、样费应收/实收/退款（`已退样费`）与大货订单抵扣/冲销台账（未发大货与取消单均可释放额度）、直发多语种 WhatsApp 话术与单号一键复制，支持从展厅 `#INQ` 询盘一键转样品单，确认满意后可一键转大货 PI 或正式订单，寄出自动设定 7–10 天回访提醒。
- **订单管理与盈利复盘** (`/orders`、`/orders/costs`)：月度短编号 (`R2610-001`)、订单右侧速览抽屉（含批次出货/生产阶段/交期倒计时与双币余额摘要）、5 页签「订单履约操作台」（履约与出货 / 收款台账 / 成本与利润 / 单据与附件 / 修改订单与明细）、[按货号或看图批量录单](docs/PRODUCT_CATALOG.md#订单与单据选款)、工厂与尾货混单、单价或整批计价、WhatsApp 客户文本一键填表、跨币种分笔收款台账与外币合同原币结清/银行扣费核销、分批出货记录（支持一键填满可发数、底单行内上传 OCR、常用货代仓自动回填与双人扁平特批放行）、实际交付日确认、订单直接成本（自动推荐历史核定成本与产品底价、汇损/减免净实收）与按月未完单下钻/款号盈利复盘（`/orders/costs`）、按筛选条件 CSV 导出、安全取消/退款。
- **生产跟单** (`/production`)：工厂排产与进度看板（6 个状态快捷视图计数 + 未排齐订单持续可见 + 付款/出货就绪标识 + 直达分批出货）；支持按自有/外协工厂拆单分配、记录关键物料缺料与预计到料日、跟进累计合格与返工数、删除未下发无验货空任务、上传验货实拍、生成支持印制客户自有 OEM 品牌 Logo 且硬阻断客户联系方式与价格外泄的脱敏生产通知单 PDF（带精确命中词透出、版本固化与重绘）及一键生成 WhatsApp 验货放行摘要。
- **外贸单据与装柜估算** (`/trade-documents`、`/trade-documents/calculator`)：左右分屏 0ms 实时纸面预览与纯只读 PDF 预览，独立或关联制作 PI / CI / 装箱单（选款自动带图带价与 HS 编码、支持样品 PI 与大货 PI 样费抵扣行、从展厅 `#INQ` 询盘一键带入、样品 PI 禁转大货单、外币 PI 转单自动勾选原币结清、返单「复制为新 PI」、按发货批次合并原 PI 单价/条款与实发箱重体积派生 CI/PL、已出具单据直接登记外发留痕不降草稿、安全删除空白草稿、多卖方抬头档案、共用币种账户、常用箱规模板、全币种市场参考汇率、PDF 版本固化）与售前装柜/拼箱 CBM 估算器。[单据规范](docs/TRADE_DOCUMENTS.md)
- **商品与获客** (`/catalog/products`、`/catalog/clearance`、`/catalog/shares`、`/catalog/analytics`)：维护工厂产品库（`businessLine = 'factory'`，支持可选内部参考成本价、默认装箱数与 HS 编码）、尾货专区（`businessLine = 'clearance'`，极速批量传图、独立流水号、展厅实时库存展示与限购）、在线画册与防扩散分享（支持直接编辑已有客户专属链接）、展厅回流询盘（`#INQ-XXXX` 侧栏红点提示，支持一键转样品单 / PI / 录订单及买家选填称呼与 WhatsApp），以及产品结构、款号动销与高询盘低转化预警。工厂款与尾货共用统一 `/c/[token]` 四语移动端在线展厅与 WhatsApp 选品车。[操作说明](docs/PRODUCT_CATALOG.md)
- **系统设置与数据维护** (`/settings`、`/data-check`、`/data-cleanup`)：统一收口团队成员配置（`staff_roles`）、品牌展厅与汇率、品类与货号规则、单据银行与箱规模板、订单/客户/发货全量健康检查、疑似重复客户一键事务合并、客户统计兜底重算与测试数据清理。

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

最新一轮数据库变更为全链路业务打通与架构归一迁移（`20261226060000_system_unification.sql`，衔接前序工厂履约 `20261226010000`–`20261226050000`），均为纯增量向后兼容迁移。先部署数据库变更，再发布应用。新环境按文件名顺序执行 `supabase/migrations/` 下全部 SQL，已有环境核对迁移记录后仅补缺失项。团队成员（老板/助理）可在「系统设置 → 团队成员配置」直接维护，双人扁平化协作均可填写原因执行例外放货并留痕。

按文件名顺序在目标 Supabase 项目执行 `supabase/migrations/` 下的全部 SQL（Vercel 部署不会自动执行数据库迁移）：

```bash
npx supabase login
npx supabase link --project-ref your-project-ref
npx supabase db push
```

也可在 Supabase Dashboard → SQL Editor 中按序执行。完整迁移清单与表结构见 [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md#34-迁移文件列表supabasemigrations)。

## 构建与测试

```bash
npx tsc --noEmit
npm run lint
npm run build
npm run test:fulfillment
npm run test:share-preview
```

专项回归脚本（`test:fulfillment`、`test:trade-documents`、`test:order-numbering`、`test:factory*`、`test:r2-storage`、`test:batch2`–`test:batch4`、`test:business-integrity`、`test:p0-p1`、`test:p3-loop`、`test:crm-step1`–`test:crm-step3`）见 `package.json`。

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
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | 系统架构、路由与代码地图、数据库表/函数/迁移清单、核心业务计算口径与回归索引 |
| [AGENT.md](AGENT.md) | AI 与维护者交接规范、业务边界、开发与 UI 约束、排障速查 |
| [CHANGELOG.md](CHANGELOG.md) | 按时间倒序的功能迭代与数据库迁移里程碑 |
| [docs/PRODUCT_CATALOG.md](docs/PRODUCT_CATALOG.md) | 产品录入、预设长期手册、客户专属画册、展厅配置、WhatsApp 询价与动销复盘 |
| [docs/TRADE_DOCUMENTS.md](docs/TRADE_DOCUMENTS.md) | PI/CI/装箱单、箱规模板、装柜 CBM 估算与 PDF 模板边界 |
| `docs/design/` | 产品主图处理、工厂 PDF 手册美学与网站界面视觉规范 |
