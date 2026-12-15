"use client";

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function truncateText(ctx, text, maxWidth) {
  const raw = String(text || "");
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let cut = raw;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}

export async function exportShortlistPng({
  share,
  currency,
  cartEntries,
  totalPcs,
  cartTotals,
  packingEstimate,
  orderMode,
  destination,
  token,
  mediaBaseUrl = "",
  inquiryCode = "",
}) {
  const width = 1080;
  const padX = 56;
  const headerHeight = 228;
  const rowHeight = 132;
  const maxRows = Math.min(cartEntries.length, 40);
  const overflowCount = Math.max(0, cartEntries.length - maxRows);
  const footerHeight = 258 + (overflowCount > 0 ? 40 : 0);
  const height = headerHeight + maxRows * rowHeight + footerHeight;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  // Load thumbnails concurrently (prefer direct R2 CDN with CORS; fall back to share proxy)
  const itemsToRender = cartEntries.slice(0, maxRows);
  const thumbnails = await Promise.all(
    itemsToRender.map((item) =>
      loadImage(
        mediaBaseUrl && item.imageKey
          ? `${mediaBaseUrl}/${item.imageKey}_t.jpg`
          : `/api/share/${encodeURIComponent(token)}/image?pid=${encodeURIComponent(item.productId)}&i=0&size=thumb`
      )
    )
  );

  // Background Warm Stone
  ctx.fillStyle = "#F4F2ED";
  ctx.fillRect(0, 0, width, height);

  // Top Matte Obsidian Header
  ctx.fillStyle = "#0B0D10";
  ctx.fillRect(0, 0, width, headerHeight);

  // Champagne accent bottom rule under header
  ctx.fillStyle = "#E8D6B0";
  ctx.fillRect(0, headerHeight - 3, width, 3);

  // Brand wordmark
  ctx.fillStyle = "#F5F7FA";
  ctx.font = '600 22px "Archivo", system-ui, sans-serif';
  ctx.fillText("CASON", padX, 58);
  const casonW = ctx.measureText("CASON").width;
  ctx.fillStyle = "#B9A682";
  ctx.fillText(" / ", padX + casonW, 58);
  const slashW = ctx.measureText(" / ").width;
  ctx.fillStyle = "rgba(245,247,250,0.82)";
  ctx.font = '400 22px "Archivo", system-ui, sans-serif';
  ctx.fillText("ROVON", padX + casonW + slashW, 58);

  // Right metadata on header
  ctx.textAlign = "right";
  ctx.fillStyle = "#B9A682";
  ctx.font = '500 18px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText(
    `WHOLESALE SHORTLIST · #${inquiryCode || share.shortCode}`,
    width - padX,
    56
  );
  ctx.textAlign = "left";

  // Catalog title
  ctx.fillStyle = "#F5F7FA";
  ctx.font = '400 44px "Instrument Serif", Georgia, serif';
  ctx.fillText(truncateText(ctx, share.title || "ROVON Wholesale Catalog", width - padX * 2), padX, 122);

  // Sub-strip: Date · Supply Mode · Destination
  const metaParts = [
    share.date || new Date().toISOString().slice(0, 10),
    orderMode === "oem" ? "Custom Logo (OEM)" : "Ready Stock",
    destination?.trim() ? `Dest: ${destination.trim()}` : null,
  ].filter(Boolean);
  ctx.fillStyle = "#A7B0BC";
  ctx.font = '400 18px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText(truncateText(ctx, metaParts.join("  ·  "), width - padX * 2), padX, 166);

  ctx.fillStyle = "#7A8391";
  ctx.font = '400 16px "Archivo", system-ui, sans-serif';
  ctx.fillText("Baigou Direct Bag Factory  ·  rovonglobal.com", padX, 200);

  // Rows
  let y = headerHeight + 24;
  for (let i = 0; i < itemsToRender.length; i += 1) {
    const item = itemsToRender[i];
    const thumb = thumbnails[i];
    const cardH = rowHeight - 16;

    // White card background with soft rounded corners and hairline border
    ctx.fillStyle = "#FFFFFF";
    roundedRectPath(ctx, padX, y, width - padX * 2, cardH, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(11,13,16,0.10)";
    ctx.lineWidth = 1;
    roundedRectPath(ctx, padX + 0.5, y + 0.5, width - padX * 2 - 1, cardH - 1, 16);
    ctx.stroke();

    // Thumbnail box with rounded corners
    const thumbSize = 92;
    const thumbX = padX + 14;
    const thumbY = y + (cardH - thumbSize) / 2;
    ctx.save();
    roundedRectPath(ctx, thumbX, thumbY, thumbSize, thumbSize, 10);
    ctx.fillStyle = "#F4F2ED";
    ctx.fill();
    ctx.clip();
    if (thumb) {
      const ratio = Math.min(thumbSize / thumb.width, thumbSize / thumb.height);
      const drawW = thumb.width * ratio;
      const drawH = thumb.height * ratio;
      ctx.drawImage(
        thumb,
        thumbX + (thumbSize - drawW) / 2,
        thumbY + (thumbSize - drawH) / 2,
        drawW,
        drawH
      );
    }
    ctx.restore();

    // Left text block
    const textX = thumbX + thumbSize + 22;
    ctx.fillStyle = "#0B0D10";
    ctx.font = '500 22px "IBM Plex Mono", ui-monospace, monospace';
    const skuLine = `${i + 1}. #${item.orderCode}${
      item.variantLabel && item.variantLabel !== "Standard" ? ` · ${item.variantLabel}` : ""
    }`;
    ctx.fillText(truncateText(ctx, skuLine, 460), textX, y + 40);

    // Colors & unit price
    const colorText = item.colorNote || "Mix all colors";
    const unitPriceText = item.primaryPrice
      ? `${currency.primary.code} ${item.primaryPrice}${
          currency.secondary && item.secondaryPrice
            ? ` / ${currency.secondary.code} ${item.secondaryPrice}`
            : ""
        }`
      : "Ask price";
    ctx.fillStyle = "#525A66";
    ctx.font = '400 17px "Archivo", system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, `${colorText}  ·  ${unitPriceText}`, 500), textX, y + 72);

    if (item.label && item.label !== item.orderCode) {
      ctx.fillStyle = "#666B73";
      ctx.font = '400 15px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(truncateText(ctx, item.label, 420), textX, y + 98);
    }

    // Right column: Qty & Line Subtotal
    ctx.textAlign = "right";
    ctx.fillStyle = "#0B0D10";
    ctx.font = '600 24px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(`${item.qty} pcs`, width - padX - 20, y + 46);

    if (item.linePrimaryFormatted) {
      ctx.fillStyle = "#525A66";
      ctx.font = '500 18px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`${currency.primary.code} ${item.linePrimaryFormatted}`, width - padX - 20, y + 82);
    }
    ctx.textAlign = "left";

    y += rowHeight;
  }

  if (overflowCount > 0) {
    ctx.fillStyle = "#525A66";
    ctx.font = '500 18px "Archivo", system-ui, sans-serif';
    ctx.fillText(`+ ${overflowCount} more styles included in full WhatsApp inquiry list`, padX, y + 18);
    y += 40;
  }

  // Bottom Obsidian Summary Band
  const footerY = height - 224;
  ctx.fillStyle = "#0B0D10";
  ctx.fillRect(0, footerY, width, 224);
  ctx.fillStyle = "#E8D6B0";
  ctx.fillRect(0, footerY, width, 2);

  // Left stats
  ctx.fillStyle = "#B9A682";
  ctx.font = '500 16px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText("SUMMARY", padX, footerY + 46);

  ctx.fillStyle = "#F5F7FA";
  ctx.font = '500 26px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText(
    `${cartEntries.length} ${cartEntries.length === 1 ? "style" : "styles"}  ·  ${totalPcs.toLocaleString("en-US")} pcs`,
    padX,
    footerY + 86
  );

  const packParts = [];
  if (packingEstimate?.weightKg > 0) {
    packParts.push(`Est. Net Weight ~${packingEstimate.weightKg.toFixed(1)} kg`);
  }
  if (packingEstimate?.cbm > 0) {
    packParts.push(`Est. Folded Vol ~${packingEstimate.cbm.toFixed(2)} CBM`);
  }
  ctx.fillStyle = "#A7B0BC";
  ctx.font = '400 16px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText(
    packParts.length ? packParts.join("  ·  ") : "Wholesale factory estimate · Shipping excluded",
    padX,
    footerY + 124
  );

  ctx.fillStyle = "#7A8391";
  ctx.font = '400 16px "Archivo", system-ui, sans-serif';
  ctx.fillText("Direct delivery to Guangzhou / Yiwu cargo agents or worldwide freight", padX, footerY + 168);

  // Right total value
  ctx.textAlign = "right";
  ctx.fillStyle = "#B9A682";
  ctx.font = '500 16px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText("EST. GOODS VALUE", width - padX, footerY + 46);

  ctx.fillStyle = "#E8D6B0";
  ctx.font = '600 34px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText(
    cartTotals.hasPrimary ? `${currency.primary.code} ${cartTotals.primaryFormatted}` : "Ask Price",
    width - padX,
    footerY + 92
  );

  if (currency.secondary && cartTotals.hasSecondary) {
    ctx.fillStyle = "#A7B0BC";
    ctx.font = '400 19px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(
      `Ref. ${currency.secondary.code} ${cartTotals.secondaryFormatted}`,
      width - padX,
      footerY + 128
    );
  }

  ctx.fillStyle = "#7A8391";
  ctx.font = '400 15px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText("Shipping excluded · rovonglobal.com", width - padX, footerY + 168);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Failed to create image");

  const filename = `ROVON-Shortlist-${share.shortCode || "Catalog"}.png`;

  // Prefer native Web Share API on mobile when file sharing is supported
  if (typeof navigator !== "undefined" && typeof navigator.canShare === "function") {
    try {
      const file = new File([blob], filename, { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${share.title} — Wholesale Shortlist`,
        });
        return "shared";
      }
    } catch (err) {
      if (err && err.name === "AbortError") return "cancelled";
    }
  }

  // Fallback: direct PNG download
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
