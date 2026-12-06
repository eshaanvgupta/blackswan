import type { MonteCarloConfig, MonteCarloFanPoint, MonteCarloResult } from "@/lib/types";
import {
  choleskyTs,
  mean,
  quantileSorted,
  stabilizeCovarianceMatrix,
} from "@/lib/quantitative/math";
import { wasmMonteCarloSimulate } from "@/lib/wasm/quant-wasm";

export interface MonteCarloEngineInput {
  config: MonteCarloConfig;
  initialCapitalUsd: number;
  weights: number[];
  cashWeight?: number;
  meanLogDaily: number[];
  covDaily: number[][];
  returnsHistoryDaily: number[][]; // [T][N] arithmetic daily returns
}

function buildCheckpointDays(horizonDays: number): number[] {
  const count = Math.min(horizonDays, 30);
  const set = new Set<number>();
  for (let i = 1; i <= count; i++) {
    const day = Math.max(1, Math.round((i * horizonDays) / count));
    set.add(day);
  }
  set.add(horizonDays);
  return Array.from(set).sort((a, b) => a - b);
}

function applyVolatilityAndCorrelationStress(
  cov: readonly (readonly number[])[],
  volMult: number,
  corrStress: number
): number[][] {
  const n = cov.length;
  const stds = cov.map((row, i) => Math.sqrt(Math.max(0, row[i] ?? 0)) * Math.max(0.05, volMult));
  const out = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const gamma = Math.max(0, Math.min(0.99, corrStress));

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        out[i]![j] = stds[i]! * stds[i]!;
      } else {
        const baseDenom =
          Math.sqrt(Math.max(0, cov[i]![i] ?? 0)) * Math.sqrt(Math.max(0, cov[j]![j] ?? 0));
        const baseCorr =
          baseDenom > 1e-16 ? Math.max(-1, Math.min(1, (cov[i]![j] ?? 0) / baseDenom)) : 0;
        const stressedCorr = (1 - gamma) * baseCorr + gamma * 1.0;
        out[i]![j] = stressedCorr * stds[i]! * stds[j]!;
      }
    }
  }
  return out;
}

