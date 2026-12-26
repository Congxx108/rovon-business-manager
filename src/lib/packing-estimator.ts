export type PackingEstimatorLine = {
  id: string;
  label: string;
  cartons: number;
  pcsPerCarton: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  grossKgPerCarton: number;
  netKgPerCarton: number;
};

export type ContainerSpec = {
  code: "20GP" | "40GP" | "40HQ";
  label: string;
  internalSizeText: string;
  usableCbm: number;
  maxPayloadKg: number;
};

export const CONTAINER_SPECS: readonly ContainerSpec[] = [
  {
    code: "20GP",
    label: "20GP 小柜",
    internalSizeText: "5.89 × 2.35 × 2.39 m",
    usableCbm: 28,
    maxPayloadKg: 21500,
  },
  {
    code: "40GP",
    label: "40GP 平柜",
    internalSizeText: "12.03 × 2.35 × 2.39 m",
    usableCbm: 58,
    maxPayloadKg: 26500,
  },
  {
    code: "40HQ",
    label: "40HQ 高柜",
    internalSizeText: "12.03 × 2.35 × 2.69 m",
    usableCbm: 68,
    maxPayloadKg: 26500,
  },
] as const;

export type PackingLineSummary = {
  id: string;
  label: string;
  cartons: number;
  totalPcs: number;
  unitCbm: number;
  totalCbm: number;
  totalGrossKg: number;
  totalNetKg: number;
};

export type ContainerLoadFit = {
  code: ContainerSpec["code"];
  label: string;
  usableCbm: number;
  maxPayloadKg: number;
  volumePct: number;
  weightPct: number;
  effectivePct: number;
  fitsSingle: boolean;
  containersNeeded: number;
};

export type PackingEstimateResult = {
  lines: PackingLineSummary[];
  totalCartons: number;
  totalPcs: number;
  totalCbm: number;
  totalGrossKg: number;
  totalNetKg: number;
  airVolumetricKg167: number;
  expressVolumetricKg200: number;
  containers: ContainerLoadFit[];
  recommendation: string;
  issues: string[];
};

function round(value: number, decimals: number) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function positive(value: number) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function packingInputIssues(lines: PackingEstimatorLine[]) {
  if (lines.filter(line => line.cartons > 0).length > 20) return ["一次最多可带入 20 组箱规，请拆分核对"];
  return lines.flatMap((line, index) => {
    if (line.cartons === 0) return [];
    const label = line.label.trim() || `箱型 ${index + 1}`;
    const issues: string[] = [];
    if (!Number.isSafeInteger(line.cartons) || line.cartons < 0) issues.push(`${label}的箱数须为正整数`);
    if (![line.lengthCm, line.widthCm, line.heightCm].every(positive)) issues.push(`${label}的长、宽、高都须大于 0`);
    if (line.grossKgPerCarton < 0 || line.netKgPerCarton < 0 || line.netKgPerCarton > line.grossKgPerCarton) {
      issues.push(`${label}的净重须介于 0 和毛重之间`);
    }
    return issues;
  });
}

