import type {
  AssetClass,
  AssetRiskContribution,
  EfficientFrontierPoint,
  OptimizationConstraints,
  OptimizationObjective,
  OptimizationResult,
} from "@/lib/types";
import {
  portfolioVariance,
  stabilizeCovarianceMatrix,
} from "@/lib/quantitative/math";
import { computeRiskContributions } from "@/lib/quantitative/risk-engine";
import { wasmSolveRiskParity } from "@/lib/wasm/quant-wasm";

interface HighsSolution {
  Status: string;
  ObjectiveValue?: number;
  Columns?: Record<string, { Primal: number }>;
}

interface HighsInstance {
  solve: (problem: string) => HighsSolution;
}

let highsInstancePromise: Promise<HighsInstance> | null = null;

async function getHighs(): Promise<HighsInstance> {
  if (!highsInstancePromise) {
    highsInstancePromise = (async () => {
      const mod = (await import("highs")) as unknown as {
        default: (opts?: { locateFile?: (file: string) => string }) => Promise<HighsInstance>;
      };
      if (typeof window !== "undefined" || typeof self !== "undefined") {
        // Browser or Web Worker: load highs.wasm from /wasm/
        return mod.default({
          locateFile: (file: string) => {
            if (typeof self !== "undefined" && self.location?.origin) {
              return `${self.location.origin}/wasm/${file}`;
            }
            return `/wasm/${file}`;
          },
        });
      }
      return mod.default();
    })();
  }
  return highsInstancePromise;
}

export interface OptimizationProblemInput {
  assetIds: string[];
  symbols: string[];
  assetClasses: AssetClass[];
  currentWeights: number[];
  portfolioValueUsd: number;
  meanReturnsDaily: number[];
  covMatrixDaily: number[][];
  returnsHistoryDaily: number[][]; // [T][N] for empirical CVaR
  dexLiquidityUsd: (number | null)[];
  riskFreeRateAnnual: number;
  annualizationDays?: number;
  objective: OptimizationObjective;
  constraints: OptimizationConstraints;
  computeFrontier?: boolean;
}

function fmt(num: number): string {
  if (Math.abs(num) < 1e-12) return "0";
  return Number(num.toFixed(12)).toString();
}

function buildLinearExpr(terms: { coeff: number; name: string }[]): string {
  const parts: string[] = [];
  for (const { coeff, name } of terms) {
    if (Math.abs(coeff) < 1e-13) continue;
    const sign = coeff >= 0 ? (parts.length === 0 ? "" : " + ") : parts.length === 0 ? "-" : " - ";
    const mag = Math.abs(coeff);
    const coeffStr = Math.abs(mag - 1) < 1e-12 ? "" : `${fmt(mag)} `;
    parts.push(`${sign}${coeffStr}${name}`);
  }
  return parts.length > 0 ? parts.join("") : "0 w0";
}

function buildQuadTerms(
  cov: readonly (readonly number[])[],
  varPrefix = "w",
  scale = 1
): string {
  // HiGHS LP format expects: + [ sum_i (2 * 0.5 * Q_ii) x_i^2 + sum_{i<j} (2 * Q_ij) x_i * x_j ] / 2
  // Because HiGHS divides the bracketed quadratic expression by 2, coefficient for x_i^2 is 2 * (0.5 * Q_ii) = Q_ii?
  // Wait: earlier we verified `[ 2 x1 ^2 + 2 x2 ^2 ] / 2` gave ObjectiveValue 0.5 at x=(0.5, 0.5),
  // which equals 0.5 * (2*0.25 + 2*0.25) = 0.5!
  // So in `[ ... ] / 2`, x_i^2 has coeff = scale * cov[i][i], and off-diagonal x_i * x_j has coeff = 2 * scale * cov[i][j]!
  const n = cov.length;
  const terms: string[] = [];
  for (let i = 0; i < n; i++) {
    const qii = (cov[i]![i] ?? 0) * scale;
    if (Math.abs(qii) > 1e-14) {
      terms.push(`${qii >= 0 ? "+" : "-"} ${fmt(Math.abs(qii))} ${varPrefix}${i} ^2`);
    }
    for (let j = i + 1; j < n; j++) {
      const qij = 2 * (cov[i]![j] ?? 0) * scale;
      if (Math.abs(qij) > 1e-14) {
        terms.push(`${qij >= 0 ? "+" : "-"} ${fmt(Math.abs(qij))} ${varPrefix}${i} * ${varPrefix}${j}`);
      }
    }
  }
  if (terms.length === 0) return "";
  return `[ ${terms.join(" ")} ] / 2`;
}

