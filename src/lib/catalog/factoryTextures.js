import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { readCustomTexture } from '@/lib/catalog/factoryTextureRepository';

// Decorative stock references only. Never infer a product's material from them.
export const TEXTURE_STRIP = Object.freeze({ width: 128, height: 25, top: 14 });
export const TEXTURE_FILES = Object.freeze({pu:'pu',coated_oxford:'coated',oxford:'oxford',nylon:'nylon'});
const textureAssetCache = new Map();
function readCachedTextureAsset(fileName) {
  const fullPath = path.join(process.cwd(), 'assets/textures', fileName);
  let pending = textureAssetCache.get(fullPath);
  if (!pending) {
    pending = readFile(fullPath).catch(err => {
      textureAssetCache.delete(fullPath);
      throw err;
    });
    textureAssetCache.set(fullPath, pending);
  }
  return pending;
}
export async function readBuiltinTexture(key) {
  if (!Object.hasOwn(TEXTURE_FILES, key)) throw new Error('Unknown texture theme');
  const file = TEXTURE_FILES[key];
  return readCachedTextureAsset(`${file}-texture-swatch.png`);
}
export async function attachTextureCredits(doc) {
  await doc.attach(await readCachedTextureAsset('CREDITS_AND_LICENSES.md'),'TEXTURE_CREDITS_AND_LICENSES.md',{
    mimeType:'text/markdown',description:'Decorative stock texture authors, sources, adaptation licences and material caveats. Not ROVON material samples.'
  });
  doc.setSubject([doc.getSubject(),'Decorative stock textures are mood references only, not actual ROVON material samples. Authors, source links and licences: attached TEXTURE_CREDITS_AND_LICENSES.md.'].filter(Boolean).join(' '));
}
export async function embedFactoryTextures(doc, materialKeys, source) {
  const textures=new Map(),embedded=new Map(); let usesStock = false, usesCustom = false;
  try {
    // One image object per material per document, shared by all chapter pages.
    for(const key of new Set(materialKeys)){
      const choice = taxonomyOf(source).materials.find(m => m.key === key)?.texture;
      if (!choice) continue;
      const custom = choice?.type === 'custom', identity = custom ? choice.id : choice;
      if (!embedded.has(identity)) embedded.set(identity, await doc.embedPng(custom ? await readCustomTexture(choice) : await readBuiltinTexture(choice)));
      textures.set(key, embedded.get(identity));
      if (custom) usesCustom = true; else usesStock = true;
    }
    if(usesStock){
      await attachTextureCredits(doc);
    }
    if (usesCustom) doc.setSubject([doc.getSubject(), 'Includes user-uploaded decorative material textures; no material composition is inferred.'].filter(Boolean).join(' '));
    return textures;
  } catch(e) { throw new Error(`材质纹理资源缺失或损坏，请重新上传对应纹理，或选择无纹理后保存。 ${e.message}`); }
}
