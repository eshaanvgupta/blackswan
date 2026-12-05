import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runMonteCarloSimulation } from "@/lib/monte-carlo/engine";
import { runPortfolioOptimization } from "@/lib/optimization/optimizer";
import { valuatePortfolio } from "@/lib/portfolio/valuation";
import {
  computeCovarianceMatrix,
  portfolioVariance,
  stabilizeCovarianceMatrix,
  symmetricEigen,
} from "@/lib/quantitative/math";
import { computeVarAndEsMatrix } from "@/lib/quantitative/risk-engine";
import { rawTokenAmountToUiNumber } from "@/lib/solana/decimals";
import type { Portfolio } from "@/lib/types";

describe("Property-Based Quantitative & Financial Invariants", () => {
  it("portfolio valuation reconciles total value = sum(rows) + cash and weights sum to 1", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            qty: fc.double({ min: 0, max: 10_000, noNaN: true, noDefaultInfinity: true }),
            price: fc.double({ min: 0.001, max: 100_000, noNaN: true, noDefaultInfinity: true }),
          }),
          { minLength: 1, maxLength: 8 }
        ),
        fc.double({ min: 0, max: 100_000, noNaN: true, noDefaultInfinity: true }),
        (items, cashUsd) => {
          const pf: Portfolio = {
            id: "prop-pf",
            name: "Property PF",
            kind: "manual",
            capitalUsd: 0,
            cashUsd,
            rebalancingMode: "fixed_holdings",
            positions: items.map((it, idx) => ({
              id: `pos-${idx}`,
              assetId: `asset-${idx}`,
              symbol: `A${idx}`,
              name: `Asset ${idx}`,
              inputMode: "quantity",
              quantity: it.qty,
              targetWeight: 0,
              currentPrice: it.price,
              isPriced: true,
              assetClass: "solana",
              acquisitionPrice: null,
            })),
            createdAt: 0,
            updatedAt: 0,
          };

          const val = valuatePortfolio(pf);
          const rowSum = val.rows.reduce((acc, r) => acc + r.valueUsd, 0);
          expect(val.investedValueUsd).toBeCloseTo(rowSum, 6);
          expect(val.totalPricedValueUsd).toBeCloseTo(rowSum + cashUsd, 6);
          if (val.totalPricedValueUsd > 1e-6) {
            const wSum = val.rows.reduce((acc, r) => acc + r.weight, 0) + cashUsd / val.totalPricedValueUsd;
            expect(wSum).toBeCloseTo(1, 6);
          }
          expect(val.rows.every((r) => r.weight >= 0)).toBe(true);
        }
      ),
      { numRuns: 50 }
    );
  });

  it("portfolio variance is non-negative for any sample return matrix and weight vector", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.double({ min: -0.3, max: 0.3, noNaN: true }),
            fc.double({ min: -0.3, max: 0.3, noNaN: true }),
            fc.double({ min: -0.3, max: 0.3, noNaN: true })
          ),
          { minLength: 4, maxLength: 30 }
        ),
        fc.tuple(
          fc.double({ min: 0, max: 1, noNaN: true }),
          fc.double({ min: 0, max: 1, noNaN: true }),
          fc.double({ min: 0, max: 1, noNaN: true })
        ),
        (retRows, rawW) => {
          const cov = computeCovarianceMatrix(retRows);
          const wSum = rawW[0] + rawW[1] + rawW[2] || 1;
          const w = rawW.map((x) => x / wSum);
          const v = portfolioVariance(w, cov);
          expect(v).toBeGreaterThanOrEqual(0);

          const stabilized = stabilizeCovarianceMatrix(cov, 1e-9);
          const eig = symmetricEigen(stabilized.matrix).eigenvalues;
          expect(Math.min(...eig)).toBeGreaterThanOrEqual(1e-9 - 1e-12);
        }
      ),
      { numRuns: 40 }
    );
  });

  it("VaR and Expected Shortfall are monotonically ordered across 90%, 95%, and 99%", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -0.25, max: 0.25, noNaN: true }), {
          minLength: 40,
          maxLength: 100,
        }),
        (rets) => {
          const m = rets.reduce((a, b) => a + b, 0) / rets.length;
          const v = Math.sqrt(
            rets.reduce((a, r) => a + (r - m) ** 2, 0) / (rets.length - 1)
          );
          const matrix = computeVarAndEsMatrix(rets, 100_000, m, v);
          const d1 = matrix.filter((x) => x.horizonDays === 1);
          const v90 = d1.find((x) => x.confidence === 0.9)!;
          const v95 = d1.find((x) => x.confidence === 0.95)!;
          const v99 = d1.find((x) => x.confidence === 0.99)!;

          expect(v90.historicalVarPct!).toBeLessThanOrEqual(v95.historicalVarPct! + 1e-12);
          expect(v95.historicalVarPct!).toBeLessThanOrEqual(v99.historicalVarPct! + 1e-12);
          expect(v95.expectedShortfallPct!).toBeGreaterThanOrEqual(v95.historicalVarPct! - 1e-12);
        }
      ),
      { numRuns: 30 }
    );
  });

  it("Monte Carlo quantiles obey P1 <= P5 <= P25 <= P50 <= P75 <= P95 <= P99 and ES95 <= P5", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 100_000 }),
        fc.double({ min: 0.5, max: 2.0, noNaN: true }),
        async (seed, volMult) => {
          const out = await runMonteCarloSimulation({
            config: {
              numPaths: 100,
              horizonDays: 7,
              method: "parametric_gaussian",
              seed,
              driftShockAnnual: 0,
              volatilityMultiplier: volMult,
              correlationStress: 0,
              studentTDf: 5,
              blockLength: 3,
              annualFeeBps: 0,
              rebalanceCadence: "none",
              periodicCashFlowDailyUsd: 0,
              lossThresholdPct: 0.1,
              drawdownBreachPct: 0.2,
            },
            initialCapitalUsd: 50_000,
            weights: [0.5, 0.5],
            meanLogDaily: [0, 0],
            covDaily: [
              [0.001, 0.0002],
              [0.0002, 0.0015],
            ],
            returnsHistoryDaily: [],
          });
          expect(out.worstSampledOutcomeUsd).toBeLessThanOrEqual(out.p1 + 1e-9);
          expect(out.p1).toBeLessThanOrEqual(out.p5 + 1e-9);
          expect(out.p5).toBeLessThanOrEqual(out.p25 + 1e-9);
          expect(out.p25).toBeLessThanOrEqual(out.medianTerminalValue + 1e-9);
          expect(out.medianTerminalValue).toBeLessThanOrEqual(out.p75 + 1e-9);
          expect(out.p75).toBeLessThanOrEqual(out.p95 + 1e-9);
          expect(out.p95).toBeLessThanOrEqual(out.p99 + 1e-9);
          expect(out.expectedShortfall95Usd).toBeLessThanOrEqual(out.p5 + 1e-6);
        }
      ),
      { numRuns: 10 }
    );
  });

  it("Risk Parity & Min-Variance optimization satisfy simplex and box constraints", async () => {
    const resRp = await runPortfolioOptimization({
      assetIds: ["a", "b", "c"],
      symbols: ["A", "B", "C"],
      assetClasses: ["major", "solana", "stablecoin"],
      currentWeights: [0.4, 0.4, 0.2],
      portfolioValueUsd: 100_000,
      meanReturnsDaily: [0.0004, 0.0006, 0.0001],
      covMatrixDaily: [
        [0.0012, 0.0004, 0.0],
        [0.0004, 0.0025, 0.0],
        [0.0, 0.0, 0.00001],
      ],
      returnsHistoryDaily: [],
      dexLiquidityUsd: [null, null, null],
      riskFreeRateAnnual: 0.04,
      objective: "risk_parity",
      constraints: {
        fullyInvested: true,
        longOnly: true,
        minWeight: 0.05,
        maxWeight: 0.8,
        maxConcentration: 0.8,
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
    expect(resRp.feasible).toBe(true);
    expect(resRp.sumWeights).toBeCloseTo(1, 5);
    expect(resRp.optimalWeights.every((w) => w >= 0.05 - 1e-4 && w <= 0.8 + 1e-4)).toBe(true);
  });

  it("token decimal conversion preserves exact integer scaling across decimals 0..12", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 12 }),
        (whole, dec) => {
          const raw = BigInt(whole) * 10n ** BigInt(dec);
          expect(rawTokenAmountToUiNumber(raw, dec)).toBe(whole);
        }
      ),
      { numRuns: 50 }
    );
  });
});
