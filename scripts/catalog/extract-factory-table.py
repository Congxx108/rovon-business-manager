"""Read a product table without changing the source workbook. Use bundled Python."""
import hashlib
import json
import sys
from pathlib import Path
import openpyxl

source, output = map(Path, sys.argv[1:3])
book = openpyxl.load_workbook(source, read_only=True, data_only=False)
sheet = book.worksheets[0]
expected = ["品类", "货号", "材质", "价格", "尺寸（L*W*H)", "重量(KG)", "颜色", "产品名称"]
assert [c.value for c in next(sheet.iter_rows(max_row=1))][:8] == expected, "Unexpected columns"
rows = []
for cells in sheet.iter_rows(min_row=2):
    if not any(c.value is not None for c in cells):
        continue
    assert not any(c.data_type == "f" for c in cells), f"Formula requires review at row {cells[0].row}"
    assert not any(c.value is not None for c in cells[8:]), f"Additional columns require review at row {cells[0].row}"
    rows.append(dict(zip(["category", "sku", "material", "price", "size", "weight", "colors", "title"], [c.value for c in cells[:8]]), row=cells[0].row))
result = {"source": str(source), "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(), "sheet": sheet.title, "currency": "CNY", "dimensionUnit": "cm", "weightUnit": "kg", "rows": rows}
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"rows": len(rows), "sourceSha256": result["sourceSha256"]}))