export function computeEffectiveBounds(input: OptimizationProblemInput): {
  lb: number[];
  ub: number[];
  eligibleMask: boolean[];
  conflicts: string[];
} {
  const n = input.assetIds.length;
  const c = input.constraints;
  const excludedSet = new Set(c.excludedAssetIds);
  const eligibleMask = input.assetIds.map((id) => !excludedSet.has(id));
  const lb = new Array<number>(n).fill(0);
  const ub = new Array<number>(n).fill(0);
  const conflicts: string[] = [];

  for (let i = 0; i < n; i++) {
    if (!eligibleMask[i]) {
      lb[i] = 0;
      ub[i] = 0;
      continue;
    }
    const individual = c.assetBounds?.[input.assetIds[i]!];
    const low = Math.max(c.longOnly ? 0 : -1, individual?.min ?? c.minWeight);
    let high = Math.min(individual?.max ?? c.maxWeight, c.maxConcentration);
    if (c.useLiquidityCaps || input.objective === "liquidity_constrained") {
      const poolLiq = input.dexLiquidityUsd[i];
      if (poolLiq == null) conflicts.push(`Liquidity cap cannot be verified for ${input.symbols[i]} because depth is unavailable.`);
      if (poolLiq !== null && poolLiq !== undefined && input.portfolioValueUsd > 0) {
        const capW = (c.maxPoolShare * poolLiq) / input.portfolioValueUsd;
        high = Math.min(high, Math.max(0, capW));
      }
    }
    if (low > high + 1e-9) {
      conflicts.push(
        `Asset ${input.symbols[i]} lower bound (${(low * 100).toFixed(1)}%) exceeds upper bound (${(high * 100).toFixed(1)}%).`
      );
    }
    lb[i] = low;
    ub[i] = Math.max(low, high);
  }

  const sumLb = lb.reduce((a, b) => a + b, 0);
  const sumUb = ub.reduce((a, b) => a + b, 0);
  if (c.fullyInvested && sumLb > 1 + 1e-7) {
    conflicts.push(`Sum of minimum weights (${(sumLb * 100).toFixed(1)}%) exceeds 100%.`);
  }
  if (c.fullyInvested && sumUb < 1 - 1e-7) {
    conflicts.push(
      `Sum of maximum/liquidity-capped weights (${(sumUb * 100).toFixed(1)}%) is below 100%.`
    );
  }

  const maxStable = input.assetClasses.reduce(
    (acc, cls, i) => (cls === "stablecoin" ? acc + ub[i]! : acc),
    0
  );
  if (c.minStablecoinExposure > maxStable + 1e-7) {
    conflicts.push(
      `Minimum stablecoin constraint (${(c.minStablecoinExposure * 100).toFixed(1)}%) exceeds maximum feasible stablecoin allocation (${(maxStable * 100).toFixed(1)}%).`
    );
  }

  const minLongTail = input.assetClasses.reduce(
    (acc, cls, i) => (cls === "long_tail" ? acc + lb[i]! : acc),
    0
  );
  if (minLongTail > c.maxLongTailExposure + 1e-7) {
    conflicts.push(
      `Minimum long-tail weights (${(minLongTail * 100).toFixed(1)}%) exceed max long-tail cap (${(c.maxLongTailExposure * 100).toFixed(1)}%).`
    );
  }

  return { lb, ub, eligibleMask, conflicts };
}

