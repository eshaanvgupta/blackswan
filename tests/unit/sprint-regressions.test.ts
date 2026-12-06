import { describe, expect, it } from "vitest";
import { CRISIS_PRESETS, runCrisisSimulation } from "@/lib/scenarios/crisis-engine";
import { valuatePortfolio } from "@/lib/portfolio/valuation";
import { rebalancePortfolio } from "@/lib/portfolio/rebalancing";
import { computeQuantitativeMetrics, alignAssetPriceSeries } from "@/lib/quantitative/risk-engine";
import { matchesRiskProofMemo } from "@/lib/solana/proof-schema";
import { runMonteCarloSimulation } from "@/lib/monte-carlo/engine";
import { computeEffectiveBounds, runPortfolioOptimization, verifyOptimizationSolution } from "@/lib/optimization/optimizer";
import type { Portfolio, MonteCarloConfig, OptimizationObjective } from "@/lib/types";

function portfolio(cash = 0): Portfolio {
  return {
    id: "regression", name: "Regression", kind: "manual", capitalUsd: 100, cashUsd: cash,
    rebalancingMode: "fixed_holdings", createdAt: Date.UTC(2026, 0, 1), updatedAt: 0,
    positions: [{ id: "a", assetId: "a", name: "A", symbol: "A", inputMode: "quantity",
      quantity: 100 - cash, targetWeight: 1, currentPrice: 1, isPriced: true, assetClass: "major" }],
  };
}

describe("Accounting and coverage regressions", () => {
  for (const preset of Object.values(CRISIS_PRESETS)) {
    it(preset.name + " preserves equity under zero shocks for all cash mixes", () => {
      for (const cash of [0, 25, 50, 100]) for (const leverageMultiple of [1, 1.5, 2, 5, 10]) {
        const result = runCrisisSimulation({
          portfolioName: "Regression", valuation: valuatePortfolio(portfolio(cash)),
          scenario: { ...preset, leverageMultiple, marketShockPct: 0, stablecoinDepegPct: 0,
            solanaBetaShockPct: 0, longTailShockPct: 0, tokenizedShockPct: 0, executionCostBps: 0 },
        });
        expect(result.postShockValueUsd).toBeCloseTo(100, 10);
        expect(result.recoverableValueUsd).toBeCloseTo(100, 10);
        expect(result.leverageDebtUsd).toBeCloseTo(100 * (leverageMultiple - 1), 10);
        expect(result.cascadeStages.at(-1)?.valueUsd).toBeCloseTo(100, 10);
      }
    });
  }
  it("caps target allocation spending after cash", () => {
    const p = portfolio(40);
    p.positions[0]!.inputMode = "weight";
    p.positions[0]!.quantity = 0;
    expect(valuatePortfolio(p).totalPricedValueUsd).toBe(100);
    expect(valuatePortfolio(p).investedValueUsd).toBe(60);
  });
  it("preserves fixed quantities and marks their gains", () => {
    const p = portfolio();
    p.positions[0]!.inputMode = "weight";
    p.positions[0]!.quantity = 0;
    const opened = rebalancePortfolio(p, { a: 1 });
    const moved = rebalancePortfolio(opened, { a: 2 });
    expect(moved.positions[0]!.quantity).toBe(100);
    expect(valuatePortfolio(moved, { a: 2 }).totalPricedValueUsd).toBe(200);
  });
  it("uses a contiguous daily segment across missing dates", () => {
    const series = [0, 1, 4, 5, 6].map((day) => ({ timestamp: day * 86400000, price: day + 1 }));
    const result = alignAssetPriceSeries({ a: series }, ["a"]);
    expect(result.timestamps).toEqual([4, 5, 6].map((day) => day * 86400000));
    expect(result.warnings.length).toBeGreaterThan(0);
  });
  it("suppresses aggregate estimates when 90% lacks history", () => {
    const series = Array.from({ length: 20 }, (_, day) => ({ timestamp: day * 86400000, price: 100 + day }));
    const result = computeQuantitativeMetrics({
      seriesByAsset: { a: series }, assetIds: ["a", "missing"], symbols: ["A", "M"],
      weights: [0.1, 0.9], portfolioValueUsd: 100,
    });
    expect(result.coveredPortfolioWeight).toBeCloseTo(0.1);
    expect(result.excludedExposureUsd).toBe(90);
    expect(result.analyticalCoverageComplete).toBe(false);
    expect(result.varMetrics).toEqual([]);
  });
});

