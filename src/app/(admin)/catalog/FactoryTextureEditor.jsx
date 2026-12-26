'use client';
import { catalogFetch as fetch } from '@/lib/catalog/catalogSession';
import { useRef, useState } from 'react';
import { DEFAULT_MATERIALS } from '@/lib/catalog/factoryTaxonomy';
import { texturePreviewUrl } from '@/lib/catalog/factoryTextureModel';

async function prepareTexture(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 20 * 1024 * 1024) throw new Error('请选择 20MB 内 JPG、PNG 或 WebP 纹理图片。');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40e6) throw new Error('图片像素过大，请选择 4000 万像素以内的图片。');
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d'); context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob;
    for (const quality of [0.94, 0.88, 0.8]) {
      blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= 3 * 1024 * 1024) return new File([blob], 'texture.jpg', { type: 'image/jpeg' });
    }
    throw new Error('图片处理后仍过大，请换一张较小的纹理近景。');
  } finally { bitmap.close(); }
}
export default function FactoryTextureEditor({ value, material, busy, onChange, onBusy, showHelp = true, helpId }) {
  const inputRef = useRef(null), [error, setError] = useState(''), [message, setMessage] = useState('');
  const custom = value?.type === 'custom';
  const [cropState, setCropState] = useState({ base: value, x: value?.x ?? 0.5, y: value?.y ?? 0.5 });
  const crop = cropState.base === value ? cropState : { x: value?.x ?? 0.5, y: value?.y ?? 0.5 };
  function setCrop(updater) {
    setCropState(prev => {
      const current = prev.base === value ? prev : { x: value?.x ?? 0.5, y: value?.y ?? 0.5 };
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { base: value, x: next.x, y: next.y };
    });
  }
  async function process(file) {
    if (busy) return;
    onBusy(true); setError(''); setMessage('');
    try {
      const form = new FormData();
      if (file) { form.append('image', await prepareTexture(file)); form.append('x', '0.5'); form.append('y', '0.5'); }
      else { form.append('texture', JSON.stringify(value)); form.append('x', String(crop.x)); form.append('y', String(crop.y)); }
      const response = await fetch('/api/catalog/factory/textures', { method: 'POST', body: form });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || '纹理处理失败。');
      onChange(data.texture); setMessage(data.warning || '纹理已自动裁切。保存品类与材质后用于手册。');
    } catch (e) { setError(e.message); } finally { onBusy(false); }
  }
  return <div className="f-texture-editor">
    <label className="f-field">装饰纹理（可选）<select aria-label={`材质纹理 ${material}`} aria-describedby={helpId} value={custom ? 'custom' : value || ''} onChange={e => { if (e.target.value !== 'custom') { onChange(e.target.value); setError(''); setMessage(''); } }}>
      <option value="">无纹理</option>{DEFAULT_MATERIALS.map(m => <option key={m.key} value={m.key}>{m.zh}参考纹理</option>)}{custom && <option value="custom">已上传的自定义纹理</option>}
    </select></label>
    {value && <img className="f-texture-preview" src={texturePreviewUrl(value)} alt={`${material}纹理条预览`} width={405} height={80} />}
    <div className="f-actions"><button type="button" className="f-button" disabled={busy} onClick={() => inputRef.current?.click()}>{custom ? '替换纹理图片' : '上传纹理图片'}</button>
      {value && <button type="button" className="f-button" disabled={busy} onClick={() => { onChange(''); setMessage(''); setError(''); }}>移除纹理</button>}
      <input ref={inputRef} hidden type="file" aria-label={`上传纹理 ${material}`} accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) process(file); }} />
    </div>
    {custom && <details className="f-texture-crop"><summary>调整取景位置（可选）</summary>
      <img src={texturePreviewUrl(value, true)} alt={`${material}纹理原图`} className="f-texture-source" />
      <label className="f-field">横向位置<input type="range" aria-label={`纹理横向位置 ${material}`} min="0" max="1" step="0.01" value={crop.x} disabled={busy} onChange={e => setCrop(c => ({ ...c, x: Number(e.target.value) }))} /></label>
      <label className="f-field">纵向位置<input type="range" aria-label={`纹理纵向位置 ${material}`} min="0" max="1" step="0.01" value={crop.y} disabled={busy} onChange={e => setCrop(c => ({ ...c, y: Number(e.target.value) }))} /></label>
      <button type="button" className="f-button" disabled={busy || (crop.x === value.x && crop.y === value.y)} onClick={() => process()}>应用取景位置</button>
    </details>}
    {showHelp && <p className="f-help">横图、竖图或方图均可，自动裁成页眉纹理条。建议上传清晰的材质近景。</p>}
    {message && <p role="status" className="f-help">{message}</p>}{error && <p role="alert" className="f-filter-error">{error}</p>}
  </div>;
}
