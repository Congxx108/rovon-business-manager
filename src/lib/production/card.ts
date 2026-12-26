export function downloadConfirmation(message: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  const ctx = canvas.getContext("2d")!;
  const font = "32px Arial, sans-serif";
  ctx.font = font;
  const lines: string[] = [];
  for (const paragraph of message.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (ctx.measureText(line + word).width > 832) {
        lines.push(line);
        line = "";
      }
      for (const ch of word) {
        if (ctx.measureText(line + ch).width > 832) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    lines.push(line);
  }
  canvas.height = 240 + lines.length * 52;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 960, canvas.height);
  ctx.fillStyle = "#112e54";
  ctx.fillRect(0, 0, 960, 116);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 38px Arial";
  ctx.fillText("ROVON    /    CONFIRMATION", 64, 73);
  ctx.fillStyle = "#112e54";
  ctx.font = font;
  lines.forEach((l, i) => ctx.fillText(l, 64, 201 + i * 52));
  const a = document.createElement("a");
  a.href = canvas.toDataURL();
  a.download = "ROVON-confirmation.png";
  a.click();
}
