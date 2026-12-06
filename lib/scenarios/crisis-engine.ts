import type {
  CrisisAssetImpact,
  CrisisResult,
  CrisisScenarioConfig,
  CrisisScenarioId,
  PortfolioValuation,
} from "@/lib/types";
import { constantProductSwapCost } from "@/lib/liquidity/liquidity-engine";
import { portfolioVariance } from "@/lib/quantitative/math";

export const CRISIS_PRESETS: Record<CrisisScenarioId, CrisisScenarioConfig> = {
  bitcoin_collapse: {
    id: "bitcoin_collapse",
    name: "Bitcoin Collapse",
    description:
      "Rapid BTC spot deleveraging (-55%) cascading into high-beta altcoins and Solana ecosystem assets.",
    marketShockPct: -0.55,
    solanaBetaShockPct: -0.68,
    longTailShockPct: -0.82,
    tokenizedShockPct: -0.18,
    stablecoinDepegPct: -0.02,
    liquidityReductionPct: 0.45,
    correlationOverride: 0.88,
    recoveryDays: 180,
    withdrawalPressurePct: 0.25,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.12,
    executionCostBps: 45,
    assetOverrides: {},
  },
  solana_winter: {
    id: "solana_winter",
    name: "Solana Winter",
    description:
      "Ecosystem-specific capital flight (-72% SOL, -85% Solana long-tail) alongside DEX TVL contraction.",
    marketShockPct: -0.32,
    solanaBetaShockPct: -0.72,
    longTailShockPct: -0.88,
    tokenizedShockPct: -0.08,
    stablecoinDepegPct: -0.03,
    liquidityReductionPct: 0.72,
    correlationOverride: 0.84,
    recoveryDays: 270,
    withdrawalPressurePct: 0.4,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.12,
    executionCostBps: 80,
    assetOverrides: {},
  },
  stablecoin_depeg: {
    id: "stablecoin_depeg",
    name: "Stablecoin Depeg",
    description:
      "Reserve impairment / redemption freeze breaking dollar pegs by 18%, triggering DEX liquidity flight.",
    marketShockPct: -0.25,
    solanaBetaShockPct: -0.34,
    longTailShockPct: -0.45,
    tokenizedShockPct: -0.14,
    stablecoinDepegPct: -0.18,
    liquidityReductionPct: 0.65,
    correlationOverride: 0.82,
    recoveryDays: 90,
    withdrawalPressurePct: 0.6,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.1,
    executionCostBps: 90,
    assetOverrides: {},
  },
  liquidity_apocalypse: {
    id: "liquidity_apocalypse",
    name: "Liquidity Apocalypse",
    description:
      "85% of DEX pool depth vanishes simultaneously; mark-to-market price masks severe exit cliff slippage.",
    marketShockPct: -0.38,
    solanaBetaShockPct: -0.48,
    longTailShockPct: -0.65,
    tokenizedShockPct: -0.2,
    stablecoinDepegPct: -0.04,
    liquidityReductionPct: 0.85,
    correlationOverride: 0.85,
    recoveryDays: 140,
    withdrawalPressurePct: 0.5,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.12,
    executionCostBps: 150,
    assetOverrides: {},
  },
  correlation_collapse: {
    id: "correlation_collapse",
    name: "Correlation Collapse",
    description:
      "Cross-asset diversification breaks down as pairwise correlations converge toward +0.96 during forced selling.",
    marketShockPct: -0.42,
    solanaBetaShockPct: -0.52,
    longTailShockPct: -0.62,
    tokenizedShockPct: -0.22,
    stablecoinDepegPct: -0.01,
    liquidityReductionPct: 0.4,
    correlationOverride: 0.96,
    recoveryDays: 120,
    withdrawalPressurePct: 0.2,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.12,
    executionCostBps: 40,
    assetOverrides: {},
  },
  long_tail_extinction: {
    id: "long_tail_extinction",
    name: "Long Tail Extinction",
    description:
      "Speculative micro-cap and low-cap tokens lose 92% of value with 90% DEX pool drain.",
    marketShockPct: -0.22,
    solanaBetaShockPct: -0.45,
    longTailShockPct: -0.92,
    tokenizedShockPct: -0.06,
    stablecoinDepegPct: -0.01,
    liquidityReductionPct: 0.9,
    correlationOverride: 0.78,
    recoveryDays: 365,
    withdrawalPressurePct: 0.35,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.15,
    executionCostBps: 200,
    assetOverrides: {},
  },
  treasury_run: {
    id: "treasury_run",
    name: "Treasury Run",
    description:
      "Sudden 70% redemption / expenditure surge collides with a 45% crypto drawdown and partial stablecoin depeg.",
    marketShockPct: -0.45,
    solanaBetaShockPct: -0.58,
    longTailShockPct: -0.75,
    tokenizedShockPct: -0.15,
    stablecoinDepegPct: -0.08,
    liquidityReductionPct: 0.6,
    correlationOverride: 0.87,
    recoveryDays: 200,
    withdrawalPressurePct: 0.7,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.12,
    executionCostBps: 75,
    assetOverrides: {},
  },
  leverage_cascade: {
    id: "leverage_cascade",
    name: "Leverage Liquidation Cascade",
    description:
      "3x levered portfolio experiences -35% spot shock triggering maintenance margin liquidation and forced slippage.",
    marketShockPct: -0.35,
    solanaBetaShockPct: -0.46,
    longTailShockPct: -0.6,
    tokenizedShockPct: -0.12,
    stablecoinDepegPct: -0.02,
    liquidityReductionPct: 0.55,
    correlationOverride: 0.91,
    recoveryDays: 90,
    withdrawalPressurePct: 0.3,
    leverageMultiple: 3,
    maintenanceMarginPct: 0.15,
    executionCostBps: 120,
    assetOverrides: {},
  },
  tokenized_dislocation: {
    id: "tokenized_dislocation",
    name: "Tokenized Asset Dislocation",
    description:
      "Secondary market discount on tokenized RWAs/ETFs (-28%) combined with settlement delay and crypto selloff.",
    marketShockPct: -0.24,
    solanaBetaShockPct: -0.32,
    longTailShockPct: -0.42,
    tokenizedShockPct: -0.28,
    stablecoinDepegPct: -0.05,
    liquidityReductionPct: 0.68,
    correlationOverride: 0.76,
    recoveryDays: 75,
    withdrawalPressurePct: 0.35,
    leverageMultiple: 1,
    maintenanceMarginPct: 0.1,
    executionCostBps: 95,
    assetOverrides: {},
  },
  blackswan_protocol: {
    id: "blackswan_protocol",
    name: "BLACKSWAN PROTOCOL",
    description:
      "Compound systemic tail event: -62% crypto crash, -78% Solana drawdown, -22% stablecoin depeg, 85% DEX liquidity evaporation, and 0.96 correlation lock.",
    marketShockPct: -0.62,
    solanaBetaShockPct: -0.78,
    longTailShockPct: -0.92,
    tokenizedShockPct: -0.25,
    stablecoinDepegPct: -0.22,
    liquidityReductionPct: 0.85,
    correlationOverride: 0.96,
    recoveryDays: 365,
    withdrawalPressurePct: 0.65,
    leverageMultiple: 1.5,
    maintenanceMarginPct: 0.15,
    executionCostBps: 150,
    assetOverrides: {},
  },
};