describe("Exact risk proof schema", () => {
  const hash = "a".repeat(64);
  const memo = { p: "BLACKSWAN_RISK_PROOF", v: 1, sha256: hash, mv: "v1", ts: 1790000000 };
  it("accepts only a complete matching protocol memo", () => {
    expect(matchesRiskProofMemo(JSON.stringify(memo), hash)).toBe(true);
    for (const invalid of [
      hash, "prefix " + JSON.stringify(memo), JSON.stringify({ ...memo, v: 2 }),
      JSON.stringify({ ...memo, p: "OTHER" }), JSON.stringify({ ...memo, sha256: "b".repeat(64) }),
      JSON.stringify({ ...memo, extra: hash }), JSON.stringify({ ...memo, ts: -1 }),
    ]) expect(matchesRiskProofMemo(invalid, hash)).toBe(false);
    expect(matchesRiskProofMemo(JSON.stringify(memo), "")).toBe(false);
  });
});

describe("Cash in stochastic simulation", () => {
  for (const method of ["historical_bootstrap", "block_bootstrap", "parametric_gaussian", "student_t"] as const) {
    it(method + " preserves pure cash deterministically", async () => {
      const config: MonteCarloConfig = {
        numPaths: 100, horizonDays: 7, method, seed: 19, driftShockAnnual: -0.5,
        volatilityMultiplier: 2, correlationStress: 0.5, studentTDf: 5, blockLength: 2,
        annualFeeBps: 0, rebalanceCadence: "none", periodicCashFlowDailyUsd: 0,
        lossThresholdPct: 0.25, drawdownBreachPct: 0.35,
      };
      const input = { config, initialCapitalUsd: 100, cashWeight: 1, weights: [0],
        meanLogDaily: [0.01], covDaily: [[0.01]], returnsHistoryDaily: Array.from({length: 10}, () => [-0.1]) };
      const a = await runMonteCarloSimulation(input);
      const b = await runMonteCarloSimulation(input);
      expect(a.medianTerminalValue).toBeCloseTo(100, 9);
      expect(a.p1).toBeCloseTo(100, 9);
      expect(a.p99).toBeCloseTo(100, 9);
      expect(a.fanChart).toEqual(b.fanChart);
    });
  }
});

describe("Every optimization method respects its solved constraints", () => {
  const objectives: OptimizationObjective[] = [
    "min_variance", "target_return_min_variance", "mean_variance", "max_sharpe",
    "min_cvar", "risk_parity", "equal_weight", "liquidity_constrained",
  ];
  for (const objective of objectives) {
    it(objective, async () => {
      const input = {
        assetIds: ["a", "b", "cashlike"], symbols: ["A", "B", "C"],
        assetClasses: ["major", "long_tail", "stablecoin"] as Portfolio["positions"][number]["assetClass"][],
        currentWeights: [0.4, 0.3, 0.3], portfolioValueUsd: 100_000,
        meanReturnsDaily: [0.0005, 0.001, 0.0001],
        covMatrixDaily: [[0.0004, 0.00005, 0], [0.00005, 0.0009, 0], [0, 0, 0.00001]],
        returnsHistoryDaily: Array.from({ length: 40 }, (_, i) => [
          Math.sin(i * 1.7) * 0.02 + 0.0005,
          Math.cos(i * 1.3) * 0.03 + 0.001,
          Math.sin(i * 0.2) * 0.002 + 0.0001,
        ]),
        dexLiquidityUsd: [1_000_000, 1_000_000, 1_000_000],
        riskFreeRateAnnual: 0.03, objective,
        constraints: {
          fullyInvested: true, longOnly: true, minWeight: 0, maxWeight: 0.8,
          maxConcentration: 0.8, minStablecoinExposure: 0.1, maxLongTailExposure: 0.35,
          maxTurnover: null, useLiquidityCaps: objective === "liquidity_constrained",
          maxPoolShare: 0.15, excludedAssetIds: [],
          assetBounds: { a: { min: 0.1, max: 0.7 } },
          targetReturnAnnual: objective === "target_return_min_variance" ? 0.10 : null,
          riskAversion: 3, cvarConfidence: 0.95, transactionCostBps: 10,
        },
      };
      const result = await runPortfolioOptimization(input);
      expect(result.feasible, result.diagnostics.join("; ")).toBe(true);
      expect(result.solvedObjective).toBeDefined();
      const bounds = computeEffectiveBounds(input);
      const check = verifyOptimizationSolution(result.optimalWeights, input, bounds.lb, bounds.ub);
      expect(check.feasible, check.diagnostics.join("; ")).toBe(true);
      expect(check.sumWeights).toBeCloseTo(1, 4);
      for (const point of result.efficientFrontier) {
        expect(point.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
      }
    });
  }
});