export function verifyOptimizationSolution(
  weights: readonly number[],
  input: OptimizationProblemInput,
  lb: readonly number[],
  ub: readonly number[]
): {
  feasible: boolean;
  maxResidual: number;
  sumWeights: number;
  turnover: number;
  diagnostics: string[];
} {
  const n = weights.length;
  const c = input.constraints;
  const annDays = input.annualizationDays ?? 365;
  const diagnostics: string[] = [];
  let maxResidual = 0;

  const sumW = weights.reduce((a, b) => a + b, 0);
  if (c.fullyInvested) {
    const res = Math.abs(sumW - 1);
    maxResidual = Math.max(maxResidual, res);
    if (res > 1e-4) diagnostics.push(`Fully-invested residual = ${res.toExponential(2)}`);
  }

  for (let i = 0; i < n; i++) {
    const w = weights[i]!;
    if (!Number.isFinite(w)) {
      return { feasible: false, maxResidual: Infinity, sumWeights: sumW, turnover: 0, diagnostics: ["Non-finite weight"] };
    }
    if (w < lb[i]! - 1e-4) {
      const r = lb[i]! - w;
      maxResidual = Math.max(maxResidual, r);
      diagnostics.push(`${input.symbols[i]} below lower bound by ${(r * 100).toFixed(3)}%`);
    }
    if (w > ub[i]! + 1e-4) {
      const r = w - ub[i]!;
      maxResidual = Math.max(maxResidual, r);
      diagnostics.push(`${input.symbols[i]} exceeds upper bound by ${(r * 100).toFixed(3)}%`);
    }
  }

  const stableSum = weights.reduce(
    (acc, w, i) => (input.assetClasses[i] === "stablecoin" ? acc + w : acc),
    0
  );
  if (stableSum < c.minStablecoinExposure - 1e-4) {
    const r = c.minStablecoinExposure - stableSum;
    maxResidual = Math.max(maxResidual, r);
    diagnostics.push(`Stablecoin exposure ${(stableSum * 100).toFixed(2)}% below minimum ${(c.minStablecoinExposure * 100).toFixed(2)}%`);
  }

  const ltSum = weights.reduce(
    (acc, w, i) => (input.assetClasses[i] === "long_tail" ? acc + w : acc),
    0
  );
  if (ltSum > c.maxLongTailExposure + 1e-4) {
    const r = ltSum - c.maxLongTailExposure;
    maxResidual = Math.max(maxResidual, r);
    diagnostics.push(`Long-tail exposure ${(ltSum * 100).toFixed(2)}% exceeds max ${(c.maxLongTailExposure * 100).toFixed(2)}%`);
  }

  const turnover = weights.reduce(
    (acc, w, i) => acc + Math.abs(w - (input.currentWeights[i] ?? 0)),
    0
  );
  if (c.maxTurnover !== null && turnover > c.maxTurnover + 1e-4) {
    const r = turnover - c.maxTurnover;
    maxResidual = Math.max(maxResidual, r);
    diagnostics.push(`Turnover ${(turnover * 100).toFixed(2)}% exceeds cap ${(c.maxTurnover * 100).toFixed(2)}%`);
  }

  if (
    input.objective === "target_return_min_variance" &&
    c.targetReturnAnnual !== null
  ) {
    const expRet =
      weights.reduce((acc, w, i) => acc + w * input.meanReturnsDaily[i]!, 0) * annDays;
    if (expRet < c.targetReturnAnnual - 1e-4) {
      const r = c.targetReturnAnnual - expRet;
      maxResidual = Math.max(maxResidual, r);
      diagnostics.push(`Expected return ${(expRet * 100).toFixed(2)}% below target ${(c.targetReturnAnnual * 100).toFixed(2)}%`);
    }
  }

  return {
    feasible: maxResidual <= 1e-3 && diagnostics.length === 0,
    maxResidual,
    sumWeights: sumW,
    turnover,
    diagnostics,
  };
}