export function estimatePackingLoad(lines: PackingEstimatorLine[]): PackingEstimateResult {
  const issues = packingInputIssues(lines);
  let rawCbm = 0;
  let rawGrossKg = 0;
  let rawNetKg = 0;
  const summaries: PackingLineSummary[] = lines.map((line) => {
    const cartons = Math.floor(positive(line.cartons));
    const pcsPerCarton = Math.floor(positive(line.pcsPerCarton));
    const l = positive(line.lengthCm);
    const w = positive(line.widthCm);
    const h = positive(line.heightCm);
    const gross = positive(line.grossKgPerCarton);
    const net = positive(line.netKgPerCarton);
    const unitCbm = (l * w * h) / 1_000_000;
    rawCbm += unitCbm * cartons;
    rawGrossKg += gross * cartons;
    rawNetKg += net * cartons;
    return {
      id: line.id,
      label: line.label.trim() || "未命名箱型",
      cartons,
      totalPcs: cartons * pcsPerCarton,
      unitCbm: round(unitCbm, 4),
      totalCbm: round(unitCbm * cartons, 3),
      totalGrossKg: round(gross * cartons, 2),
      totalNetKg: round(net * cartons, 2),
    };
  });

  const totalCartons = summaries.reduce((s, r) => s + r.cartons, 0);
  const totalPcs = summaries.reduce((s, r) => s + r.totalPcs, 0);
  const totalCbm = round(rawCbm, 3);
  const totalGrossKg = round(rawGrossKg, 2);
  const totalNetKg = round(rawNetKg, 2);

  // Air freight volumetric weight = CBM * 167 (1/6000); Express = CBM * 200 (1/5000)
  const airVolumetricKg167 = round(totalCbm * 167, 1);
  const expressVolumetricKg200 = round(totalCbm * 200, 1);

  const containers: ContainerLoadFit[] = CONTAINER_SPECS.map((spec) => {
    const volumeRatio = rawCbm / spec.usableCbm;
    const weightRatio = rawGrossKg / spec.maxPayloadKg;
    const loadRatio = Math.max(volumeRatio, weightRatio);
    const volumePct = round(volumeRatio * 100, 1);
    const weightPct = round(weightRatio * 100, 1);
    const effectivePct = Math.max(volumePct, weightPct);
    const containersNeeded = Math.ceil(loadRatio);
    return {
      code: spec.code,
      label: spec.label,
      usableCbm: spec.usableCbm,
      maxPayloadKg: spec.maxPayloadKg,
      volumePct,
      weightPct,
      effectivePct,
      fitsSingle: loadRatio > 0 && loadRatio <= 1,
      containersNeeded,
    };
  });

  const recommendation = issues.length
    ? "请修正下方箱规后再估算装载方案。"
    : recommendShippingMode(rawCbm, rawGrossKg, containers);

  return {
    lines: summaries,
    totalCartons,
    totalPcs,
    totalCbm,
    totalGrossKg,
    totalNetKg,
    airVolumetricKg167,
    expressVolumetricKg200,
    containers,
    recommendation,
    issues,
  };
}

function recommendShippingMode(
  totalCbm: number,
  totalGrossKg: number,
  containers: ContainerLoadFit[],
) {
  if (totalCbm <= 0 && totalGrossKg <= 0) {
    return "请输入箱数和外箱尺寸以估算体积与装柜比例。";
  }
  const c20 = containers.find((c) => c.code === "20GP");
  const c40 = containers.find((c) => c.code === "40GP");
  const c40hq = containers.find((c) => c.code === "40HQ");

  if (totalCbm < 15 && (c20?.weightPct ?? 0) < 60) {
    return `建议走海运拼箱 / 货代散货（共 ${totalCbm.toFixed(3)} CBM，约占 20GP ${c20?.effectivePct ?? 0}%）。`;
  }
  if (c20?.fitsSingle) {
    return `推荐 1 × 20GP 小柜（装载率约 ${c20.effectivePct}%，余量约 ${round(c20.usableCbm - totalCbm, 2)} CBM）。`;
  }
  if (c40?.fitsSingle) {
    return `推荐 1 × 40GP 平柜（装载率约 ${c40.effectivePct}%）或 1 × 40HQ 高柜（${c40hq?.effectivePct ?? 0}%）。`;
  }
  if (c40hq?.fitsSingle) {
    return `推荐 1 × 40HQ 高柜（装载率约 ${c40hq.effectivePct}%，余量约 ${round(c40hq.usableCbm - totalCbm, 2)} CBM）。`;
  }
  return `超出单条 40HQ 装载量，预计需要 ${c40hq?.containersNeeded ?? 2} × 40HQ 高柜（总计 ${totalCbm.toFixed(3)} CBM / ${totalGrossKg} kg）。`;
}

