'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Check, Copy, ExternalLink, Link2, Lock, Plus, RefreshCw, ShieldOff, Trash2, X } from 'lucide-react';
import { catalogFetch as fetch } from '@/lib/catalog/catalogSession';
import { appendWhatsAppParam } from '@/lib/catalog/whatsappChannels';

async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || '操作失败，请重试。'), { status: response.status });
  }
  return data;
}

const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '-';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function buildShareUrl(token, publicOrigin, waCode = '') {
  const base = publicOrigin
    ? `${publicOrigin}/c/${encodeURIComponent(token)}`
    : typeof window === 'undefined'
      ? `/c/${token}`
      : `${window.location.origin}/c/${token}`;
  return appendWhatsAppParam(base, waCode);
}

function buildCustomerMessage(share, plainPassword = '', publicOrigin, waCode = '') {
  const url = buildShareUrl(share.token, publicOrigin, waCode);
  const lines = [
    `Hi ${share.customerLabel},`,
    `Here is your customized ROVON wholesale bag catalog (${share.title}):`,
    url,
  ];
  if (plainPassword) {
    lines.push(`Access Password: ${plainPassword}`);
  } else if (share.hasPassword) {
    lines.push('(Password protected — please use the access password we shared.)');
  }
  if (share.expiresAt) {
    lines.push(`Valid until: ${String(share.expiresAt).slice(0, 10)}`);
  }
  lines.push('You can tap styles to view details, select quantities, and send your list back directly on WhatsApp.');
  return lines.join('\n');
}

function randomPassword(length = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr, b => chars[b % chars.length]).join('');
}

const STATUS_LABELS = {
  active: { label: '有效', cls: 'f-badge' },
  revoked: { label: '已作废', cls: 'f-badge f-badge-danger' },
  expired: { label: '已过期', cls: 'f-badge f-badge-warning' },
  exhausted: { label: '次数用尽', cls: 'f-badge off' },
  scope_unavailable: { label: '范围失效 · 请重建', cls: 'f-badge f-badge-danger' },
};

function PublicationPreview({ preview, savedTitle, saving, isUpdate, onClose, onPublish }) {
  const dialog = useRef(null);
  const [title, setTitle] = useState(savedTitle || (/^[\x20-\x7E]+$/.test(preview.name) ? preview.name : 'ROVON Wholesale Catalog'));
  useEffect(() => { dialog.current?.showModal(); }, []);
  return createPortal(
    <dialog ref={dialog} className="f-panel f-section f-share-modal f-publication-dialog backdrop:bg-slate-950/45" aria-labelledby="publication-preview-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <div className="f-modal-head">
        <h2 id="publication-preview-title">{isUpdate ? '更新长期手册' : '发布长期手册'}</h2>
        <button type="button" className="f-button" disabled={saving} onClick={onClose}>关闭</button>
      </div>
      <p><strong>{preview.name}</strong> · {preview.count} 款 · {preview.currencies.join(' / ')}</p>
      <label className="f-field">
        <span>客户页标题</span>
        <input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} disabled={saving} />
      </label>
      <p className="f-help">{preview.source === 'filters' ? '上新、下架和价格变化按此次发布的筛选条件更新。' : '使用此次发布的自选名单。'}</p>
      {preview.styles.length > 0 && <p className="f-help">款号 {preview.styles.join('、')}{preview.count > preview.styles.length ? '…' : ''}</p>}
      <p className="f-help">持有链接即可浏览批发参考价，可转发，无需登录。{isUpdate ? '更新沿用原地址。' : '链接长期有效，可随时暂停。'}</p>
      <div className="f-actions mt-3">
        <button type="button" className="f-button primary" disabled={saving || preview.count === 0 || !title.trim()} onClick={() => onPublish(title)}>
          {saving ? '正在发布…' : isUpdate ? '确认更新原链接' : '确认发布'}
        </button>
      </div>
    </dialog>, document.body
  );
}

