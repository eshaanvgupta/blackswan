import { describe, expect, it } from "vitest";
import { runStrategyBacktest } from "@/lib/backtesting/engine";
import {
  constantProductSwapCost,
  fullRangeImpermanentLoss,
} from "@/lib/liquidity/liquidity-engine";
import { runMonteCarloSimulation } from "@/lib/monte-carlo/engine";
import { runPortfolioOptimization } from "@/lib/optimization/optimizer";
import { valuatePortfolio } from "@/lib/portfolio/valuation";
import { portfolioVariance } from "@/lib/quantitative/math";
import { computeQuantitativeMetrics } from "@/lib/quantitative/risk-engine";
import {
  createRiskReportRecord,
  exportReportToCsv,
  METHODOLOGY_VERSION,
  verifyRiskReportHash,
} from "@/lib/reports/report-engine";
import { CRISIS_PRESETS, runCrisisSimulation } from "@/lib/scenarios/crisis-engine";
import {
  aggregateTokenAccountsByMint,
  isValidSolanaAddress,
  rawTokenAmountToUiNumber,
} from "@/lib/solana/decimals";
import type { BacktestConfig, Portfolio } from "@/lib/types";

describe("Independent Hand-Calculated Mathematical Benchmarks", () => {
  it("reproduces exact two-asset portfolio variance 0.0432 and volatility ~20.7846%", () => {
    // Asset A: w=0.60, vol=0.20; Asset B: w=0.40, vol=0.30; corr=0.50
    const w = [0.6, 0.4];
    const cov = [
      [0.2 * 0.2, 0.5 * 0.2 * 0.3],
      [0.5 * 0.2 * 0.3, 0.3 * 0.3],
    ];
    const variance = portfolioVariance(w, cov);
    const volatility = Math.sqrt(variance);

    expect(variance).toBeCloseTo(0.0432, 12);
    expect(volatility).toBeCloseTo(0.20784609690826528, 12);
  });

  it("satisfies Euler component risk contribution identity sum(CRC_i) == sigma_p", () => {
    const start = Date.UTC(2025, 0, 1);
    const pricesA = [100, 104, 101, 107, 102, 110, 108, 112, 106, 115, 113, 118];
    const pricesB = [50, 49, 52, 51, 54, 53, 55, 52, 56, 54, 58, 57];
    const seriesByAsset = {
      a: pricesA.map((price, idx) => ({ timestamp: start + idx * 86_400_000, price })),
      b: pricesB.map((price, idx) => ({ timestamp: start + idx * 86_400_000, price })),
    };

    const metrics = computeQuantitativeMetrics({
      seriesByAsset,
      assetIds: ["a", "b"],
      symbols: ["A", "B"],
      weights: [0.6, 0.4],
      portfolioValueUsd: 100_000,
    });

    const crcSum = metrics.riskContributions.reduce(
      (acc, rc) => acc + rc.componentRiskContribution,
      0
    );
    const prcSum = metrics.riskContributions.reduce(
      (acc, rc) => acc + rc.percentageRiskContribution,
      0
    );

    expect(crcSum).toBeCloseTo(metrics.annualizedVolatility, 10);
    expect(prcSum).toBeCloseTo(1, 10);
    expect(metrics.sharpeRatio).not.toBeNull();
    expect(Number.isFinite(metrics.sharpeRatio)).toBe(true);
  });

  it("handles zero-volatility constant series without infinite Sharpe/Sortino", () => {
    const start = Date.UTC(2025, 0, 1);
    const seriesByAsset = {
      usdc: Array.from({ length: 10 }, (_, idx) => ({
        timestamp: start + idx * 86_400_000,
        price: 1.0,
      })),
    };

    const metrics = computeQuantitativeMetrics({
      seriesByAsset,
      assetIds: ["usdc"],
      symbols: ["USDC"],
      weights: [1],
      portfolioValueUsd: 50_000,
      riskFreeRateAnnual: 0,
    });

    expect(metrics.annualizedVolatility).toBe(0);
    expect(metrics.sharpeRatio).toBeNull();
    expect(metrics.sortinoRatio).toBeNull();
    expect(metrics.calmarRatio).toBeNull();

    const metricsWithRf = computeQuantitativeMetrics({
      seriesByAsset,
      assetIds: ["usdc"],
      symbols: ["USDC"],
      weights: [1],
      portfolioValueUsd: 50_000,
      riskFreeRateAnnual: 0.04,
    });
    expect(metricsWithRf.sharpeRatio).toBeNull();
    expect(metricsWithRf.sortinoRatio).toBeCloseTo(-Math.sqrt(365), 8);
    expect(Number.isFinite(metricsWithRf.sortinoRatio)).toBe(true);
  });

  it("computes exact constant-product AMM swap output and full-range IL", () => {
    // Pool TVL $1,000,000 -> x = y = $500,000. Trade $10,000, fee = 25 bps (0.25%)
    const swap = constantProductSwapCost(10_000, 1_000_000, 25);
    // dx_eff = 9975, dy = 500000 * 9975 / 509975 = 9779.89117113584
    expect(swap.outputUsd).toBeCloseTo(9779.89117113584, 8);
    expect(swap.feeUsd).toBeCloseTo(25, 8);
    expect(swap.totalExecutionCostUsd).toBeCloseTo(10_000 - 9779.89117113584, 8);

    // Full-range IL at 4x price change: 2*sqrt(4)/(1+4) - 1 = 4/5 - 1 = -0.20 (-20%)
    expect(fullRangeImpermanentLoss(4)).toBeCloseTo(-0.2, 12);
    expect(fullRangeImpermanentLoss(1)).toBeCloseTo(0, 12);
  });

  it("computes exact BigInt token decimal conversion and mint aggregation", () => {
    expect(rawTokenAmountToUiNumber("1500000000", 9)).toBeCloseTo(1.5, 9);
    expect(rawTokenAmountToUiNumber("123456789012345678", 6)).toBeCloseTo(123456789012.34567, 5);
    expect(isValidSolanaAddress("So11111111111111111111111111111111111111112")).toBe(true);
    expect(isValidSolanaAddress("not-a-valid-address")).toBe(false);

    const agg = aggregateTokenAccountsByMint([
      {
        mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        tokenProgram: "spl-token",
        rawAmount: "2500000",
        decimals: 6,
      },
      {
        mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        tokenProgram: "spl-token",
        rawAmount: "7500000",
        decimals: 6,
      },
    ]);
    expect(agg).toHaveLength(1);
    expect(agg[0]!.rawAmount).toBe("10000000");
    expect(agg[0]!.uiAmount).toBeCloseTo(10, 9);
    expect(agg[0]!.accountCount).toBe(2);
  });

  it("computes exact 3x leverage liquidation breach and stablecoin depeg losses", () => {
    const pf: Portfolio = {
      id: "lev-test",
      name: "Lev Test",
      kind: "manual",
      capitalUsd: 100_000,
      cashUsd: 0,
      rebalancingMode: "fixed_holdings",
      positions: [
        {
          id: "p1",
          assetId: "bitcoin",
          symbol: "BTC",
          name: "Bitcoin",
          inputMode: "weight",
          quantity: 0,
          targetWeight: 0.8,
          currentPrice: 50_000,
          isPriced: true,
          assetClass: "major",
          acquisitionPrice: null,
        },
        {
          id: "p2",
          assetId: "usd-coin",
          symbol: "USDC",
          name: "USDC",
          inputMode: "weight",
          quantity: 0,
          targetWeight: 0.2,
          currentPrice: 1,
          isPriced: true,
          assetClass: "stablecoin",
          acquisitionPrice: null,
        },
      ],
      createdAt: 0,
      updatedAt: 0,
    };

    const val = valuatePortfolio(pf);
    const res = runCrisisSimulation({
      valuation: val,
      scenario: {
        ...CRISIS_PRESETS.leverage_cascade,
        marketShockPct: -0.4,
        stablecoinDepegPct: -0.1,
        leverageMultiple: 3,
        maintenanceMarginPct: 0.15,
        executionCostBps: 0,
      },
      portfolioName: pf.name,
    });

    // Gross = 300k: 240k BTC * 0.60 = 144k; 60k USDC * 0.90 = 54k -> grossPost = 198k; debt = 200k => equity = 0
    expect(res.leverageDebtUsd).toBeCloseTo(200_000, 6);
    expect(res.leverageEquityUsd).toBeCloseTo(0, 6);
    expect(res.marginBreached).toBe(true);
  });

  it("solves HiGHS CVaR LP & QP and correctly detects infeasible constraints", async () => {
    const covDaily = [
      [0.0009, 0.0003],
      [0.0003, 0.0004],
    ];
    const retHist = Array.from({ length: 40 }, (_, t) => [
      t % 2 === 0 ? 0.02 : -0.025,
      t % 3 === 0 ? -0.01 : 0.012,
    ]);

    const feasible = await runPortfolioOptimization({
      assetIds: ["btc", "usdc"],
      symbols: ["BTC", "USDC"],
      assetClasses: ["major", "stablecoin"],
      currentWeights: [0.5, 0.5],
      portfolioValueUsd: 100_000,
      meanReturnsDaily: [0.0005, 0.0001],
      covMatrixDaily: covDaily,
      returnsHistoryDaily: retHist,
      dexLiquidityUsd: [null, null],
      riskFreeRateAnnual: 0.04,
      objective: "min_cvar",
      constraints: {
        fullyInvested: true,
        longOnly: true,
        minWeight: 0.1,
        maxWeight: 0.9,
        maxConcentration: 0.9,
        minStablecoinExposure: 0.2,
        maxLongTailExposure: 0.5,
        maxTurnover: null,
        useLiquidityCaps: false,
        maxPoolShare: 0.15,
        excludedAssetIds: [],
        targetReturnAnnual: null,
        riskAversion: 3,
        cvarConfidence: 0.95,
        transactionCostBps: 10,
      },
    });

    expect(feasible.feasible).toBe(true);
    expect(feasible.status).toBe("Optimal");
    expect(feasible.sumWeights).toBeCloseTo(1, 5);
    expect(feasible.optimalWeights[1]!).toBeGreaterThanOrEqual(0.2 - 1e-4);

    // Impossible constraint: minWeight 0.70 each for 2 assets -> sum >= 1.40 > 1.0
    const infeasible = await runPortfolioOptimization({
      assetIds: ["btc", "usdc"],
      symbols: ["BTC", "USDC"],
      assetClasses: ["major", "stablecoin"],
      currentWeights: [0.5, 0.5],
      portfolioValueUsd: 100_000,
      meanReturnsDaily: [0.0005, 0.0001],
      covMatrixDaily: covDaily,
      returnsHistoryDaily: retHist,
      dexLiquidityUsd: [null, null],
      riskFreeRateAnnual: 0.04,
      objective: "min_variance",
      constraints: {
        fullyInvested: true,
        longOnly: true,
        minWeight: 0.7,
        maxWeight: 0.9,
        maxConcentration: 0.9,
        minStablecoinExposure: 0,
        maxLongTailExposure: 1,
        maxTurnover: null,
        useLiquidityCaps: false,
        maxPoolShare: 0.15,
        excludedAssetIds: [],
        targetReturnAnnual: null,
        riskAversion: 3,
        cvarConfidence: 0.95,
        transactionCostBps: 10,
      },
    });
    expect(infeasible.feasible).toBe(false);
    expect(infeasible.status).toBe("Infeasible");
  });

  it("enforces zero look-ahead bias in backtesting and accurate cash accounting", () => {
    const start = Date.UTC(2025, 0, 1);
    const prices1 = Array.from({ length: 30 }, (_, t) => ({
      timestamp: start + t * 86_400_000,
      price: 100 + t * 2,
    }));
    const prices2 = Array.from({ length: 30 }, (_, t) => ({
      timestamp: start + t * 86_400_000,
      price: 100 - t * 0.5,
    }));
    // Perturb ONLY the last day price dramatically in a second dataset
    const prices1FuturePerturbed = prices1.map((p, i) =>
      i === 29 ? { ...p, price: 9999 } : p
    );

    const cfg: BacktestConfig = {
      strategy: "momentum",
      startingCapitalUsd: 10_000,
      feeBps: 10,
      slippageBps: 5,
      executionDelayDays: 0,
      rebalanceEveryDays: 5,
      shortMaWindow: 3,
      longMaWindow: 8,
      lookbackWindow: 5,
      targetVolAnnual: 0.3,
      drawdownTriggerPct: 0.2,
      maxPositionWeight: 0.8,
      liquidityParticipationCap: 1,
      walkForwardEnabled: false,
      walkForwardInSampleDays: 15,
    };

    const resA = runStrategyBacktest({
      config: cfg,
      seriesByAsset: { a: prices1, b: prices2 },
      assetIds: ["a", "b"],
      symbols: ["A", "B"],
      initialWeights: [0.5, 0.5],
    });
    const resB = runStrategyBacktest({
      config: cfg,
      seriesByAsset: { a: prices1FuturePerturbed, b: prices2 },
      assetIds: ["a", "b"],
      symbols: ["A", "B"],
      initialWeights: [0.5, 0.5],
    });

    // Every bar and trade BEFORE day 29 must be bit-for-bit identical!
    for (let i = 0; i < 29; i++) {
      expect(resA.equityCurve[i]!.equity).toBeCloseTo(resB.equityCurve[i]!.equity, 10);
    }
    const tradesBeforeLast = resA.trades.filter((t) => t.timestamp < prices1[29]!.timestamp);
    const tradesBeforeLastB = resB.trades.filter((t) => t.timestamp < prices1[29]!.timestamp);
    expect(tradesBeforeLast).toEqual(tradesBeforeLastB);
  });

  it("canonicalizes reports, detects tampering, and escapes CSV formula injection", async () => {
    const pf: Portfolio = {
      id: "rep-pf",
      name: "=SUM(1,2)", // Adversarial spreadsheet injection payload!
      kind: "manual",
      capitalUsd: 10_000,
      cashUsd: 2000,
      rebalancingMode: "fixed_holdings",
      positions: [
        {
          id: "p1",
          assetId: "solana",
          symbol: "@SOL",
          name: "Solana",
          inputMode: "quantity",
          quantity: 50,
          targetWeight: 0,
          currentPrice: 100,
          isPriced: true,
          assetClass: "solana",
          acquisitionPrice: null,
        },
      ],
      createdAt: 1000,
      updatedAt: 1000,
    };
    const val = valuatePortfolio(pf);
    const record = await createRiskReportRecord({
      id: "rep-1",
      title: "+CMD|' /C calc'!A0",
      createdAt: 1000,
      methodologyVersion: METHODOLOGY_VERSION,
      portfolio: pf,
      valuation: val,
      metrics: null,
      crisisResult: null,
      monteCarloResult: null,
      optimizationResult: null,
      dataReferences: [],
      datasetFingerprint: "fp-1",
    });

    const verified = await verifyRiskReportHash(record);
    expect(verified.matchesStoredHash).toBe(true);

    // Mutate value -> must fail SHA-256 check
    const tampered = structuredClone(record);
    tampered.payload.valuation.cashUsd = 9999;
    const tamperedCheck = await verifyRiskReportHash(tampered);
    expect(tamperedCheck.matchesStoredHash).toBe(false);

    const csv = exportReportToCsv(record);
    expect(csv).toContain("'+CMD");
    expect(csv).toContain("'=SUM(1,2)");
    expect(csv).toContain("'@SOL");
  });

  it("produces bit-identical Monte Carlo output for the same seed", async () => {
    const input = {
      config: {
        numPaths: 1000 as const,
        horizonDays: 30 as const,
        method: "student_t" as const,
        seed: 777,
        driftShockAnnual: 0,
        volatilityMultiplier: 1,
        correlationStress: 0.1,
        studentTDf: 5,
        blockLength: 5,
        annualFeeBps: 10,
        rebalanceCadence: "none" as const,
        periodicCashFlowDailyUsd: 0,
        lossThresholdPct: 0.2,
        drawdownBreachPct: 0.3,
      },
      initialCapitalUsd: 100_000,
      weights: [0.6, 0.4],
      meanLogDaily: [0.0003, 0.0001],
      covDaily: [
        [0.0016, 0.0004],
        [0.0004, 0.0009],
      ],
      returnsHistoryDaily: [],
    };
    const run1 = await runMonteCarloSimulation(input);
    const run2 = await runMonteCarloSimulation(input);
    expect(run1.p5).toBe(run2.p5);
    expect(run1.medianTerminalValue).toBe(run2.medianTerminalValue);
    expect(run1.expectedShortfall95Usd).toBe(run2.expectedShortfall95Usd);
  });
});
