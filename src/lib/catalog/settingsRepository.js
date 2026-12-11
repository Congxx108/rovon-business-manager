import {
  DEFAULT_SETTINGS,
  normalizeCatalogKey,
  normalizeSettingsForCatalog,
  readSettings as readLocalSettings,
  writeSettings as writeLocalSettings
} from "@/lib/catalog/localSettings";
import { isSupabaseMode } from "@/lib/catalog/dataSource";
import { readTable, upsertRows } from "@/lib/catalog/supabaseRest";
import { normalizeThemeKey } from "@/lib/catalog/catalogThemes";

const SETTINGS_ID = "default";
const CATALOG_SETTINGS_PREFIX = "catalog:";

export { normalizeCatalogKey };

export async function readSettings(catalogKey = "handbag") {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);
  if (!isSupabaseMode()) return readLocalSettings(normalizedCatalogKey);

  const fallbackSettings = await readDefaultSettings();
  const catalogRows = await readTable(
    "catalog_settings",
    `select=*&id=eq.${encodeURIComponent(getCatalogSettingsId(normalizedCatalogKey))}&limit=1`
  );

  if (!catalogRows.length) {
    return mergeSettings(fallbackSettings, {
      themeKey: normalizeThemeKey("", normalizedCatalogKey),
      pdfStyle: {}
    }, normalizedCatalogKey);
  }

  return mergeSettings(fallbackSettings, catalogRows[0].settings || {}, normalizedCatalogKey);
}

export async function writeSettings(settings, catalogKey = "handbag") {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);
  if (!isSupabaseMode()) return writeLocalSettings(settings, normalizedCatalogKey);

  const normalized = normalizeSettingsForCatalog(settings, normalizedCatalogKey);

  await upsertRows(
    "catalog_settings",
    [{
      id: getCatalogSettingsId(normalizedCatalogKey),
      settings: normalized,
      updated_at: new Date().toISOString()
    }],
    "id"
  );

  return normalized;
}

async function readDefaultSettings() {
  const rows = await readTable(
    "catalog_settings",
    `select=*&id=eq.${SETTINGS_ID}&limit=1`
  );

  if (!rows.length) {
    await upsertRows(
      "catalog_settings",
      [{
        id: SETTINGS_ID,
        settings: DEFAULT_SETTINGS,
        updated_at: new Date().toISOString()
      }],
      "id"
    );
    return DEFAULT_SETTINGS;
  }

  return normalizeSettingsForCatalog(rows[0].settings || {}, "handbag");
}

function getCatalogSettingsId(catalogKey) {
  return `${CATALOG_SETTINGS_PREFIX}${normalizeCatalogKey(catalogKey)}`;
}

function mergeSettings(fallbackSettings, catalogSettings, catalogKey = "handbag") {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);
  const themeKey = catalogSettings.themeKey || (
    normalizedCatalogKey === "handbag" ? fallbackSettings.themeKey : ""
  );
  const pdfStyle = normalizedCatalogKey === "handbag"
    ? {
        ...fallbackSettings.pdfStyle,
        ...(catalogSettings.pdfStyle || {})
      }
    : {
        ...(catalogSettings.pdfStyle || {})
      };

  return normalizeSettingsForCatalog({
    ...fallbackSettings,
    ...catalogSettings,
    templateImages: {
      ...fallbackSettings.templateImages,
      ...(catalogSettings.templateImages || {})
    },
    themeKey,
    pdfStyle
  }, normalizedCatalogKey);
}
