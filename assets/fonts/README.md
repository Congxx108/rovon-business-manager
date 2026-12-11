# 工厂 PDF 字体资源

更新：2026-10-07。工厂英文正文使用以下七个静态TTF；映射由lib/factoryAppearance.js定义，嵌入由lib/factoryFonts.js完成。默认字号与可编辑范围见 [美学1.3规范](../../docs/design/ROVON_产品手册美学设计规范.md)。新材质默认Lato400标题/Lato700货号，可选择既有字体组合。

| 文件 | 实际字重 | 用途 | PDF嵌入 |
| --- | --- | --- | --- |
| Lato-Regular.ttf | 400 | 默认品牌、章节、规格、颜色、卖点、副价格和页脚 | 子集 |
| Lato-Bold.ttf | 700 | 默认主价格、PU/新材质货号及可调加粗角色 | 子集 |
| cormorantgaramond-600.ttf | 600 | PU品类标题 | 完整字体 |
| bodonimoda-500.ttf | 500 | 皮膜品类标题，opsz=48静态实例 | 子集 |
| fraunces-500.ttf | 500 | 牛津布品类标题，opsz=48/SOFT=0/WONK=0静态实例 | 子集 |
| manrope-500.ttf | 500 | 尼龙品类标题 | 子集 |
| manrope-600.ttf | 600 | 皮膜、牛津布、尼龙货号 | 子集 |

Cormorant完整嵌入是必要例外：fontkit对子集复合轮廓的处理曾造成实渲缺字，不能统一改成subset。测量和绘制使用同一实际字体，关闭kern/liga/clig以匹配确认稿；品牌逐字添加间距，不污染其他角色。

这些文件直接复用交接包静态资源；Bodoni/Fraunces等轴已固化，不在运行时加载变量轴。部分内部名称仍含Light/ExtraLight/9ptBlack等原名称，判断字重须看真实源文件OS/2及映射，不能据内部名替换文件。原参考PDF部分货号实际为Manrope500，而当前规范与代码使用600，差异已记录。

## 来源与许可证

七个文件分别对应五份SIL Open Font License 1.1，必须随资源部署：

| 家族 | 官方来源 | 本目录许可证 |
| --- | --- | --- |
| Lato | https://github.com/google/fonts/tree/main/ofl/lato | Lato-OFL.txt |
| Cormorant Garamond | https://github.com/google/fonts/tree/main/ofl/cormorantgaramond | cormorantgaramond-OFL.txt |
| Bodoni Moda | https://github.com/google/fonts/tree/main/ofl/bodonimoda | bodonimoda-OFL.txt |
| Fraunces | https://github.com/google/fonts/tree/main/ofl/fraunces | fraunces-OFL.txt |
| Manrope | https://github.com/google/fonts/tree/main/ofl/manrope | manrope-OFL.txt |

原NotoSans-Regular.ttf、NotoSans-Bold.ttf及NotoSans-LICENSE.txt保留兼容历史资源，不用于当前工厂正文映射，也不能视为已经配齐中文字体。原来源：https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSans。

## 部署和校验

资源从项目assets/fonts读取，与CATALOG_LOCAL_ROOT无关，不依赖Windows系统字体或在线下载。next.config.mjs显式追踪工厂路由的TTF及OFL；缺所需字体或文件损坏时导出明确停止，不静默回退。

docs/design/manifest.json保留原交接包的文件清单，fonts/条目映射到本目录可核对SHA256；它不是当前整个项目的清单。部分有效PDF字体子集可能不含OS/2，PDF核验需检查嵌入流，源文件另核对权重，不以子集缺OS/2认定字重错误。
