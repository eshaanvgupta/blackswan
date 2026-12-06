import type {
  AssetRiskContribution,
  PricePoint,
  QuantitativeMetrics,
  VarHorizonMetric,
} from "@/lib/types";
import {
  computeCovarianceMatrix,
  covarianceToCorrelation,
  mean,
  normalInv,
  normalPdf,
  portfolioVariance,
  quantileSorted,
  sampleStdDev,
} from "@/lib/quantitative/math";

export interface AlignedPriceMatrix {
  timestamps: number[]; // UTC midnight timestamps (ascending)
  assetIds: string[];
  prices: number[][]; // [T][N]
  missingObservationsFlagged: number;
  warnings: string[];
}

export function alignAssetPriceSeries(
  seriesByAsset: Record<string, PricePoint[]>,
  assetOrder: string[]
): AlignedPriceMatrix {
  const warnings: string[] = [];
  const activeAssets = assetOrder.filter((id) => (seriesByAsset[id]?.length ?? 0) >= 2);
  if (activeAssets.length === 0) {
    return {
      timestamps: [],
      assetIds: [],
      prices: [],
      missingObservationsFlagged: 0,
      warnings: ["No assets have sufficient historical price observations."],
    };
  }

  const excluded = assetOrder.filter((id) => !activeAssets.includes(id));
  if (excluded.length) warnings.push("Missing price history for " + excluded.join(", ") + ". Whole-portfolio analysis is unavailable.");

  const dailyMaps = new Map<string, Map<number, number>>();
  const allDayCounts = new Map<number, number>();

  for (const id of activeAssets) {
    const dayMap = new Map<number, number>();
    const pts = [...(seriesByAsset[id] ?? [])].sort((a, b) => a.timestamp - b.timestamp);
    for (const p of pts) {
      if (!Number.isFinite(p.price) || p.price <= 0) continue;
      const dayTs = Math.floor(p.timestamp / 86_400_000) * 86_400_000;
      dayMap.set(dayTs, p.price);
    }
    dailyMaps.set(id, dayMap);
    for (const dayTs of dayMap.keys()) {
      allDayCounts.set(dayTs, (allDayCounts.get(dayTs) ?? 0) + 1);
    }
  }

  const commonDays: number[] = [];
  let missingCount = 0;
  for (const [dayTs, count] of allDayCounts.entries()) {
    if (count === activeAssets.length) {
      commonDays.push(dayTs);
    } else {
      missingCount += 1;
    }
  }
  commonDays.sort((a, b) => a - b);
  let segmentStart = 0;
  for (let i = 1; i < commonDays.length; i++) {
    if (commonDays[i]! - commonDays[i - 1]! !== 86_400_000) segmentStart = i;
  }
  if (segmentStart > 0) {
    missingCount += segmentStart;
    commonDays.splice(0, segmentStart);
    warnings.push("Analysis uses the most recent contiguous daily interval. Earlier intervals separated by gaps are excluded.");
  }

  if (missingCount > 0) {
    warnings.push(
      `${missingCount} calendar day(s) lacked full asset coverage and were excluded rather than forward-filled.`
    );
  }

  const prices = commonDays.map((dayTs) =>
    activeAssets.map((id) => dailyMaps.get(id)!.get(dayTs)!)
  );

  return {
    timestamps: commonDays,
    assetIds: activeAssets,
    prices,
    missingObservationsFlagged: missingCount,
    warnings,
  };
}

export function computeArithmeticAndLogReturns(prices: readonly (readonly number[])[]): {
  arithmetic: number[][];
  logarithmic: number[][];
} {
  const T = prices.length;
  const N = prices[0]?.length ?? 0;
  if (T < 2 || N === 0) return { arithmetic: [], logarithmic: [] };

  const arithmetic: number[][] = [];
  const logarithmic: number[][] = [];
  for (let t = 1; t < T; t++) {
    const prev = prices[t - 1]!;
    const curr = prices[t]!;
    const aRow = new Array<number>(N);
    const lRow = new Array<number>(N);
    for (let i = 0; i < N; i++) {
      const p0 = prev[i]!;
      const p1 = curr[i]!;
      aRow[i] = p0 > 0 ? p1 / p0 - 1 : 0;
      lRow[i] = p0 > 0 && p1 > 0 ? Math.log(p1 / p0) : 0;
    }
    arithmetic.push(aRow);
    logarithmic.push(lRow);
  }
  return { arithmetic, logarithmic };
}

