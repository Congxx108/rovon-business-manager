'use client';

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { factoryImageSrc } from '@/lib/catalog/catalogAssetUrl';

const PreviewContext = createContext(null);
const HOVER_DELAY = 150, CLOSE_DELAY = 120, MARGIN = 16, GAP = 12, CAPTION_HEIGHT = 48;

function previewPosition(anchor) {
  const rect = anchor.getBoundingClientRect();
  const rightSpace = window.innerWidth - MARGIN - rect.right - GAP;
  const leftSpace = rect.left - GAP - MARGIN;
  const useRight = rightSpace >= 360 || rightSpace >= leftSpace;
  const width = Math.min(360, useRight ? rightSpace : leftSpace, window.innerHeight - MARGIN * 2 - CAPTION_HEIGHT);
  if (width < 160 || rect.bottom <= 0 || rect.top >= window.innerHeight) return null;
  const height = width + CAPTION_HEIGHT;
  return {
    width, height,
    left: useRight ? rect.right + GAP : rect.left - GAP - width,
    top: Math.max(MARGIN, Math.min(rect.top + (rect.height - height) / 2, window.innerHeight - MARGIN - height))
  };
}

export function ProductImagePreviewProvider({ children, enabled = true, scope }) {
  const [preview, setPreview] = useState(null);
  const active = useRef(null), pending = useRef(null), openTimer = useRef(null), closeTimer = useRef(null);
  const enabledRef = useRef(enabled);
  useEffect(() => {
    enabledRef.current = enabled;
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
    pending.current = null;
    active.current = null;
  }, [enabled, scope]);

  const cancelClose = useCallback(() => { clearTimeout(closeTimer.current); }, []);
  const close = useCallback(() => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
    pending.current = null;
    active.current = null;
    setPreview(null);
  }, []);

  const show = useCallback((item, keyboard = false) => {
    if (!enabledRef.current || !item.anchor.complete || !item.anchor.naturalWidth || window.innerWidth < 640) return;
    if (!keyboard && !window.matchMedia('(any-hover: hover) and (any-pointer: fine)').matches) return;
    clearTimeout(openTimer.current);
    cancelClose();
    if (active.current?.anchor === item.anchor && active.current.src === item.src) return;
    active.current = null;
    setPreview(null);
    pending.current = item;
    openTimer.current = setTimeout(() => {
      pending.current = null;
      if (!enabledRef.current || !item.anchor.isConnected) return;
      const position = previewPosition(item.anchor);
      if (!position) return;
      active.current = item;
      setPreview({ ...item, scope, position });
    }, HOVER_DELAY);
  }, [cancelClose, scope]);

  const leave = useCallback(anchor => {
    if (anchor.matches(':focus-visible')) return;
    if (pending.current?.anchor === anchor) {
      clearTimeout(openTimer.current);
      pending.current = null;
    }
    if (active.current?.anchor === anchor) {
      cancelClose();
      closeTimer.current = setTimeout(close, CLOSE_DELAY);
    }
  }, [cancelClose, close]);

  const closeFor = useCallback(anchor => {
    if (active.current?.anchor === anchor || pending.current?.anchor === anchor) close();
  }, [close]);

  useEffect(() => {
    const keydown = event => { if (event.key === 'Escape') close(); };
    // One set of listeners for the whole list, including its horizontal scroll container.
    window.addEventListener('scroll', close, { capture: true, passive: true });
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', keydown);
    window.addEventListener('pointerdown', close);
    return () => {
      clearTimeout(openTimer.current);
      clearTimeout(closeTimer.current);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('pointerdown', close);
    };
  }, [close]);

  const visiblePreview = enabled && preview && preview.scope === scope ? preview : null;
  const controls = useMemo(() => ({ show, leave, closeFor }), [show, leave, closeFor]);
  return <PreviewContext.Provider value={controls}>
    {children}
    {visiblePreview && createPortal(
      <div id={visiblePreview.id} role="tooltip" className="f-image-preview" style={visiblePreview.position}
        onPointerEnter={cancelClose} onPointerLeave={() => leave(visiblePreview.anchor)}>
        <div className="f-image-preview-picture"><img key={visiblePreview.src} src={visiblePreview.src} alt={`${visiblePreview.label}放大预览`} decoding="async" draggable={false} onError={close} /></div>
        <strong className="f-image-preview-label" title={visiblePreview.label}>{visiblePreview.label}</strong>
      </div>, document.querySelector('.catalog-workspace') || document.body
    )}
  </PreviewContext.Provider>;
}

export default function ProductImage({ src, label = '产品' }) {
  const [imgState, setImgState] = useState({ src, failed: false, retry: 0 });
  const failed = imgState.src === src ? imgState.failed : false;
  const retry = imgState.src === src ? imgState.retry : 0;
  const anchor = useRef(null), id = useId();
  const controls = useContext(PreviewContext);
  const closeFor = controls?.closeFor;
  const url = src ? factoryImageSrc(src, retry, 'thumb') : '';
  useEffect(() => {
    const image = anchor.current;
    return () => { if (image) closeFor?.(image); };
  }, [src, failed, closeFor]);

  function show(image, keyboard = false) { controls?.show({ anchor: image, src: url, label, id }, keyboard); }
  if (!src) return <span className="f-thumbnail">待补图</span>;
  if (failed) return <button className="f-thumbnail text-red-700" onClick={() => setImgState({ src, failed: false, retry: Date.now() })}>读图失败<br />点击重试</button>;
  return <img ref={anchor} className="f-thumbnail f-image-preview-trigger" src={url} alt={`${label}主图`} loading="lazy" decoding="async" draggable={false}
    tabIndex={controls ? 0 : undefined} aria-describedby={controls ? id : undefined}
    onPointerEnter={event => { if (event.pointerType === 'mouse' || event.pointerType === 'pen') show(event.currentTarget); }}
    onPointerLeave={event => controls?.leave(event.currentTarget)}
    onFocus={event => { if (event.currentTarget.matches(':focus-visible')) show(event.currentTarget, true); }}
    onBlur={event => { if (!event.currentTarget.matches(':hover')) closeFor?.(event.currentTarget); }}
    onLoad={event => {
      const image = event.currentTarget;
      if (image.matches(':focus-visible')) show(image, true);
      else if (image.matches(':hover')) show(image);
    }}
    onError={() => { closeFor?.(anchor.current); setImgState({ src, failed: true, retry }); }} />;
}