function appendPortfolioLinearConstraints(
  lines: string[],
  input: OptimizationProblemInput,
  lb: readonly number[],
  ub: readonly number[],
  scaleVarName?: string
): void {
  const n = input.assetIds.length;
  const c = input.constraints;
  const annDays = input.annualizationDays ?? 365;
  const rhsScale = scaleVarName ? ` - ${scaleVarName}` : "";

  if (c.fullyInvested) {
    const expr = buildLinearExpr(input.assetIds.map((_, i) => ({ coeff: 1, name: `w${i}` })));
    lines.push(scaleVarName ? ` budget: ${expr}${rhsScale} = 0` : ` budget: ${expr} = 1`);
  } else {
    const expr = buildLinearExpr(input.assetIds.map((_, i) => ({ coeff: 1, name: `w${i}` })));
    lines.push(scaleVarName ? ` budget_max: ${expr}${rhsScale} <= 0` : ` budget_max: ${expr} <= 1`);
  }

  if (c.minStablecoinExposure > 1e-9) {
    const stableTerms = input.assetClasses
      .map((cls, i) => (cls === "stablecoin" ? { coeff: 1, name: `w${i}` } : null))
      .filter((x): x is { coeff: number; name: string } => x !== null);
    if (stableTerms.length > 0) {
      const expr = buildLinearExpr(stableTerms);
      lines.push(
        scaleVarName
          ? ` min_stable: ${expr} - ${fmt(c.minStablecoinExposure)} ${scaleVarName} >= 0`
          : ` min_stable: ${expr} >= ${fmt(c.minStablecoinExposure)}`
      );
    }
  }

  if (c.maxLongTailExposure < 1 - 1e-9) {
    const ltTerms = input.assetClasses
      .map((cls, i) => (cls === "long_tail" ? { coeff: 1, name: `w${i}` } : null))
      .filter((x): x is { coeff: number; name: string } => x !== null);
    if (ltTerms.length > 0) {
      const expr = buildLinearExpr(ltTerms);
      lines.push(
        scaleVarName
          ? ` max_longtail: ${expr} - ${fmt(c.maxLongTailExposure)} ${scaleVarName} <= 0`
          : ` max_longtail: ${expr} <= ${fmt(c.maxLongTailExposure)}`
      );
    }
  }

  if (c.maxTurnover !== null && c.maxTurnover >= 0) {
    for (let i = 0; i < n; i++) {
      const w0 = input.currentWeights[i] ?? 0;
      if (scaleVarName) {
        lines.push(` to_${i}: w${i} - ${fmt(w0)} ${scaleVarName} - dp${i} + dm${i} = 0`);
      } else {
        lines.push(` to_${i}: w${i} - dp${i} + dm${i} = ${fmt(w0)}`);
      }
    }
    const toSum = buildLinearExpr(
      Array.from({ length: n }, (_, i) => [
        { coeff: 1, name: `dp${i}` },
        { coeff: 1, name: `dm${i}` },
      ]).flat()
    );
    lines.push(
      scaleVarName
        ? ` max_turnover: ${toSum} - ${fmt(c.maxTurnover)} ${scaleVarName} <= 0`
        : ` max_turnover: ${toSum} <= ${fmt(c.maxTurnover)}`
    );
  }

  if (scaleVarName) {
    for (let i = 0; i < n; i++) {
      lines.push(` lb_${i}: w${i} - ${fmt(lb[i]!)} ${scaleVarName} >= 0`);
      lines.push(` ub_${i}: w${i} - ${fmt(ub[i]!)} ${scaleVarName} <= 0`);
    }
  }

  if (
    input.objective === "target_return_min_variance" &&
    c.targetReturnAnnual !== null &&
    !scaleVarName
  ) {
    const retExpr = buildLinearExpr(
      input.meanReturnsDaily.map((m, i) => ({ coeff: m * annDays, name: `w${i}` }))
    );
    lines.push(` target_ret: ${retExpr} >= ${fmt(c.targetReturnAnnual)}`);
  }
}

