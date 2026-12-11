# 产品手册整合

2026-12-11 完成生产切换。手册使用经营系统的账号、导航、数据库和存储。旧手册网址保留跳转，日常操作在经营管理系统办理。 [正式手册入口](https://rovon-business-manager.vercel.app/catalog)

## 日常入口与权限

桌面经营侧栏的「数据检查」下方依次显示以下六项。手机端在同一页头的手册菜单中横向切换。每个页面继续使用经营系统的导航和退出入口。

| 入口 | 经营系统路径 |
| --- | --- |
| 工厂产品库 | `/catalog` |
| 工厂产品结构统计 | `/catalog?module=analytics` |
| 品类与材质管理 | `/catalog?module=taxonomy` |
| 尾货女包 | `/catalog?module=legacy` |
| 产品手册 | `/catalog?module=catalog` |
| 品牌与模板设置 | `/catalog?module=settings` |

系统用 Supabase Auth 校验登录，再用已验证账号的用户 ID 查询 `catalog_staff`。只有启用的手册成员会看到六项入口，停用同时撤销手册读写。通过链接直接进入某个模块时，登录后回到相应模块。切换或退出前会检查草稿和正在处理的任务。会话恢复使用原账号，当前编辑内容保留在页面。

上线时将两条原手册人员记录归到用户指定的经营系统所有者账号，保留两个来源 ID。批准映射随私有快照保存。其他经营账号按现有手册授权范围使用系统。

## 订单和单据选款

从工厂手册的候选报价清单可按具体规格新增订单或制作 PI。订单、PI、CI 和装箱单也可在商品明细中按货号、下单号或品名选取已上架的工厂规格。经营统计类目、订单总额、单据币种与成交单价分别按实际业务填写。 [外贸单据使用说明](TRADE_DOCUMENTS.md)

订单明细和单据保存当时的货号、规格、品名和人民币参考价。产品改价或下架后，已保存明细、由订单制作的单据以及跨类型复制继续沿用原快照。已关联货号的订单通过订单编辑维护。旧汇总 CSV 含这类订单时，导入在写入前提示。 [订单编号与 CSV 规则](ORDER_NUMBERING.md)

## 运行和数据位置

Vercel 正式项目为 `rovon-business-manager`，由经营仓库的 `main` 发布。生产使用 `CATALOG_DATA_SOURCE=unified`，共用经营系统的 `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY` 和服务端 `SUPABASE_SERVICE_ROLE_KEY`。

| 模式或变量 | 用途 |
| --- | --- |
| `CATALOG_DATA_SOURCE=unified` | 使用当前经营系统 Supabase 项目，正式生产及同结构的验证环境使用此模式 |
| `CATALOG_DATA_SOURCE=local` | 本地验证，使用 `CATALOG_LOCAL_ROOT` 指定 Git 外的测试目录，账号仍由经营系统验证 |
| `CATALOG_DATA_SOURCE=supabase` | 旧独立手册的过渡兼容模式，采用 `CATALOG_SUPABASE_URL` 和 `CATALOG_SUPABASE_SERVICE_ROLE_KEY`。可用 `CATALOG_SUPABASE_PRODUCTS_BUCKET` 和 `CATALOG_SUPABASE_TEMPLATES_BUCKET` 指定原桶，默认分别为 `product-images` 和 `catalog-assets` |
| `CATALOG_DATA_SOURCE` 未设置 | 隐藏手册入口 |
| `CATALOG_TEST_DATA=true` | 工厂 PDF 加测试标识，适用于隔离验证 |

工厂产品、尾货女包、分类、统计、人工排序、报价、模板和出册在 `/api/catalog` 下运行。合并库保留 `factory_products`、`factory_sku_ledger`、`products`、`catalog_settings` 及 `catalog_staff`。商品图和模板资源分布于 `catalog-product-images` 和 `catalog-template-assets`，沿用可直接读取的图片网址。超过 4 MiB 的工厂整页模板通过限时上传地址进入私有桶 `catalog-template-staging`，单文件上限 20 MiB。服务端校验并处理模板后清除暂存文件。已出具的外贸单据继续使用私有桶 `trade-document-files`。

Vercel 构建通过 `next.config.ts` 追踪随应用部署的手册字体、纹理和 Linux 图片处理资源。测试快照、真实资料、账号映射与环境密钥保存在 Git 外的私有位置。

## 生产切换和验收记录

- 经营库已登记并应用 `20261211082902_integrate_catalog_data.sql`、`20261211082907_save_catalog_order_lines.sql` 和 `20261211083521_stage_catalog_template_uploads.sql`。原手册 SQL 留在 `supabase/catalog-source/` 供溯源。
- 切换快照包含 226 款工厂品、227 条货号台账、78 条在售尾货和 30 条已归档尾货、6 项设置及 338 个文件。表内容逐项核对，文件逐个回读并核对 SHA-256 与 MIME。30 条归档原先已删除的图片按原状态处理。
- 真实数据云端验收包含九个手册读取接口、真实账号和货号选款、6.76 MB 工厂模板直传。正式域名生成 226 款工厂合册，用时约 16 秒，71 页逐页内容与 18 个目录链接对照一致。尾货实测下载 16 页 PDF。
- 合并生产版本 `e7acf32` 验收后，统一侧栏版本 `c85eb0a` 在 1440 px 和 390 px 宽度逐项验证六个入口及登录后返回模块。桌面另验证取消离开、确认离开及草稿恢复边界。 [归并生产发布](https://vercel.com/casoncong-s-projects/rovon-business-manager/6CK5hj2SayjgUJh49CvRdMwyaL71) · [统一侧栏发布](https://vercel.com/casoncong-s-projects/rovon-business-manager/4NwN1L8K5MxaNwQyXLJbC2WC4rGo)
- 旧手册部署 `617f9c0` 的网页返回 307 并转到经营系统，旧 API 返回 410。源库的产品、货号台账、尾货与设置表已冻结写入，原存储和源数据保留用于审计与回退。 [旧网址跳转发布](https://vercel.com/casoncong-s-projects/rovon-catalog-manager/J2o92PSVcg58UMiQtcyZ8VdY8Hkq)

## 迁移复核与回退

- 从经营项目目录执行 `node scripts/catalog/capture-snapshot.mjs`，用 `--catalog-env`、`--business-env` 指定私有配置，用 `--expect-catalog`、`--expect-business` 核对项目，用 `--output-parent` 指定 Git 外的输出目录。脚本只读源数据、已验证账号和文件，记录 SHA-256，结束前复读清单检查变化。
- 执行 `node scripts/catalog/rehearse-consolidation.mjs`，依次传入 `snapshot.json` 和 `approved-owner-map.json` 的私有路径。映射文件使用 `ownerSourceId` 与 `ownerBusinessUserId`。PGlite 演练执行真实迁移、检查文件和发号规则，并逐页对照两类 PDF。
- 新迁移环境先准备增量 SQL，再运行 `scripts/catalog/transfer-cloud-objects.mjs`，指定 `--snapshot`、`--approval`、`--business-env` 和 `--expect-business`。默认只核验，传入 `--upload` 时只补缺失文件。所有对象通过后，用受管 SQL 连接执行 `catalogImportSql` 生成的事务。事务支持相同快照复核，目标出现差异时回滚并保留目标记录。
- 若需回退，先明确经营库归并后新增、修改和删除了哪些产品、台账、设置及关联文件，并备份新旧状态。回切前核对这些变化及现有订单／单据中的货号快照，再决定应用版本、数据流向和源库写入恢复顺序。旧库保留的是切换时数据，应用回退只切换程序。恢复原业务表写入前，应确认数据与入口都已准备好。

常规回归运行 `npm run lint`、`npm run build`、`test:factory` 系列、`test:order-numbering` 和 `test:trade-documents`。部署验收按改动范围补做账号、存储和真实出册检查。
