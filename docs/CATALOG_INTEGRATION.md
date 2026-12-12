# 产品手册迁移与验收

2026-12-11 的生产切换、兼容配置和回退记录。现行功能和维护说明以经营系统文档为入口。 [产品与手册](PRODUCT_CATALOG.md) · [项目上下文](../PROJECT_CONTEXT.md)

## 运行和数据位置

生产和联合验证环境使用经营系统的 Supabase、Vercel 与存储配置。 [项目上下文](../PROJECT_CONTEXT.md)

旧独立手册数据源兼容模式为 `CATALOG_DATA_SOURCE=supabase`，使用 `CATALOG_SUPABASE_URL`、`CATALOG_SUPABASE_SERVICE_ROLE_KEY`。旧资源桶可由 `CATALOG_SUPABASE_PRODUCTS_BUCKET`、`CATALOG_SUPABASE_TEMPLATES_BUCKET` 指定，默认分别为 `product-images` 和 `catalog-assets`。该模式供旧源兼容使用，经营系统的正常配置为 `unified`。

## 生产切换和验收记录

- 切换时将两条原手册人员记录映射到用户指定的经营系统所有者账号，保留两个来源 ID。已批准的账号映射随私有快照保存。其他经营账号仍按各自授权范围使用系统。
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

迁移后的回归按本次改动核对账号、数据、存储、订单和单据选款，以及工厂和尾货 PDF。 [回归测试索引](../PROJECT_CONTEXT.md#5-回归测试索引)
