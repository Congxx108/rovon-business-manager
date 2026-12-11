# 工厂 PDF 字体资源

更新：2026-12-11。工厂英文正文使用以下七个静态 TTF。字体映射由 `src/lib/catalog/factoryAppearance.js` 定义，嵌入由 `src/lib/catalog/factoryFonts.js` 完成。新材质默认使用 Lato 400 标题和 Lato 700 货号，可选择既有字体组合。 [产品手册美学规范](https://github.com/Congxx108/rovon-catalog-manager/blob/main/docs/design/ROVON_%E4%BA%A7%E5%93%81%E6%89%8B%E5%86%8C%E7%BE%8E%E5%AD%A6%E8%AE%BE%E8%AE%A1%E8%A7%84%E8%8C%83.md)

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

资源由应用从 `assets/fonts` 读取。经营系统的 `next.config.ts` 为 `/api/catalog/factory/pdf` 和 `/api/catalog/factory/fonts` 显式追踪字体和授权文件。导出使用这些随应用部署的字体，文件缺失或损坏时会提示并停止。

历史交接包的 `docs/design/manifest.json` 记录源字体及其 SHA-256，可用 `fonts/` 条目核对本目录。PDF 验收分别检查嵌入流与源字体权重；有效字体子集可能省略 OS/2。