async function solveWithHighsQp(
  input: OptimizationProblemInput,
  covAnnual: number[][],
  lb: number[],
  ub: number[],
  objectiveOverride?: OptimizationObjective,
  targetReturnOverride?: number
): Promise<{ status: string; weights: number[] | null; objectiveValue: number }> {
  const highs = await getHighs();
  const n = input.assetIds.length;
  const annDays = input.annualizationDays ?? 365;
  const obj = objectiveOverride ?? input.objective;
  const c =
    targetReturnOverride !== undefined
      ? { ...input.constraints, targetReturnAnnual: targetReturnOverride }
      : input.constraints;
  const modInput: OptimizationProblemInput = { ...input, objective: obj, constraints: c };

  const lines: string[] = ["Minimize"];
  const muAnnual = input.meanReturnsDaily.map((m) => m * annDays);

  if (obj === "max_sharpe") {
    // Charnes-Cooper transformation: y_i = kappa * w_i
    // Minimize y^T Sigma y s.t. (mu - rf)^T y = 1, sum(y) = kappa, kappa >= 1e-5
    const quad = buildQuadTerms(covAnnual, "w", 1);
    lines.push(` obj: ${quad || "0 kappa"}`);
    lines.push("Subject To");
    const excessExpr = buildLinearExpr(
      muAnnual.map((m, i) => ({ coeff: m - input.riskFreeRateAnnual, name: `w${i}` }))
    );
    lines.push(` excess_norm: ${excessExpr} = 1`);
    appendPortfolioLinearConstraints(lines, modInput, lb, ub, "kappa");
    lines.push("Bounds");
    for (let i = 0; i < n; i++) {
      lines.push(` 0 <= w${i} <= 100000`);
    }
    lines.push(" 0.00001 <= kappa <= 100000");
    if (c.maxTurnover !== null) {
      for (let i = 0; i < n; i++) {
        lines.push(` 0 <= dp${i} <= 100000`);
        lines.push(` 0 <= dm${i} <= 100000`);
      }
    }
    lines.push("End");

    const sol = highs.solve(lines.join("\n"));
    if (sol.Status !== "Optimal" || !sol.Columns) {
      return { status: sol.Status, weights: null, objectiveValue: NaN };
    }
    const kappa = sol.Columns.kappa?.Primal ?? 0;
    if (kappa <= 1e-8) {
      return { status: "Infeasible", weights: null, objectiveValue: NaN };
    }
    const w = Array.from({ length: n }, (_, i) => (sol.Columns![`w${i}`]?.Primal ?? 0) / kappa);
    return { status: sol.Status, weights: w, objectiveValue: sol.ObjectiveValue ?? 0 };
  }

  // Standard Min-Var, Target-Return Min-Var, Mean-Variance, Liquidity-Constrained
  const quad = buildQuadTerms(covAnnual, "w", 1);
  let linearPart = "";
  if (obj === "mean_variance") {
    const invLambda = 1 / Math.max(0.05, c.riskAversion);
    linearPart = buildLinearExpr(muAnnual.map((m, i) => ({ coeff: -invLambda * m, name: `w${i}` })));
  }
  const fullObj = linearPart && quad ? `${linearPart} + ${quad}` : linearPart || quad;
  lines.push(` obj: ${fullObj || "0 w0"}`);
  lines.push("Subject To");
  appendPortfolioLinearConstraints(lines, modInput, lb, ub);
  lines.push("Bounds");
  for (let i = 0; i < n; i++) {
    lines.push(` ${fmt(lb[i]!)} <= w${i} <= ${fmt(ub[i]!)}`);
  }
  if (c.maxTurnover !== null) {
    for (let i = 0; i < n; i++) {
      lines.push(` 0 <= dp${i} <= 2`);
      lines.push(` 0 <= dm${i} <= 2`);
    }
  }
  lines.push("End");

  const sol = highs.solve(lines.join("\n"));
  if (sol.Status !== "Optimal" || !sol.Columns) {
    return { status: sol.Status, weights: null, objectiveValue: NaN };
  }
  const w = Array.from({ length: n }, (_, i) => sol.Columns![`w${i}`]?.Primal ?? 0);
  return { status: sol.Status, weights: w, objectiveValue: sol.ObjectiveValue ?? 0 };
}

