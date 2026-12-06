"use client";

import React, { useMemo, useState } from "react";
import { Download, Play } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { runStrategyBacktest } from "@/lib/backtesting/engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { BacktestConfig, BacktestResult, BacktestStrategyId } from "@/lib/types";

export default function StrategyBacktesterPage() {
  const { portfolio, valuation, seriesByAsset } = usePortfolioData(180);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const poolsByAssetId = useWorkspaceStore((s) => s.poolsByAssetId);
  const recordBacktestRun = useWorkspaceStore((s) => s.recordBacktestRun);

  const [config, setConfig] = useState<BacktestConfig>({
    strategy: "volatility_targeting",
    startingCapitalUsd: 100_000,
    feeBps: 15,
    slippageBps: 10,
    executionDelayDays: 0,
    rebalanceEveryDays: 7,
    shortMaWindow: 7,
    longMaWindow: 25,
    lookbackWindow: 20,
    targetVolAnnual: 0.35,
    drawdownTriggerPct: 0.15,
    maxPositionWeight: 0.5,
    liquidityParticipationCap: 0.25,
    walkForwardEnabled: true,
    walkForwardInSampleDays: 60,
  });

  const [result, setResult] = useState<BacktestResult | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [comparisons, setComparisons] = useState<{ strategy: BacktestStrategyId; result: BacktestResult }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async (compareAll = false) => {
    setError(null);
    const activeRows = valuation.rows.filter((r) => r.isPriced && r.weight > 0);
    if (activeRows.length === 0) {
      setError("Active portfolio has no priced assets with historical data.");
      return;
    }

    try {
      const selectedSeries = Object.fromEntries(Object.entries(seriesByAsset).map(([assetId, points]) => [assetId,
        points.filter((point) => (!startDate || point.timestamp >= Date.parse(startDate)) &&
          (!endDate || point.timestamp < Date.parse(endDate) + 86400000))]));
      const run = (strategy: BacktestStrategyId) => runStrategyBacktest({
        config: { ...config, strategy, annualizationDays: preferences.annualizationDays, riskFreeRateAnnual: preferences.riskFreeRateAnnual },
        seriesByAsset: selectedSeries,
        assetIds: activeRows.map((r) => r.assetId),
        symbols: activeRows.map((r) => r.symbol),
        initialWeights: activeRows.map((r) => r.weight),
        dailyLiquidityUsdByAsset: Object.fromEntries(activeRows.filter((r) =>
          (poolsByAssetId[r.assetId] ?? []).some((pool) => pool.volume24hUsd !== null))
          .map((r) => [r.assetId, (poolsByAssetId[r.assetId] ?? [])
            .reduce((sum, pool) => sum + Math.max(0, pool.volume24hUsd ?? 0), 0)])),
        poolsByAssetId,
      });
      const res = run(config.strategy);
      if (compareAll) {
        const strategies: BacktestStrategyId[] = ["buy_and_hold", "equal_weight_rebalance", "ma_crossover",
          "momentum", "mean_reversion", "volatility_targeting", "risk_budget", "drawdown_defensive"];
        setComparisons(strategies.map((strategy) => ({ strategy, result: run(strategy) })));
      }
      setResult(res);
      await recordBacktestRun(portfolio.id, res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Backtest failed");
    }
  };

  const equityOption = useMemo(() => {
    const pts = result?.equityCurve ?? [];
    return {
      grid: { left: 60, right: 20, top: 28, bottom: 32 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      legend: { textStyle: { color: "#8792A5" }, top: 0 },
      xAxis: {
        type: "category" as const,
        data: pts.map((p) => new Date(p.timestamp).toISOString().slice(0, 10)),
      },
      yAxis: {
        type: "value" as const,
        axisLabel: { formatter: (v: number) => `$${(v / 1000).toFixed(0)}k` },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "Net Equity",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#D4AE63", width: 2.2 },
          data: pts.map((p) => Math.round(p.equity)),
        },
        {
          name: "Gross Equity (Zero Cost)",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#40CB95", width: 1.4, type: "dotted" as const },
          data: pts.map((p) => Math.round(p.grossEquity)),
        },
        {
          name: "Equal-Weight Benchmark",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#38C7D9", width: 1.5, type: "dashed" as const },
          data: pts.map((p) => Math.round(p.benchmark)),
        },
      ],
    };
  }, [result]);

  const handleExport = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `blackswan-backtest-${config.strategy}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <TerminalShell
      title="Strategy Backtester"
      subtitle="Strict no-lookahead bar-close signal generation, next-bar execution, cash accounting & walk-forward testing"
    >
      <div className="bs-panel p-3 flex flex-wrap gap-3 text-xs">
        <label>Start date <input aria-label="Backtest start date" className="bs-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
        <label>End date <input aria-label="Backtest end date" className="bs-input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label>
        <button className="bs-btn-ghost" onClick={() => void handleRun(true)}>Compare eight strategies</button>
        <span>Current indexed pool TVL and 24h volume cap each simulated day. Shared pools have one combined capacity. This is a snapshot proxy, not historical depth; assets without pool data remain unconstrained.</span>
      </div>
      {comparisons.length > 0 && <table className="bs-panel w-full text-xs"><thead><tr><th>Strategy</th><th>Net return</th><th>Max drawdown</th><th>Trades</th></tr></thead>
        <tbody>{comparisons.map(({ strategy, result }) => <tr key={strategy}><td>{strategy.replace(/_/g, " ")}</td><td>{(result.netTotalReturn * 100).toFixed(2)}%</td><td>{(result.maxDrawdown * 100).toFixed(2)}%</td><td>{result.tradeCount}</td></tr>)}</tbody></table>}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bs-panel p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold">Strategy &amp; Execution Rules</h2>

          <div>
            <label className="text-[11px] text-[#8792A5]">Strategy</label>
            <select
              aria-label="Backtest Strategy"
              value={config.strategy}
              onChange={(e) => setConfig({ ...config, strategy: e.target.value as BacktestStrategyId })}
              className="bs-input w-full text-xs"
            >
              <option value="buy_and_hold">Buy and Hold</option>
              <option value="equal_weight_rebalance">Equal-Weight Periodic Rebalancing</option>
              <option value="ma_crossover">Moving-Average Crossover</option>
              <option value="momentum">Trailing Momentum Allocation</option>
              <option value="mean_reversion">Mean-Reversion Allocation</option>
              <option value="volatility_targeting">Volatility Targeting</option>
              <option value="risk_budget">Inverse-Volatility Risk Budget</option>
              <option value="drawdown_defensive">Drawdown-Based Defensive Allocation</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="text-[10px] text-[#8792A5]">Starting Capital ($)</label>
              <input
                type="number"
                value={config.startingCapitalUsd}
                onChange={(e) => setConfig({ ...config, startingCapitalUsd: Math.max(100, Number(e.target.value) || 1000) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Rebalance (Days)</label>
              <input
                type="number"
                min={1}
                value={config.rebalanceEveryDays}
                onChange={(e) => setConfig({ ...config, rebalanceEveryDays: Math.max(1, Number(e.target.value) || 1) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Pool participation (%)</label>
              <input
                type="number" min={0} max={100} step={1}
                value={Math.round(config.liquidityParticipationCap * 100)}
                onChange={(e) => setConfig({ ...config, liquidityParticipationCap: Math.max(0, Math.min(1, Number(e.target.value) / 100)) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Fee (bps)</label>
              <input
                type="number"
                min={0}
                value={config.feeBps}
                onChange={(e) => setConfig({ ...config, feeBps: Math.max(0, Number(e.target.value) || 0) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Slippage (bps)</label>
              <input
                type="number"
                min={0}
                value={config.slippageBps}
                onChange={(e) => setConfig({ ...config, slippageBps: Math.max(0, Number(e.target.value) || 0) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Target Vol (%)</label>
              <input
                type="number"
                value={Math.round(config.targetVolAnnual * 100)}
                onChange={(e) => setConfig({ ...config, targetVolAnnual: Math.max(0.05, Number(e.target.value) / 100) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Exec Delay (Days)</label>
              <input
                type="number"
                min={0}
                max={5}
                value={config.executionDelayDays}
                onChange={(e) => setConfig({ ...config, executionDelayDays: Math.max(0, Number(e.target.value) || 0) })}
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Short / Long MA</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  value={config.shortMaWindow}
                  onChange={(e) => setConfig({ ...config, shortMaWindow: Number(e.target.value) || 5 })}
                  className="bs-input w-1/2 font-mono-num"
                />
                <input
                  type="number"
                  value={config.longMaWindow}
                  onChange={(e) => setConfig({ ...config, longMaWindow: Number(e.target.value) || 20 })}
                  className="bs-input w-1/2 font-mono-num"
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Max Pos Weight</label>
              <input
                type="number"
                step="0.05"
                min={0.1}
                max={1}
                value={config.maxPositionWeight}
                onChange={(e) => setConfig({ ...config, maxPositionWeight: Number(e.target.value) || 1 })}
                className="bs-input w-full font-mono-num"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button type="button" onClick={() => void handleRun()} className="bs-btn-gold flex-1 py-2 flex items-center justify-center gap-1.5">
              <Play className="w-3.5 h-3.5" />
              <span>Run Paper Backtest</span>
            </button>
            {result && (
              <button type="button" onClick={handleExport} className="bs-btn-ghost px-3 flex items-center gap-1">
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
            )}
          </div>

          {error && (
            <div className="text-xs text-[#FF5263] bg-[#FF5263]/10 border border-[#FF5263]/30 p-2 rounded">
              {error}
            </div>
          )}

          {result?.walkForwardSummary && (
            <div className="bs-panel-2 p-3 text-xs space-y-1">
              <div className="font-semibold text-[#38C7D9]">
                Walk-Forward ({result.walkForwardSummary.folds} folds)
              </div>
              <div className="flex justify-between font-mono-num">
                <span className="text-[#8792A5]">Avg In-Sample</span>
                <span>{(result.walkForwardSummary.avgInSampleReturn * 100).toFixed(2)}%</span>
              </div>
              <div className="flex justify-between font-mono-num">
                <span className="text-[#8792A5]">Avg Out-of-Sample</span>
                <span>{(result.walkForwardSummary.avgOutOfSampleReturn * 100).toFixed(2)}%</span>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-8 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricCard
              label="Net Return"
              value={result ? `${(result.netTotalReturn * 100).toFixed(2)}%` : "—"}
              subvalue={result ? `Gross ${(result.grossTotalReturn * 100).toFixed(2)}%` : undefined}
              tone={(result?.netTotalReturn ?? 0) >= 0 ? "positive" : "risk"}
            />
            <MetricCard
              label="Max Drawdown"
              value={result ? `-${(result.maxDrawdown * 100).toFixed(2)}%` : "—"}
              tone="risk"
            />
            <MetricCard
              label="Sharpe / Sortino"
              value={result?.sharpeRatio != null ? result.sharpeRatio.toFixed(2) : "—"}
              subvalue={result?.sortinoRatio != null ? `Sortino ${result.sortinoRatio.toFixed(2)}` : undefined}
              tone="cyan"
            />
            <MetricCard
              label="Trades / Tx Cost"
              value={result ? `${result.tradeCount}` : "—"}
              subvalue={
                result
                  ? `Cost $${result.totalTransactionCostUsd.toFixed(0)} · Win ${((result.winRate ?? 0) * 100).toFixed(0)}%`
                  : undefined
              }
              tone="gold"
            />
          </div>

          <div className="bs-panel p-4 space-y-2">
            <h2 className="font-display text-sm font-semibold">
              Equity Curve vs Benchmark ({result?.tradingDays ?? 0} days)
            </h2>
            <EChartBox option={equityOption} height={260} ariaLabel="Backtest equity curve" />
          </div>

          {result && (
            <div className="bs-panel overflow-x-auto max-h-72">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E] sticky top-0">
                  <tr>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Asset</th>
                    <th className="p-2.5">Side</th>
                    <th className="p-2.5 text-right">Qty</th>
                    <th className="p-2.5 text-right">Exec Price</th>
                    <th className="p-2.5 text-right">Notional</th>
                    <th className="p-2.5 text-right">Fee + Slip</th>
                    <th className="p-2.5">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#28313E]/60 font-mono-num">
                  {result.trades.slice(0, 80).map((t, idx) => (
                    <tr key={`${t.timestamp}-${t.assetId}-${idx}`}>
                      <td className="p-2.5">{new Date(t.timestamp).toISOString().slice(0, 10)}</td>
                      <td className="p-2.5 font-semibold">{t.symbol}</td>
                      <td className={`p-2.5 ${t.side === "BUY" ? "text-[#40CB95]" : "text-[#FF5263]"}`}>
                        {t.side}
                      </td>
                      <td className="p-2.5 text-right">{t.quantity.toFixed(4)}</td>
                      <td className="p-2.5 text-right">${t.executionPrice.toFixed(2)}</td>
                      <td className="p-2.5 text-right">${t.notionalUsd.toFixed(0)}</td>
                      <td className="p-2.5 text-right text-[#D4AE63]">
                        ${(t.feeUsd + t.slippageUsd).toFixed(2)}
                      </td>
                      <td className="p-2.5 font-sans text-[#8792A5]">{t.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </TerminalShell>
  );
}
