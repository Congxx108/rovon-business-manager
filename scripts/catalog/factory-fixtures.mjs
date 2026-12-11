import sharp from 'sharp';
// Explicit geometry fixtures for layout checks. These are not product photographs or catalog evidence.
export async function testBagImages() {
  const styles = [
    '<path d="M90 210 Q75 210 70 260 L55 420 Q65 455 110 460 H650 Q700 450 700 420 L670 255 Q660 210 620 210 Z"/><path d="M280 210 V115 Q380 40 480 115 V210 M330 210 V125 Q380 85 430 125 V210"/><path d="M100 285 H645 M265 215 V450 M490 215 V450 M90 350 H250 V430 H90 Z"/>',
    '<path d="M125 215 Q80 230 70 335 Q70 430 125 450 H635 Q690 435 690 335 Q690 235 635 215 Z"/><path d="M265 215 V110 Q380 55 495 110 V215 M315 215 V135 Q380 100 445 135 V215 M550 230 Q610 335 550 435 M585 280 V385"/><path d="M90 335 H530 M240 215 V450 M510 215 V450"/>',
    '<path d="M85 250 Q100 205 150 195 H620 Q665 215 670 260 L690 435 Q665 465 625 465 H130 Q85 450 70 420 Z"/><path d="M250 210 V115 Q375 45 495 115 V210 M300 210 V140 Q380 100 445 140 V210 M95 315 H650 M150 340 H615 V440 H150 Z M240 210 V460 M515 210 V460"/>',
    '<path d="M100 230 Q110 200 145 200 H615 Q655 210 670 250 L690 420 Q660 465 625 465 H130 Q80 455 70 415 Z"/><path d="M260 210 V110 Q375 50 490 110 V210 M310 210 V130 Q375 100 440 130 V210 M115 300 H620 M115 335 H620 V420 H115 Z M220 200 V460 M530 200 V460"/>'
  ];
  return Promise.all(styles.map(async (shape,i)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="690" viewBox="0 0 760 580"><rect width="760" height="580" fill="#f5f6f6"/><g fill="${['#343d46','#414347','#4b4e52','#343f48'][i]}" stroke="#101b23" stroke-width="7" stroke-linejoin="round">${shape}</g><text x="380" y="535" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#647888">TEST GEOMETRY ${i+1} · NOT A PRODUCT PHOTO</text></svg>`)).png().toBuffer()));
}
export async function testTemplate(category,slot,index) {
  const tones=['#1E6375','#936048','#526649'],bg=tones[index];
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600"><rect width="1200" height="1600" fill="${bg}"/><rect x="28" y="28" width="1144" height="1544" fill="none" stroke="white" stroke-width="3"/><text x="600" y="380" text-anchor="middle" fill="white" font-size="65" font-family="sans-serif">TEST TEMPLATE</text><text x="600" y="720" text-anchor="middle" fill="white" font-size="76" font-family="sans-serif">${category}</text><text x="600" y="860" text-anchor="middle" fill="white" font-size="68" font-family="sans-serif">${slot}</text><text x="600" y="1200" text-anchor="middle" fill="white" font-size="26" font-family="sans-serif">Entire page artwork · no automatic overlay</text><text x="600" y="1480" text-anchor="middle" fill="white" font-size="22" font-family="sans-serif">High resolution small-text check 1200 × 1600</text></svg>`)).png().toBuffer();
}