function resolveAssetShock(
  assetId: string,
  assetClass: string,
  scenario: CrisisScenarioConfig
): number {
  const override = scenario.assetOverrides[assetId];
  if (override !== undefined && Number.isFinite(override)) {
    return Math.max(-0.999, Math.min(2.0, override));
  }
  switch (assetClass) {
    case "stablecoin":
      return Math.max(-0.999, scenario.stablecoinDepegPct);
    case "solana":
      return Math.max(-0.999, scenario.solanaBetaShockPct);
    case "long_tail":
      return Math.max(-0.999, scenario.longTailShockPct);
    case "tokenized":
      return Math.max(-0.999, scenario.tokenizedShockPct);
    default:
      return Math.max(-0.999, scenario.marketShockPct);
  }
}

export function runCrisisSimulation(options: {
  valuation: PortfolioValuation;
  scenario: CrisisScenarioConfig;
  portfolioName: string;
  covMatrixDaily?: number[][];
  assetIdsInCov?: string[];
}): CrisisResult {
  const { valuation, scenario, portfolioName } = options;
  const initialValueUsd = valuation.totalPricedValueUsd;
  const lev = Math.max(1, Math.min(10, scenario.leverageMultiple));

  const assetImpacts: CrisisAssetImpact[] = [];
  let postShockInvestedUsd = 0;
  let totalExecutionCostUsd = 0;
  let totalDepegLossUsd = 0;
  let totalMarketPriceLossUsd = 0;

  for (const row of valuation.rows) {
    if (!row.isPriced || row.valueUsd <= 0) continue;
    const grossInitial = row.valueUsd * lev;
    const shockPct = resolveAssetShock(row.assetId, row.assetClass, scenario);
    const postShockVal = Math.max(0, grossInitial * (1 + shockPct));
    const mtmLoss = grossInitial - postShockVal;

    if (row.assetClass === "stablecoin") {
      totalDepegLossUsd += mtmLoss;
    } else {
      totalMarketPriceLossUsd += mtmLoss;
    }

    // Execution cost under shocked liquidity
    let execCost = postShockVal * (scenario.executionCostBps / 10_000);
    if (row.dexLiquidityUsd && row.dexLiquidityUsd > 0) {
      const shockedLiq = row.dexLiquidityUsd * Math.max(0.02, 1 - scenario.liquidityReductionPct);
      const swap = constantProductSwapCost(postShockVal, shockedLiq, scenario.executionCostBps);
      execCost = Math.max(execCost, swap.totalExecutionCostUsd);
    }
    execCost = Math.min(postShockVal, execCost);

    const recoverableVal = Math.max(0, postShockVal - execCost);
    postShockInvestedUsd += postShockVal;
    totalExecutionCostUsd += execCost;

    assetImpacts.push({
      assetId: row.assetId,
      symbol: row.symbol,
      assetClass: row.assetClass,
      initialValueUsd: grossInitial,
      shockPct,
      postShockValueUsd: postShockVal,
      mtmLossUsd: mtmLoss,
      estimatedExecutionCostUsd: execCost,
      recoverableValueUsd: recoverableVal,
      postShockWeight: 0,
    });
  }

  // Borrowing scales invested assets and the cash reserve proportionally.
  const cashUsd = valuation.cashUsd * lev;
  const grossInitialTotal = initialValueUsd * lev;
  const debtUsd = initialValueUsd * (lev - 1);
  const grossPostShockTotal = postShockInvestedUsd + cashUsd;

  for (const imp of assetImpacts) {
    imp.postShockWeight = grossPostShockTotal > 0 ? imp.postShockValueUsd / grossPostShockTotal : 0;
  }

  // Equity after subtracting borrowed debt
  const leverageEquityUsd = Math.max(0, grossPostShockTotal - debtUsd);
  const marginRatio = grossPostShockTotal > 0 ? leverageEquityUsd / grossPostShockTotal : 0;
  const marginBreached =
    lev > 1 && initialValueUsd > 0 && marginRatio < scenario.maintenanceMarginPct;

  const postShockValueUsd = lev > 1 ? leverageEquityUsd : grossPostShockTotal;
  const mtmLossUsd = Math.max(0, initialValueUsd - postShockValueUsd);
  const mtmLossPct = initialValueUsd > 0 ? mtmLossUsd / initialValueUsd : 0;

  const recoverableValueUsd = Math.max(0, postShockValueUsd - totalExecutionCostUsd);
  const recoverableLossPct =
    initialValueUsd > 0 ? (initialValueUsd - recoverableValueUsd) / initialValueUsd : 0;

  const withdrawalDemandUsd = initialValueUsd * Math.max(0, scenario.withdrawalPressurePct);
  const withdrawalShortfallUsd = Math.max(0, withdrawalDemandUsd - recoverableValueUsd);

  // Stressed portfolio volatility under correlation override
  let stressedPortfolioVolAnnual: number | null = null;
  if (options.covMatrixDaily && options.assetIdsInCov && options.assetIdsInCov.length > 0) {
    const n = options.assetIdsInCov.length;
    const wVec = options.assetIdsInCov.map((id) => {
      const r = valuation.rows.find((row) => row.assetId === id);
      return r?.weight ?? 0;
    });
    const stressedCov = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const stds = options.covMatrixDaily.map((row, i) => Math.sqrt(Math.max(0, row[i] ?? 0)));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        stressedCov[i]![j] =
          i === j
            ? stds[i]! * stds[i]!
            : scenario.correlationOverride * stds[i]! * stds[j]!;
      }
    }
    stressedPortfolioVolAnnual = Math.sqrt(portfolioVariance(wVec, stressedCov)) * Math.sqrt(365);
  }

  const afterPriceShock = Math.max(0, grossInitialTotal - totalMarketPriceLossUsd);
  const afterDepeg = Math.max(0, afterPriceShock - totalDepegLossUsd);
  const afterDebt = lev > 1 ? Math.max(0, afterDepeg - debtUsd) : afterDepeg;

  const cascadeStages = [
    {
      stage: "Initial Exposure",
      valueUsd: initialValueUsd,
      deltaUsd: 0,
      detail:
        lev > 1
          ? `$${initialValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} equity levered ${lev.toFixed(1)}x ($${grossInitialTotal.toLocaleString("en-US", { maximumFractionDigits: 0 })} gross)`
          : "Unlevered portfolio baseline",
    },
    {
      stage: "Spot & Beta Crash",
      valueUsd: lev > 1 ? Math.max(0, afterPriceShock - debtUsd) : afterPriceShock,
      deltaUsd: -totalMarketPriceLossUsd,
      detail: `Spot market & Solana/long-tail repricing`,
    },
    {
      stage: "Stablecoin Depeg",
      valueUsd: afterDebt,
      deltaUsd: -totalDepegLossUsd,
      detail: `${(scenario.stablecoinDepegPct * 100).toFixed(1)}% stablecoin reserve haircut`,
    },
    {
      stage: "Liquidity Cliff & Exit Cost",
      valueUsd: recoverableValueUsd,
      deltaUsd: -totalExecutionCostUsd,
      detail: `${(scenario.liquidityReductionPct * 100).toFixed(0)}% DEX liquidity drain`,
    },
  ];

  return {
    id: `crisis-${Date.now()}-${scenario.id}`,
    timestamp: Date.now(),
    scenario,
    portfolioId: valuation.portfolioId,
    portfolioName,
    initialValueUsd,
    postShockValueUsd,
    mtmLossUsd,
    mtmLossPct,
    estimatedExecutionCostUsd: totalExecutionCostUsd,
    recoverableValueUsd,
    recoverableLossPct,
    stressedPortfolioVolAnnual,
    leverageEquityUsd,
    leverageDebtUsd: debtUsd,
    marginRatio,
    marginBreached,
    withdrawalShortfallUsd,
    cascadeStages,
    assetImpacts: assetImpacts.sort((a, b) => b.mtmLossUsd - a.mtmLossUsd),
  };
}
