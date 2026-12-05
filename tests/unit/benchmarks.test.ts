import { describe, expect, it } from "vitest";
import { runStrategyBacktest } from "@/lib/backtesting/engine";
import { runMonteCarloSimulation } from "@/lib/monte-carlo/engine";
import { runPortfolioOptimization } from "@/lib/optimization/optimizer";
import { valuatePortfolio } from "@/lib/portfolio/valuation";
import { computeQuantitativeMetrics } from "@/lib/quantitative/risk-engine";
import type { Portfolio, PricePoint } from "@/lib/types";

function makeSyntheticSeries(days: number, assets: string[]): Record<string, PricePoint[]> {
  const start = Date.UTC(2025, 0, 1);
  const out: Record<string, PricePoint[]> = {};
  assets.forEach((id, aIdx) => {
    let price = 100 + aIdx * 25;
    out[id] = Array.from({ length: days }, (_, t) => {
      const cyc = Math.sin((t + aIdx * 3) * 0.25) * 0.025 + Math.cos(t * 0.11) * 0.01;
      price = Math.max(1, price * (1 + cyc));
      return { timestamp: start + t * 86_400_000, price };
    });
  });
  return out;
}

describe("Measured Engine Performance Benchmarks", () => {
  it("benchmarks valuation, risk lab, optimization, Monte Carlo (1k/10k/50k), and backtest", async () => {
    const assets = ["btc", "sol", "eth", "usdc", "jup"];
    const seriesByAsset = makeSyntheticSeries(365, assets);
    const pf: Portfolio = {
      id: "bench-pf",
      name: "Benchmark Portfolio",
      kind: "manual",
      capitalUsd: 250_000,
      cashUsd: 25_000,
      rebalancingMode: "constant_weight",
      positions: assets.map((id, i) => ({
        id: `p-${i}`,
        assetId: id,
        symbol: id.toUpperCase(),
        name: id,
        inputMode: "weight",
        quantity: 0,
        targetWeight: i === 3 ? 0.1 : 0.2,
        currentPrice: seriesByAsset[id]![364]!.price,
        isPriced: true,
        assetClass: id === "usdc" ? "stablecoin" : id === "sol" || id === "jup" ? "solana" : "major",
        acquisitionPrice: null,
      })),
      createdAt: 0,
      updatedAt: 0,
    };

    const tVal0 = performance.now();
    const val = valuatePortfolio(pf);
    const valMs = performance.now() - tVal0;

    const tRisk0 = performance.now();
    const metrics = computeQuantitativeMetrics({
      seriesByAsset,
      assetIds: assets,
      symbols: assets.map((s) => s.toUpperCase()),
      weights: [0.22, 0.22, 0.22, 0.12, 0.22],
      portfolioValueUsd: val.totalPricedValueUsd,
    });
    const riskMs = performance.now() - tRisk0;

    const retRows = Array.from({ length: 180 }, (_, t) =>
      assets.map((_, i) => Math.sin(t * 0.2 + i) * 0.025)
    );
    const tOpt0 = performance.now();
    const opt = await runPortfolioOptimization({
      assetIds: assets,
      symbols: assets.map((s) => s.toUpperCase()),
      assetClasses: ["major", "solana", "major", "stablecoin", "solana"],
      currentWeights: [0.2, 0.2, 0.2, 0.2, 0.2],
      portfolioValueUsd: 250_000,
      meanReturnsDaily: [0.0005, 0.0008, 0.0004, 0.0001, 0.0007],
      covMatrixDaily: metrics.covarianceMatrixDaily,
      returnsHistoryDaily: retRows,
      dexLiquidityUsd: [null, null, null, null, null],
      riskFreeRateAnnual: 0.04,
      objective: "min_cvar",
      constraints: {
        fullyInvested: true,
        longOnly: true,
        minWeight: 0.05,
        maxWeight: 0.5,
        maxConcentration: 0.5,
        minStablecoinExposure: 0.1,
        maxLongTailExposure: 0.4,
        maxTurnover: null,
        useLiquidityCaps: false,
        maxPoolShare: 0.15,
        excludedAssetIds: [],
        targetReturnAnnual: null,
        riskAversion: 3,
        cvarConfidence: 0.95,
        transactionCostBps: 15,
      },
    });
    const optMs = performance.now() - tOpt0;
    expect(opt.feasible).toBe(true);

    const runMcBench = async (numPaths: 1000 | 10000 | 50000) => {
      const res = await runMonteCarloSimulation({
        config: {
          numPaths,
          horizonDays: 90,
          method: "student_t",
          seed: 123,
          driftShockAnnual: 0,
          volatilityMultiplier: 1,
          correlationStress: 0,
          studentTDf: 5,
          blockLength: 7,
          annualFeeBps: 10,
          rebalanceCadence: "monthly",
          periodicCashFlowDailyUsd: 0,
          lossThresholdPct: 0.2,
          drawdownBreachPct: 0.3,
        },
        initialCapitalUsd: 250_000,
        weights: [0.2, 0.2, 0.2, 0.2, 0.2],
        meanLogDaily: [0.0003, 0.0004, 0.0002, 0.00005, 0.0003],
        covDaily: metrics.covarianceMatrixDaily,
        returnsHistoryDaily: retRows,
      });
      return res.runtimeMs;
    };

    const mc1k = await runMcBench(1000);
    const mc10k = await runMcBench(10000);
    const mc50k = await runMcBench(50000);

    const tBt0 = performance.now();
    const bt = runStrategyBacktest({
      config: {
        strategy: "volatility_targeting",
        startingCapitalUsd: 250_000,
        feeBps: 15,
        slippageBps: 10,
        executionDelayDays: 0,
        rebalanceEveryDays: 7,
        shortMaWindow: 7,
        longMaWindow: 25,
        lookbackWindow: 20,
        targetVolAnnual: 0.3,
        drawdownTriggerPct: 0.15,
        maxPositionWeight: 0.5,
        liquidityParticipationCap: 0.25,
        walkForwardEnabled: true,
        walkForwardInSampleDays: 90,
      },
      seriesByAsset,
      assetIds: assets,
      symbols: assets.map((s) => s.toUpperCase()),
      initialWeights: [0.2, 0.2, 0.2, 0.2, 0.2],
    });
    const btMs = performance.now() - tBt0;
    expect(bt.tradingDays).toBe(364);

    console.log(
      "BENCHMARKS:",
      JSON.stringify({
        valuationMs: Number(valMs.toFixed(3)),
        riskLabMs: Number(riskMs.toFixed(2)),
        cvarOptMs: Number(optMs.toFixed(2)),
        mc1kMs: mc1k,
        mc10kMs: mc10k,
        mc50kMs: mc50k,
        backtest365dMs: Number(btMs.toFixed(2)),
      })
    );
  });
});
