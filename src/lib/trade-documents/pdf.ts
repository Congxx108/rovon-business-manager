import { readCachedTradeAsset } from "./assets";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import pi from "../../../assets/trade-documents/pi.json";
import ci from "../../../assets/trade-documents/ci.json";
import packing from "../../../assets/trade-documents/packing.json";
import { lineAmount, packingTotals, totals, type TradeDocument } from "./model";
type Template = typeof pi;
type Note = { label: string; text: string };
const templates = { pi, ci, packing };
const invoiceTitles = {
  pi: "PROFORMA INVOICE",
  ci: "COMMERCIAL INVOICE",
  packing: "PACKING LIST",
};
const blue = rgb(36 / 255, 72 / 255, 170 / 255);
const color = (s: string) =>
  /^[a-f\d]{6}$/i.test(s)
    ? rgb(
        parseInt(s.slice(0, 2), 16) / 255,
        parseInt(s.slice(2, 4), 16) / 255,
        parseInt(s.slice(4), 16) / 255,
      )
    : rgb(0, 0, 0);
function dynamicCell(
  kind: TradeDocument["document_type"],
  col: number,
  row: number,
) {
  if (kind === "packing")
    return (
      (row === 3 && col === 2) ||
      ([8, 9, 10].includes(row) && [0, 8].includes(col)) ||
      ([11, 12].includes(row) && [2, 8, 14].includes(col)) ||
      (row >= 17 && row <= 21) ||
      (row === 22 && [6, 7, 9, 11, 13].includes(col)) ||
      ([23, 25].includes(row) && col === 3)
    );
  const footer = kind === "pi" ? 26 : 24;
  return (
    (row === 3 && col === 8) ||
    (row === 4 && [0, 8].includes(col)) ||
    (row === 5 && col === 8) ||
    (row >= 10 && row <= 13 && [0, 5].includes(col)) ||
    (row === 16 && [0, 2, 3, 6, 9].includes(col)) ||
    (row === 18 && [9, 10].includes(col)) ||
    (row >= 19 && row <= footer - 4) ||
    ([footer - 2, footer - 1].includes(row) && [8, 10].includes(col)) ||
    (row >= footer + 1 && row <= footer + 4 && col === 0) ||
    (row >= footer + 7 && row <= footer + 11 && col === 0) ||
    (row === footer + 16 && [0, 6].includes(col))
  );
}
function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const word of paragraph.split(
      /(?<=\s)|(?=[\u3000-\u9fff])|(?<=[\u3000-\u9fff])/u,
    )) {
      if (font.widthOfTextAtSize(line + word, size) <= width) {
        line += word;
        continue;
      }
      if (line.trim()) lines.push(line.trim());
      line = "";
      for (const ch of word) {
        if (font.widthOfTextAtSize(line + ch, size) > width && line) {
          lines.push(line.trim());
          line = ch;
        } else line += ch;
      }
    }
    lines.push(line.trim());
  }
  return lines;
}
function documentValues(doc: TradeDocument) {
  const d = doc.data,
    type = doc.document_type,
    sum = totals(d),
    v: Record<string, string> = {};
  if (type === "packing") {
    Object.assign(v, {
      J2: invoiceTitles.packing,
      C3: "ROVON GLOBAL Bag Manufacturing Co., Ltd.",
      A7: "SELLER",
      I7: "BUYER",
      A8: d.seller.name,
      A9: d.seller.address,
      A10: d.seller.phone,
      I8: d.buyer.name,
      I9: d.buyer.address,
      I10: d.buyer.phone,
      A11: "Invoice No.",
      C11: d.invoice_reference || doc.document_no,
      G11: "Invoice Date",
      I11: doc.document_date,
      M11: "Mode of Delivery",
      O11: d.delivery,
      A12: "Trade Term",
      C12: d.incoterm,
      G12: "From (Departure)",
      I12: d.departure,
      M12: "To (Destination)",
      O12: d.destination,
      A13: "Packing details should match product labels, carton labels, shipment documents, and customs declaration.",
      G22: String(sum.cartons),
      H22: String(sum.quantity),
      J22: sum.gross,
      L22: sum.net,
      N22: sum.cbm,
      A23: "REMARK:",
      D23: [d.shipment_label, d.remark].filter(Boolean).join("\n"),
      A25: "DECLARATION:",
      D25: d.declaration,
      A30: "Seller Signature: Authorized Signatory",
      J30: "Buyer Acceptance: Authorized Representative",
    });
    const headers = [
      "#",
      "PICTURE",
      "DESCRIPTION",
      "CHINESE NAME",
      "Materials",
      "H.S CODE",
      "CTNS",
      "QUANTITY\n(PCS)",
      "G.WEIGH\n(KG)",
      "TOTAL\nG.WEIGH\n(KG)",
      "NET.WEIGH\n(KG)",
      "TOTAL\nNET.WEIGH\n(KG)",
      "DIMENSION\nL * W * H\n(cm)",
      "MESA.\n(CBM)",
      "LOGO\n/BRAND",
      "WITH BATTERY",
    ];
    const chinese = [
      "序号",
      "产品图片",
      "英文品名",
      "中文品名",
      "材质",
      "海关商品编码",
      "箱数",
      "总件数",
      "单箱毛重",
      "总毛重",
      "单箱净重",
      "总净重",
      "长*宽*高",
      "总体积",
      "品牌信息",
      "电池信息",
    ];
    for (let i = 0; i < 16; i++) {
      v[`${String.fromCharCode(65 + i)}15`] = headers[i];
      v[`${String.fromCharCode(65 + i)}16`] = chinese[i];
    }
  } else {
    const footer = type === "pi" ? 26 : 24,
      fee = footer - 2,
      total = footer - 1,
      bank = footer + 7;
    Object.assign(v, {
      F2: invoiceTitles[type],
      I3: `No. ${doc.document_no}`,
      A4: "ROVON GLOBAL Bag Manufacturing Co., Ltd.",
      I4: `Date: ${doc.document_date}`,
      I5: d.valid_until ? `Valid Until: ${d.valid_until}` : "",
      A9: "FROM",
      F9: "TO",
      A10: d.seller.name,
      A11: d.seller.address,
      A12: d.seller.contact,
      A13: d.seller.phone,
      F10: d.buyer.name,
      F11: d.buyer.address,
      F12: d.buyer.contact,
      F13: d.buyer.phone,
      A15: "Incoterms",
      C15: "FOB City",
      D15: "Payment Terms",
      G15: "Payment Method",
      J15: "Currency",
      A16: d.incoterm,
      C16: d.fob_city,
      D16: d.payment_terms,
      G16: d.payment_method,
      J16: d.currency,
      A18: "#",
      B18: "PHOTO",
      C18: "DESCRIPTION",
      F18: "SPEC /\nMODEL",
      H18: "UNIT",
      I18: "QTY",
      J18: `UNIT\nPRICE\n(${d.currency})`,
      K18: `AMOUNT\n(${d.currency})`,
      [`I${fee}`]:
        Number(d.discount || 0) > 0 && Number(d.fee || 0) <= 0
          ? `Less: ${d.discount_label || "Sample Fee Credit"} (${d.currency})`
          : Number(d.discount || 0) > 0
            ? `${d.fee_label} (+${d.fee}) / Less ${d.discount_label || "Credit"} (-${d.discount})`
            : `${d.fee_label} (${d.currency})`,
      [`K${fee}`]:
        Number(d.discount || 0) > 0 && Number(d.fee || 0) <= 0
          ? `-${d.discount}`
          : Number(d.discount || 0) > 0
            ? (Number(d.fee || 0) - Number(d.discount || 0)).toFixed(2)
            : d.fee,
      [`I${total}`]: "TOTAL",
      [`K${total}`]: `${d.currency} ${sum.amount}`,
      [`A${footer}`]: "TERMS & CONDITIONS",
      [`A${footer + 5}`]: "Manual Bank Override:",
      [`A${footer + 6}`]: "BANK INFORMATION:",
      [`A${footer + 14}`]: "Seller Signature: Authorized Signatory",
      [`G${footer + 14}`]: "Buyer Acceptance: Authorized Representative",
      [`A${footer + 16}`]: d.seller.name,
      [`G${footer + 16}`]: d.buyer.name,
    });
    d.terms.forEach((t, i) => (v[`A${footer + 1 + i}`] = t));
    if (d.bank_override) v[`A${bank}`] = d.bank_override;
    else {
      v[`A${bank}`] = `Bank Name: ${d.bank.bank_name}`;
      v[`A${bank + 1}`] = `Account Name: ${d.bank.account_name}`;
      v[`A${bank + 2}`] = `A/C No.: ${d.bank.account_no}`;
      v[`A${bank + 3}`] = d.bank.remark ? `Remark: ${d.bank.remark}` : "";
      v[`A${bank + 4}`] =
        `SWIFT/Code: ${d.bank.swift}    Bank Address: ${d.bank.address}`;
    }
  }
  v[type === "packing" ? "C3" : "A4"] = d.seller.name.replace(
    /\(Yiwu surong\)/i,
    "",
  );
  return v;
}

