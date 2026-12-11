# Real photograph sources and adaptation credits

Updated 2026-10-07. The deployed PNG swatches are decorative stock references used in the catalogue header, not ROVON product evidence. Original source-photo filenames below refer to the historical handoff archive, not files deployed in this directory. The prepared snippets use detail crops and theme-colour PDF composition; product photographs are not recoloured by this texture treatment.

## Deployed files and original-photo archive

| Deployed PNG in assets/textures | Original source filename | Adaptation |
| --- | --- | --- |
| pu-texture-swatch.png | pu-original.jpg | Synthetic PU sample 3; warm brown grain |
| coated-texture-swatch.png | pu-original.jpg | Synthetic PU process sample 2; olive-grey smooth mood, not verified coated Oxford |
| oxford-texture-swatch.png | oxford-original.jpg | Oxford weave; warm stone tint |
| nylon-texture-swatch.png | ripstop-original.jpg | Ripstop weave; slate-blue tint, fibre composition unverified |

All four prepared PNGs are 405×80 px and reused without further recolouring. The source photos were retained unchanged in ROVON_Texture_Review_Handoff.zip under texture-sources/. The current local extraction is tmp/texture-handoff/ROVON_Texture_Review_Handoff/texture-sources/ relative to the project root. This ignored temporary archive is a reproduction prerequisite, not a production deployment requirement.

Deploy the four PNGs and this credits file. The renderer deduplicates swatches per PDF and attaches this document as TEXTURE_CREDITS_AND_LICENSES.md when stock textures are used. Custom-only PDFs do not attach these stock credits. Source processing details and historical checksums remain in docs/design/textures/texture-placement.json and manifest.json; their labels and paths describe the original handoff. Current layout rules are in the [aesthetic 1.3 specification](../../docs/design/ROVON_产品手册美学设计规范.md), implementation in [PROJECT_CONTEXT](../../PROJECT_CONTEXT.md), and historical checks in [verification records](../../docs/VERIFICATION.md).

## Synthetic PU leather HC1
Photographer: Holger Casselmann.
Source: https://commons.wikimedia.org/wiki/File:Synthetic_PU_leather_HC1.jpg
Original file: https://upload.wikimedia.org/wikipedia/commons/8/81/Synthetic_PU_leather_HC1.jpg
Licence: CC BY-SA 3.0 https://creativecommons.org/licenses/by-sa/3.0/
Original handoff filename: pu-original.jpg (archive location above).
Use: sample 3 for PU grain; sample 2 for a smooth PU process-surface mood.
Changes in texture snippets: detail crop and theme-colour PDF composition. These adaptations are shared under CC BY-SA 3.0. The coated-theme sample is not verified PU-coated Oxford fabric.

## Oxford cloth
Photographer: Chris Hoare.
Source: https://commons.wikimedia.org/wiki/File:Oxford_cloth.jpg
Original file: https://upload.wikimedia.org/wikipedia/commons/1/1c/Oxford_cloth.jpg
Licence: CC BY 2.0 https://creativecommons.org/licenses/by/2.0/
Original handoff filename: oxford-original.jpg (archive location above).
Changes in texture snippet: detail crop and theme-colour PDF composition. Adaptation shared under CC BY 2.0. This photograph is not a statement of ROVON fabric composition or specification.

## RipStop
Photographer: Flyout.
Source: https://commons.wikimedia.org/wiki/File:RipStop.jpg
Original file: https://upload.wikimedia.org/wikipedia/commons/d/d5/RipStop.jpg
Selected licence: CC BY-SA 3.0 https://creativecommons.org/licenses/by-sa/3.0/
Original handoff filename: ripstop-original.jpg (archive location above).
Changes in texture snippet: detail crop and theme-colour PDF composition. Adaptation shared under CC BY-SA 3.0. The source identifies ripstop textile but does not verify the fibre composition. Used as a decorative texture mood for the Nylon theme only.

Keep author, source, licence and changes information with reusable texture adaptations. The source photographers do not endorse ROVON. Product photography, catalogue text and the rest of the layout remain separate from these texture adaptation licences.
