# ROVON 经营管理系统 — 功能演进与落地状态

> 更新日期 2026-12-25
> 结合开源项目 [huangguojia/GoodJob](https://github.com/huangguojia/GoodJob) 审查与白沟箱包工厂业务场景（老板 + 助理协作）制定，第 1–4 批基础建设与客户管理 CRM 升级（第一至三步）均已全部落地。

## 一、已完成落地清单（第 1–4 批）

| 批次 | 落地模块 | 对应实现 |
| --- | --- | --- |
| **第 1 批** | 产品手册预设组合 + 客户防扩散在线画册 (`/c/[token]`) + 可选水印 PDF | `catalog_presets`、`catalog_share_links`、`catalog_share_views`；默认 USD+CNY 双币种、防扩散水印、密码/有效期/作废、WhatsApp 选品回流 |
| **第 2 批** | 待收尾款追踪（跨币种分笔台账 + 已发未清红警）+ 看图选款与 PI/CI 自动带图带价 | `order_payments`、`RecordPaymentForm`、Dashboard 尾款风险卡；`CatalogPicker` 48×48 缩略图与自动导入主图/折算参考单价 |
| **第 3 批** | 意向客户建档 + 追加式跟进时间线 + 到期提醒 + 客户全景档案 + PI 定制/打样与一键转订单 | `customer_followups`、意向客户原地转正、`/customers/[id]` 聚合历史报价/单据/分享/已购款号与 WhatsApp 直达、PI 折叠排单区与 `/orders/new?fromDoc=` |
| **第 4 批** | 常用箱规模板 + 售前装柜/拼箱 CBM 估算 + 订单附件 + 轻量 AI（文本拆分/底单 OCR）+ 款号动销复盘 + 疑似重复客户排查 + 市场参考汇率 | `/trade-documents/calculator`、`order_attachments`、`/api/ai/{parse-text,ocr-waybill}`、`/api/catalog/factory/sales-insights`、`/data-check` 重复客户排查、`/api/exchange-rates` |
| **CRM 升级（一/二/三步 + 全链路收口）** | 动态跟进老化 + 「不再跟进」与商机阶段双向联动 + 安全改号/多联系人/货代仓（录单自动提示带入） + `#INQ` 双向打通 + 近 72h 买家意图雷达 + 自动推进商机漏斗看板 + 标签/来源/WA 主号筛选（画册分享自动匹配主号） + 客户级尾款风控 + 统一全景活动时间轴 + 轻量样品/OEM打样追踪（寄出自动 7–10 天回访） + WhatsApp 聊天粘贴一键建档/记跟进 + EN/FR/ES/AR 多语种话术模板 + 订单/单据全字段搜客与主/副号判重 | `customers_live`、`customer_samples`、`save_customer_sample()`、`get_buyer_intent_radar()`、`customer_list_page()`、`update_customer_profile()`、`update_customer_crm_fields()`、`buildCustomerActivityTimeline()`、`wa-templates.ts`、`parse-text-client.ts`、`/api/customers/[id]/{crm,samples}` 与 `test:crm-step1/2/3` |

产品手册已补充预设长期发布、品牌子域、Cason 工厂展厅、商品卡滑图及 WhatsApp 询价回退。可按常用预设反复发客，同时保留专属报价流程。[产品手册操作说明](PRODUCT_CATALOG.md)

## 二、明确不引入的重型模块

- **自建 WhatsApp 协议插件（Baileys）**：已有 SaleSmartly 统一管理 WA1–WA4 与社媒；逆向协议需独立长连接进程，存在封号、GPL 依赖与破坏无服务器轻架构的风险。
- **主动搜客 / 海关数据 / 邮件营销序列**：与社媒广告 + 即时聊天询盘客源模式不符，运维复杂度过高。
- **客户公海池 / 多级 RBAC 审批流 / 在线考试 / 提成对账**：面向大型销售团队，会拖慢老板与助理的日常录单效率。
- **重型多工具自主 AI Agent**：坚持确定性业务主流程 + 可选单点辅助工具。

## 三、后续可选演进方向（按业务需要再启动）

1. **对客展厅迭代**：根据真实买家的移动端看款、选品和询价反馈持续打磨版式与体验。
2. **外贸单据按需导出 XLSX**：在保留不可变 PDF 版本的前提下，为有清关/货代编辑需求的客户增加 Excel 导出。
3. **极简协作待办**：记录跨订单/客户的零散事项（如货代询价、打样催办），关联具体客户或订单。
