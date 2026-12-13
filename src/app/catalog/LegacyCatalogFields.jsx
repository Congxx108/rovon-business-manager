"use client";

import { useEffect, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { catalogAssetUrl } from "@/lib/catalog/catalogAssetUrl";

const pdfFontFamilies = ["Helvetica", "Helvetica-Bold", "Times-Roman", "Times-Bold", "Courier", "Courier-Bold"];
const panelClass = "rounded-2xl border border-slate-200/80 bg-white/95 shadow-sm";
const fieldControlClass = "f-control disabled:cursor-not-allowed disabled:bg-slate-100";

export function SettingsCard({ title, children, icon }) {
  return (
    <section className={`${panelClass} p-4 transition hover:shadow-md`}>
      <div className="mb-4 flex items-center gap-2">
        {icon}
        <h3 className="text-base font-semibold text-slate-950">{title}</h3>
      </div>
      {children}
    </section>
  );
}

export function CheckboxField({ label, checked, onChange }) {
  return (
    <label className="flex h-10 items-center gap-3 self-end rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 shadow-sm transition hover:border-blue-200">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
      />
      {label}
    </label>
  );
}

export function Field({ label, value, onChange, placeholder, type = "text" }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <input
        type={type}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={fieldControlClass}
      />
    </label>
  );
}

export function ColorField({ label, value, onChange }) {
  const color = value || "#000000";

  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="mt-2 grid grid-cols-[44px_minmax(0,1fr)] gap-2">
        <input
          type="color"
          value={color}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-11 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
          aria-label={label}
        />
        <input
          type="text"
          value={color}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm uppercase outline-none transition focus:border-blue-600 focus:ring-[3px] focus:ring-blue-100"
        />
      </div>
    </label>
  );
}

export function FontFamilyField({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <select
        value={value || "Helvetica"}
        onChange={(event) => onChange(event.target.value)}
        className={fieldControlClass}
      >
        {pdfFontFamilies.map((fontFamily) => (
          <option key={fontFamily} value={fontFamily}>
            {fontFamily}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FontWeightField({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <select
        value={value || 400}
        onChange={(event) => onChange(Number(event.target.value))}
        className={fieldControlClass}
      >
        <option value={400}>400</option>
        <option value={600}>600</option>
        <option value={700}>700</option>
      </select>
    </label>
  );
}

export function ProductImage({ src, alt, className, style }) {
  const [missing, setMissing] = useState(!src);

  if (missing) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-50 px-2 text-center text-xs font-medium text-slate-400`}
        style={style}
      >
        图片缺失
      </div>
    );
  }

  return (
    <img
      src={catalogAssetUrl(src)}
      alt={alt}
      className={className}
      draggable={false}
      style={style}
      onError={() => setMissing(true)}
    />
  );
}

export function TemplateSkeleton({ label }) {
  return (
    <article className="flex min-h-[360px] flex-col rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-950">{label}</h3>
      <div className="mt-3 aspect-[1/1.414] animate-pulse rounded-lg border border-slate-200 bg-slate-100" />
      <div className="mt-3 h-10 animate-pulse rounded-lg bg-slate-100" />
      <p className="mt-2 text-xs text-slate-400">正在加载模板...</p>
    </article>
  );
}

function getTemplateFileName(imagePath) {
  if (!imagePath) return "";
  try {
    const pathname = new URL(imagePath, "http://localhost").pathname;
    return decodeURIComponent(pathname.split("/").filter(Boolean).pop() || "");
  } catch {
    return String(imagePath).split("/").filter(Boolean).pop() || "";
  }
}

export function TemplateUploader({ template, imagePath, isUsingFallback = false, dataSource, version, uploading, onUpload }) {
  const isSupabaseLocalFallback = dataSource === "supabase" && String(imagePath || "").startsWith("/catalog-templates/");
  const normalizedImagePath = isSupabaseLocalFallback ? "" : String(imagePath || "").trim();
  const [missing, setMissing] = useState(!normalizedImagePath);
  const imageSrc = normalizedImagePath ? `${normalizedImagePath}?v=${version}` : "";
  const fileName = getTemplateFileName(normalizedImagePath);
  const inputId = `template-${template.key}-upload`;

  useEffect(() => {
    setMissing(!normalizedImagePath);
  }, [normalizedImagePath, version]);

  const status = uploading
    ? "上传中..."
    : !normalizedImagePath
      ? "未设置"
      : missing
        ? "缺失"
        : isUsingFallback
          ? "使用默认模板"
          : "已上传";

  return (
    <article className="flex min-h-[360px] flex-col rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:shadow-md">
      <h3 className="text-sm font-semibold text-slate-950">{template.label}</h3>
      <div className="mt-3 aspect-[1/1.414] overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
        {imageSrc && !missing ? (
          <img
            src={catalogAssetUrl(imageSrc)}
            alt={template.label}
            className="h-full w-full object-contain"
            onError={() => setMissing(true)}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs font-medium text-slate-400">
            {missing && normalizedImagePath ? "图片缺失" : "暂无模板图片"}
          </div>
        )}
      </div>
      <label className="mt-3 block" htmlFor={inputId}>
        <span className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-blue-200 hover:bg-blue-50">
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {uploading ? "上传中..." : "上传 / 替换模板"}
        </span>
        <input
          id={inputId}
          type="file"
          accept="image/jpeg,image/png"
          disabled={uploading}
          onChange={(event) => onUpload(template.key, event.target.files?.[0])}
          className="sr-only"
        />
      </label>
      <div className="mt-auto pt-2">
        <p className={`text-xs font-medium ${isUsingFallback && !missing ? "text-amber-700" : "text-slate-500"}`}>
          {status}
        </p>
        {fileName ? (
          <p className="mt-1 truncate text-xs text-slate-400" title={fileName}>
            {fileName}
          </p>
        ) : null}
      </div>
    </article>
  );
}
