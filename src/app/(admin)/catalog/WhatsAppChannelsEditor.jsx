'use client';

import { useRef } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  defaultWhatsAppCode,
  MAX_WHATSAPP_CHANNELS,
  normalizeWhatsAppCode,
} from '@/lib/catalog/whatsappChannels';

export function WhatsAppChannelsEditor({ channels = [], savedCodes, busy, onChange }) {
  const focusRef = useRef(null);

  function updateRow(index, patch) {
    onChange(channels.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  }

  function setDefault(index) {
    onChange(channels.map((item, idx) => ({ ...item, isDefault: idx === index })));
  }

  function removeRow(index) {
    const next = channels.filter((_, idx) => idx !== index);
    if (next.length > 0 && !next.some(c => c.isDefault)) {
      next[0] = { ...next[0], isDefault: true };
    }
    onChange(next);
  }

  function addRow() {
    if (channels.length >= MAX_WHATSAPP_CHANNELS) return;
    onChange([
      ...channels,
      {
        code: '',
        number: '',
        label: '',
        isDefault: channels.length === 0,
        aliases: [],
      },
    ]);
  }

  function handleNumberFocus(index, row) {
    focusRef.current = { index, number: row.number || '', code: row.code || '' };
  }

  function handleNumberBlur(index, row) {
    const prev = focusRef.current;
    focusRef.current = null;
    const newAuto = defaultWhatsAppCode(row.number);
    if (!newAuto) return;

    const currentCode = normalizeWhatsAppCode(row.code);
    if (!currentCode) {
      updateRow(index, { code: newAuto });
      return;
    }

    if (!prev || prev.index !== index || prev.number === row.number) return;
    const prevAuto = defaultWhatsAppCode(prev.number);
    const prevCode = normalizeWhatsAppCode(prev.code);
    if (prevCode && prevCode === prevAuto && newAuto !== prevCode) {
      const existingAliases = Array.isArray(row.aliases) ? row.aliases : [];
      const nextAliases =
        savedCodes?.has(prevCode) && !existingAliases.includes(prevCode)
          ? [...existingAliases, prevCode].slice(-5)
          : existingAliases;
      updateRow(index, { code: newAuto, aliases: nextAliases });
    }
  }

  function removeAlias(index, aliasToRemove) {
    const row = channels[index];
    if (!row) return;
    updateRow(index, {
      aliases: (row.aliases || []).filter(alias => alias !== aliasToRemove),
    });
  }

  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">业务 WhatsApp 号码（支持多号回流）</h3>
          <p className="f-help mt-0.5">
            发长期手册时链接末尾带 <code>?wa=尾标</code> 即可让客户一键回到对应号码；未带参数默认回流「默认主号」。换号保存时会自动保留旧尾标兼容历史链接。
          </p>
        </div>
        <button
          type="button"
          className="f-button f-button-sm"
          disabled={busy || channels.length >= MAX_WHATSAPP_CHANNELS}
          onClick={addRow}
        >
          <Plus size={14} />添加号码
        </button>
      </div>

      {channels.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
          尚未配置业务 WhatsApp 号码。添加后，客户在画册底部可直接一键带选款清单跳转 WhatsApp 询价。
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          {channels.map((row, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto] sm:items-end">
                <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 text-xs font-medium whitespace-nowrap text-slate-700">
                  <input
                    type="radio"
                    name="default-wa-channel"
                    checked={row.isDefault === true}
                    onChange={() => setDefault(idx)}
                  />
                  <span>默认主号</span>
                </label>

                <label className="f-field">
                  <span>号码（含国家区号）</span>
                  <input
                    type="text"
                    maxLength={48}
                    placeholder="+86 13800138812"
                    value={row.number || ''}
                    onFocus={() => handleNumberFocus(idx, row)}
                    onBlur={() => handleNumberBlur(idx, row)}
                    onChange={e => updateRow(idx, { number: e.target.value })}
                  />
                </label>

                <label className="f-field">
                  <span>链接尾标 (?wa=)</span>
                  <input
                    type="text"
                    maxLength={16}
                    placeholder="默认取后4位"
                    value={row.code || ''}
                    onChange={e => updateRow(idx, { code: e.target.value })}
                  />
                </label>

                <label className="f-field">
                  <span>备注（选填）</span>
                  <input
                    type="text"
                    maxLength={24}
                    placeholder="如：非洲号 / 助理号"
                    value={row.label || ''}
                    onChange={e => updateRow(idx, { label: e.target.value })}
                  />
                </label>

                <button
                  type="button"
                  className="f-button f-button-sm danger h-10 justify-center"
                  aria-label="删除此 WhatsApp 号码"
                  onClick={() => removeRow(idx)}
                >
                  <Trash2 size={14} />
                </button>
              </div>

              {Array.isArray(row.aliases) && row.aliases.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <span>兼容旧尾标（历史链接自动转接此号）：</span>
                  {row.aliases.map(alias => (
                    <span
                      key={alias}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700"
                    >
                      ?wa={alias}
                      <button
                        type="button"
                        aria-label={`移除旧尾标 ${alias}`}
                        onClick={() => removeAlias(idx, alias)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
