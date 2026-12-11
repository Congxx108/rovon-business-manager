import { NEUTRAL_THEME } from '@/lib/catalog/factoryAppearance';
import { ink, textLines } from '@/lib/catalog/factoryBody';
import { currencyDescriptionLines } from '@/lib/catalog/factoryCurrencies';

// Plan the directory before body pagination so links use final physical pages.
export function planCombinedContents(plan, settings, fonts, date) {
  const draw = (text, x, top, size = 10, width = 520, font = fonts.regular, hex = NEUTRAL_THEME.secondary) => {
    const lines = textLines(font, text, size, width);
    return { lines, x, top, size, font, hex, height: lines.length * size * 1.45 };
  };
  const pages = [{ text: [], entries: [] }];
  const title = () => draw('COLLECTION CONTENTS', 40, 745, 22, 520, fonts.bold, NEUTRAL_THEME.text);
  pages[0].text.push(title());
  let y = 692;
  for (const info of ['ROVON Wholesale Collection', ...currencyDescriptionLines(settings.currencyPlan,date), ...(settings.moq ? [`Minimum order quantity: ${settings.moq} pcs.`] : []), ...(settings.whatsapp ? [`WhatsApp: ${settings.whatsapp}`] : []), ...(settings.email ? [`Email: ${settings.email}`] : []), 'Color dots are representative. Confirm actual colors before ordering.']) {
    const line = draw(info, 40, y); pages[0].text.push(line); y -= line.height + 9;
  }
  y = Math.min(y - 25, 520);
  if (y < 180) throw new Error('合册目录说明过长，请缩短联系方式或采购说明。');
  const groups = [];
  for (const c of plan) {
    const last = groups.at(-1);
    if (last?.category.key === c.category.key) last.chapters.push(c);
    else groups.push({ category: c.category, chapters: [c] });
  }
  for (const group of groups) {
    const heading = draw(group.category.en, 40, y, 16, 520, fonts.bold, NEUTRAL_THEME.text);
    const required = heading.height + 12 + 60;
    if (y - required < 85) {
      pages.push({ text: [title(), draw('CONTINUED', 40, 708, 9)], entries: [] }); y = 675;
    }
    let current = pages.at(-1);
    current.text.push({ ...heading, top: y }); y -= heading.height + 12;
    for (const c of group.chapters) {
      let row = draw(`${String(c.chapterNumber).padStart(2, '0')}   ${c.material.en}`, 48, y, 12, 360, fonts.bold, settings.materialThemes[c.material.key].accent);
      const height = Math.max(38, row.height + 22);
      if (y - height < 85) {
        pages.push({ text: [title(), draw('CONTINUED', 40, 708, 9)], entries: [] }); current = pages.at(-1); y = 675;
        current.text.push({ ...heading, top: y }); y -= heading.height + 12;
        row = { ...row, top: y };
      }
      current.text.push(row, draw(`${c.items.length} styles`, 48, y - row.height - 2, 8.5));
      c.linkRect = [40, y - height + 5, 565, y + 3]; c.tocPageIndex = pages.length - 1;
      current.entries.push({ chapter: c, top: y }); y -= height;
    }
    y -= 18;
  }
  return pages;
}

export function drawCombinedContents(page, layout, fonts, pageNumber, total, testData) {
  for (const line of layout.text) for (const [i, text] of line.lines.entries()) page.drawText(text, { x: line.x, y: line.top - line.size - i * line.size * 1.45, size: line.size, font: line.font, color: ink(line.hex) });
  for (const { chapter, top } of layout.entries) {
    page.drawText(String(chapter.startPage).padStart(2, '0'), { x: 520, y: top - 12, size: 12, font: fonts.bold, color: ink(NEUTRAL_THEME.text) });
    page.drawLine({ start: { x: 40, y: chapter.linkRect[1] }, end: { x: 560, y: chapter.linkRect[1] }, thickness: .5, color: ink(NEUTRAL_THEME.divider) });
  }
  page.drawText(testData ? 'TEST DATA - NOT FOR CUSTOMERS' : 'Shipping not included.', { x: 40, y: 39.5, size: 8.5, font: fonts.regular, color: ink(NEUTRAL_THEME.secondary) });
  page.drawText(`${String(pageNumber).padStart(2, '0')} / ${total}`, { x: 520, y: 39.5, size: 8.5, font: fonts.regular, color: ink(NEUTRAL_THEME.secondary) });
}