export function formatPackingSummaryForWhatsApp(
  result: PackingEstimateResult,
  rawLines: PackingEstimatorLine[],
) {
  const rows = result.lines
    .map((summary, i) => {
      const src = rawLines[i];
      if (!summary.cartons) return null;
      const dims =
        src && src.lengthCm > 0 && src.widthCm > 0 && src.heightCm > 0
          ? `${src.lengthCm}×${src.widthCm}×${src.heightCm}cm`
          : "";
      const pcsPart = summary.totalPcs > 0 ? ` (${summary.totalPcs} pcs)` : "";
      const gwPart = summary.totalGrossKg > 0 ? `, GW ${summary.totalGrossKg}kg` : "";
      return `- ${summary.label}: ${summary.cartons} ctns${pcsPart}${dims ? `, ${dims}` : ""}, ${summary.totalCbm.toFixed(3)} CBM${gwPart}`;
    })
    .filter(Boolean);

  const header = [
    "Packing & Volume Estimate (ROVON):",
    ...rows,
    `Total: ${result.totalCartons} ctns${result.totalPcs > 0 ? ` / ${result.totalPcs} pcs` : ""} | ${result.totalCbm.toFixed(3)} CBM | GW ${result.totalGrossKg} kg${result.totalNetKg > 0 ? ` / NW ${result.totalNetKg} kg` : ""}`,
  ];
  const c20 = result.containers.find((c) => c.code === "20GP");
  const c40hq = result.containers.find((c) => c.code === "40HQ");
  if (c20 && c40hq && result.totalCbm > 0) {
    header.push(`Container Ref: 20GP ${c20.effectivePct}% | 40HQ ${c40hq.effectivePct}%`);
  }
  return header.join("\n");
}

export type HandoffPackingGroup = {
  id: string;
  label: string;
  cartons: string;
  gross_weight: string;
  net_weight: string;
  length: string;
  width: string;
  height: string;
  pcs_per_carton?: string;
};

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function cleanNumText(value: number, decimals: number) {
  if (!Number.isFinite(value) || value <= 0) return "";
  const rounded = round(value, decimals);
  return rounded > 0 ? String(rounded) : "";
}

export function encodePackingHandoff(lines: PackingEstimatorLine[]): string {
  if (packingInputIssues(lines).length) return "";
  const compact = lines
    .filter((l) => l.cartons > 0)
    .map((l) => {
      const gross = positive(l.grossKgPerCarton);
      const net = positive(l.netKgPerCarton);
      const pcs = Math.floor(positive(l.pcsPerCarton));
      return [
        l.label.trim().slice(0, 80),
        cleanNumText(Math.floor(positive(l.cartons)), 0),
        cleanNumText(gross, 3),
        cleanNumText(net, 3),
        cleanNumText(positive(l.lengthCm), 2),
        cleanNumText(positive(l.widthCm), 2),
        cleanNumText(positive(l.heightCm), 2),
        ...(pcs > 0 ? [String(pcs)] : []),
      ];
    });
  if (!compact.length) return "";
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  const encoded = bytesToBase64Url(bytes);
  return encoded.length <= 6000 ? encoded : "";
}

export function decodePackingHandoff(raw: string | null | undefined): HandoffPackingGroup[] {
  if (!raw || typeof raw !== "string" || raw.length > 6000) return [];
  try {
    const text = new TextDecoder().decode(base64UrlToBytes(raw.trim()));
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed) || parsed.length > 20) return [];
    const out: HandoffPackingGroup[] = [];
    for (const row of parsed) {
      if (!Array.isArray(row) || row.length < 7) return [];
      const [label, cartons, gross, net, length, width, height, pcsPerCarton = ""] = row.map((v) =>
        typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "",
      );
      const measures = [length, width, height];
      const weightFormat = /^\d+(?:\.\d{1,3})?$/;
      if (!/^\d+$/.test(cartons) || !Number.isSafeInteger(Number(cartons)) || Number(cartons) <= 0 ||
          measures.some(value => !/^\d+(?:\.\d{1,2})?$/.test(value) || Number(value) <= 0) ||
          [gross, net].some(value => value !== "" && !weightFormat.test(value)) || Number(net) > Number(gross)) return [];
      out.push({
        id: `calc-group-${out.length + 1}`,
        label: label.slice(0, 80) || `装箱组 ${out.length + 1}`,
        cartons: /^\d+$/.test(cartons) ? cartons : "",
        gross_weight: /^\d+(?:\.\d{1,3})?$/.test(gross) ? gross : "",
        net_weight: /^\d+(?:\.\d{1,3})?$/.test(net) ? net : "",
        length: /^\d+(?:\.\d{1,2})?$/.test(length) ? length : "",
        width: /^\d+(?:\.\d{1,2})?$/.test(width) ? width : "",
        height: /^\d+(?:\.\d{1,2})?$/.test(height) ? height : "",
        ...(/^\d+$/.test(pcsPerCarton) && Number(pcsPerCarton) > 0 ? { pcs_per_carton: pcsPerCarton } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}
