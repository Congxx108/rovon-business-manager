import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readCachedTradeAsset } from "../trade-documents/assets";

export type Sheet = {
  task: string;
  version: number;
  order: string;
  factory: string;
  finish: string | null;
  delivery: string | null;
  craft: string | null;
  confirmation: string | null;
  packaging: string | null;
  oem_brand_logo?: string | null;
  drawings: string[];
  items: {
    code: string;
    spec: string | null;
    colors: string | null;
    qty: number;
    craft: string | null;
    image: string | null;
  }[];
};

export async function productionPdf(
  sheet: Sheet,
  preview: boolean,
  load: (key: string, drawing: boolean) => Promise<Uint8Array>,
) {
  const pdf = await PDFDocument.create();
  pdf.setCreationDate(new Date(0));
  pdf.setModificationDate(new Date(0));
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readCachedTradeAsset("NotoSansSC-Regular.ttf"));
  const latin = await pdf.embedFont(StandardFonts.Helvetica);
  const face = (s: string) => (/^[\x20-\x7e]+$/.test(s) ? latin : font);
  const navy = rgb(0.07, 0.17, 0.31),
    blue = rgb(0.1, 0.3, 0.65),
    muted = rgb(0.33, 0.4, 0.49);
  let page: PDFPage;
  let y = 0;
  function text(value: string, x: number, top: number, size = 11, color = navy) {
    for (const part of value.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) ?? []) {
      const typeface = face(part);
      page.drawText(part, { x, y: top, size, font: typeface, color });
      x += typeface.widthOfTextAtSize(part, size);
    }
  }
  function start() {
    page = pdf.addPage([595, 842]);
    page.drawRectangle({ x: 36, y: 762, width: 523, height: 44, color: navy });
    text("ROVON    /    生产通知单", 50, 778, 16, rgb(1, 1, 1));
    text(preview ? "预览 · 不下发" : "正式版    V" + sheet.version, 439, 779, 12, rgb(1, 1, 1));
    text(sheet.task + "     /     订单 " + sheet.order, 36, 740, 11, blue);
    text("第 " + pdf.getPageCount() + " 页", 503, 740, 10, muted);
    y = 709;
  }
  function lines(value: string, width: number, size: number) {
    const result: string[] = [];
    for (const para of value.replaceAll("\r", "").split("\n")) {
      let row = "",
        w = 0;
      for (const ch of para) {
        const advance = face(ch).widthOfTextAtSize(ch, size);
        if (w + advance > width) {
          result.push(row);
          row = "";
          w = 0;
        }
        w += advance;
        row += ch;
      }
      result.push(row);
    }
    return result;
  }
  function field(label: string, value: string | null, x = 36, size = 11) {
    if (!value) return;
    const rows = lines(value, 555 - x - 75, size);
    for (const [i, row] of rows.entries()) {
      if (y < 55) start();
      if (!i) text(label, x, y, 10, muted);
      text(row, x + 75, y, size);
      y -= size + 7;
    }
    y -= 4;
  }
  async function picture(
    key: string,
    drawing: boolean,
    x: number,
    top: number,
    width: number,
    height: number,
  ) {
    const image = await pdf.embedJpg(await load(key, drawing));
    const fit = image.scaleToFit(width, height);
    page.drawImage(image, { x: x + (width - fit.width) / 2, y: top - fit.height, ...fit });
  }
  start();
  field("生产单位", sheet.factory, 36, 14);
  field("计划完工", (sheet.finish || "待定") + "          客户交期    " + (sheet.delivery || "待定"));
  field("工艺要求", sheet.craft);
  if (sheet.oem_brand_logo) field("OEM 品牌标", sheet.oem_brand_logo);
  field("包装箱规", sheet.packaging);
  field("样品依据", sheet.confirmation);
  for (const item of sheet.items) {
    if (y < 236) start();
    const first = page!,
      top = y;
    page!.drawLine({ start: { x: 36, y }, end: { x: 559, y }, color: rgb(0.8, 0.85, 0.91), thickness: 1 });
    if (item.image) await picture(item.image, false, 36, y - 14, 158, 150);
    else text("未附款图", 86, y - 84, 10, muted);
    y -= 27;
    field("款号", item.code, 213, 14);
    field("分配数量", item.qty + " 件", 213, 13);
    field("规格", item.spec, 213);
    field("颜色配比", item.colors, 213);
    field("单款工艺", item.craft, 213);
    y = first === page! ? Math.min(y - 10, top - 180) : y - 10;
  }
  for (const [i, key] of sheet.drawings.entries()) {
    start();
    text("生产工艺图   " + (i + 1), 36, y, 14);
    await picture(key, true, 36, y - 24, 523, 640);
  }
  return pdf.save();
}
