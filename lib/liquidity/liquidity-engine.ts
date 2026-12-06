import type { DexPoolInfo, LiquidityAnalysis } from "@/lib/types";

/**
 * Exact constant-product AMM swap equation (x * y = k, symmetric USD pool reserves x = y = R/2).
 * Given trade size dxUsd, fee fraction f = feeBps / 10_000:
 *   dxEff = dxUsd * (1 - f)
 *   dyUsd = (y * dxEff) / (x + dxEff)
 *   impactPct = dxEff / (x + dxEff)   (pure slippage excluding fee)
 *   feeUsd = dxUsd * f
 *   totalCostUsd = dxUsd - dyUsd
 */
export function constantProductSwapCost(
  tradeSizeUsd: number,
  effectiveLiquidityUsd: number,
  feeBps: number
): {
  outputUsd: number;
  priceImpactPct: number;
  feeUsd: number;
  totalExecutionCostUsd: number;
} {
  if (tradeSizeUsd <= 0) {
    return { outputUsd: 0, priceImpactPct: 0, feeUsd: 0, totalExecutionCostUsd: 0 };
  }
  if (effectiveLiquidityUsd <= 0) {
    return {
      outputUsd: 0,
      priceImpactPct: 1,
      feeUsd: tradeSizeUsd,
      totalExecutionCostUsd: tradeSizeUsd,
    };
  }
  const f = Math.max(0, Math.min(0.25, feeBps / 10_000));
  const halfReserve = effectiveLiquidityUsd / 2;
  const dxEff = tradeSizeUsd * (1 - f);
  const dyUsd = (halfReserve * dxEff) / (halfReserve + dxEff);
  const priceImpactPct = dxEff / (halfReserve + dxEff);
  const feeUsd = tradeSizeUsd * f;
  const totalExecutionCostUsd = Math.max(0, tradeSizeUsd - dyUsd);
  return { outputUsd: dyUsd, priceImpactPct, feeUsd, totalExecutionCostUsd };
}

export function analyzePoolLiquidity(options: {
  pool: DexPoolInfo;
  positionUsd: number;
  exitMode: "immediate" | "staged";
  stagedDays: number;
  liquidityShockPct: number; // 0..0.95
}): LiquidityAnalysis {
  const { pool, positionUsd, exitMode, stagedDays, liquidityShockPct } = options;
  const rawLiq = Math.max(0, pool.reserveInUsd ?? 0);
  const effectiveLiquidityUsd = rawLiq * Math.max(0.02, 1 - Math.max(0, Math.min(0.98, liquidityShockPct)));
  const feeBps = pool.feeRateBps ?? 25;
  const isConstantProduct = pool.poolType === "constant_product";
  const clmmMultiplier = isConstantProduct ? 1.0 : 1.15; // Conservative bound for tick thinning in CLMM/DLMM

  const computeCostForSize = (sizeUsd: number) => {
    if (sizeUsd <= 0) return { impactPct: 0, feeUsd: 0, totalCostUsd: 0 };
    if (exitMode === "immediate" || stagedDays <= 1) {
      const res = constantProductSwapCost(
        sizeUsd,
        effectiveLiquidityUsd / clmmMultiplier,
        feeBps
      );
      return {
        impactPct: res.priceImpactPct,
        feeUsd: res.feeUsd,
        totalCostUsd: res.totalExecutionCostUsd,
      };
    }
    const tranches = Math.max(1, Math.min(90, Math.round(stagedDays)));
    const sliceSize = sizeUsd / tranches;
    const volRatio =
      pool.volume24hUsd && effectiveLiquidityUsd > 0
        ? Math.min(1, pool.volume24hUsd / effectiveLiquidityUsd)
        : 0.35;
    // Partial replenishment across days; remaining unarbitraged depth persists
    const effectiveDepth = effectiveLiquidityUsd * (0.4 + 0.6 * volRatio);
    const single = constantProductSwapCost(sliceSize, effectiveDepth / clmmMultiplier, feeBps);
    const totalCostUsd = Math.min(sizeUsd, single.totalExecutionCostUsd * tranches);
    return {
      impactPct: single.priceImpactPct,
      feeUsd: single.feeUsd * tranches,
      totalCostUsd,
    };
  };

  const main = computeCostForSize(positionUsd);
  const vol24 = pool.volume24hUsd;
  const volumeToLiquidityRatio =
    vol24 !== null && rawLiq > 0 ? vol24 / rawLiq : null;
  const positionToLiquidityRatio = rawLiq > 0 ? positionUsd / rawLiq : null;
  const daysToExitAtTenPctAdv =
    vol24 !== null && vol24 > 0 ? positionUsd / (0.1 * vol24) : null;

  // 18-point Liquidity Cliff curve
  const baseScale = Math.max(10_000, rawLiq, positionUsd * 2);
  const cliffSizes = Array.from({ length: 18 }, (_, i) => {
    const frac = Math.pow((i + 1) / 18, 1.7);
    return Math.round(frac * baseScale * 1.5);
  });
  if (positionUsd > 0 && !cliffSizes.includes(Math.round(positionUsd))) {
    cliffSizes.push(Math.round(positionUsd));
    cliffSizes.sort((a, b) => a - b);
  }

  const cliffCurve = cliffSizes.map((sizeUsd) => {
    const c = computeCostForSize(sizeUsd);
    return {
      sizeUsd,
      impactPct: c.impactPct,
      executionCostUsd: c.totalCostUsd,
      recoverableUsd: Math.max(0, sizeUsd - c.totalCostUsd),
    };
  });

  const modelType = isConstantProduct ? "constant_product_tvl_approximation" : "clmm_depth_approximation";
  const assumptionsNote = isConstantProduct
    ? `Approximate constant-product (x*y=k) model using ${feeBps} bps fee and symmetric 50/50 USD depth proxy.`
    : `Approximation for ${pool.poolType.replace("_", " ")} (${pool.dexId}) using total pool reserve proxy; exact concentrated-liquidity tick distribution is not supplied by aggregate pool endpoints.`;

  return {
    pool,
    positionUsd,
    exitMode,
    stagedDays,
    liquidityShockPct,
    effectiveLiquidityUsd,
    volumeToLiquidityRatio,
    positionToLiquidityRatio,
    estimatedPriceImpactPct: main.impactPct,
    estimatedFeesUsd: main.feeUsd,
    estimatedTotalExecutionCostUsd: main.totalCostUsd,
    recoverableValueUsd: Math.max(0, positionUsd - main.totalCostUsd),
    daysToExitAtTenPctAdv,
    modelType,
    assumptionsNote,
    cliffCurve,
  };
}