export function computeRiskContributions(
  assetIds: readonly string[],
  symbols: readonly string[],
  weights: readonly number[],
  covDaily: readonly (readonly number[])[],
  annualizationDays: number
): AssetRiskContribution[] {
  const n = weights.length;
  if (n === 0) return [];
  const portVarDaily = portfolioVariance(weights, covDaily);
  const portVolDaily = Math.sqrt(portVarDaily);
  const sqrtAnn = Math.sqrt(annualizationDays);
  const portVolAnnual = portVolDaily * sqrtAnn;

  return assetIds.map((id, i) => {
    let covW = 0;
    for (let j = 0; j < n; j++) {
      covW += (covDaily[i]?.[j] ?? 0) * weights[j]!;
    }
    const mrcAnnual = portVolDaily > 1e-14 ? (covW / portVolDaily) * sqrtAnn : 0;
    const crcAnnual = weights[i]! * mrcAnnual;
    const prc = portVolAnnual > 1e-14 ? crcAnnual / portVolAnnual : 0;
    const standaloneVolAnnual = Math.sqrt(Math.max(0, covDaily[i]?.[i] ?? 0)) * sqrtAnn;
    return {
      assetId: id,
      symbol: symbols[i] ?? id.toUpperCase(),
      weight: weights[i]!,
      marginalRiskContribution: mrcAnnual,
      componentRiskContribution: crcAnnual,
      percentageRiskContribution: prc,
      standaloneVolAnnual,
    };
  });
}

function computeHorizonLosses(
  dailyPortfolioReturns: readonly number[],
  horizonDays: number
): number[] {
  const T = dailyPortfolioReturns.length;
  if (T < horizonDays) return [];
  const losses: number[] = [];
  for (let start = 0; start <= T - horizonDays; start++) {
    let eq = 1;
    for (let k = 0; k < horizonDays; k++) {
      eq *= 1 + dailyPortfolioReturns[start + k]!;
    }
    losses.push(-(eq - 1));
  }
  return losses;
}

export function computeVarAndEsMatrix(
  dailyPortfolioReturns: readonly number[],
  portfolioValueUsd: number,
  meanDaily: number,
  volDaily: number,
  mcTerminalReturnsByHorizon?: Partial<Record<1 | 7 | 30 | 90, number[]>>
): VarHorizonMetric[] {
  const confidences: (0.9 | 0.95 | 0.99)[] = [0.9, 0.95, 0.99];
  const horizons: (1 | 7 | 30 | 90)[] = [1, 7, 30, 90];
  const results: VarHorizonMetric[] = [];

  for (const h of horizons) {
    const horizonLosses = computeHorizonLosses(dailyPortfolioReturns, h);
    const sortedLosses = [...horizonLosses].sort((a, b) => a - b);
    const mcReturns = mcTerminalReturnsByHorizon?.[h];
    const sortedMcLosses = mcReturns
      ? mcReturns.map((r) => -r).sort((a, b) => a - b)
      : null;

    for (const conf of confidences) {
      const z = normalInv(conf);
      const tailProb = 1 - conf;
      const sqrtH = Math.sqrt(h);

      let historicalVarPct: number | null = null;
      let expectedShortfallPct: number | null = null;
      if (sortedLosses.length >= 10) {
        historicalVarPct = Math.max(0, quantileSorted(sortedLosses, conf));
        const tail = sortedLosses.filter((l) => l >= historicalVarPct!);
        expectedShortfallPct = tail.length > 0 ? Math.max(historicalVarPct, mean(tail)) : historicalVarPct;
      }

      const parametricVarPct =
        dailyPortfolioReturns.length >= 2
          ? Math.max(0, -(h * meanDaily - z * sqrtH * volDaily))
          : null;
      const parametricEsPct =
        dailyPortfolioReturns.length >= 2
          ? Math.max(0, -(h * meanDaily - sqrtH * volDaily * (normalPdf(z) / tailProb)))
          : null;

      let monteCarloVarPct: number | null = null;
      if (sortedMcLosses && sortedMcLosses.length >= 20) {
        monteCarloVarPct = Math.max(0, quantileSorted(sortedMcLosses, conf));
      }

      results.push({
        confidence: conf,
        horizonDays: h,
        historicalVarPct,
        historicalVarUsd: historicalVarPct !== null ? historicalVarPct * portfolioValueUsd : null,
        parametricVarPct,
        parametricVarUsd: parametricVarPct !== null ? parametricVarPct * portfolioValueUsd : null,
        monteCarloVarPct,
        monteCarloVarUsd: monteCarloVarPct !== null ? monteCarloVarPct * portfolioValueUsd : null,
        expectedShortfallPct,
        expectedShortfallUsd:
          expectedShortfallPct !== null ? expectedShortfallPct * portfolioValueUsd : null,
        parametricEsPct,
      });
    }
  }
  return results;
}

