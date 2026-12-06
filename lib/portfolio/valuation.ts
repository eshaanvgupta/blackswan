import type { Portfolio, PortfolioPosition, PortfolioValuation, PortfolioValuationRow, DataAttribution } from "@/lib/types";

export function valuatePortfolio(
  portfolio: Portfolio,
  livePrices?: Record<string, number | null | undefined>,
  liveLiquidity?: Record<string, number | null | undefined>,
  attributions?: Record<string, DataAttribution>
): PortfolioValuation {
  const rawRows: Omit<PortfolioValuationRow, "weight">[] = [];
  let investedValueUsd = 0;
  let unpricedCount = 0;
  const quantityValue = portfolio.positions.filter((p) => p.inputMode === "quantity")
    .reduce((sum, p) => sum + Math.max(0, p.quantity) * Math.max(0, livePrices?.[p.assetId] ?? p.currentPrice ?? 0), 0);
  const weightTotal = portfolio.positions.filter((p) => p.inputMode === "weight")
    .reduce((sum, p) => sum + Math.max(0, p.targetWeight), 0);
  const requestedWeightCapital = Math.max(0, portfolio.capitalUsd) * weightTotal;
  const availableWeightCapital = Math.max(0, portfolio.capitalUsd - portfolio.cashUsd - quantityValue);
  const budgetScale = requestedWeightCapital > 0 ? Math.min(1, availableWeightCapital / requestedWeightCapital) : 1;

  for (const pos of portfolio.positions) {
    const livePrice = livePrices?.[pos.assetId];
    const priceUsd =
      livePrice !== undefined && livePrice !== null && Number.isFinite(livePrice)
        ? livePrice
        : pos.currentPrice;
    const isPriced = priceUsd !== null && Number.isFinite(priceUsd) && priceUsd >= 0;

    let quantity = pos.quantity;
    let valueUsd = 0;

    if (pos.inputMode === "weight") {
      const targetUsd = Math.max(0, portfolio.capitalUsd) * Math.max(0, pos.targetWeight) * budgetScale;
      if (isPriced && priceUsd > 0) {
        const fixed = portfolio.rebalancingMode !== "constant_weight" && pos.quantity > 0;
        quantity = fixed ? pos.quantity : targetUsd / priceUsd;
        valueUsd = quantity * priceUsd;
      } else {
        quantity = 0;
        valueUsd = 0;
      }
    } else {
      quantity = Math.max(0, pos.quantity);
      valueUsd = isPriced ? quantity * priceUsd : 0;
    }

    if (!isPriced) {
      unpricedCount += 1;
    } else {
      investedValueUsd += valueUsd;
    }

    const realizedPnlUsd =
      isPriced &&
      pos.acquisitionPrice !== null &&
      pos.acquisitionPrice !== undefined &&
      Number.isFinite(pos.acquisitionPrice)
        ? (priceUsd - pos.acquisitionPrice) * quantity
        : null;

    const liq = liveLiquidity?.[pos.assetId] ?? pos.dexLiquidityUsd ?? null;

    rawRows.push({
      attribution: attributions?.[pos.assetId] ?? (pos.currentPrice !== null ? {
        assetId: pos.assetId, source: "user_input", retrievedAt: portfolio.updatedAt,
        observationAt: null, currency: "usd", freshness: "cached",
      } : undefined),
      positionId: pos.id,
      assetId: pos.assetId,
      symbol: pos.symbol,
      name: pos.name,
      assetClass: pos.assetClass,
      quantity,
      priceUsd: isPriced ? priceUsd : null,
      valueUsd,
      isPriced,
      realizedPnlUsd,
      dexLiquidityUsd: liq,
    });
  }

  const unpricedExtra = portfolio.unpricedHoldings?.length ?? 0;
  const totalUnpricedCount = unpricedCount + unpricedExtra;
  const cashUsd = Math.max(0, portfolio.cashUsd);
  const totalPricedValueUsd = investedValueUsd + cashUsd;

  let stablecoinValue = cashUsd;
  let solanaValue = 0;
  let longTailValue = 0;

  const rows: PortfolioValuationRow[] = rawRows.map((r) => {
    const weight = totalPricedValueUsd > 0 ? r.valueUsd / totalPricedValueUsd : 0;
    if (r.assetClass === "stablecoin") stablecoinValue += r.valueUsd;
    if (r.assetClass === "solana" || r.assetClass === "long_tail") solanaValue += r.valueUsd;
    if (r.assetClass === "long_tail") longTailValue += r.valueUsd;
    return { ...r, weight };
  });

  const cashWeight = totalPricedValueUsd > 0 ? cashUsd / totalPricedValueUsd : 0;
  let hhi = cashWeight * cashWeight;
  for (const r of rows) {
    hhi += r.weight * r.weight;
  }

  return {
    portfolioId: portfolio.id,
    totalPricedValueUsd,
    investedValueUsd,
    cashUsd,
    unpricedCount: totalUnpricedCount,
    valuationComplete: totalUnpricedCount === 0,
    rows,
    stablecoinExposure: totalPricedValueUsd > 0 ? stablecoinValue / totalPricedValueUsd : 0,
    solanaExposure: totalPricedValueUsd > 0 ? solanaValue / totalPricedValueUsd : 0,
    longTailExposure: totalPricedValueUsd > 0 ? longTailValue / totalPricedValueUsd : 0,
    hhiConcentration: hhi,
    effectiveAssets: hhi > 1e-12 ? 1 / hhi : 0,
  };
}