function itemValues({ document_type: kind, data }: TradeDocument): Record<string, string>[] {
  if (kind !== "packing") {
    return data.items.map((item, index) => ({
      A: String(index + 1), C: item.description, F: item.model, H: item.unit,
      I: item.quantity, J: item.unit_price,
      K: item.quantity && item.unit_price ? `${data.currency} ${lineAmount(item)}` : "",
    }));
  }

  const groups = new Map(data.packing_groups.map((group) => [group.id, group]));
  const shownGroups = new Set<string>();
  return data.items.map((item, index) => {
    const group = groups.get(item.packing_group);
    const first = group && !shownGroups.has(group.id) ? group : undefined;
    if (first) shownGroups.add(first.id);
    const groupTotals = first ? packingTotals(first) : undefined;
    const code = item.catalog_snapshot?.orderCode;
    return {
      A: String(index + 1),
      C: code && !item.description.includes(code) ? `${item.description} (${code})` : item.description,
      D: item.chinese_name, E: item.material, F: item.hs_code,
      G: first?.cartons ?? "", H: item.quantity, I: first?.gross_weight ?? "",
      J: groupTotals?.gross ?? "", K: first?.net_weight ?? "", L: groupTotals?.net ?? "",
      M: group ? `${group.length}*${group.width}*${group.height}${group.label ? `\n${group.label}` : ""}` : "",
      N: groupTotals?.cbm ?? "", O: item.brand, P: item.battery,
    };
  });
}
export async function renderTradePdf(
  doc: TradeDocument,
  imageReader: (path: string) => Promise<Uint8Array>,
) {
  const template = templates[doc.document_type] as Template,
    pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${doc.document_type.toUpperCase()} ${doc.document_no}`);
  pdf.setAuthor(doc.data.seller.name);
  pdf.setCreationDate(new Date(`${doc.document_date}T00:00:00Z`));
  pdf.setModificationDate(new Date(`${doc.document_date}T00:00:00Z`));
  const kind = doc.document_type;
  const fields = documentValues(doc);
  const rows = itemValues(doc);
  const usesCjk = (text: string) => /[^\u0000-\u00ff]/.test(text);
  const needsCjk = usesCjk(doc.document_no) ||
    template.cells.some((cell) => dynamicCell(kind, cell.col, cell.row + 1) && usesCjk(fields[cell.ref] ?? "")) ||
    rows.some((row) => Object.values(row).some(usesCjk));
  // Full embedding avoids fontkit's CJK subset glyph loss; English documents omit this font.
  const [normal, bold, serif, serifBold, chinese, templatePdf] =
    await Promise.all([
      pdf.embedFont(StandardFonts.Helvetica),
      pdf.embedFont(StandardFonts.HelveticaBold),
      pdf.embedFont(StandardFonts.TimesRoman),
      pdf.embedFont(StandardFonts.TimesRomanBold),
      needsCjk
        ? readCachedTradeAsset("NotoSansSC-Regular.ttf").then((bytes) => pdf.embedFont(bytes))
        : pdf.embedFont(StandardFonts.Helvetica),
      readCachedTradeAsset(`${kind}-base.pdf`).then((bytes) => PDFDocument.load(bytes)),
    ]);
  const chooseFont = (
    text: string,
    style: { bold: boolean; serif: boolean },
  ) =>
    usesCjk(text)
      ? chinese
      : style.serif
        ? style.bold
          ? serifBold
          : serif
        : style.bold
          ? bold
          : normal;
  const sourcePage = templatePdf.getPage(0),
    { width, height } = sourcePage.getSize(),
    xs = template.printX,
    ys = template.printY,
    scale = template.scale;
  const notes: Note[] = [];
  const imagePaths = [
    ...new Set(doc.data.items.map((x) => x.image_path).filter(Boolean)),
  ];
  if (imagePaths.length > 100) throw new Error("图片数量超出限制");
  const pictures = new Map<string, Awaited<ReturnType<typeof pdf.embedPng>>>();
  const loadedImages = await Promise.all(
    imagePaths.map(async (imagePath) => ({ imagePath, bytes: await imageReader(imagePath) })),
  );
  let byteCount = 0;
  for (const { imagePath, bytes } of loadedImages) {
    byteCount += bytes.length;
    if (byteCount > 20000000)
      throw new Error("图片总大小超过 20 MB，请压缩图片");
    const img = imagePath.endsWith(".png")
      ? await pdf.embedPng(bytes)
      : await pdf.embedJpg(bytes);
    pictures.set(imagePath, img);
  }
  const tableHeaderRow = kind === "packing" ? 14 : 17;
  const firstItemRow = kind === "packing" ? 16 : 18;
  const templateRows = { pi: 4, ci: 2, packing: 5 }[kind];
  const footerRow = firstItemRow + templateRows;
  const cellRows = Array.from({ length: ys.length }, () => [] as Template["cells"]);
  for (const cell of template.cells) {
    if (dynamicCell(kind, cell.col, cell.row + 1)) cellRows[cell.row].push(cell);
  }

  function drawCells(
    page: PDFPage,
    fields: Record<string, string>,
    firstRow: number,
    endRow: number,
    offset = 0,
    item = false,
  ) {
    for (const cell of cellRows.slice(firstRow, endRow).flat()) {
      const text = fields[item ? cell.ref.replace(/\d+$/, "") : cell.ref];
      if (!text) continue;
      const merged = template.merges.find(
        (m) =>
          cell.col >= m[0] &&
          cell.col <= m[2] &&
          cell.row >= m[1] &&
          cell.row <= m[3],
      );
      if (merged && (cell.col !== merged[0] || cell.row !== merged[1]))
        continue;
      let c2 = merged
        ? Math.min(merged[2] + 1, template.cols.length)
        : cell.col + 1;
      const r2 = merged
        ? Math.min(merged[3] + 1, template.rows.length)
        : cell.row + 1;
      const footer = doc.document_type === "pi" ? 26 : 24;
      // Match Excel text overflow across adjacent blank source cells.
      if (doc.document_type !== "packing") {
        if (
          cell.col === 0 &&
          cell.row + 1 >= footer + 1 &&
          cell.row + 1 <= footer + 4
        )
          c2 = 11;
        if (cell.col === 8 && cell.row + 1 === footer - 2) c2 = 10;
        if (cell.row + 1 === footer + 16) c2 = cell.col === 0 ? 6 : 11;
      } else if (cell.row === 9 && [0, 8].includes(cell.col))
        c2 = cell.col === 0 ? 8 : 16;
      const x = xs[cell.col],
        y = height - ys[r2] + offset,
        w = xs[c2] - x,
        h = ys[r2] - ys[cell.row],
        st = template.styles[cell.style];
      const font = chooseFont(text, st.font),
        pad = 1.2;
      const nominalSize = st.font.size * scale;
      const feeCell =
        doc.document_type !== "packing" &&
        cell.col === 8 &&
        cell.row + 1 === footer - 2;
      const size = feeCell
        ? Math.max(
            4,
            Math.min(
              nominalSize,
              (nominalSize * (w - pad * 2)) /
                font.widthOfTextAtSize(text, nominalSize),
            ),
          )
        : nominalSize;
      const leading = size * 1.12;
      const lines = wrap(text, font, size, Math.max(3, w - pad * 2)),
        max = Math.max(1, Math.floor((h - pad * 2 + 1) / leading));
      let visible = lines;
      if (lines.length > max) {
        let index = notes.findIndex((n) => n.text === text);
        if (index < 0) {
          index = notes.length;
          notes.push({ label: `Additional details ${index + 1}`, text });
        }
        visible = [...lines.slice(0, max - 1), `See details ${index + 1}`];
      }
      const block = visible.length * leading,
        textTop =
          st.valign === "center"
            ? y + (h + block) / 2 - size
            : st.valign === "top"
              ? y + h - pad - size
              : y + block - size + pad;
      visible.forEach((line, i) => {
        const lineWidth = font.widthOfTextAtSize(line, size);
        const lineSize = Math.min(size, (size * (w - pad * 2)) / lineWidth);
        const tw = font.widthOfTextAtSize(line, lineSize),
          tx =
            st.align === "right"
              ? x + w - tw - pad
              : st.align === "center"
                ? x + (w - tw) / 2
                : x + pad;
        page.drawText(line, {
          x: tx,
          y: textTop - i * leading,
          size: lineSize,
          font,
          color: color(st.font.color),
        });
      });
    }
  }

  function drawItem(page: PDFPage, index: number, row: number, top: number) {
    drawCells(page, rows[index], row, row + 1, ys[row] - top, true);
    const img = pictures.get(doc.data.items[index].image_path);
    if (!img) return;
    const x = xs[1] + 2,
      yTop = height - top - 2,
      w = xs[2] - xs[1] - 4,
      h = ys[row + 1] - ys[row] - 4;
    const s = Math.min(w / img.width, h / img.height);
    page.drawImage(img, {
      x: x + (w - img.width * s) / 2,
      y: yTop - (h + img.height * s) / 2,
      width: img.width * s,
      height: img.height * s,
    });
  }

  if (rows.length <= templateRows) {
    const page = pdf.addPage([width, height]);
    page.drawPage(await pdf.embedPage(sourcePage));
    // Patch the missing row-4 PHOTO cell borders inherited from the original PI base sheet.
    if (kind === "pi") {
      const borderColor = rgb(0.898, 0.914, 0.941);
      const yBottom = height - 551.88;
      page.drawRectangle({ x: 65.88, y: yBottom, width: 69.0, height: 0.6, color: borderColor });
      page.drawRectangle({ x: 65.88, y: yBottom, width: 0.6, height: 61.68, color: borderColor });
      page.drawRectangle({ x: 134.28, y: yBottom, width: 0.6, height: 61.68, color: borderColor });
    }
    drawCells(page, fields, 0, firstItemRow);
    rows.forEach((_, i) => drawItem(page, i, firstItemRow + i, ys[firstItemRow + i]));
    drawCells(page, fields, footerRow, ys.length);
  } else {
    const band = (top: number, end: number) => pdf.embedPage(sourcePage, {
      left: 0, right: width, top: height - top, bottom: height - end,
    });
    const [cover, columnHeadings, footer] = await Promise.all([
      band(0, ys[firstItemRow]),
      band(ys[tableHeaderRow], ys[firstItemRow]),
      band(ys[footerRow], ys[ys.length - 1] + 4),
    ]);
    const tableTop = 86;
    const sheetBottom = height - 42;
    const rowHeight = ys[firstItemRow + 1] - ys[firstItemRow];
    const gridColor = rgb(0.8, 0.84, 0.89);
    const verticalRules = kind === "packing" ? xs : xs.slice(1, 3);
    const left = xs[0], right = xs[xs.length - 1];
    let start = 0;
    while (start < rows.length) {
      const page = pdf.addPage([width, height]);
      const top = start === 0 ? cover.height : tableTop + columnHeadings.height;
      const remaining = rows.length - start;
      const finalCapacity = Math.floor((sheetBottom - top - footer.height) / rowHeight);
      const last = remaining <= finalCapacity;
      const count = last ? remaining : Math.min(
        Math.ceil(remaining / 2),
        Math.floor((sheetBottom - top - 18) / rowHeight),
      );
      if (start === 0) {
        page.drawPage(cover, { x: 0, y: height - cover.height });
        drawCells(page, fields, 0, firstItemRow);
        if (kind === "packing" && doc.data.invoice_reference && doc.data.invoice_reference !== doc.document_no) {
          const reference = `Packing List No. ${doc.document_no}`;
          const font = chooseFont(reference, { bold: false, serif: false });
          page.drawText(reference, { x: right - font.widthOfTextAtSize(reference, 8), y: height - 64, size: 8, font });
        }
      } else {
        page.drawText(`${invoiceTitles[kind]} - CONTINUED`, {
          x: xs[0], y: height - 49, size: 15, font: bold, color: blue,
        });
        const reference = `No. ${doc.document_no}    Date: ${doc.document_date}`;
        page.drawText(reference, {
          x: xs[0], y: height - 67, size: 9, font: chooseFont(reference, { bold: false, serif: false }),
        });
        page.drawPage(columnHeadings, { x: 0, y: height - top });
        drawCells(page, fields, tableHeaderRow, firstItemRow, ys[tableHeaderRow] - tableTop);
      }
      for (let i = 0; i < count; i++) {
        const rowTop = top + i * rowHeight;
        const baseline = height - rowTop - rowHeight;
        page.drawLine({ start: { x: left, y: baseline }, end: { x: right, y: baseline }, thickness: 0.5, color: gridColor });
        drawItem(page, start + i, firstItemRow, rowTop);
      }
      const end = top + count * rowHeight;
      for (const x of verticalRules) {
        page.drawLine({ start: { x, y: height - top }, end: { x, y: height - end }, thickness: 0.5, color: gridColor });
      }
      if (last) {
        page.drawPage(footer, { x: 0, y: height - end - footer.height });
        drawCells(page, fields, footerRow, ys.length, ys[footerRow] - end);
      } else {
        page.drawText("Continued on next page", {
          x: xs[0], y: height - end - 13, size: 8, font: bold, color: blue,
        });
      }
      start += count;
    }
  }
  let notePage = null as ReturnType<typeof pdf.addPage> | null,
    y = 0;
  for (const note of notes) {
    const font = chooseFont(note.text, { bold: false, serif: false });
    for (const line of [
      note.label,
      ...wrap(note.text, font, 10, width - 100),
      "",
    ]) {
      if (!notePage || y < 60) {
        notePage = pdf.addPage([width, height]);
        notePage.drawText("ADDITIONAL DETAILS", {
          x: 50,
          y: height - 55,
          font: bold,
          size: 16,
          color: blue,
        });
        notePage.drawText(doc.document_no, {
          x: 50,
          y: height - 78,
          font: chooseFont(doc.document_no, { bold: false, serif: false }),
          size: 10,
        });
        y = height - 105;
      }
      if (line) notePage.drawText(line, { x: 50, y, size: 10, font });
      y -= 15;
    }
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawText(`${i + 1} / ${pages.length}`, {
      x: width - 65,
      y: 14,
      font: normal,
      size: 7,
      color: rgb(0.4, 0.4, 0.4),
    });
    if (doc.status === "draft")
      p.drawText("DRAFT", {
        x: 50,
        y: 14,
        font: bold,
        size: 8,
        color: rgb(0.5, 0.5, 0.5),
      });
  });
  return pdf.save();
}