export async function runMonteCarloSimulation(
  input: MonteCarloEngineInput,
  onProgress?: (pct: number) => void
): Promise<MonteCarloResult> {
  const started = performance.now();
  const { config, initialCapitalUsd } = input;
  const cashWeight = input.cashWeight ?? 0;
  const weights = cashWeight > 0 ? [...input.weights, cashWeight] : input.weights;
  const meanLogDaily = cashWeight > 0 ? [...input.meanLogDaily, 0] : input.meanLogDaily;
  const covDaily = cashWeight > 0
    ? [...input.covDaily.map((row) => [...row, 0]), Array(weights.length).fill(0)]
    : input.covDaily;
  const returnsHistoryDaily = cashWeight > 0
    ? input.returnsHistoryDaily.map((row) => [...row, 0])
    : input.returnsHistoryDaily;
  if (weights.some((w) => !Number.isFinite(w) || w < 0) ||
      Math.abs(weights.reduce((sum, w) => sum + w, 0) - 1) > 1e-8) {
    throw new Error("Asset and cash weights must reconcile to 100%.");
  }
  const nAssets = weights.length;

  if (nAssets === 0 || initialCapitalUsd <= 0) {
    throw new Error("Monte Carlo simulation requires positive capital and at least 1 asset.");
  }
  if (config.numPaths > 50_000 || config.horizonDays > 365) {
    throw new Error("Simulation bounds exceeded (max 50,000 paths, 365 days).");
  }

  onProgress?.(5);

  const stressedCov = applyVolatilityAndCorrelationStress(
    covDaily,
    config.volatilityMultiplier,
    config.correlationStress
  );
  const stabilized = stabilizeCovarianceMatrix(stressedCov, 1e-10);
  const chol = choleskyTs(stabilized.matrix);
  if (!chol) {
    throw new Error("Covariance Cholesky decomposition failed after stabilization.");
  }

  const cholFlat = new Float64Array(nAssets * nAssets);
  for (let i = 0; i < nAssets; i++) {
    for (let j = 0; j < nAssets; j++) {
      cholFlat[i * nAssets + j] = chol[i]![j] ?? 0;
    }
  }

  const dailyDriftAdj = config.driftShockAnnual / 365;
  const muArr = new Float64Array(
    meanLogDaily.map((m, i) => cashWeight > 0 && i === nAssets - 1 ? 0 : m + dailyDriftAdj)
  );
  // PSD stabilization adds a numerical diagonal floor. Remove it from cash.
  if (cashWeight > 0) {
    for (let i = 0; i < nAssets; i++) {
      cholFlat[(nAssets - 1) * nAssets + i] = 0;
    }
  }
  const weightsArr = new Float64Array(weights);

  const T = returnsHistoryDaily.length;
  const histFlat = new Float64Array(T * nAssets);
  for (let t = 0; t < T; t++) {
    const row = returnsHistoryDaily[t]!;
    for (let i = 0; i < nAssets; i++) {
      histFlat[t * nAssets + i] = row[i] ?? 0;
    }
  }

  const modeMap: Record<MonteCarloConfig["method"], 0 | 1 | 2 | 3> = {
    parametric_gaussian: 0,
    student_t: 1,
    historical_bootstrap: 2,
    block_bootstrap: 3,
  };
  const mode = modeMap[config.method];
  if ((mode === 2 || mode === 3) && T < 5) {
    throw new Error("Bootstrap simulation requires at least 5 aligned historical return observations.");
  }

  const rebalanceEveryDays =
    config.rebalanceCadence === "weekly" ? 7 : config.rebalanceCadence === "monthly" ? 30 : 0;
  const dailyFeeDrag = (config.annualFeeBps / 10_000) / 365;
  const checkpointDays = new Uint32Array(buildCheckpointDays(config.horizonDays));

  onProgress?.(20);

  const simOut = await wasmMonteCarloSimulate({
    nAssets,
    numPaths: config.numPaths,
    horizonDays: config.horizonDays,
    mode,
    seed: config.seed,
    initialCapital: initialCapitalUsd,
    dailyFeeDrag,
    dailyCashFlow: config.periodicCashFlowDailyUsd,
    df: config.studentTDf,
    blockLength: config.blockLength,
    rebalanceEveryDays,
    weights: weightsArr,
    muDaily: muArr,
    cholFlat,
    histFlat,
    histLen: T,
    checkpointDays,
  });

  onProgress?.(85);

  const terminalSorted = Array.from(simOut.terminalValues).sort((a, b) => a - b);
  const ddSorted = Array.from(simOut.maxDrawdowns).map((d) => -d).sort((a, b) => a - b); // positive drawdown magnitudes

  const p1 = quantileSorted(terminalSorted, 0.01);
  const p5 = quantileSorted(terminalSorted, 0.05);
  const p25 = quantileSorted(terminalSorted, 0.25);
  const p50 = quantileSorted(terminalSorted, 0.5);
  const p75 = quantileSorted(terminalSorted, 0.75);
  const p95 = quantileSorted(terminalSorted, 0.95);
  const p99 = quantileSorted(terminalSorted, 0.99);

  const expectedTerminalValue = mean(terminalSorted);
  const lossCount = terminalSorted.filter((v) => v < initialCapitalUsd).length;
  const thresholdVal = initialCapitalUsd * (1 - config.lossThresholdPct);
  const thresholdLossCount = terminalSorted.filter((v) => v < thresholdVal).length;
  const ddBreachCount = ddSorted.filter((d) => d >= config.drawdownBreachPct).length;

  const tailCount = Math.max(1, Math.floor(0.05 * terminalSorted.length));
  const tailSlice = terminalSorted.slice(0, tailCount);
  const expectedShortfall95Usd = mean(tailSlice);
  const worstSampledOutcomeUsd = terminalSorted[0] ?? 0;

  const fanChart: MonteCarloFanPoint[] = [
    {
      day: 0,
      p1: initialCapitalUsd,
      p5: initialCapitalUsd,
      p25: initialCapitalUsd,
      p50: initialCapitalUsd,
      p75: initialCapitalUsd,
      p95: initialCapitalUsd,
      p99: initialCapitalUsd,
    },
  ];

  for (let cIdx = 0; cIdx < checkpointDays.length; cIdx++) {
    const start = cIdx * config.numPaths;
    const slice = Array.from(
      simOut.checkpointValues.subarray(start, start + config.numPaths)
    ).sort((a, b) => a - b);
    fanChart.push({
      day: checkpointDays[cIdx]!,
      p1: quantileSorted(slice, 0.01),
      p5: quantileSorted(slice, 0.05),
      p25: quantileSorted(slice, 0.25),
      p50: quantileSorted(slice, 0.5),
      p75: quantileSorted(slice, 0.75),
      p95: quantileSorted(slice, 0.95),
      p99: quantileSorted(slice, 0.99),
    });
  }

  // Histogram bins clipped between P0.5 and P99.5 to avoid single extreme outliers squashing chart
  const hMin = quantileSorted(terminalSorted, 0.005);
  const hMax = Math.max(hMin + 1, quantileSorted(terminalSorted, 0.995));
  const nBins = 24;
  const binWidth = (hMax - hMin) / nBins;
  const histogramBins = Array.from({ length: nBins }, (_, idx) => ({
    min: hMin + idx * binWidth,
    max: hMin + (idx + 1) * binWidth,
    count: 0,
  }));
  for (const val of terminalSorted) {
    const idx = Math.max(0, Math.min(nBins - 1, Math.floor((val - hMin) / binWidth)));
    histogramBins[idx]!.count += 1;
  }

  onProgress?.(100);

  return {
    config,
    initialCapitalUsd,
    runtimeMs: Math.round((performance.now() - started) * 100) / 100,
    engine: "rust_wasm",
    matrixStabilized: stabilized.wasStabilized,
    minEigenvalueBefore: stabilized.minEigenvalueBefore,
    minEigenvalueAfter: stabilized.minEigenvalueAfter,
    expectedTerminalValue,
    medianTerminalValue: p50,
    p1,
    p5,
    p25,
    p75,
    p95,
    p99,
    probabilityOfLoss: lossCount / terminalSorted.length,
    probabilityOfThresholdLoss: thresholdLossCount / terminalSorted.length,
    probabilityOfDrawdownBreach: ddBreachCount / ddSorted.length,
    expectedShortfall95Usd,
    worstSampledOutcomeUsd,
    medianMaxDrawdown: quantileSorted(ddSorted, 0.5),
    p95MaxDrawdown: quantileSorted(ddSorted, 0.95),
    fanChart,
    histogramBins,
    limitationsNote:
      "Simulated quantiles reflect distributional assumptions and historical sample estimates — they are NOT calibrated probabilistic forecasts, and the worst sampled path is NOT the worst possible loss.",
  };
}
