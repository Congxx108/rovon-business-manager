# 产品手册整合

工作台以手册版本 029ec55 和经营系统版本 7f9aa77 为基准。工厂产品库、工厂产品结构统计、品类与材质管理、尾货女包、产品手册、品牌与模板设置依原顺序常显于经营管理的同一侧栏，位于数据检查下方。手机端通过同一页头的手册菜单切换。各入口可直接打开，登录后可回到相应模块，切换和退出时继续保护草稿及正在进行的任务。

工厂品、尾货女包、分类、统计、人工排序、报价、模板和 PDF API 位于 /api/catalog。手册字体、纹理及尾货的默认模板随应用部署。外贸单据继续使用各自的模板和私有文件桶。

## 启用预览

| 环境变量 | 用途 |
| --- | --- |
| CATALOG_DATA_SOURCE | 本地测试目录用 local。过渡期连接独立手册库用 supabase。数据库归并验收后，共用经营系统 Supabase 时用 unified。未设置时入口关闭。 |
| CATALOG_LOCAL_ROOT | local 模式的绝对路径，使用工作区外的测试目录。 |
| CATALOG_TEST_DATA | 测试导出设为 true，会在工厂 PDF 标记测试字样。 |
| CATALOG_SUPABASE_URL | 手册数据项目的地址。 |
| CATALOG_SUPABASE_SERVICE_ROLE_KEY | 仅供服务端访问手册数据。 |
| CATALOG_SUPABASE_PRODUCTS_BUCKET | 工厂和尾货商品图片所在桶，默认 product-images。 |
| CATALOG_SUPABASE_TEMPLATES_BUCKET | 尾货模板所在桶，默认 catalog-assets。 |

经营系统的 Supabase Auth 配置负责登录。过渡期以已验证的经营系统邮箱匹配手册库的有效账号。归并后只用经营系统的用户 ID 查询 catalog_staff，保留原手册账号的来源 ID 和授权状态。停用手册权限会同时拒绝手册读写。上传、保存、出册和会话恢复使用同源请求。恢复登录必须是打开工作台时的账号，已编辑的资料会留在页面中。

local 模式用于桌面开发和验证，仍使用经营系统登录。Vercel 上的预览使用单独的测试项目和员工测试账号。过渡期分别设置业务端和 CATALOG_ 连接变量。unified 模式共用经营系统连接，并使用 catalog-product-images 和 catalog-template-assets 两个手册文件桶。绝对路径、真实密钥、正式产品数据、文件备份和潜客 CSV 均在 Git 外保存。

## 数据归并和切换

supabase/catalog-source/ 保留原手册 SQL。20261211082902_integrate_catalog_data.sql 新增经营库中的手册表、发号规则和两个手册文件桶。账号、表数据和文件从核对过的快照加载。业务端既有的 trade-document-files 桶继续提供私有单据。工厂的大尺寸整页模板先通过限时地址上传到私有暂存桶，由服务端按原规则生成版面图片并在处理后清除暂存文件。

在工作区外的私有目录运行 scripts/catalog/capture-snapshot.mjs。用 --catalog-env、--business-env 指定两套现有配置文件，用 --expect-catalog、--expect-business 核对项目 ID，用 --output-parent 指定输出目录。脚本只读源表、已验证的经营账号及手册文件，下载全量文件并记录 SHA-256，结束前复读数据和对象清单检查漂移。

原手册所有者的邮箱与经营系统登录不同。按已确认的账号映射，新库将两条原手册权限归到同一个经营身份，保留两个来源 ID。批准映射单独保存在私有快照目录，格式为包含 ownerSourceId 和 ownerBusinessUserId 的 JSON。迁移脚本拒绝未处理的有效账号和重复授权。经营系统的其他账号仍由经营系统管理。

运行 node scripts/catalog/rehearse-consolidation.mjs，顺序传入 snapshot.json 和 approved-owner-map.json 的私有路径。演练在 PGlite 执行真实经营迁移和合并迁移，复制并检查所有文件，然后生成两类 PDF 逐页比较。数据库导入脚本只向空手册表写入，已完整装载同一快照时可重复执行，目标出现差异时会回滚。局部停用发号触发器仅用于事务内写入已发号的历史，并在提交前恢复。演练不会上传数据库数据或文件到云端。

正式切换前，应用增量迁移，再执行 scripts/catalog/transfer-cloud-objects.mjs。指定 --snapshot、--approval、--business-env 和 --expect-business 四个参数。带 --upload 时只补传缺失的云端对象，不带时只验收。脚本对比云端公开地址的字节、SHA-256 和 MIME，遇到同名内容不同会停止。全部通过后，由受管 SQL 连接执行 catalogImportSql 生成的快照事务。切换期间只冻结手册编辑、发号、导入和文件写入。重新抓取最终快照，对照对象、产品 ID、台账、报价、规格、设置和授权，再使用 unified 模式启用入口。旧手册保留用于回退，新库一旦发生业务写入，先核对新增和修改记录以及关联文件再回切。

回归范围包括 npm run build、npm run lint、test:factory 系列、test:order-numbering 和 test:trade-documents。云端验收需检查真实 Auth 会话、上传限制、全量 PDF 与经营页面并发响应和文件恢复。

## 订单和单据选款

从工厂手册的候选报价清单可直接用具体规格新增订单或 PI。订单、PI、CI、装箱单也可逐行打开同一个选款窗口。四位正式货号和带后缀的下单号都能查找。经营统计类目、订单总额、单据成交币种与单价继续分别填写。

订单明细和单据保存选款时的货号、规格、品名及人民币参考价。产品变动后，已保存的明细与单据复制沿用自己的资料。从订单制作单据也沿用该订单的快照。已关联货号的订单通过编辑页维护，旧汇总 CSV 遇到这类订单会在写入前提示。生产启用 unified 前需应用订单货号迁移和此前的手册数据迁移，并验收真实员工账号和出册环境。