function WhatsAppCopyBar({ channels, value, onChange, label = '复制链接归属 WA' }) {
  if (!Array.isArray(channels) || channels.length <= 1) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs">
      <span className="font-medium text-slate-600">{label}：</span>
      <button
        type="button"
        aria-pressed={!value}
        onClick={() => onChange('')}
        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
          !value
            ? 'border-[#0F274A] bg-[#0F274A] text-white'
            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
        }`}
      >
        默认主号（不带尾标）
      </button>
      {channels.map(ch => {
        const active = value === ch.code;
        return (
          <button
            key={ch.code}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(ch.code)}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              active
                ? 'border-[#0F274A] bg-[#0F274A] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
            }`}
            title={`${ch.number}${ch.isDefault ? '（默认主号）' : ''}`}
          >
            <span className="font-mono">{ch.code}</span>
            {ch.label ? ` · ${ch.label}` : ch.isDefault ? ' · 主号' : ''}
          </button>
        );
      })}
    </div>
  );
}

/** @param {any} props */
export function CatalogPresetsBar({
  presets,
  publicOrigin,
  whatsappChannels = [],
  copyWaCode = '',
  onCopyWaCode,
  activePresetId,
  currentPayload,
  busy,
  onApply,
  onChanged,
  onNotice,
  onError,
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [publicationPreview, setPublicationPreview] = useState(null);

  const activePreset = presets.find(p => p.id === activePresetId) || null;

  const publicationEndpoint = preset => `/api/catalog/factory/presets/${preset.id}/publication`;

  async function openPublicationPreview(preset) {
    if (saving || busy) return;
    setSaving(true);
    onError('');
    try {
      const preview = await api(publicationEndpoint(preset));
      setPublicationPreview({ preset, preview });
    } catch (error) {
      onError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function changePublication(preset, method, body) {
    if (saving || busy) return;
    setSaving(true);
    onError('');
    try {
      const { publication } = await api(publicationEndpoint(preset), json(method, body));
      setPublicationPreview(null);
      await onChanged();
      onNotice(publication.revokedAt ? '长期手册已暂停。' : '长期手册可发给客户，复制链接即可。');
    } catch (error) {
      setPublicationPreview(null);
      onError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function copyPublication(publication) {
    onError('');
    try {
      await navigator.clipboard.writeText(buildShareUrl(publication.token, publicOrigin, copyWaCode));
      onNotice(copyWaCode ? `已复制长期手册链接（归属 WA 尾标 ${copyWaCode}）。` : '已复制长期手册链接。');
    } catch {
      onError('无法复制链接，请打开客户页后从地址栏复制。');
    }
  }

  function openCreate() {
    setName('');
    setDescription('');
    setModalOpen(true);
  }

  async function saveNew(event) {
    event.preventDefault();
    if (saving || busy) return;
    setSaving(true);
    onError('');
    try {
      const { preset } = await api('/api/catalog/factory/presets', json('POST', {
        ...currentPayload,
        name,
        description,
      }));
      setModalOpen(false);
      await onChanged(preset.id);
      onNotice(`已保存产品手册预设「${preset.name}」。`);
    } catch (e) {
      onError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function overwriteActive() {
    if (!activePreset || saving || busy) return;
    if (!window.confirm(`确认用当前筛选/自选和币种覆盖预设「${activePreset.name}」？`)) return;
    setSaving(true);
    onError('');
    try {
      const { preset } = await api(`/api/catalog/factory/presets/${activePreset.id}`, json('PATCH', {
        ...currentPayload,
        name: activePreset.name,
        description: activePreset.description,
      }));
      await onChanged(preset.id);
      onNotice(`已更新预设「${preset.name}」。`);
    } catch (e) {
      onError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function removePreset(preset) {
    if (saving || busy) return;
    if (!window.confirm(`确认删除预设「${preset.name}」？不会影响产品库和已发出的分享链接。`)) return;
    setSaving(true);
    onError('');
    try {
      await api(`/api/catalog/factory/presets/${preset.id}`, { method: 'DELETE' });
      await onChanged(preset.id === activePresetId ? '' : activePresetId);
      onNotice(`已删除预设「${preset.name}」。`);
    } catch (e) {
      onError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="f-panel f-section f-preset-bar">
      <div className="f-preset-header">
        <div>
          <h2><span className="f-heading-icon"><Bookmark size={15} /></span>常用手册预设</h2>
          {!presets.length && <p className="f-help">暂无预设</p>}
        </div>
        <div className="f-actions">
          <button type="button" className="f-button" disabled={busy || saving} onClick={openCreate}>
            <Plus size={15} />保存当前为预设
          </button>
          {activePreset && (
            <>
              <button type="button" className="f-button" disabled={busy || saving} onClick={overwriteActive}>
                覆盖更新「{activePreset.name}」
              </button>
              <button type="button" className="f-button danger" disabled={busy || saving || !!activePreset.publication}
                title={activePreset.publication ? '已发布的预设可暂停，保留原链接以便恢复。' : undefined} onClick={() => removePreset(activePreset)}>
                <Trash2 size={14} />删除
              </button>
            </>
          )}
        </div>
      </div>

      {presets.some(p => p.publication && !p.publication.revokedAt) && (
        <WhatsAppCopyBar channels={whatsappChannels} value={copyWaCode} onChange={onCopyWaCode} />
      )}

      {presets.length > 0 ? (
        <div className="f-preset-chips">
          {presets.map(preset => {
            const active = preset.id === activePresetId;
            const pair = preset.currencies?.primary && preset.currencies?.secondary
              ? `${preset.currencies.primary}/${preset.currencies.secondary}`
              : '';
            const publication = preset.publication;
            const pending = publication && publication.publishedPresetUpdatedAt !== preset.updatedAt;
            return (
              <div className={`f-preset-publication ${active ? 'active' : ''}`} key={preset.id}>
              <button
                key={preset.id}
                type="button"
                disabled={busy || saving}
                onClick={() => onApply(preset)}
                className="f-preset-chip"
                title={preset.description || preset.name}
              >
                <strong>{preset.name}</strong>
                <span>
                  {preset.source === 'selected' ? `自选 ${preset.productIds.length} 款` : '动态条件'}
                  {pair ? ` · ${pair}` : ''}
                  {publication ? publication.revokedAt ? ' · 已暂停' : ` · 已发布 · ${publication.viewCount} 次浏览` : ''}
                  {pending ? ' · 预设有未发布修改' : ''}
                </span>
              </button>
              <div className="f-actions f-preset-publication-actions">
                {publication && !publication.revokedAt && <>
                  <button type="button" className="f-button primary" onClick={() => copyPublication(publication)}><Copy size={14} />复制链接{copyWaCode ? ` (${copyWaCode})` : ''}</button>
                  <a className="f-button" href={buildShareUrl(publication.token, publicOrigin, copyWaCode)} target="_blank" rel="noreferrer"><ExternalLink size={14} />客户页</a>
                </>}
                <button type="button" className={`f-button ${publication ? '' : 'primary'}`} disabled={busy || saving} onClick={() => openPublicationPreview(preset)}>
                  {publication ? '预览并更新' : '发布长期手册'}
                </button>
                {publication && <button type="button" className="f-button" disabled={busy || saving}
                  onClick={() => changePublication(preset, 'PATCH', { paused: !publication.revokedAt })}>
                  {publication.revokedAt ? '恢复原链接' : '暂停链接'}
                </button>}
              </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {publicationPreview && <PublicationPreview preview={publicationPreview.preview} saving={saving}
        savedTitle={publicationPreview.preset.publication?.title}
        isUpdate={!!publicationPreview.preset.publication} onClose={() => setPublicationPreview(null)}
        onPublish={title => changePublication(publicationPreview.preset, 'POST', { title, updatedAt: publicationPreview.preview.updatedAt })} />}

      {modalOpen && (
        <div className="f-overlay" onClick={() => !saving && setModalOpen(false)}>
          <form className="f-panel f-section f-share-modal" onSubmit={saveNew} onClick={e => e.stopPropagation()}>
            <div className="f-modal-head">
              <h2>保存为手册预设</h2>
              <button type="button" className="f-button" disabled={saving} onClick={() => setModalOpen(false)}>
                <X size={15} />关闭
              </button>
            </div>
            <p className="f-help">
              当前将保存为：<strong>{currentPayload.source === 'selected' ? `固定自选清单（${currentPayload.productIds.length} 款）` : '动态条件组合（后续上新/调价自动同步）'}</strong>
              ，主副币种 <strong>{currentPayload.currencies.primary} + {currentPayload.currencies.secondary}</strong>。
            </p>
            <label className="f-field">
              预设名称（必填）
              <input
                type="text"
                required
                maxLength={80}
                autoFocus
                placeholder="例如：非洲跑量 · PU女包 · ¥20-45"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </label>
            <label className="f-field">
              备注说明（选填）
              <input
                type="text"
                maxLength={300}
                placeholder="例如：适合尼日利亚/加纳批发新客首推"
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </label>
            <div className="f-actions mt-4">
              <button type="submit" className="f-button primary" disabled={saving || !name.trim()}>
                {saving ? '正在保存…' : '确认保存预设'}
              </button>
              <button type="button" className="f-button" disabled={saving} onClick={() => setModalOpen(false)}>
                取消
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/** @param {any} props */
export function CatalogShareModal({
  customer,
  publicOrigin,
  whatsappChannels = [],
  copyWaCode = '',
  onCopyWaCode,
  open,
  onClose,
  currentPayload,
  matchedCount,
  activePresetId,
  onCreated,
  onNotice,
  onError,
}) {
  const [customerLabel, setCustomerLabel] = useState(customer?.name || '');
  const [title, setTitle] = useState('ROVON Wholesale Bag Catalog');
  const [customerContact, setCustomerContact] = useState(customer?.contact || '');
  const [expiresInDays, setExpiresInDays] = useState('15');
  const [password, setPassword] = useState('');
  const [maxViews, setMaxViews] = useState('');
  const [showSecondaryCurrency, setShowSecondaryCurrency] = useState(true);
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [watermarkText, setWatermarkText] = useState('');
  const [allowPdfDownload, setAllowPdfDownload] = useState(false);
  const [keepDynamic, setKeepDynamic] = useState(false);
  const [lockQuote, setLockQuote] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(null);
  const [copiedType, setCopiedType] = useState('');

  if (!open) return null;

  function resetAndClose() {
    if (submitting) return;
    setCreated(null);
    setCopiedType('');
    setKeepDynamic(false);
    setLockQuote(false);
    onClose();
  }

  async function submit(event) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    onError('');
    try {
      const { share } = await api('/api/catalog/factory/shares', json('POST', {
        ...currentPayload,
        presetId: activePresetId || null,
        customerLabel,
        title,
        customerContact,
        customerId: customer?.id,
        expiresInDays: expiresInDays === '0' ? 0 : Number(expiresInDays),
        password: password.trim() || undefined,
        maxViews: maxViews === '' ? 0 : Number(maxViews),
        showSecondaryCurrency,
        watermarkEnabled,
        watermarkText,
        allowPdfDownload,
        keepDynamic: currentPayload.source === 'filters' && keepDynamic,
        lockQuote: !keepDynamic && expiresInDays !== '0' && lockQuote,
        note,
      }));
      setCreated({ share, plainPassword: password.trim() });
      await onCreated();
      onNotice(`已为「${share.customerLabel}」生成客户分享链接（#${share.shortCode}）。`);
    } catch (e) {
      onError(e.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function copyText(text, type) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(''), 2000);
    } catch {
      onError('无法访问剪贴板，请手动选中复制。');
    }
  }

  return (
    <div className="f-overlay" onClick={resetAndClose}>
      <div className="f-panel f-section f-share-modal" onClick={e => e.stopPropagation()}>
        <div className="f-modal-head">
          <h2><span className="f-heading-icon"><Link2 size={15} /></span>{created ? '客户分享链接已生成' : '生成客户防外流分享链接'}</h2>
          <button type="button" className="f-button f-button-sm" disabled={submitting} onClick={resetAndClose}>
            <X size={14} />关闭
          </button>
        </div>

        {created ? (
          <div className="space-y-4">
            <div className="f-notice mb-0">
              客户标识：<strong>{created.share.customerLabel}</strong> · 溯源码 <strong>#{created.share.shortCode}</strong>
              {created.plainPassword ? ` · 访问密码：${created.plainPassword}` : ' · 免密访问'}
            </div>
            <WhatsAppCopyBar channels={whatsappChannels} value={copyWaCode} onChange={onCopyWaCode} label="归属 WA 号码" />
            <label className="f-field">
              专属链接（直接发给客户）
              <input type="text" readOnly value={buildShareUrl(created.share.token, publicOrigin, copyWaCode)} onFocus={e => e.target.select()} />
            </label>
            <label className="f-field">
              英文发客话术（可直接粘贴发 WhatsApp）
              <textarea
                readOnly
                rows={6}
                className="f-textarea"
                value={buildCustomerMessage(created.share, created.plainPassword, publicOrigin, copyWaCode)}
              />
            </label>
            <div className="f-actions">
              <button
                type="button"
                className="f-button primary"
                onClick={() => copyText(buildShareUrl(created.share.token, publicOrigin, copyWaCode), 'url')}
              >
                {copiedType === 'url' ? <Check size={15} /> : <Copy size={15} />}
                {copiedType === 'url' ? '已复制链接' : '复制链接'}
              </button>
              <button
                type="button"
                className="f-button"
                onClick={() => copyText(buildCustomerMessage(created.share, created.plainPassword, publicOrigin, copyWaCode), 'msg')}
              >
                {copiedType === 'msg' ? <Check size={15} /> : <Copy size={15} />}
                {copiedType === 'msg' ? '已复制发客话术' : '复制发客话术'}
              </button>
              <a
                className="f-button"
                href={appendWhatsAppParam(`/c/${created.share.token}`, copyWaCode)}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} />预览客户视角
              </a>
            </div>
          </div>
        ) : (
          <form onSubmit={submit}>
            {customer && <p className="f-help">关联客户档案：<strong>{customer.name}</strong></p>}
            <p className="f-help mt-0">
              本次分享范围：<strong>{currentPayload.source === 'filters' && keepDynamic ? `当前条件匹配 ${matchedCount} 款` : `固定当前 ${matchedCount} 款`}</strong>，
              直接展示工厂统一批发价（当前主副币种：<strong>{currentPayload.currencies.primary} + {currentPayload.currencies.secondary}</strong>）。
            </p>
            <div className="f-grid">
              {currentPayload.source === 'filters' && (
                <label className="f-field">
                  款式范围
                  <select value={keepDynamic ? 'dynamic' : 'fixed'} onChange={e => setKeepDynamic(e.target.value === 'dynamic')}>
                    <option value="fixed">固定当前款号</option>
                    <option value="dynamic">随产品库和筛选条件更新</option>
                  </select>
                </label>
              )}
              <label className="f-field">
                客户标识（必填，用于水印与溯源）
                <input
                  type="text"
                  required
                  maxLength={80}
                  autoFocus
                  placeholder="例如：Lagos Ahmed / Al-Noor"
                  value={customerLabel}
                  onChange={e => setCustomerLabel(e.target.value)}
                />
              </label>
              <label className="f-field">
                页面标题（客户可见）
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                />
              </label>
              <label className="f-field">
                客户联系方式（选填）
                <input
                  type="text"
                  maxLength={80}
                  placeholder="WhatsApp / 微信，仅后台可见"
                  value={customerContact}
                  onChange={e => setCustomerContact(e.target.value)}
                />
              </label>
              <label className="f-field">
                链接有效期
                <select value={expiresInDays} onChange={e => setExpiresInDays(e.target.value)}>
                  <option value="7">7 天</option>
                  <option value="15">15 天（推荐）</option>
                  <option value="30">30 天</option>
                  <option value="0">长期有效</option>
                </select>
              </label>
              <label className="f-field">
                <span>有效期内固定报价</span>
                <input type="checkbox" checked={lockQuote && !keepDynamic && expiresInDays !== '0'} disabled={keepDynamic || expiresInDays === '0'} onChange={e => setLockQuote(e.target.checked)} />
              </label>
              <label className="f-field">
                访问密码（选填，防同行转发）
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={64}
                    placeholder="留空免密；4–64位"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="f-button"
                    onClick={() => setPassword(randomPassword(6))}
                  >
                    随机生成
                  </button>
                </div>
              </label>
              <label className="f-field">
                最大查看次数（选填）
                <input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="留空或 0 表示不限"
                  value={maxViews}
                  onChange={e => setMaxViews(e.target.value)}
                />
              </label>
            </div>

            <div className="f-share-toggles">
              <label>
                <input
                  type="checkbox"
                  checked={showSecondaryCurrency}
                  onChange={e => setShowSecondaryCurrency(e.target.checked)}
                />
                <span>同时展示主副币种（<strong>{currentPayload.currencies.primary} + {currentPayload.currencies.secondary}</strong>；取消勾选则仅显示 {currentPayload.currencies.primary}）</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={watermarkEnabled}
                  onChange={e => setWatermarkEnabled(e.target.checked)}
                />
                <span>开启全屏客户专属防抄款水印（默认显示 客户标识 · 溯源码 · 日期）</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={allowPdfDownload}
                  onChange={e => setAllowPdfDownload(e.target.checked)}
                />
                <span>允许客户在网页内下载带专属水印的 PDF（默认关闭，仅在线看图更防外流）</span>
              </label>
            </div>

            {watermarkEnabled && (
              <label className="f-field">
                自定义水印文字（选填，留空自动生成）
                <input
                  type="text"
                  maxLength={80}
                  placeholder="留空则自动生成：客户标识 · #溯源码 · 日期"
                  value={watermarkText}
                  onChange={e => setWatermarkText(e.target.value)}
                />
              </label>
            )}

            <label className="f-field">
              内部备注（选填，客户不可见）
              <input
                type="text"
                maxLength={300}
                placeholder="例如：广交会新客，重点看PU旅行包"
                value={note}
                onChange={e => setNote(e.target.value)}
              />
            </label>

            <div className="f-actions mt-4">
              <button type="submit" className="f-button primary" disabled={submitting || !customerLabel.trim()}>
                {submitting ? '正在生成…' : '立即生成客户分享链接'}
              </button>
              <button type="button" className="f-button" disabled={submitting} onClick={resetAndClose}>
                取消
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** @param {any} props */
export function CatalogSharesPanel({
  shares,
  publicOrigin,
  whatsappChannels = [],
  copyWaCode = '',
  onCopyWaCode,
  busy,
  onRefresh,
  onNotice,
  onError,
}) {
  const [workingId, setWorkingId] = useState('');
  const [copiedId, setCopiedId] = useState('');

  async function copy(text, key, label) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      onNotice(`已复制${label}。`);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      onError('无法访问剪贴板，请手动复制。');
    }
  }

  async function patchShare(share, body, successText) {
    if (workingId || busy) return;
    setWorkingId(share.id);
    onError('');
    try {
      await api(`/api/catalog/factory/shares/${share.id}`, json('PATCH', body));
      await onRefresh();
      onNotice(successText);
    } catch (e) {
      onError(e.message);
    } finally {
      setWorkingId('');
    }
  }

  async function removeShare(share) {
    if (workingId || busy) return;
    if (!window.confirm(`确认永久删除发给「${share.customerLabel}」的分享链接（#${share.shortCode}）及其查看记录？`)) return;
    setWorkingId(share.id);
    onError('');
    try {
      await api(`/api/catalog/factory/shares/${share.id}`, { method: 'DELETE' });
      await onRefresh();
      onNotice(`已删除「${share.customerLabel}」的分享链接。`);
    } catch (e) {
      onError(e.message);
    } finally {
      setWorkingId('');
    }
  }

  return (
    <div className="f-panel f-section">
      <div className="f-preset-header">
        <div>
          <h2><span className="f-heading-icon"><Link2 size={15} /></span>已发出的客户分享链接（{shares.length}）</h2>
          <p className="f-help">实时追踪客户打开次数、重点查看的款号和 WhatsApp 询价回流；发现同行转发可随时一键作废。</p>
        </div>
        <button type="button" className="f-button" disabled={busy || !!workingId} onClick={onRefresh}>
          <RefreshCw size={14} />刷新浏览数据
        </button>
      </div>

      {!shares.length ? (
        <div className="f-empty-inline">尚未生成客户分享链接。可在上方选好条件或自选款式后，点击「生成客户分享链接」。</div>
      ) : (
        <>
        <WhatsAppCopyBar channels={whatsappChannels} value={copyWaCode} onChange={onCopyWaCode} />
        <div className="f-table-wrap mt-4">
          <table className="f-table">
            <thead>
              <tr>
                <th>客户 / 溯源码</th>
                <th>状态与权限</th>
                <th>范围与币种</th>
                <th>查看与意向反馈</th>
                <th>有效期 / 创建时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {shares.map(share => {
                const statusInfo = STATUS_LABELS[share.status] || STATUS_LABELS.active;
                const disabled = busy || workingId === share.id;
                const pair = share.showSecondaryCurrency && share.currencies?.secondary
                  ? `${share.currencies.primary} + ${share.currencies.secondary}`
                  : share.currencies?.primary || 'USD';
                return (
                  <tr key={share.id}>
                    <td>
                      <strong className="block">{share.customerLabel}</strong>
                      <small className="text-slate-500">
                        #{share.shortCode}
                        {share.customerContact ? ` · ${share.customerContact}` : ''}
                      </small>
                      {share.note && <small className="block text-slate-400">{share.note}</small>}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        <span className={statusInfo.cls}>{statusInfo.label}</span>
                        {share.hasPassword && <span className="f-badge f-badge-info"><Lock size={11} />密码</span>}
                        <span className={share.allowPdfDownload ? 'f-badge f-badge-info' : 'f-badge off'}>
                          {share.allowPdfDownload ? '可下PDF' : '仅在线'}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="text-slate-800">{share.source === 'selected' ? `自选 ${share.productIds.length} 款` : '动态筛选组合'}</div>
                      <small className="text-slate-500">{pair}{share.quoteLocked ? ' · 报价已固定' : ''}{share.watermarkEnabled ? ' · 水印开' : ''}</small>
                    </td>
                    <td>
                      <div>
                        打开 <strong>{share.viewCount}</strong> 次
                        {share.stats?.whatsappInquiries > 0 && ` · WA点击 ${share.stats.whatsappInquiries} 次`}
                        {share.stats?.pdfDownloads > 0 && ` · 下PDF ${share.stats.pdfDownloads} 次`}
                      </div>
                      <small className="block text-slate-500">最近查看：{formatDateTime(share.lastViewedAt)}</small>
                      {share.stats?.topClickedSkus?.length > 0 && (
                        <small className="block text-blue-700">
                          常看款：{share.stats.topClickedSkus.slice(0, 3).map(x => `${x.sku}(${x.count})`).join('、')}
                        </small>
                      )}
                    </td>
                    <td>
                      <div>{share.expiresAt ? `${String(share.expiresAt).slice(0, 10)} 截止` : '长期有效'}</div>
                      <small className="text-slate-500">{formatDateTime(share.createdAt)}</small>
                    </td>
                    <td>
                      <div className="f-actions">
                        <button
                          type="button"
                          className="f-button f-button-sm"
                          disabled={disabled}
                          onClick={() => copy(buildShareUrl(share.token, publicOrigin, copyWaCode), `url-${share.id}`, copyWaCode ? `分享链接（WA ${copyWaCode}）` : '分享链接')}
                        >
                          {copiedId === `url-${share.id}` ? <Check size={13} /> : <Copy size={13} />}链接
                        </button>
                        <button
                          type="button"
                          className="f-button f-button-sm"
                          disabled={disabled}
                          onClick={() => copy(buildCustomerMessage(share, '', publicOrigin, copyWaCode), `msg-${share.id}`, copyWaCode ? `英文发客话术（WA ${copyWaCode}）` : '英文发客话术')}
                        >
                          {copiedId === `msg-${share.id}` ? <Check size={13} /> : <Copy size={13} />}话术
                        </button>
                        <a className="f-button f-button-sm" href={appendWhatsAppParam(`/c/${share.token}`, copyWaCode)} target="_blank" rel="noreferrer">
                          <ExternalLink size={13} />预览
                        </a>
                        <button
                          type="button"
                          className="f-button f-button-sm"
                          disabled={disabled}
                          onClick={() =>
                            patchShare(
                              share,
                              { allowPdfDownload: !share.allowPdfDownload },
                              share.allowPdfDownload ? '已关闭该链接的 PDF 下载权限。' : '已开启该链接的带水印 PDF 下载权限。'
                            )
                          }
                        >
                          {share.allowPdfDownload ? '关闭PDF' : '允许PDF'}
                        </button>
                        {share.revokedAt ? (
                          <button
                            type="button"
                            className="f-button f-button-sm"
                            disabled={disabled}
                            onClick={() => patchShare(share, { action: 'restore' }, `已恢复「${share.customerLabel}」的分享链接。`)}
                          >
                            恢复有效
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="f-button f-button-sm danger"
                            disabled={disabled}
                            onClick={() => patchShare(share, { action: 'revoke' }, `已作废「${share.customerLabel}」的分享链接，客户将无法继续打开。`)}
                          >
                            <ShieldOff size={13} />作废
                          </button>
                        )}
                        <button type="button" className="f-button f-button-sm danger" aria-label="删除分享链接" disabled={disabled} onClick={() => removeShare(share)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
