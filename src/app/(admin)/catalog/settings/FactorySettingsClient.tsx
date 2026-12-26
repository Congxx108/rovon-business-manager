"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { factoryImageSrc as imageSrc } from "@/lib/catalog/catalogAssetUrl";
import { normalizeAppearance } from "@/lib/catalog/factoryAppearance";
import {
  defaultFactoryFilters,
  factoryFiltersForCategory,
  MAX_FACTORY_COLORS,
} from "@/lib/catalog/factoryCatalog";
import { DEFAULT_CURRENCY_SELECTION } from "@/lib/catalog/factoryCurrencies";
import { MAX_INLINE_TEMPLATE_BYTES, validateFactoryTemplateImage } from "@/lib/catalog/factoryTemplateImage";
import { taxonomyOf } from "@/lib/catalog/factoryTaxonomy";
import { normalizeWhatsAppChannels } from "@/lib/catalog/whatsappChannels";
import AppearanceEditor from "../AppearanceEditor";
import FactoryCurrenciesEditor, { CurrencyPlanSummary } from "../FactoryCurrencies";
import { WhatsAppChannelsEditor } from "../WhatsAppChannelsEditor";
import {
  catalogApi,
  downloadPdfFile,
  jsonBody,
  streamFactoryPdfs,
  uploadCompressedFactoryImage,
  useBeforeUnloadGuard,
  useCatalogUser,
} from "../catalog-client-helpers";
import { useCatalogData } from "../CatalogDataProvider";

const labelOf = (list: Array<{ key: string; zh: string }>, key: string) =>
  list.find((x) => x.key === key)?.zh || key;

