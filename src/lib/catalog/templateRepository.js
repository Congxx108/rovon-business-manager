import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { catalogLocalRoot, isSupabaseMode } from "@/lib/catalog/dataSource";
import { normalizeCatalogKey, readSettings, writeSettings } from "@/lib/catalog/settingsRepository";
import { getSupabaseConfig, uploadStorageObject } from "@/lib/catalog/supabaseRest";

const templateDir = () => path.join(catalogLocalRoot(), "public", "catalog-templates");
const TEMPLATE_FILES = {
  cover: "cover",
  about: "about",
  backCover: "back-cover"
};

export async function readTemplateImages(catalogKey = "handbag") {
  const settings = await readSettings(catalogKey);
  return settings.templateImages;
}

export async function uploadTemplateImage(slot, image, catalogKey = "handbag") {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);

  if (!TEMPLATE_FILES[slot]) {
    throw new Error("模板页类型无效。");
  }

  if (!image || image.size === 0) {
    throw new Error("请先选择模板图片。");
  }

  if (!["image/jpeg", "image/png"].includes(image.type)) {
    throw new Error("模板图片仅支持 JPG 或 PNG。");
  }

  const extension = image.type === "image/png" ? "png" : "jpg";
  const fileName = `${TEMPLATE_FILES[slot]}.${extension}`;
  const imagePath = isSupabaseMode()
    ? await uploadSupabaseTemplate(normalizedCatalogKey, fileName, image)
    : await uploadLocalTemplate(normalizedCatalogKey, fileName, image);

  const currentSettings = await readSettings(normalizedCatalogKey);
  const nextSettings = await writeSettings({
    ...currentSettings,
    templateImages: {
      ...currentSettings.templateImages,
      [slot]: imagePath
    }
  }, normalizedCatalogKey);

  return {
    catalogKey: normalizedCatalogKey,
    templateImages: nextSettings.templateImages,
    settings: nextSettings
  };
}

async function uploadLocalTemplate(catalogKey, fileName, image) {
  const catalogTemplateDir = path.join(templateDir(), catalogKey);
  await mkdir(catalogTemplateDir, { recursive: true });

  const filePath = path.join(catalogTemplateDir, fileName);
  const bytes = Buffer.from(await image.arrayBuffer());
  await writeFile(filePath, bytes);

  return `/catalog-templates/${catalogKey}/${fileName}`;
}

async function uploadSupabaseTemplate(catalogKey, fileName, image) {
  const config = getSupabaseConfig();
  return uploadStorageObject(config.templatesBucket, `templates/${catalogKey}/${fileName}`, image);
}