export function computeQuantitativeMetrics(options: {
  seriesByAsset: Record<string, PricePoint[]>;
  assetIds: string[];
  symbols: string[];
  weights: number[]; // Normalized portfolio weights matching assetIds (excluding cash if any)
  cashWeight?: number;
  portfolioValueUsd: number;
  benchmarkSeries?: PricePoint[];
  riskFreeRateAnnual?: number;
  annualizationDays?: number;
}): QuantitativeMetrics {
  const annualizationDays = options.annualizationDays ?? 365;
  const riskFreeRateAnnual = options.riskFreeRateAnnual ?? 0.04;
  const cashWeight = Math.max(0, options.cashWeight ?? 0);

  const aligned = alignAssetPriceSeries(options.seriesByAsset, options.assetIds);
  const warnings = [...aligned.warnings];
  const coveredWeight = Math.min(1, cashWeight + options.assetIds.reduce(
    (sum, id, i) => sum + (aligned.assetIds.includes(id) ? options.weights[i] ?? 0 : 0), 0));
  const excludedWeight = Math.max(0, 1 - coveredWeight);
  const coverage = {
    coveredPortfolioWeight: coveredWeight,
    excludedExposureUsd: excludedWeight * options.portfolioValueUsd,
    analyticalCoverageComplete: excludedWeight < 1e-8,
  };
  if (!coverage.analyticalCoverageComplete) {
    warnings.push(`Historical coverage is ${(coveredWeight * 100).toFixed(1)}% of marked value. Whole-portfolio estimates are suppressed.`);
  }

  const weightMap = new Map<string, number>();
  options.assetIds.forEach((id, i) => weightMap.set(id, options.weights[i] ?? 0));
  const alignedWeights = aligned.assetIds.map((id) => weightMap.get(id) ?? 0);
  const alignedSymbols = aligned.assetIds.map((id) => {
    const idx = options.assetIds.indexOf(id);
    return idx >= 0 ? options.symbols[idx] ?? id.toUpperCase() : id.toUpperCase();
  });

  const { arithmetic, logarithmic } = computeArithmeticAndLogReturns(aligned.prices);
  const T = arithmetic.length;

  if (T < 2 || !coverage.analyticalCoverageComplete) {
    warnings.push("Insufficient aligned return observations (minimum 2 daily returns required).");
    return {
      ...coverage,
      observationsAligned: aligned.prices.length,
      missingObservationsFlagged: aligned.missingObservationsFlagged,
      annualizationDays,
      riskFreeRateAnnual,
      portfolioValueUsd: options.portfolioValueUsd,
      meanArithmeticDaily: 0,
      meanLogDaily: 0,
      compoundedReturn: 0,
      annualizedReturn: 0,
      dailyVolatility: 0,
      annualizedVolatility: 0,
      downsideDeviationAnnual: 0,
      maxDrawdown: 0,
      maxDrawdownDurationDays: 0,
      sharpeRatio: null,
      sortinoRatio: null,
      calmarRatio: null,
      betaToBenchmark: null,
      trackingErrorAnnual: null,
      hhiConcentration: 1,
      effectiveAssetCount: 1,
      assetIds: aligned.assetIds,
      symbols: alignedSymbols,
      covarianceMatrixDaily: [],
      correlationMatrix: [],
      riskContributions: [],
      varMetrics: [],
      portfolioReturnsDaily: [],
      rollingCorrelation30d: [],
      warnings,
    };
  }

  const dailyPortReturns: number[] = [];
  const dailyPortLogReturns: number[] = [];
  const portfolioSeries: { timestamp: number; ret: number; equityIndex: number; drawdown: number }[] = [];

  let equity = 1;
  let peak = 1;
  let maxDrawdown = 0;
  let currentDdDuration = 0;
  let maxDdDuration = 0;

  for (let t = 0; t < T; t++) {
    const aRow = arithmetic[t]!;
    const lRow = logarithmic[t]!;
    let r = 0;
    for (let i = 0; i < alignedWeights.length; i++) {
      r += alignedWeights[i]! * aRow[i]!;
    }
    // Cash component carries daily risk-free accrual ~ rf/365 or 0 in market return
    r += cashWeight * (riskFreeRateAnnual / annualizationDays);
    dailyPortReturns.push(r);
    dailyPortLogReturns.push(r > -1 ? Math.log(1 + r) : lRow[0] ?? 0);

    equity *= 1 + r;
    if (equity >= peak) {
      peak = equity;
      currentDdDuration = 0;
    } else {
      currentDdDuration += 1;
      if (currentDdDuration > maxDdDuration) maxDdDuration = currentDdDuration;
    }
    const dd = peak > 0 ? equity / peak - 1 : 0;
    if (-dd > maxDrawdown) maxDrawdown = -dd;

    portfolioSeries.push({
      timestamp: aligned.timestamps[t + 1]!,
      ret: r,
      equityIndex: equity,
      drawdown: dd,
    });
  }

  const meanArithDaily = mean(dailyPortReturns);
  const meanLogDaily = mean(dailyPortLogReturns);
  const compoundedReturn = equity - 1;
  const annualizedReturn =
    equity > 0 ? Math.pow(equity, annualizationDays / T) - 1 : -1;

  const covDaily = computeCovarianceMatrix(arithmetic);
  const corrMatrix = covarianceToCorrelation(covDaily);
  const portVarDaily = portfolioVariance(alignedWeights, covDaily);
  const dailyVolatility = Math.sqrt(portVarDaily);
  const annualizedVolatility = dailyVolatility * Math.sqrt(annualizationDays);

  // Downside deviation below daily MAR = rf / annualizationDays
  const dailyMar = riskFreeRateAnnual / annualizationDays;
  const downsideSq = dailyPortReturns.map((r) => {
    const diff = Math.min(0, r - dailyMar);
    return diff * diff;
  });
  const downsideDeviationAnnual =
    Math.sqrt(mean(downsideSq)) * Math.sqrt(annualizationDays);

  const sharpeRatio =
    annualizedVolatility > 1e-12
      ? (annualizedReturn - riskFreeRateAnnual) / annualizedVolatility
      : null;
  const sortinoRatio =
    downsideDeviationAnnual > 1e-12
      ? (annualizedReturn - riskFreeRateAnnual) / downsideDeviationAnnual
      : null;
  const calmarRatio =
    maxDrawdown > 1e-12 ? annualizedReturn / maxDrawdown : null;

  // Benchmark Beta & Tracking Error
  let betaToBenchmark: number | null = null;
  let trackingErrorAnnual: number | null = null;
  if (options.benchmarkSeries && options.benchmarkSeries.length >= 2) {
    const bmDayMap = new Map<number, number>();
    for (const p of options.benchmarkSeries) {
      const d = Math.floor(p.timestamp / 86_400_000) * 86_400_000;
      if (p.price > 0) bmDayMap.set(d, p.price);
    }
    const pRetPaired: number[] = [];
    const bRetPaired: number[] = [];
    for (let t = 1; t < aligned.timestamps.length; t++) {
      const dPrev = aligned.timestamps[t - 1]!;
      const dCurr = aligned.timestamps[t]!;
      const p0 = bmDayMap.get(dPrev);
      const p1 = bmDayMap.get(dCurr);
      if (p0 && p1 && p0 > 0) {
        pRetPaired.push(dailyPortReturns[t - 1]!);
        bRetPaired.push(p1 / p0 - 1);
      }
    }
    if (bRetPaired.length >= 5) {
      const bmMean = mean(bRetPaired);
      const pMean = mean(pRetPaired);
      let covPB = 0;
      let varB = 0;
      const activeDiff: number[] = [];
      for (let i = 0; i < bRetPaired.length; i++) {
        const dp = pRetPaired[i]! - pMean;
        const db = bRetPaired[i]! - bmMean;
        covPB += dp * db;
        varB += db * db;
        activeDiff.push(pRetPaired[i]! - bRetPaired[i]!);
      }
      if (varB > 1e-16) {
        betaToBenchmark = covPB / varB;
      }
      trackingErrorAnnual = sampleStdDev(activeDiff) * Math.sqrt(annualizationDays);
    }
  }

  let hhi = cashWeight * cashWeight;
  for (const w of alignedWeights) hhi += w * w;
  const effectiveAssetCount = hhi > 1e-12 ? 1 / hhi : 0;

  const riskContributions = computeRiskContributions(
    aligned.assetIds,
    alignedSymbols,
    alignedWeights,
    covDaily,
    annualizationDays
  );

  const varMetrics = computeVarAndEsMatrix(
    dailyPortReturns,
    options.portfolioValueUsd,
    meanArithDaily,
    dailyVolatility
  );

  // Rolling 30d average pairwise correlation
  const rollingCorrelation30d: { timestamp: number; avgPairwiseCorr: number }[] = [];
  const win = 30;
  if (aligned.assetIds.length >= 2 && T >= win) {
    for (let end = win; end <= T; end++) {
      const slice = arithmetic.slice(end - win, end);
      const winCorr = covarianceToCorrelation(computeCovarianceMatrix(slice));
      let sum = 0;
      let count = 0;
      for (let i = 0; i < winCorr.length; i++) {
        for (let j = i + 1; j < winCorr.length; j++) {
          sum += winCorr[i]![j]!;
          count += 1;
        }
      }
      rollingCorrelation30d.push({
        timestamp: aligned.timestamps[end]!,
        avgPairwiseCorr: count > 0 ? sum / count : 0,
      });
    }
  }

  return {
    ...coverage,
      observationsAligned: aligned.prices.length,
    missingObservationsFlagged: aligned.missingObservationsFlagged,
    annualizationDays,
    riskFreeRateAnnual,
    portfolioValueUsd: options.portfolioValueUsd,
    meanArithmeticDaily: meanArithDaily,
    meanLogDaily,
    compoundedReturn,
    annualizedReturn,
    dailyVolatility,
    annualizedVolatility,
    downsideDeviationAnnual,
    maxDrawdown,
    maxDrawdownDurationDays: maxDdDuration,
    sharpeRatio,
    sortinoRatio,
    calmarRatio,
    betaToBenchmark,
    trackingErrorAnnual,
    hhiConcentration: hhi,
    effectiveAssetCount,
    assetIds: aligned.assetIds,
    symbols: alignedSymbols,
    covarianceMatrixDaily: covDaily,
    correlationMatrix: corrMatrix,
    riskContributions,
    varMetrics,
    portfolioReturnsDaily: portfolioSeries,
    rollingCorrelation30d,
    warnings,
  };
}