async function solveMinCvarLp(
  input: OptimizationProblemInput,
  lb: number[],
  ub: number[]
): Promise<{ status: string; weights: number[] | null; objectiveValue: number }> {
  const highs = await getHighs();
  const n = input.assetIds.length;
  const T = input.returnsHistoryDaily.length;
  if (T < 5) {
    return { status: "Infeasible", weights: null, objectiveValue: NaN };
  }
  const beta = Math.max(0.5, Math.min(0.99, input.constraints.cvarConfidence || 0.95));
  const tailScale = 1 / ((1 - beta) * T);

  const lines: string[] = ["Minimize"];
  const objTerms = [
    { coeff: 1, name: "alpha" },
    ...Array.from({ length: T }, (_, t) => ({ coeff: tailScale, name: `u${t}` })),
  ];
  lines.push(` obj: ${buildLinearExpr(objTerms)}`);
  lines.push("Subject To");

  for (let t = 0; t < T; t++) {
    const retRow = input.returnsHistoryDaily[t]!;
    const terms = [
      { coeff: 1, name: `u${t}` },
      { coeff: 1, name: "alpha" },
      ...retRow.map((r, i) => ({ coeff: r, name: `w${i}` })),
    ];
    lines.push(` cvar_${t}: ${buildLinearExpr(terms)} >= 0`);
  }

  appendPortfolioLinearConstraints(lines, input, lb, ub);
  lines.push("Bounds");
  lines.push(" -10 <= alpha <= 10");
  for (let t = 0; t < T; t++) {
    lines.push(` 0 <= u${t} <= 10`);
  }
  for (let i = 0; i < n; i++) {
    lines.push(` ${fmt(lb[i]!)} <= w${i} <= ${fmt(ub[i]!)}`);
  }
  if (input.constraints.maxTurnover !== null) {
    for (let i = 0; i < n; i++) {
      lines.push(` 0 <= dp${i} <= 2`);
      lines.push(` 0 <= dm${i} <= 2`);
    }
  }
  lines.push("End");

  const sol = highs.solve(lines.join("\n"));
  if (sol.Status !== "Optimal" || !sol.Columns) {
    return { status: sol.Status, weights: null, objectiveValue: NaN };
  }
  const w = Array.from({ length: n }, (_, i) => sol.Columns![`w${i}`]?.Primal ?? 0);
  return { status: sol.Status, weights: w, objectiveValue: sol.ObjectiveValue ?? 0 };
}

function empiricalCvarDaily(
  weights: readonly number[],
  returnsHistoryDaily: readonly (readonly number[])[],
  confidence = 0.95
): number | null {
  if (returnsHistoryDaily.length < 5) return null;
  const losses = returnsHistoryDaily
    .map((row) => -row.reduce((acc, r, i) => acc + r * weights[i]!, 0))
    .sort((a, b) => a - b);
  const idx = Math.min(losses.length - 1, Math.floor(confidence * (losses.length - 1)));
  const cutoff = losses[idx]!;
  const tail = losses.filter((l) => l >= cutoff);
  return tail.length > 0 ? tail.reduce((a, b) => a + b, 0) / tail.length : cutoff;
}

