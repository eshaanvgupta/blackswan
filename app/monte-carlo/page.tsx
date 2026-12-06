"use client";

import React, { useMemo, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { mean } from "@/lib/quantitative/math";
import { alignAssetPriceSeries, computeArithmeticAndLogReturns } from "@/lib/quantitative/risk-engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { MonteCarloConfig, MonteCarloMethod, MonteCarloResult } from "@/lib/types";
import { runMonteCarloInWorker } from "@/lib/workers/quant-worker-client";

export default function MonteCarloExplorerPage() {
  const { portfolio, valuation, metrics, seriesByAsset } = usePortfolioData(90);
  const recordMonteCarloRun = useWorkspaceStore((s) => s.recordMonteCarloRun);
  const storedMc = useWorkspaceStore((s) => s.latestMonteCarlo);

  const [config, setConfig] = useState<MonteCarloConfig>({
    numPaths: 10000,
    horizonDays: 90,
    method: "student_t",
    seed: 42069,
    driftShockAnnual: 0,
    volatilityMultiplier: 1.0,
    correlationStress: 0,
    studentTDf: 5,
    blockLength: 7,
    annualFeeBps: 25,
    rebalanceCadence: "none",
    periodicCashFlowDailyUsd: 0,
    lossThresholdPct: 0.25,
    drawdownBreachPct: 0.35,
  });

  const [progress, setProgress] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<MonteCarloResult | null>(storedMc);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleRun = async () => {
    setError(null);
    const activeRows = valuation.rows.filter((r) => r.isPriced && r.weight > 0);
    if (activeRows.length === 0 || valuation.totalPricedValueUsd <= 0) {
      setError("Portfolio has zero priced capital to simulate.");
      return;
    }

    const aligned = alignAssetPriceSeries(
      seriesByAsset,
      activeRows.map((r) => r.assetId)
    );
    const { arithmetic, logarithmic } = computeArithmeticAndLogReturns(aligned.prices);
    if (arithmetic.length < 5) {
      setError("Insufficient aligned historical return observations (minimum 5 days required).");
      return;
    }

    if (aligned.assetIds.length !== activeRows.length || !valuation.valuationComplete) {
      setError("Simulation requires complete valuation and history for every holding. Missing exposure cannot be assumed risk-free.");
      return;
    }
    const alignedRows = aligned.assetIds.map((id) => activeRows.find((r) => r.assetId === id)!);
    const weights = alignedRows.map((r) => r.weight);
    const meanLogDaily = alignedRows.map((_, i) => mean(logarithmic.map((row) => row[i]!)));

    const ac = new AbortController();
    abortRef.current = ac;
    setIsRunning(true);
    setProgress(0);

    try {
      const mcRes = await runMonteCarloInWorker(
        {
          config,
          initialCapitalUsd: valuation.totalPricedValueUsd,
          weights,
          cashWeight: valuation.cashUsd / valuation.totalPricedValueUsd,
          meanLogDaily,
          covDaily: metrics?.covarianceMatrixDaily ?? [],
          returnsHistoryDaily: arithmetic,
        },
        {
          onProgress: setProgress,
          signal: ac.signal,
        }
      );
      setResult(mcRes);
      await recordMonteCarloRun(portfolio.id, mcRes);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Simulation cancelled.");
      } else {
        setError(err instanceof Error ? err.message : "Monte Carlo execution failed");
      }
    } finally {
      abortRef.current = null;
      setIsRunning(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const fanOption = useMemo(() => {
    const pts = result?.fanChart ?? [];
    return {
      grid: { left: 60, right: 20, top: 28, bottom: 32 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      legend: { textStyle: { color: "#8792A5" }, top: 0 },
      xAxis: {
        type: "category" as const,
        data: pts.map((p) => `Day ${p.day}`),
      },
      yAxis: {
        type: "value" as const,
        axisLabel: { formatter: (v: number) => `$${(v / 1000).toFixed(0)}k` },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "P95 Upside",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#40CB95", width: 1.5, type: "dashed" as const },
          data: pts.map((p) => Math.round(p.p95)),
        },
        {
          name: "P75",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#38C7D9", width: 1, opacity: 0.6 },
          data: pts.map((p) => Math.round(p.p75)),
        },
        {
          name: "Median (P50)",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#D4AE63", width: 2.5 },
          data: pts.map((p) => Math.round(p.p50)),
        },
        {
          name: "P25",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#38C7D9", width: 1, opacity: 0.6 },
          data: pts.map((p) => Math.round(p.p25)),
        },
        {
          name: "P5 Tail",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#FF5263", width: 1.8 },
          data: pts.map((p) => Math.round(p.p5)),
        },
        {
          name: "P1 Extreme Tail",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#FF5263", width: 1.2, type: "dotted" as const },
          data: pts.map((p) => Math.round(p.p1)),
        },
      ],
    };
  }, [result]);

  const histOption = useMemo(() => {
    const bins = result?.histogramBins ?? [];
    return {
      grid: { left: 46, right: 16, top: 20, bottom: 28 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      xAxis: {
        type: "category" as const,
        data: bins.map((b) => `$${(b.min / 1000).toFixed(0)}k`),
      },
      yAxis: { type: "value" as const, splitLine: { lineStyle: { color: "#171D27" } } },
      series: [
        {
          name: "Terminal Path Count",
          type: "bar" as const,
          data: bins.map((b) => ({
            value: b.count,
            itemStyle: {
              color:
                result && b.max < result.initialCapitalUsd ? "#FF5263" : "#38C7D9",
            },
          })),
        },
      ],
    };
  }, [result]);

  return (
    <TerminalShell
      title="Monte Carlo Future Explorer"
      subtitle="WebAssembly & Web Worker stochastic path engine with deterministic seeds, Student-t fat tails & correlation stress"
    >
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bs-panel p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold">Simulation Parameters</h2>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="text-[11px] text-[#8792A5]">Stochastic Model</label>
              <select
                aria-label="Simulation Method"
                value={config.method}
                onChange={(e) => setConfig({ ...config, method: e.target.value as MonteCarloMethod })}
                className="bs-input w-full"
              >
                <option value="student_t">Multivariate Student-t</option>
                <option value="parametric_gaussian">Correlated Gaussian</option>
                <option value="block_bootstrap">Block Bootstrap</option>
                <option value="historical_bootstrap">Historical Bootstrap</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Path Count</label>
              <select
                aria-label="Simulation Paths"
                value={config.numPaths}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    numPaths: Number(e.target.value) as MonteCarloConfig["numPaths"],
                  })
                }
                className="bs-input w-full font-mono-num"
              >
                <option value={100}>100</option>
                <option value={1000}>1,000</option>
                <option value={5000}>5,000</option>
                <option value={10000}>10,000</option>
                <option value={25000}>25,000</option>
                <option value={50000}>50,000</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Horizon (Days)</label>
              <select
                aria-label="Simulation Horizon"
                value={config.horizonDays}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    horizonDays: Number(e.target.value) as MonteCarloConfig["horizonDays"],
                  })
                }
                className="bs-input w-full font-mono-num"
              >
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
                <option value={180}>180 days</option>
                <option value={365}>365 days</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Deterministic Seed</label>
              <input
                type="number"
                value={config.seed}
                onChange={(e) => setConfig({ ...config, seed: Math.max(1, Number(e.target.value) || 1) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Vol Multiplier</label>
              <input
                type="number"
                step="0.1"
                min={0.2}
                max={4}
                value={config.volatilityMultiplier}
                onChange={(e) =>
                  setConfig({ ...config, volatilityMultiplier: Number(e.target.value) || 1 })
                }
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Corr Stress (0..0.99)</label>
              <input
                type="number"
                step="0.05"
                min={0}
                max={0.99}
                value={config.correlationStress}
                onChange={(e) => setConfig({ ...config, correlationStress: Number(e.target.value) || 0 })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Student-t df</label>
              <input
                type="number"
                min={3}
                max={50}
                value={config.studentTDf}
                onChange={(e) => setConfig({ ...config, studentTDf: Number(e.target.value) || 5 })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Rebalance</label>
              <select
                value={config.rebalanceCadence}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    rebalanceCadence: e.target.value as MonteCarloConfig["rebalanceCadence"],
                  })
                }
                className="bs-input w-full"
              >
                <option value="none">None</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => void handleRun()}
              className="bs-btn-gold flex-1 py-2 flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isRunning ? `Running (${progress}%)...` : "Execute Simulation"}</span>
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={handleCancel}
                className="bs-btn-ghost px-3 text-[#FF5263] border-[#FF5263] flex items-center gap-1"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            )}
          </div>

          {error && (
            <div className="text-xs text-[#FF5263] bg-[#FF5263]/10 border border-[#FF5263]/30 p-2 rounded">
              {error}
            </div>
          )}

          {result && (
            <div className="bs-panel-2 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[#8792A5]">Kernel Engine</span>
                <span className="font-mono-num text-[#38C7D9]">{result.engine}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8792A5]">Runtime</span>
                <span className="font-mono-num">{result.runtimeMs.toFixed(1)} ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8792A5]">PSD Stabilized</span>
                <span className="font-mono-num">{result.matrixStabilized ? "Yes" : "No"}</span>
              </div>
              <p className="text-[11px] text-[#8792A5] pt-1 border-t border-[#28313E]">
                {result.limitationsNote}
              </p>
            </div>
          )}
        </div>

        <div className="lg:col-span-8 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricCard
              label="Median Terminal (P50)"
              value={result ? `$${result.medianTerminalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "—"}
              subvalue={result ? `Mean $${result.expectedTerminalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : undefined}
              tone="gold"
            />
            <MetricCard
              label="P5 Tail / P1 Extreme"
              value={result ? `$${result.p5.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "—"}
              subvalue={result ? `P1: $${result.p1.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : undefined}
              tone="risk"
            />
            <MetricCard
              label="Prob. of Any Loss"
              value={result ? `${(result.probabilityOfLoss * 100).toFixed(1)}%` : "—"}
              subvalue={
                result
                  ? `DD >= ${(config.drawdownBreachPct * 100).toFixed(0)}%: ${(result.probabilityOfDrawdownBreach * 100).toFixed(1)}%`
                  : undefined
              }
            />
            <MetricCard
              label="Expected Shortfall (95%)"
              value={result ? `$${result.expectedShortfall95Usd.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "—"}
              subvalue={
                result
                  ? `Worst sampled: $${result.worstSampledOutcomeUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                  : undefined
              }
              tone="risk"
            />
          </div>

          <div className="bs-panel p-4 space-y-2">
            <h2 className="font-display text-sm font-semibold">
              Percentile Fan Trajectory (P1 – P95)
            </h2>
            <EChartBox option={fanOption} height={260} ariaLabel="Monte Carlo fan chart" />
          </div>

          <div className="bs-panel p-4 space-y-2">
            <h2 className="font-display text-sm font-semibold">
              Terminal Wealth Distribution
            </h2>
            <EChartBox option={histOption} height={210} ariaLabel="Terminal wealth histogram" />
          </div>
        </div>
      </div>
    </TerminalShell>
  );
}
