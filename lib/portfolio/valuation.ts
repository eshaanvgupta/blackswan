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

export function parsePortfolioCsvImport(csvText: string): {
  positions: PortfolioPosition[];
  errors: string[];
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2 || lines.length > 200) {
    return {
      positions: [],
      errors: ["CSV must include a header row and 1 to 199 asset rows."],
    };
  }

  const header = lines[0]!
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));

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
    const cols = lines[i]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const assetId = sanitizeCsvImportString(cols[idxAsset] ?? "").toLowerCase();
    if (!/^[a-z0-9:-]+$/.test(assetId)) {
      errors.push(`Row ${i + 1}: invalid assetId "${cols[idxAsset] ?? ""}"`);
      continue;
    }

    const qty = idxQty >= 0 ? Number(cols[idxQty] ?? 0) : 0;
    const weight = idxWeight >= 0 ? Number(cols[idxWeight] ?? 0) : 0;
    const useWeight = idxWeight >= 0 && (!Number.isFinite(qty) || qty <= 0) && Number.isFinite(weight) && weight > 0;
    if (!useWeight && (!Number.isFinite(qty) || qty < 0)) {
      errors.push(`Row ${i + 1}: invalid quantity/weight`);
      continue;
    }

    const rawClass = (idxClass >= 0 ? cols[idxClass] : "other") as PortfolioPosition["assetClass"];
    const validClasses = new Set(["major", "solana", "stablecoin", "long_tail", "tokenized", "other"]);
    const assetClass = validClasses.has(rawClass) ? rawClass : "other";

    const acq = idxAcq >= 0 && cols[idxAcq] ? Number(cols[idxAcq]) : null;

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
