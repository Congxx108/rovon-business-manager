# 产品手册整合

工作台以手册版本 029ec55 和经营系统版本 7f9aa77 为基准。经营系统的侧栏进入 /catalog 后显示原手册侧栏和六项菜单。底部可返回经营管理或退出同一个账号。离开时沿用手册对草稿和正在处理任务的保护。

工厂品、尾货女包、分类、统计、人工排序、报价、模板和 PDF API 位于 /api/catalog。手册字体、纹理及尾货的默认模板随应用部署。外贸单据继续使用各自的模板和私有文件桶。

## 启用预览

| 环境变量 | 用途 |
| --- | --- |
| CATALOG_DATA_SOURCE | 隔离目录用 local。隔离的 Supabase 项目用 supabase。未设置时入口关闭。 |
| CATALOG_LOCAL_ROOT | local 模式的绝对路径，使用工作区外的测试目录。 |
| CATALOG_TEST_DATA | 测试导出设为 true，会在工厂 PDF 标记测试字样。 |
| CATALOG_SUPABASE_URL | 手册数据项目的地址。 |
| CATALOG_SUPABASE_SERVICE_ROLE_KEY | 仅供服务端访问手册数据。 |
| CATALOG_SUPABASE_PRODUCTS_BUCKET | 工厂和尾货商品图片所在桶，默认 product-images。 |
| CATALOG_SUPABASE_TEMPLATES_BUCKET | 尾货模板所在桶，默认 catalog-assets。 |

经营系统的 Supabase Auth 配置负责登录。预览云库中的 profiles 继续提供手册权限，以已验证的经营系统邮箱匹配唯一的有效手册账号。停用手册权限会同时拒绝手册读写。上传、保存、出册和会话恢复使用同源请求。恢复登录必须是打开工作台时的账号，已编辑的资料会留在页面中。

local 模式用于桌面开发和验证，仍使用经营系统登录。Vercel 上的预览使用单独的测试项目和员工测试账号。业务端环境变量与 CATALOG_ 变量分别配置。绝对路径、真实密钥、正式产品数据、文件备份和潜客 CSV 均在 Git 外保存。

## 数据归并和切换

supabase/catalog-source/ 保留手册原有 SQL，供试迁时核对。正式迁移需要针对经营库生成增量 SQL，并盘点 Auth 账号映射和明确的数据 API 授权。

试迁时使用同一份产品、发号台账、设置和图片清单，核对原主键、时间戳、旧号、规格后缀、出册顺序、文件校验值和引用。测试项目通过后，最终切换只冻结手册编辑、发号和导入，补齐差异后恢复写入。若新数据源已承接业务，回退前先核对新增和修改记录以及关联文件。

回归命令包含 npm run build、npm run lint、test:factory 系列、test:order-numbering 和 test:trade-documents。正式切换前还需在隔离云环境验证大图上传、全量分册与合册、员工会话、关键经营页面并发响应，以及存量文件恢复。
