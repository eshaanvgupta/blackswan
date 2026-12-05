"use client";

import React, { useMemo, useState } from "react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { mean } from "@/lib/quantitative/math";
import { alignAssetPriceSeries, computeArithmeticAndLogReturns } from "@/lib/quantitative/risk-engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { OptimizationConstraints, OptimizationObjective, OptimizationResult } from "@/lib/types";
import { runOptimizationInWorker } from "@/lib/workers/quant-worker-client";

export default function PortfolioOptimizerPage() {
  const { portfolio, valuation, metrics, seriesByAsset, isLoadingHistory } = usePortfolioData(90);
  const recordOptimizationRun = useWorkspaceStore((s) => s.recordOptimizationRun);
  const upsertPortfolio = useWorkspaceStore((s) => s.upsertPortfolio);
  const storedOpt = useWorkspaceStore((s) => s.latestOptimization);

  const [objective, setObjective] = useState<OptimizationObjective>("min_cvar");
  const [minWeight, setMinWeight] = useState(0);
  const [maxWeight, setMaxWeight] = useState(0.6);
  const [minStable, setMinStable] = useState(0.1);
  const [maxLongTail, setMaxLongTail] = useState(0.25);
  const [maxTurnover, setMaxTurnover] = useState<string>("");
  const [targetReturnPct, setTargetReturnPct] = useState(15);
  const [riskAversion, setRiskAversion] = useState(3);
  const [txCostBps, setTxCostBps] = useState(25);
  const [useLiquidityCaps, setUseLiquidityCaps] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<OptimizationResult | null>(storedOpt);
  const [error, setError] = useState<string | null>(null);

  const handleSolve = async () => {
    setError(null);
    const activeRows = valuation.rows.filter((r) => r.isPriced);
    if (activeRows.length < 2) {
      setError("Portfolio requires at least 2 priced assets with aligned price history to optimize.");
      return;
    }

    const aligned = alignAssetPriceSeries(
      seriesByAsset,
      activeRows.map((r) => r.assetId)
    );
    const { arithmetic } = computeArithmeticAndLogReturns(aligned.prices);
    if (arithmetic.length < 10) {
      setError("Insufficient aligned historical return observations (minimum 10 days required).");
      return;
    }

    const alignedRows = aligned.assetIds.map(
      (id) => activeRows.find((r) => r.assetId === id)!
    );
    const meanDaily = alignedRows.map((_, i) => mean(arithmetic.map((row) => row[i]!)));
    const wSum = alignedRows.reduce((a, r) => a + r.weight, 0);
    const currWeights = alignedRows.map((r) => (wSum > 0 ? r.weight / wSum : 1 / alignedRows.length));

    const constraints: OptimizationConstraints = {
      fullyInvested: true,
      longOnly: true,
      minWeight,
      maxWeight,
      maxConcentration: maxWeight,
      minStablecoinExposure: minStable,
      maxLongTailExposure: maxLongTail,
      maxTurnover: maxTurnover.trim() ? Number(maxTurnover) : null,
      useLiquidityCaps,
      maxPoolShare: 0.15,
      excludedAssetIds: [],
      targetReturnAnnual: targetReturnPct / 100,
      riskAversion,
      cvarConfidence: 0.95,
      transactionCostBps: txCostBps,
    };

    setIsRunning(true);
    try {
      const optRes = await runOptimizationInWorker({
        assetIds: alignedRows.map((r) => r.assetId),
        symbols: alignedRows.map((r) => r.symbol),
        assetClasses: alignedRows.map((r) => r.assetClass),
        currentWeights: currWeights,
        portfolioValueUsd: valuation.totalPricedValueUsd,
        meanReturnsDaily: meanDaily,
        covMatrixDaily: metrics?.covarianceMatrixDaily ?? [],
        returnsHistoryDaily: arithmetic,
        dexLiquidityUsd: alignedRows.map((r) => r.dexLiquidityUsd),
        riskFreeRateAnnual: metrics?.riskFreeRateAnnual ?? 0.04,
        annualizationDays: metrics?.annualizationDays ?? 365,
        objective,
        constraints,
      });
      setResult(optRes);
      await recordOptimizationRun(portfolio.id, optRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Optimization failed");
    } finally {
      setIsRunning(false);
    }
  };

  const frontierOption = useMemo(() => {
    const pts = result?.efficientFrontier ?? [];
    const curPoint =
      metrics && metrics.observationsAligned > 2
        ? [[Number((metrics.annualizedVolatility * 100).toFixed(2)), Number((metrics.annualizedReturn * 100).toFixed(2))]]
        : [];
    const optPoint =
      result && result.feasible
        ? [[Number((result.expectedVolatilityAnnual * 100).toFixed(2)), Number((result.expectedReturnAnnual * 100).toFixed(2))]]
        : [];

    return {
      grid: { left: 52, right: 20, top: 28, bottom: 36 },
      tooltip: { trigger: "item" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      legend: { textStyle: { color: "#8792A5" }, top: 0 },
      xAxis: {
        type: "value" as const,
        name: "Ann. Vol (%)",
        nameLocation: "middle" as const,
        nameGap: 24,
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      yAxis: {
        type: "value" as const,
        name: "Ann. Return (%)",
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "Efficient Frontier",
          type: "line" as const,
          smooth: true,
          lineStyle: { color: "#38C7D9", width: 2 },
          itemStyle: { color: "#38C7D9" },
          data: pts.map((p) => [
            Number((p.volatilityAnnual * 100).toFixed(2)),
            Number((p.expectedReturnAnnual * 100).toFixed(2)),
          ]),
        },
        {
          name: "Current Portfolio",
          type: "scatter" as const,
          symbolSize: 12,
          itemStyle: { color: "#FF5263" },
          data: curPoint,
        },
        {
          name: "Optimized Portfolio",
          type: "scatter" as const,
          symbolSize: 14,
          itemStyle: { color: "#D4AE63" },
          data: optPoint,
        },
      ],
    };
  }, [result, metrics]);

  const handleSaveAsPortfolio = async () => {
    if (!result || !result.feasible) return;
    await upsertPortfolio({
      id: `opt-${Date.now()}`,
      name: `${portfolio.name} (${result.objective.replace(/_/g, " ")})`,
      description: `Mathematically optimized via ${result.solverEngine}.`,
      kind: "optimized_snapshot",
      capitalUsd: valuation.totalPricedValueUsd || portfolio.capitalUsd,
      cashUsd: 0,
      rebalancingMode: "constant_weight",
      positions: result.assetIds.map((id, i) => {
        const srcPos = portfolio.positions.find((p) => p.assetId === id);
        return {
          id: `opt-pos-${id}-${i}`,
          assetId: id,
          symbol: result.symbols[i]!,
          name: srcPos?.name ?? result.symbols[i]!,
          solanaMint: srcPos?.solanaMint,
          inputMode: "weight",
          quantity: 0,
          targetWeight: result.optimalWeights[i] ?? 0,
          currentPrice: srcPos?.currentPrice ?? null,
          isPriced: true,
          assetClass: srcPos?.assetClass ?? "other",
          acquisitionPrice: null,
        };
      }),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  };

  return (
    <TerminalShell
      title="Portfolio Optimizer"
      subtitle="WebAssembly HiGHS LP/QP & Rust ERC constrained portfolio optimization"
    >
      <div className="grid lg:grid-cols-12 gap-4">
        {/* Constraints Panel */}
        <div className="lg:col-span-4 bs-panel p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold">Objective &amp; Constraints</h2>

          <div className="space-y-1">
            <label className="text-[11px] text-[#8792A5]">Optimization Objective</label>
            <select
              aria-label="Optimization Objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value as OptimizationObjective)}
              className="bs-input w-full text-xs"
            >
              <option value="min_cvar">Minimum Empirical CVaR (95% LP)</option>
              <option value="min_variance">Minimum Variance (QP)</option>
              <option value="target_return_min_variance">Target-Return Min Variance (QP)</option>
              <option value="mean_variance">Mean-Variance Utility (QP)</option>
              <option value="max_sharpe">Maximum Sharpe Ratio (Charnes-Cooper QP)</option>
              <option value="risk_parity">Equal Risk Contribution / Risk Parity (WASM)</option>
              <option value="equal_weight">Equal-Weight Benchmark (1/N)</option>
              <option value="liquidity_constrained">Liquidity-Constrained Allocation</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="text-[11px] text-[#8792A5]">Min Asset Wt</label>
              <input
                type="number"
                step="0.01"
                min={0}
                max={1}
                value={minWeight}
                onChange={(e) => setMinWeight(Number(e.target.value) || 0)}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Max Asset Wt</label>
              <input
                type="number"
                step="0.05"
                min={0.05}
                max={1}
                value={maxWeight}
                onChange={(e) => setMaxWeight(Number(e.target.value) || 1)}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Min Stablecoin</label>
              <input
                type="number"
                step="0.05"
                min={0}
                max={1}
                value={minStable}
                onChange={(e) => setMinStable(Number(e.target.value) || 0)}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Max Long-Tail</label>
              <input
                type="number"
                step="0.05"
                min={0}
                max={1}
                value={maxLongTail}
                onChange={(e) => setMaxLongTail(Number(e.target.value) || 1)}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Target Return %</label>
              <input
                type="number"
                step="1"
                value={targetReturnPct}
                onChange={(e) => setTargetReturnPct(Number(e.target.value) || 0)}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Max Turnover (opt)</label>
              <input
                type="number"
                step="0.05"
                min={0}
                max={2}
                placeholder="No cap"
                value={maxTurnover}
                onChange={(e) => setMaxTurnover(e.target.value)}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Risk Aversion λ</label>
              <input
                type="number"
                step="0.5"
                min={0.2}
                value={riskAversion}
                onChange={(e) => setRiskAversion(Number(e.target.value) || 1)}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Tx Cost (bps)</label>
              <input
                type="number"
                step="5"
                min={0}
                value={txCostBps}
                onChange={(e) => setTxCostBps(Number(e.target.value) || 0)}
                className="bs-input w-full font-mono-num"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#8792A5]">
            <input
              type="checkbox"
              checked={useLiquidityCaps}
              onChange={(e) => setUseLiquidityCaps(e.target.checked)}
            />
            <span>Enforce DEX pool liquidity caps (max 15% pool depth)</span>
          </label>

          <button
            type="button"
            disabled={isRunning || isLoadingHistory}
            onClick={() => void handleSolve()}
            className="bs-btn-gold w-full py-2"
          >
            {isLoadingHistory
              ? "Aligning Historical Series..."
              : isRunning
                ? "Solving in WASM Worker..."
                : "Solve Constrained Optimization"}
          </button>

          {error && (
            <div className="text-xs text-[#FF5263] bg-[#FF5263]/10 border border-[#FF5263]/30 p-2 rounded">
              {error}
            </div>
          )}

          {result && (
            <div className="bs-panel-2 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[#8792A5]">Solver Status</span>
                <span
                  className={`font-mono-num font-semibold ${
                    result.feasible ? "text-[#40CB95]" : "text-[#FF5263]"
                  }`}
                >
                  {result.status}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8792A5]">Engine</span>
                <span className="font-mono-num">{result.solverEngine}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8792A5]">Max Residual</span>
                <span className="font-mono-num">{result.maxConstraintResidual.toExponential(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8792A5]">Runtime</span>
                <span className="font-mono-num">{result.runtimeMs.toFixed(2)} ms</span>
              </div>
              {result.diagnostics.length > 0 && (
                <div className="pt-1 text-[11px] text-[#FF5263] space-y-0.5">
                  {result.diagnostics.map((d, idx) => (
                    <div key={idx}>• {d}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Frontier + Comparison Results */}
        <div className="lg:col-span-8 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricCard
              label="Optimized Ann. Vol"
              value={result?.feasible ? `${(result.expectedVolatilityAnnual * 100).toFixed(2)}%` : "—"}
              tone="gold"
            />
            <MetricCard
              label="Expected Ann. Return"
              value={result?.feasible ? `${(result.expectedReturnAnnual * 100).toFixed(2)}%` : "—"}
              tone={(result?.expectedReturnAnnual ?? 0) >= 0 ? "positive" : "risk"}
            />
            <MetricCard
              label="Turnover"
              value={result?.feasible ? `${(result.turnover * 100).toFixed(1)}%` : "—"}
              subvalue={
                result?.feasible
                  ? `Est. Cost $${result.estimatedTransactionCostUsd.toFixed(0)}`
                  : undefined
              }
            />
            <MetricCard
              label="Daily 95% CVaR"
              value={
                result?.feasible && result.empiricalCvar95Daily !== null
                  ? `-${(result.empiricalCvar95Daily * 100).toFixed(2)}%`
                  : "—"
              }
              tone="cyan"
            />
          </div>

          <div className="bs-panel p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold">
                Constrained Efficient Frontier
              </h2>
              {result?.feasible && (
                <button
                  type="button"
                  onClick={() => void handleSaveAsPortfolio()}
                  className="bs-btn-ghost text-xs"
                >
                  Save Optimal as New Portfolio
                </button>
              )}
            </div>
            <EChartBox option={frontierOption} height={260} ariaLabel="Efficient frontier chart" />
          </div>

          {result && (
            <div className="bs-panel overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E]">
                  <tr>
                    <th className="p-3">Asset</th>
                    <th className="p-3 text-right">Current Weight</th>
                    <th className="p-3 text-right">Optimal Weight</th>
                    <th className="p-3 text-right">Rebalance Delta</th>
                    <th className="p-3 text-right">Optimal Risk Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#28313E]/60 font-mono-num">
                  {result.symbols.map((sym, i) => {
                    const cw = result.currentWeights[i] ?? 0;
                    const ow = result.optimalWeights[i] ?? 0;
                    const delta = ow - cw;
                    const rc = result.riskContributions[i]?.percentageRiskContribution ?? 0;
                    return (
                      <tr key={result.assetIds[i]}>
                        <td className="p-3 font-semibold text-[#F1F4F8]">{sym}</td>
                        <td className="p-3 text-right">{(cw * 100).toFixed(2)}%</td>
                        <td className="p-3 text-right text-[#D4AE63]">{(ow * 100).toFixed(2)}%</td>
                        <td
                          className={`p-3 text-right ${
                            delta >= 0 ? "text-[#40CB95]" : "text-[#FF5263]"
                          }`}
                        >
                          {delta >= 0 ? "+" : ""}
                          {(delta * 100).toFixed(2)}%
                        </td>
                        <td className="p-3 text-right text-[#38C7D9]">{(rc * 100).toFixed(2)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </TerminalShell>
  );
}