export function sanitizeCsvImportString(val: string): string {
  const trimmed = val.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return trimmed.replace(/^[=+\-@\t\r]+/, "");
  }
  return trimmed;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
      continue;
    }
    if (closedQuote && ![",", "\n", "\r", " ", "\t"].includes(char)) {
      throw new Error("Invalid CSV text after closing quote.");
    }
    if (char === '"') {
      if (cell.trim()) throw new Error("Invalid CSV quote placement.");
      quoted = true;
    } else if (char === ",") {
      row.push(cell.trim()); cell = ""; closedQuote = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = ""; closedQuote = false;
      if (row.some(Boolean)) rows.push(row);
      row = [];
      if (rows.length > 101) throw new Error("CSV exceeds the 100-position limit.");
    } else if (!closedQuote) cell += char;
  }
  if (quoted) throw new Error("Unclosed quoted CSV field.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function parsePortfolioCsvImport(csvText: string): {
  positions: PortfolioPosition[];
  errors: string[];
} {
  let lines: string[][];
  try { lines = parseCsvRows(csvText); }
  catch (error) { return { positions: [], errors: [error instanceof Error ? error.message : "Invalid CSV"] }; }

  if (lines.length < 2 || lines.length > 101) {
    return {
      positions: [],
      errors: ["CSV must include a header row and 1 to 100 asset rows."],
    };
  }

  const header = lines[0]!
    .map((h) => h.trim().replace(/^\uFEFF/, "").toLowerCase());

  const idxAsset = header.findIndex((h) => h === "assetid" || h === "asset_id" || h === "id");
  const idxSymbol = header.findIndex((h) => h === "symbol");
  const idxName = header.findIndex((h) => h === "name");
  const idxQty = header.findIndex((h) => h === "quantity" || h === "amount");
  const idxWeight = header.findIndex((h) => h === "weight" || h === "allocation");
  const idxClass = header.findIndex((h) => h === "assetclass" || h === "asset_class");
  const idxAcq = header.findIndex((h) => h === "acquisitionprice" || h === "cost_basis");

  if (idxAsset < 0 || (idxQty < 0 && idxWeight < 0)) {
    return {
      positions: [],
      errors: ["CSV header requires 'assetId' and either 'quantity' or 'weight' columns."],
    };
  }

  const positions: PortfolioPosition[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]!;
    if (cols.length !== header.length) {
      errors.push(`Row ${i + 1}: expected ${header.length} columns, received ${cols.length}.`);
      continue;
    }
    const assetId = sanitizeCsvImportString(cols[idxAsset] ?? "").toLowerCase();
    if (!/^[a-z0-9:-]+$/.test(assetId)) {
      errors.push(`Row ${i + 1}: invalid assetId "${cols[idxAsset] ?? ""}"`);
      continue;
    }

    const rawQty = idxQty >= 0 ? cols[idxQty] ?? "" : "";
    const rawWeight = idxWeight >= 0 ? cols[idxWeight] ?? "" : "";
    const qty = rawQty ? Number(rawQty) : 0;
    const weight = rawWeight ? Number(rawWeight) : 0;
    if ((rawQty && (!Number.isFinite(qty) || qty < 0 || qty > 1e12)) ||
        (rawWeight && (!Number.isFinite(weight) || weight < 0 || weight > 100))) {
      errors.push(`Row ${i + 1}: invalid quantity/weight`);
      continue;
    }
    const useWeight = idxWeight >= 0 && (!Number.isFinite(qty) || qty <= 0) && Number.isFinite(weight) && weight > 0;
    if (!useWeight && (!Number.isFinite(qty) || qty < 0)) {
      errors.push(`Row ${i + 1}: invalid quantity/weight`);
      continue;
    }

    const rawClass = (idxClass >= 0 ? cols[idxClass] : "other") as PortfolioPosition["assetClass"];
    const validClasses = new Set(["major", "solana", "stablecoin", "long_tail", "tokenized", "other"]);
    if (!validClasses.has(rawClass)) { errors.push(`Row ${i + 1}: invalid asset class.`); continue; }
    const assetClass = rawClass;

    const acq = idxAcq >= 0 && cols[idxAcq] ? Number(cols[idxAcq]) : null;
    if (acq !== null && (!Number.isFinite(acq) || acq < 0)) { errors.push(`Row ${i + 1}: invalid acquisition price.`); continue; }

    positions.push({
      id: `imp-${i}-${assetId}`,
      assetId,
      symbol: sanitizeCsvImportString(cols[idxSymbol] ?? assetId).toUpperCase().slice(0, 16),
      name: sanitizeCsvImportString(cols[idxName] ?? assetId).slice(0, 64),
      inputMode: useWeight ? "weight" : "quantity",
      quantity: useWeight ? 0 : qty,
      targetWeight: useWeight ? (weight > 1 ? weight / 100 : weight) : 0,
      currentPrice: null,
      isPriced: false,
      assetClass,
      acquisitionPrice: acq !== null && Number.isFinite(acq) && acq >= 0 ? acq : null,
    });
  }

  return { positions, errors };
}