export interface LpScenarioInput {
  pool: DexPoolInfo;
  depositUsd: number;
  holdingDays: number;
  priceRatioChange: number; // r = P_end / P_start, e.g. 0.5 (-50%) or 2.0 (+100%)
  volumeMultiplier?: number;
}

export interface LpScenarioResult {
  impermanentLossPct: number; // negative e.g. -0.0572
  hodlValueUsd: number;
  lpValueBeforeFeesUsd: number;
  estimatedFeeIncomeUsd: number;
  netLpValueUsd: number;
  netVsHodlUsd: number;
  estimatedFeeApr: number | null;
  isConcentratedPool: boolean;
  disclosure: string;
  curve: {
    priceRatio: number;
    ilPct: number;
    lpNetUsd: number;
    hodlUsd: number;
  }[];
}

/**
 * Standard full-range constant-product impermanent loss:
 *   IL(r) = (2 * sqrt(r)) / (1 + r) - 1
 */
export function fullRangeImpermanentLoss(priceRatio: number): number {
  const r = Math.max(1e-6, priceRatio);
  return (2 * Math.sqrt(r)) / (1 + r) - 1;
}

export function analyzeLpPosition(input: LpScenarioInput): LpScenarioResult {
  const { pool, depositUsd, holdingDays, priceRatioChange } = input;
  const volMult = input.volumeMultiplier ?? 1;
  const r = Math.max(0.05, priceRatioChange);
  const isConcentrated = pool.poolType === "concentrated_liquidity" || pool.poolType === "dlmm";
  const feeRate = (pool.feeRateBps ?? 25) / 10_000;
  const tvl = pool.reserveInUsd ?? 0;
  const dailyVol = (pool.volume24hUsd ?? 0) * volMult;

  const estimatedFeeApr =
    tvl > 0 && dailyVol > 0 ? ((dailyVol * feeRate) / tvl) * 365 : null;

  const hodlValueUsd = depositUsd * (0.5 * r + 0.5);
  const ilPct = fullRangeImpermanentLoss(r);
  const lpValueBeforeFeesUsd = hodlValueUsd * (1 + ilPct);
  const estimatedFeeIncomeUsd =
    estimatedFeeApr !== null ? depositUsd * estimatedFeeApr * (holdingDays / 365) : 0;
  const netLpValueUsd = lpValueBeforeFeesUsd + estimatedFeeIncomeUsd;
  const netVsHodlUsd = netLpValueUsd - hodlValueUsd;

  const ratios = [0.2, 0.35, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0, 4.0];
  const curve = ratios.map((pr) => {
    const il = fullRangeImpermanentLoss(pr);
    const hodl = depositUsd * (0.5 * pr + 0.5);
    const lpNet = hodl * (1 + il) + estimatedFeeIncomeUsd;
    return { priceRatio: pr, ilPct: il, lpNetUsd: lpNet, hodlUsd: hodl };
  });

  const disclosure = isConcentrated
    ? `Pool ${pool.dexId} uses ${pool.poolType.replace("_", " ")}. Full-range IL math is shown strictly as a passive baseline; exact concentrated-liquidity IL and fee capture require tick bounds and active range depth not provided by aggregate pool endpoints.`
    : "Full-range x*y=k passive LP simulation assuming constant fee capture proportional to TVL share and 50/50 initial deposit.";

  return {
    impermanentLossPct: ilPct,
    hodlValueUsd,
    lpValueBeforeFeesUsd,
    estimatedFeeIncomeUsd,
    netLpValueUsd,
    netVsHodlUsd,
    estimatedFeeApr,
    isConcentratedPool: isConcentrated,
    disclosure,
    curve,
  };
}