function Field({
  label,
  value,
  onChange,
  type = "text",
  maxLength,
}: {
  label: string;
  value: any;
  onChange: (v: string) => void;
  type?: string;
  maxLength?: number;
}) {
  return (
    <label className="f-field">
      {label}
      <input
        type={type}
        value={value ?? ""}
        step={type === "number" ? "0.01" : undefined}
        min={type === "number" ? "0" : undefined}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function FactorySettingsClient({
  initialFonts,
}: {
  initialFonts: any[];
}) {
  const {
    userId,
    directTemplateUpload,
    rawSettings: initialRawSettings,
    taxonomy: initialTaxonomy,
    setRawSettings,
  } = useCatalogData();
  useCatalogUser(userId);
  const initialSettings = useMemo(
    () => (initialRawSettings && initialTaxonomy ? normalizeAppearance({ ...initialRawSettings, registry: initialTaxonomy.registry }) : null),
    [initialRawSettings, initialTaxonomy],
  );
  const initialCategories = initialTaxonomy?.registry?.categories || [];
  const defaultCategoryKey = initialCategories.some((c: any) => c.key === "travel")
    ? "travel"
    : initialCategories[0]?.key || "travel";

  const [settings, setSettings] = useState<any>(initialSettings);
  const [savedSettings, setSavedSettings] = useState<string>(() => (initialSettings ? JSON.stringify(initialSettings) : ""));
  const [settingsConflict, setSettingsConflict] = useState(false);
  const [templateCategory, setTemplateCategory] = useState<string>(defaultCategoryKey);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<any[] | null>(null);
  const previewRef = useRef<string[] | null>(null);

  const settingsDirty = Boolean(settings) && JSON.stringify(settings) !== savedSettings;
  useBeforeUnloadGuard(settingsDirty || busy);

  useEffect(() => {
    return () => {
      for (const url of previewRef.current || []) URL.revokeObjectURL(url);
    };
  }, []);

  const registry = useMemo(() => taxonomyOf(settings), [settings]);
  const savedWhatsAppCodes = useMemo(() => {
    try {
      return new Set(normalizeWhatsAppChannels(savedSettings ? JSON.parse(savedSettings) : settings || {}).map((c: any) => c.code));
    } catch {
      return new Set();
    }
  }, [savedSettings, settings]);

  function clearPdf() {
    for (const url of previewRef.current || []) URL.revokeObjectURL(url);
    previewRef.current = null;
    setPreview(null);
  }

  function setSetting(key: string, value: unknown) {
    clearPdf();
    setNotice("");
    setSettings((s: any) => ({ ...s, [key]: value }));
  }

  async function saveSettings() {
    setBusy(true);
    setError("");
    try {
      const s = await catalogApi("/api/catalog/factory/settings", jsonBody("PUT", settings));
      setSettings(s);
      setRawSettings(s);
      setSavedSettings(JSON.stringify(s));
      setSettingsConflict(false);
      clearPdf();
      setNotice("外观、汇率与联系方式设置已保存，画册、单据参考价与 PDF 将同步使用新配置。");
      return s;
    } catch (e: any) {
      if (e?.status === 409) {
        setSettingsConflict(true);
        window.scrollTo({ top: 0 });
      }
      setError(e instanceof Error ? e.message : "保存失败");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function reloadSettings() {
    if (settingsDirty && !window.confirm("当前未保存的品牌设置修改会被放弃，确认载入最新设置？")) return;
    setBusy(true);
    try {
      const s = await catalogApi("/api/catalog/factory/settings");
      setSettings(s);
      setRawSettings(s);
      setSavedSettings(JSON.stringify(s));
      setSettingsConflict(false);
      setError("");
      clearPdf();
      setNotice("已载入最新设置，请重新修改需要调整的内容。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "载入失败");
    } finally {
      setBusy(false);
    }
  }

  async function uploadTemplate(file: File | undefined, slot: string) {
    if (!file) return;
    if (settingsDirty) {
      setError("请先保存或放弃品牌设置修改，再上传模板。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const endpoint = "/api/catalog/factory/images";
      const template = { slot, category: templateCategory, updatedAt: settings?.updatedAt };
      validateFactoryTemplateImage(file);
      let data: any;
      if (directTemplateUpload && file.size > MAX_INLINE_TEMPLATE_BYTES) {
        const { uploadId, url } = await catalogApi(
          endpoint,
          jsonBody("POST", { action: "prepare-template", ...template, size: file.size, type: file.type }),
        );
        const uploaded = await window.fetch(url, {
          method: "PUT",
          body: file,
          credentials: "omit",
          redirect: "error",
          headers: { "Content-Type": file.type, "x-upsert": "false" },
        });
        if (!uploaded.ok) throw new Error("模板上传到存储失败，请重试。");
        data = await catalogApi(endpoint, jsonBody("POST", { action: "save-template", ...template, uploadId }));
      } else {
        const form = new FormData();
        form.append("image", file);
        form.append("slot", slot);
        form.append("category", templateCategory);
        form.append("updatedAt", JSON.stringify(settings.updatedAt));
        data = await catalogApi(endpoint, { method: "POST", body: form });
      }
      setSettings(data);
      setRawSettings(data);
      setSavedSettings(JSON.stringify(data));
      clearPdf();
      setNotice("品类模板已保存；导出完整适配图片，不裁切。");
    } catch (e: any) {
      if (e?.status === 409) {
        setSettingsConflict(true);
        window.scrollTo({ top: 0 });
      }
      setError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
    }
  }

  async function resetTemplate(slot: string) {
    if (settingsDirty) {
      setError("请先保存或放弃品牌设置修改，再清除模板。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const s = await catalogApi(
        "/api/catalog/factory/images",
        jsonBody("DELETE", { category: templateCategory, slot, updatedAt: settings.updatedAt }),
      );
      setSettings(s);
      setRawSettings(s);
      setSavedSettings(JSON.stringify(s));
      clearPdf();
      setNotice("已清除关联；对应整页将为空白，原图片仍保留。");
    } catch (e: any) {
      if (e?.status === 409) {
        setSettingsConflict(true);
        window.scrollTo({ top: 0 });
      }
      setError(e instanceof Error ? e.message : "清除失败");
    } finally {
      setBusy(false);
    }
  }

  async function uploadShowroomPhoto(slot: string, file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const { url } = await uploadCompressedFactoryImage(file);
      setSetting("showroomPhotos", { ...settings.showroomPhotos, [slot]: url });
      setNotice("照片已上传，保存设置后会显示在客户画册。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveAndPreview(category: string) {
    const saved = settingsDirty ? await saveSettings() : settings;
    if (!saved) return;
    setBusy(true);
    setError("");
    try {
      const fixedFilters = factoryFiltersForCategory(defaultFactoryFilters(saved), category, saved);
      // prepareFactoryExport validates the latest snapshot on the server.
      const files = await streamFactoryPdfs({
        body: {
          source: "filters",
          filters: fixedFilters,
          allowOmissions: true,
          exportMode: "separate",
          currencies: DEFAULT_CURRENCY_SELECTION,
        },
        catalogLabel: (key) => (key === "combined" ? "多品类合并手册" : labelOf(registry.categories, key)),
        source: "filters",
        onProgress: setProgress,
      });
      clearPdf();
      previewRef.current = files.map((f) => f.url);
      setPreview(files);
      setNotice(`已生成 ${files.length} 份外观预览 PDF。`);
    } catch (e) {
      clearPdf();
      setError(e instanceof Error ? e.message : "预览生成失败");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  if (!settings) {
    return (
      <div className="factory-app">
        <p role="alert" className="f-alert">
          暂时无法加载品牌与模板设置，请刷新重试。
        </p>
      </div>
    );
  }

  return (
    <div className="factory-app">
      {error && (
        <div role="alert" className="f-alert">
          {error}
          <button aria-label="关闭错误" onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="f-notice">
          {notice}
        </div>
      )}
      {busy && (
        <div role="status" className="f-progress">
          <Loader2 size={16} className="animate-spin" />
          {progress || "正在保存／处理图片…"}
        </div>
      )}

      <div className="f-settings-page">
        {settingsConflict && (
          <div className="f-panel f-settings-conflict" role="alert">
            <p>其他窗口已修改设置。本页修改仍保留，继续保存不会覆盖新版本。</p>
            <button className="f-button" disabled={busy} onClick={reloadSettings}>
              载入最新设置
            </button>
          </div>
        )}
        <div className="f-title">
          <div>
            <p>BRAND & TEMPLATES</p>
            <h1>品牌与模板设置</h1>
            <span>外观、字体字号、全局报价汇率、多业务 WhatsApp 与各品类整页模板。</span>
          </div>
        </div>
        <fieldset disabled={busy} className="f-settings-body">
          <FactoryCurrenciesEditor
            currencies={settings.currencies}
            busy={busy}
            onChange={(v: any) => setSetting("currencies", v)}
            onNotice={setNotice}
            onError={setError}
          />
          <div className="f-panel f-section">
            <h2>报价与联系方式</h2>
            <div className="f-grid f-contact-grid">
              <Field label="统一 MOQ（pcs，未确定可留空）" type="number" value={settings.moq} onChange={(v) => setSetting("moq", v)} />
              <Field label="邮箱" value={settings.email} onChange={(v) => setSetting("email", v)} />
            </div>
            <p className="f-help">产品报价不含运费。PDF 手册里的 WhatsApp 自动采用下方「默认主号」。</p>
            <WhatsAppChannelsEditor
              channels={settings.whatsappChannels || []}
              savedCodes={savedWhatsAppCodes}
              busy={busy}
              onChange={(nextChannels: any[]) => {
                const def =
                  nextChannels.find((c) => c.isDefault && c.number?.trim()) ||
                  nextChannels.find((c) => c.number?.trim());
                setSettings((s: any) => ({ ...s, whatsappChannels: nextChannels, whatsapp: def?.number?.trim() || "" }));
              }}
            />
          </div>
          <div className="f-panel f-section">
            <h2>客户画册 · 工厂与 Cason</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {[
                ["owner", "Cason 头像"],
                ["factory", "工厂现场照"],
              ].map(([slot, title]) => {
                const photo = settings.showroomPhotos?.[slot];
                return (
                  <div key={slot} className="rounded-xl border border-slate-200 p-3">
                    {photo && <img src={imageSrc(photo)} alt={title} className="mb-2 h-20 rounded-lg object-cover" />}
                    <label className="f-field">
                      <span>{title}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = "";
                          void uploadShowroomPhoto(slot, file);
                        }}
                      />
                    </label>
                    {photo && (
                      <button
                        type="button"
                        className="f-button mt-2"
                        onClick={() => setSetting("showroomPhotos", { ...settings.showroomPhotos, [slot]: "" })}
                      >
                        移除照片
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="f-help">保存后显示在客户画册。头像适合用正方形实拍照，工厂现场照适合用横图。</p>
          </div>
          <details className="f-panel f-section">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">
              PDF 印刷外观、字体字号与各品类整页模板（低频设置，点击展开）
            </summary>
            <div className="mt-4">
              <AppearanceEditor
                settings={settings}
                onChange={setSetting}
                busy={busy}
                dirty={settingsDirty}
                fontStatus={initialFonts}
                templateCategory={templateCategory}
                onTemplateCategory={(v: string) => {
                  setTemplateCategory(v);
                  clearPdf();
                }}
                upload={uploadTemplate}
                clearTemplate={resetTemplate}
                onPreview={saveAndPreview}
              />
            </div>
          </details>
          <div className="f-panel f-section">
            <h2>颜色库</h2>
            <p className="f-help">稳定 key 用于产品关联；可修改中英文与代表色。产品已经使用的颜色不能移除。</p>
            <div className="f-color-library">
              {settings.colors.map((c: any, i: number) => (
                <div key={c.key}>
                  <span className="f-dot" style={{ background: c.hex }} />
                  <code>{c.key}</code>
                  <input
                    aria-label={`中文颜色 ${c.key}`}
                    value={c.zh}
                    onChange={(e) =>
                      setSetting(
                        "colors",
                        settings.colors.map((x: any, j: number) => (j === i ? { ...x, zh: e.target.value } : x)),
                      )
                    }
                  />
                  <input
                    aria-label={`英文颜色 ${c.key}`}
                    value={c.en}
                    maxLength={16}
                    onChange={(e) =>
                      setSetting(
                        "colors",
                        settings.colors.map((x: any, j: number) => (j === i ? { ...x, en: e.target.value } : x)),
                      )
                    }
                  />
                  <input
                    aria-label={`代表色 ${c.key}`}
                    type="color"
                    value={c.hex}
                    onChange={(e) =>
                      setSetting(
                        "colors",
                        settings.colors.map((x: any, j: number) => (j === i ? { ...x, hex: e.target.value } : x)),
                      )
                    }
                  />
                </div>
              ))}
            </div>
            <button
              className="f-button"
              disabled={busy || settings.colors.length >= MAX_FACTORY_COLORS}
              onClick={() =>
                setSetting("colors", [
                  ...settings.colors,
                  { key: `color_${Date.now()}`, zh: "新颜色", en: "New Color", hex: "#777777" },
                ])
              }
            >
              <Plus size={15} />
              新增颜色词条
            </button>
          </div>
        </fieldset>
        {preview && (
          <div className="f-pdf-files">
            {preview.map((pdf) => (
              <div className="f-panel f-preview" key={pdf.category}>
                <div className="f-actions">
                  <a href={pdf.url} target="_blank" rel="noreferrer">
                    {labelOf(registry.categories, pdf.category)} · {pdf.fileName}
                  </a>
                  <button className="f-button" onClick={() => downloadPdfFile(pdf)}>
                    下载此品类
                  </button>
                </div>
                {pdf.currencyPlan && <CurrencyPlanSummary plan={pdf.currencyPlan} />}
                <iframe title={`外观预览 · ${labelOf(registry.categories, pdf.category)}`} src={pdf.url} />
              </div>
            ))}
          </div>
        )}
        <button className="f-button primary f-settings-save" onClick={saveSettings} disabled={busy}>
          保存设置{settingsDirty ? "（未保存）" : ""}
        </button>
      </div>
    </div>
  );
}