export async function runPortfolioOptimization(
  input: OptimizationProblemInput
): Promise<OptimizationResult> {
  const started = performance.now();
  const n = input.assetIds.length;
  const annDays = input.annualizationDays ?? 365;

  if (n === 0) {
    return {
      objective: input.objective,
      solverEngine: "analytical",
      status: "Error",
      feasible: false,
      diagnostics: ["Portfolio contains zero eligible priced assets."],
      runtimeMs: 0,
      assetIds: [],
      symbols: [],
      currentWeights: [],
      optimalWeights: [],
      expectedReturnAnnual: 0,
      expectedVolatilityAnnual: 0,
      sharpeRatio: null,
      empiricalCvar95Daily: null,
      turnover: 0,
      estimatedTransactionCostUsd: 0,
      objectiveValue: NaN,
      maxConstraintResidual: 0,
      sumWeights: 0,
      riskContributions: [],
      efficientFrontier: [],
    };
  }

  const stabilized = stabilizeCovarianceMatrix(input.covMatrixDaily, 1e-10);
  const covDaily = stabilized.matrix;
  const covAnnual = covDaily.map((row) => row.map((v) => v * annDays));
  const { lb, ub, eligibleMask, conflicts } = computeEffectiveBounds(input);

  const diagnostics: string[] = [];
  if (stabilized.wasStabilized) {
    diagnostics.push(
      `Covariance matrix stabilized via eigenvalue clipping (${stabilized.minEigenvalueBefore.toExponential(2)} -> ${stabilized.minEigenvalueAfter.toExponential(2)}).`
    );
  }

  if (conflicts.length > 0) {
    return {
      objective: input.objective,
      solverEngine: "highs_wasm",
      status: "Infeasible",
      feasible: false,
      diagnostics: conflicts,
      runtimeMs: performance.now() - started,
      assetIds: input.assetIds,
      symbols: input.symbols,
      currentWeights: input.currentWeights,
      optimalWeights: new Array(n).fill(0),
      expectedReturnAnnual: 0,
      expectedVolatilityAnnual: 0,
      sharpeRatio: null,
      empiricalCvar95Daily: null,
      turnover: 0,
      estimatedTransactionCostUsd: 0,
      objectiveValue: NaN,
      maxConstraintResidual: 1,
      sumWeights: 0,
      riskContributions: [],
      efficientFrontier: [],
    };
  }

  let solverEngine: OptimizationResult["solverEngine"] = "highs_wasm";
  let rawStatus = "Optimal";
  let solvedObjective = input.objective;
  let weights: number[] | null = null;
  let objectiveValue = 0;

  try {
  if (input.objective === "equal_weight") {
    solverEngine = "analytical";
    const activeCount = eligibleMask.filter(Boolean).length;
    weights = eligibleMask.map((ok) => (ok && activeCount > 0 ? 1 / activeCount : 0));
    objectiveValue = portfolioVariance(weights, covAnnual);
  } else if (input.objective === "risk_parity") {
    solverEngine = "rust_wasm_erc";
    const covFlat = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) covFlat[i * n + j] = covAnnual[i]![j]!;
    }
    const solved = await wasmSolveRiskParity(
      covFlat,
      new Float64Array(lb),
      new Float64Array(ub)
    );
    if (!solved) {
      rawStatus = "Infeasible";
    } else {
      weights = solved;
      objectiveValue = Math.sqrt(portfolioVariance(solved, covAnnual));
    }
  } else if (input.objective === "min_cvar") {
    const res = await solveMinCvarLp(input, lb, ub);
    rawStatus = res.status;
    weights = res.weights;
    objectiveValue = res.objectiveValue;
  } else if (input.objective === "max_sharpe") {
    const muAnnual = input.meanReturnsDaily.map((m) => m * annDays);
    const maxAssetExcess = Math.max(
      ...muAnnual.map((m, i) => (eligibleMask[i] ? m - input.riskFreeRateAnnual : -Infinity))
    );
    if (maxAssetExcess <= 1e-6) {
      diagnostics.push(
        "No eligible asset exceeds the risk-free rate over the estimation window; falling back to minimum-variance optimization."
      );
      solvedObjective = "min_variance";
      const res = await solveWithHighsQp(input, covAnnual, lb, ub, "min_variance");
      rawStatus = res.status;
      weights = res.weights;
      objectiveValue = res.objectiveValue;
    } else {
      const res = await solveWithHighsQp(input, covAnnual, lb, ub, "max_sharpe");
      rawStatus = res.status;
      weights = res.weights;
      objectiveValue = res.objectiveValue;
    }
  } else {
    const res = await solveWithHighsQp(input, covAnnual, lb, ub);
    rawStatus = res.status;
    weights = res.weights;
    objectiveValue = res.objectiveValue;
  }
  } catch (error) {
    rawStatus = "Error";
    weights = null;
    diagnostics.push(error instanceof Error ? `Solver error: ${error.message}` : "Solver error: unknown failure");
  }

  if (!weights) {
    return {
      objective: input.objective,
      solverEngine,
      status: rawStatus === "Infeasible" ? "Infeasible" : "Error",
      feasible: false,
      diagnostics: [...diagnostics, `Solver returned status: ${rawStatus}`],
      runtimeMs: performance.now() - started,
      assetIds: input.assetIds,
      symbols: input.symbols,
      currentWeights: input.currentWeights,
      optimalWeights: new Array(n).fill(0),
      expectedReturnAnnual: 0,
      expectedVolatilityAnnual: 0,
      sharpeRatio: null,
      empiricalCvar95Daily: null,
      turnover: 0,
      estimatedTransactionCostUsd: 0,
      objectiveValue: NaN,
      maxConstraintResidual: 1,
      sumWeights: 0,
      riskContributions: [],
      efficientFrontier: [],
    };
  }

  // Clamp numerical epsilon noise < 1e-10 to 0 cleanly
  const cleanWeights = weights.map((w) => (Math.abs(w) < 1e-9 ? 0 : w));
  const verified = verifyOptimizationSolution(cleanWeights, input, lb, ub);
  diagnostics.push(...verified.diagnostics);

  const expReturnAnnual =
    cleanWeights.reduce((acc, w, i) => acc + w * input.meanReturnsDaily[i]!, 0) * annDays;
  const expVolAnnual = Math.sqrt(portfolioVariance(cleanWeights, covAnnual));
  const sharpeRatio =
    expVolAnnual > 1e-12
      ? (expReturnAnnual - input.riskFreeRateAnnual) / expVolAnnual
      : null;

  const cvarDaily = empiricalCvarDaily(
    cleanWeights,
    input.returnsHistoryDaily,
    input.constraints.cvarConfidence
  );
  const txCostUsd =
    verified.turnover *
    input.portfolioValueUsd *
    (input.constraints.transactionCostBps / 10_000);
  const riskContributions: AssetRiskContribution[] = computeRiskContributions(
    input.assetIds,
    input.symbols,
    cleanWeights,
    covDaily,
    annDays
  );

  // Compute true 16-point efficient frontier via repeated target-return QP solves
  const efficientFrontier: EfficientFrontierPoint[] = [];
  if (verified.feasible && n >= 2 && input.computeFrontier !== false) {
    const muAnnual = input.meanReturnsDaily.map((m) => m * annDays);
    const minVarSol = await solveWithHighsQp(input, covAnnual, lb, ub, "min_variance");
    if (minVarSol.weights) {
      const rMin = minVarSol.weights.reduce((acc, w, i) => acc + w * muAnnual[i]!, 0);
      const rMaxBound = muAnnual.reduce((acc, m, i) => acc + (ub[i]! > 0 ? Math.max(0, m) * ub[i]! : 0), 0);
      const rHigh = Math.max(rMin + 0.005, Math.min(Math.max(...muAnnual), rMaxBound));
      const steps = 16;
      for (let s = 0; s < steps; s++) {
        const target = rMin + ((rHigh - rMin) * s) / (steps - 1);
        const fSol = await solveWithHighsQp(
          input,
          covAnnual,
          lb,
          ub,
          "target_return_min_variance",
          target
        );
        if (fSol.weights) {
          const fw = fSol.weights.map((w) => (Math.abs(w) < 1e-9 ? 0 : w));
          const pointInput = { ...input, objective: "target_return_min_variance" as const, constraints: { ...input.constraints, targetReturnAnnual: target } };
          if (!verifyOptimizationSolution(fw, pointInput, lb, ub).feasible) continue;
          const ret = fw.reduce((acc, w, i) => acc + w * muAnnual[i]!, 0);
          const vol = Math.sqrt(portfolioVariance(fw, covAnnual));
          efficientFrontier.push({
            expectedReturnAnnual: ret,
            volatilityAnnual: vol,
            sharpeRatio: vol > 1e-12 ? (ret - input.riskFreeRateAnnual) / vol : null,
            weights: fw,
          });
        }
      }
    }
  }

  return {
    objective: input.objective,
    solverEngine,
    solvedObjective,
    convergenceResidual: input.objective === "risk_parity"
      ? Math.max(...riskContributions.map((r) => Math.abs(r.percentageRiskContribution - 1 / eligibleMask.filter(Boolean).length)))
      : undefined,
    status: !verified.feasible ? "Error"
      : input.objective === "risk_parity"
        ? (Math.max(...riskContributions.map((r) => Math.abs(r.percentageRiskContribution - 1 / eligibleMask.filter(Boolean).length))) < 1e-5 ? "Converged" : "Nonconverged")
        : input.objective === "equal_weight" ? "Feasible" : rawStatus === "Optimal" ? "Optimal" : "Feasible",
    feasible: verified.feasible,
    diagnostics,
    runtimeMs: Math.round((performance.now() - started) * 100) / 100,
    assetIds: input.assetIds,
    symbols: input.symbols,
    currentWeights: input.currentWeights,
    optimalWeights: cleanWeights,
    expectedReturnAnnual: expReturnAnnual,
    expectedVolatilityAnnual: expVolAnnual,
    sharpeRatio,
    empiricalCvar95Daily: cvarDaily,
    turnover: verified.turnover,
    estimatedTransactionCostUsd: txCostUsd,
    objectiveValue,
    maxConstraintResidual: verified.maxResidual,
    sumWeights: verified.sumWeights,
    riskContributions,
    efficientFrontier,
  };
}
