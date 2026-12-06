import { jsPDF } from "jspdf";
import type {
  RiskReportPayload,
  RiskReportRecord,
} from "@/lib/types";

export const METHODOLOGY_VERSION = "blackswan-quant-v1.0.0";

function sortKeysRecursively(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysRecursively);
  }
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      const v = obj[key];
      if (v !== undefined) {
        sorted[key] = sortKeysRecursively(v);
      }
    }
    return sorted;
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return null;
  }
  return value;
}

export function canonicalizeReportPayload(payload: RiskReportPayload): string {
  return JSON.stringify(sortKeysRecursively(payload));
}

export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  const nodeCrypto = await import("node:crypto");
  return nodeCrypto.createHash("sha256").update(bytes).digest("hex");
}

export async function createRiskReportRecord(
  payload: RiskReportPayload
): Promise<RiskReportRecord> {
  const canonicalJson = canonicalizeReportPayload(payload);
  const sha256 = await computeSha256Hex(canonicalJson);
  return { payload, canonicalJson, sha256 };
}

export async function verifyRiskReportHash(record: RiskReportRecord): Promise<{
  recalculatedSha256: string;
  matchesStoredHash: boolean;
}> {
  const canonical = canonicalizeReportPayload(record.payload);
  const recalculatedSha256 = await computeSha256Hex(canonical);
  return {
    recalculatedSha256,
    matchesStoredHash: recalculatedSha256 === record.sha256 && record.canonicalJson === canonical,
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and wraps CSV cells safely.
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  let str = String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportReportToCsv(record: RiskReportRecord): string {
  const { payload, sha256 } = record;
  const lines: string[] = [];

  lines.push(["BLACKSWAN Quantitative Risk Report", payload.title].map(escapeCsvCell).join(","));
  lines.push(["Report ID", payload.id].map(escapeCsvCell).join(","));
  lines.push(["Generated At (UTC)", new Date(payload.createdAt).toISOString()].map(escapeCsvCell).join(","));
  lines.push(["SHA-256 Fingerprint", sha256].map(escapeCsvCell).join(","));
  lines.push(["Methodology Version", payload.methodologyVersion].map(escapeCsvCell).join(","));
  lines.push(["Portfolio", payload.portfolio.name].map(escapeCsvCell).join(","));
  lines.push(["Total Priced Value (USD)", payload.valuation.totalPricedValueUsd.toFixed(2)].map(escapeCsvCell).join(","));
  lines.push(["Cash Reserve (USD)", payload.valuation.cashUsd.toFixed(2)].map(escapeCsvCell).join(","));
  lines.push(["Unpriced Assets Count", payload.valuation.unpricedCount].map(escapeCsvCell).join(","));
  lines.push("");

  lines.push(["Asset ID", "Symbol", "Class", "Quantity", "Price (USD)", "Value (USD)", "Weight (%)"].map(escapeCsvCell).join(","));
  for (const row of payload.valuation.rows) {
    lines.push(
      [
        row.assetId,
        row.symbol,
        row.assetClass,
        row.quantity.toFixed(6),
        row.priceUsd !== null ? row.priceUsd.toFixed(6) : "UNPRICED",
        row.valueUsd.toFixed(2),
        (row.weight * 100).toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  if (payload.metrics) {
    lines.push("");
    lines.push(["Metric", "Value"].map(escapeCsvCell).join(","));
    lines.push(["Annualized Return (%)", (payload.metrics.annualizedReturn * 100).toFixed(2)].map(escapeCsvCell).join(","));
    lines.push(["Annualized Volatility (%)", (payload.metrics.annualizedVolatility * 100).toFixed(2)].map(escapeCsvCell).join(","));
    lines.push(["Max Drawdown (%)", (payload.metrics.maxDrawdown * 100).toFixed(2)].map(escapeCsvCell).join(","));
    lines.push(["Sharpe Ratio", payload.metrics.sharpeRatio !== null ? payload.metrics.sharpeRatio.toFixed(3) : "N/A"].map(escapeCsvCell).join(","));
    lines.push(["Sortino Ratio", payload.metrics.sortinoRatio !== null ? payload.metrics.sortinoRatio.toFixed(3) : "N/A"].map(escapeCsvCell).join(","));
    const v95 = payload.metrics.varMetrics.find((v) => v.confidence === 0.95 && v.horizonDays === 1);
    if (v95) {
      lines.push(["1d 95% Hist VaR (USD)", v95.historicalVarUsd?.toFixed(2) ?? "N/A"].map(escapeCsvCell).join(","));
      lines.push(["1d 95% Expected Shortfall (USD)", v95.expectedShortfallUsd?.toFixed(2) ?? "N/A"].map(escapeCsvCell).join(","));
    }
  }

  if (payload.crisisResult) {
    lines.push("");
    lines.push(["Crisis Scenario", payload.crisisResult.scenario.name].map(escapeCsvCell).join(","));
    lines.push(["Post-Shock MTM Value (USD)", payload.crisisResult.postShockValueUsd.toFixed(2)].map(escapeCsvCell).join(","));
    lines.push(["Recoverable Value (USD)", payload.crisisResult.recoverableValueUsd.toFixed(2)].map(escapeCsvCell).join(","));
    lines.push(["Estimated Execution Cost (USD)", payload.crisisResult.estimatedExecutionCostUsd.toFixed(2)].map(escapeCsvCell).join(","));
  }

  if (payload.monteCarloResult) {
    lines.push("");
    lines.push(["Monte Carlo Method", payload.monteCarloResult.config.method].map(escapeCsvCell).join(","));
    lines.push(["Monte Carlo Paths", payload.monteCarloResult.config.numPaths].map(escapeCsvCell).join(","));
    lines.push(["Monte Carlo Seed", payload.monteCarloResult.config.seed].map(escapeCsvCell).join(","));
    lines.push(["P5 Terminal Value (USD)", payload.monteCarloResult.p5.toFixed(2)].map(escapeCsvCell).join(","));
    lines.push(["Median Terminal Value (USD)", payload.monteCarloResult.medianTerminalValue.toFixed(2)].map(escapeCsvCell).join(","));
    lines.push(["P95 Terminal Value (USD)", payload.monteCarloResult.p95.toFixed(2)].map(escapeCsvCell).join(","));
  }

  return lines.join("\r\n");
}

export function exportReportToPdfBlob(record: RiskReportRecord): Blob {
  const { payload, sha256, attestation } = record;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  let y = 44;

  const ensureSpace = (needed = 24) => {
    if (y + needed > 790) {
      doc.addPage();
      y = 44;
    }
  };

  doc.setFillColor(16, 20, 27);
  doc.rect(0, 0, 595, 86, "F");
  doc.setTextColor(212, 174, 99);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("BLACKSWAN — QUANTITATIVE CRYPTO RISK REPORT", 36, 36);
  doc.setTextColor(241, 244, 248);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Portfolio: ${payload.portfolio.name}   |   Report: ${payload.title}`, 36, 56);
  doc.setTextColor(135, 146, 165);
  doc.setFontSize(8.5);
  doc.text(
    `Generated: ${new Date(payload.createdAt).toISOString()}   |   Methodology: ${payload.methodologyVersion}`,
    36,
    72
  );

  y = 108;
  doc.setTextColor(20, 24, 30);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("1. Report Integrity & Valuation Summary", 36, y);
  y += 16;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`SHA-256 Fingerprint: ${sha256}`, 36, y);
  y += 14;
  if (attestation) {
    doc.text(`Solana Devnet Attestation Tx: ${attestation.signature}`, 36, y);
    y += 14;
  }
  doc.text(
    `Total Priced Value: $${payload.valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}   |   Cash Buffer: $${payload.valuation.cashUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}   |   Unpriced Holdings: ${payload.valuation.unpricedCount}`,
    36,
    y
  );
  y += 22;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("2. Portfolio Holdings Reconciliation", 36, y);
  y += 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("Symbol", 36, y);
  doc.text("Class", 110, y);
  doc.text("Quantity", 190, y);
  doc.text("Price (USD)", 290, y);
  doc.text("Value (USD)", 390, y);
  doc.text("Weight", 500, y);
  y += 10;
  doc.line(36, y, 555, y);
  y += 12;

  doc.setFont("helvetica", "normal");
  for (const row of payload.valuation.rows) {
    ensureSpace(16);
    doc.text(row.symbol.slice(0, 12), 36, y);
    doc.text(row.assetClass, 110, y);
    doc.text(row.quantity.toFixed(4), 190, y);
    doc.text(row.priceUsd !== null ? `$${row.priceUsd.toFixed(4)}` : "UNPRICED", 290, y);
    doc.text(`$${row.valueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`, 390, y);
    doc.text(`${(row.weight * 100).toFixed(2)}%`, 500, y);
    y += 14;
  }

  if (payload.metrics) {
    ensureSpace(80);
    y += 12;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("3. Quantitative Risk Metrics", 36, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const m = payload.metrics;
    const v95 = m.varMetrics.find((v) => v.confidence === 0.95 && v.horizonDays === 1);
    doc.text(
      `Aligned Observations: ${m.observationsAligned} days   |   Ann. Return: ${(m.annualizedReturn * 100).toFixed(2)}%   |   Ann. Vol: ${(m.annualizedVolatility * 100).toFixed(2)}%`,
      36,
      y
    );
    y += 14;
    doc.text(
      `Max Drawdown: ${(m.maxDrawdown * 100).toFixed(2)}%   |   Sharpe: ${m.sharpeRatio?.toFixed(2) ?? "N/A"}   |   Sortino: ${m.sortinoRatio?.toFixed(2) ?? "N/A"}`,
      36,
      y
    );
    y += 14;
    if (v95) {
      doc.text(
        `1d 95% Hist VaR: $${v95.historicalVarUsd?.toLocaleString("en-US", { maximumFractionDigits: 2 }) ?? "N/A"}   |   1d 95% ES (CVaR): $${v95.expectedShortfallUsd?.toLocaleString("en-US", { maximumFractionDigits: 2 }) ?? "N/A"}`,
        36,
        y
      );
      y += 14;
    }
  }

  if (payload.crisisResult) {
    ensureSpace(70);
    y += 12;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("4. Black Swan Crisis Simulation", 36, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const c = payload.crisisResult;
    doc.text(
      `Scenario: ${c.scenario.name}   |   Post-Shock MTM: $${c.postShockValueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })} (-${(c.mtmLossPct * 100).toFixed(1)}%)`,
      36,
      y
    );
    y += 14;
    doc.text(
      `Recoverable After Exit Slippage: $${c.recoverableValueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}   |   Est. Slippage Cost: $${c.estimatedExecutionCostUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
      36,
      y
    );
    y += 14;
  }

  if (payload.monteCarloResult) {
    ensureSpace(70);
    y += 12;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("5. Stochastic Monte Carlo Outcomes", 36, y);
    y += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const mc = payload.monteCarloResult;
    doc.text(
      `Model: ${mc.config.method}   |   Paths: ${mc.config.numPaths.toLocaleString()}   |   Horizon: ${mc.config.horizonDays}d   |   Seed: ${mc.config.seed}`,
      36,
      y
    );
    y += 14;
    doc.text(
      `P5: $${mc.p5.toLocaleString("en-US", { maximumFractionDigits: 0 })}   |   Median: $${mc.medianTerminalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}   |   P95: $${mc.p95.toLocaleString("en-US", { maximumFractionDigits: 0 })}   |   ES(95%): $${mc.expectedShortfall95Usd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
      36,
      y
    );
    y += 14;
  }

  ensureSpace(60);
  y += 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("Data Attribution & Methodology Disclosures", 36, y);
  y += 14;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(
    "Market data powered by CoinGecko API. On-chain token & account data via Solana RPC. All simulations and stress tests reflect explicit modeling assumptions and do not guarantee future performance.",
    36,
    y,
    { maxWidth: 520 }
  );

  return doc.output("blob");
}
