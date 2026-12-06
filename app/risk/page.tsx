"use client";

import React, { useMemo, useState } from "react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

export default function QuantitativeRiskLabPage() {
  const [historyDays, setHistoryDays] = useState<90 | 180 | 365>(90);
  const { portfolio, valuation, metrics, isLoadingHistory, historyErrors, historyError, refetchAll } = usePortfolioData(historyDays);
  const historyAttributionByKey = useWorkspaceStore((s) => s.historyAttributionByKey);

  const corrHeatmapOption = useMemo(() => {
    if (!metrics || metrics.symbols.length === 0) return {};
    const syms = metrics.symbols;
    const data: [number, number, number][] = [];
    for (let i = 0; i < syms.length; i++) {
      for (let j = 0; j < syms.length; j++) {
        data.push([j, i, Number((metrics.correlationMatrix[i]?.[j] ?? 0).toFixed(2))]);
      }
    }
    return {
      grid: { left: 60, right: 30, top: 20, bottom: 50 },
      tooltip: { position: "top" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      xAxis: { type: "category" as const, data: syms },
      yAxis: { type: "category" as const, data: syms },
      visualMap: {
        min: -1,
        max: 1,
        calculable: false,
        orient: "horizontal" as const,
        left: "center",
        bottom: 0,
        inRange: { color: ["#FF5263", "#171D27", "#38C7D9"] },
        textStyle: { color: "#8792A5", fontSize: 10 },
      },
      series: [
        {
          name: "Correlation",
          type: "heatmap" as const,
          data,
          label: { show: true, color: "#F1F4F8", fontSize: 11 },
        },
      ],
    };
  }, [metrics]);

  const riskContribOption = useMemo(() => {
    const rows = metrics?.riskContributions ?? [];
    return {
      grid: { left: 50, right: 20, top: 24, bottom: 28 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      legend: { textStyle: { color: "#8792A5" }, top: 0 },
      xAxis: { type: "category" as const, data: rows.map((r) => r.symbol) },
      yAxis: {
        type: "value" as const,
        axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "Capital Weight",
          type: "bar" as const,
          itemStyle: { color: "#38C7D9" },
          data: rows.map((r) => Number(r.weight.toFixed(4))),
        },
        {
          name: "Risk Contribution %",
          type: "bar" as const,
          itemStyle: { color: "#D4AE63" },
          data: rows.map((r) => Number(r.percentageRiskContribution.toFixed(4))),
        },
      ],
    };
  }, [metrics]);

  const drawdownAndRollingOption = useMemo(() => {
    const series = metrics?.portfolioReturnsDaily ?? [];
    return {
      grid: { left: 52, right: 20, top: 24, bottom: 28 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      xAxis: {
        type: "category" as const,
        data: series.map((p) => new Date(p.timestamp).toISOString().slice(0, 10)),
      },
      yAxis: {
        type: "value" as const,
        axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "Portfolio Drawdown",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#FF5263", width: 2 },
          areaStyle: { color: "rgba(255, 82, 99, 0.14)" },
          data: series.map((p) => Number(p.drawdown.toFixed(4))),
        },
      ],
    };
  }, [metrics]);

  const lossHistogramOption = useMemo(() => {
    const rets = metrics?.portfolioReturnsDaily.map((d) => d.ret) ?? [];
    if (rets.length < 5) return {};
    const min = Math.min(...rets);
    const max = Math.max(...rets);
    const bins = 20;
    const width = Math.max(1e-5, (max - min) / bins);
    const counts = new Array<number>(bins).fill(0);
    for (const r of rets) {
      const idx = Math.max(0, Math.min(bins - 1, Math.floor((r - min) / width)));
      counts[idx]! += 1;
    }
    return {
      grid: { left: 40, right: 16, top: 20, bottom: 28 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      xAxis: {
        type: "category" as const,
        data: counts.map((_, i) => `${((min + i * width) * 100).toFixed(1)}%`),
      },
      yAxis: { type: "value" as const, splitLine: { lineStyle: { color: "#171D27" } } },
      series: [
        {
          name: "Daily Return Frequency",
          type: "bar" as const,
          data: counts.map((c, i) => ({
            value: c,
            itemStyle: { color: min + i * width < 0 ? "#FF5263" : "#40CB95" },
          })),
        },
      ],
    };
  }, [metrics]);

  return (
    <TerminalShell
      title="Quantitative Risk Laboratory"
      subtitle={`Aligned covariance, component risk contributions & VaR/CVaR matrix for ${portfolio.name}`}
    >
      {metrics && <p className="text-xs text-[#8792A5]">Historical coverage
        {" "}{((metrics.coveredPortfolioWeight ?? 1) * 100).toFixed(1)}% of marked value.
        Excluded exposure ${(metrics.excludedExposureUsd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}.
        {metrics.analyticalCoverageComplete === false && " Whole-portfolio risk estimates are unavailable."}
      </p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[#8792A5]">
          Aligned Observations:{" "}
          <span className="font-mono-num text-[#F1F4F8]">
            {metrics?.observationsAligned ?? 0} days
          </span>{" "}
          | Risk-Free Rate:{" "}
          <span className="font-mono-num text-[#38C7D9]">
            {((metrics?.riskFreeRateAnnual ?? 0.04) * 100).toFixed(1)}%
          </span>
        </div>
        <div className="flex gap-1.5">
          <button type="button" disabled={isLoadingHistory} onClick={() => void refetchAll()}
            className="px-2.5 py-1 rounded text-xs border border-[#28313E] text-[#38C7D9] cursor-pointer disabled:opacity-50">
            {isLoadingHistory ? "Loading..." : "Refresh data"}
          </button>
          {([90, 180, 365] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setHistoryDays(d)}
              className={`px-2.5 py-1 rounded text-xs font-mono-num border cursor-pointer ${
                historyDays === d
                  ? "bg-[#171D27] border-[#D4AE63] text-[#D4AE63]"
                  : "border-[#28313E] text-[#8792A5]"
              }`}
            >
              {d}D Window
            </button>
          ))}
        </div>
      </div>
      <div className="text-[11px] text-[#8792A5] flex flex-wrap gap-x-4 gap-y-1">
        {valuation.rows.filter((row) => row.isPriced && row.weight > 0).map((row) => {
          const source = historyAttributionByKey[`${row.assetId}:${historyDays}`];
          return <span key={row.positionId}>
            {row.symbol}: {source ? `${source.source} · ${source.freshness} · fetched ${new Date(source.retrievedAt).toLocaleString()} · last observation ${source.observationAt ? new Date(source.observationAt).toLocaleString() : "unknown"}` : "history unavailable"}
          </span>;
        })}
      </div>
      {(historyError || Object.keys(historyErrors).length > 0) && <div role="alert" className="bs-panel p-3 text-xs text-[#FF5263]">
        Historical coverage failed for {Object.keys(historyErrors).length} asset(s): {Object.entries(historyErrors)
          .map(([assetId, reason]) => `${assetId}: ${reason}`).join("; ") || historyError}. Affected exposure is excluded from risk estimates.
      </div>}

      {metrics?.warnings.length ? (
        <div className="bs-panel p-3 text-xs text-[#D4AE63] border-[#D4AE63]/40">
          {metrics.warnings.join(" ")}
        </div>
      ) : null}

      {/* Core Quantitative Ratios */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <MetricCard
          label="Ann. Return"
          value={metrics && metrics.analyticalCoverageComplete !== false ? `${(metrics.annualizedReturn * 100).toFixed(2)}%` : "—"}
          tone={(metrics?.annualizedReturn ?? 0) >= 0 ? "positive" : "risk"}
          tooltip={`Compounded annualized return using ${metrics?.annualizationDays ?? 365} observations/year.`}
        />
        <MetricCard
          label="Ann. Volatility"
          value={metrics && metrics.analyticalCoverageComplete !== false ? `${(metrics.annualizedVolatility * 100).toFixed(2)}%` : "—"}
          tone="gold"
          tooltip={`sqrt(w^T * Sigma * w) * sqrt(${metrics?.annualizationDays ?? 365})`}
        />
        <MetricCard
          label="Downside Dev."
          value={metrics && metrics.analyticalCoverageComplete !== false ? `${(metrics.downsideDeviationAnnual * 100).toFixed(2)}%` : "—"}
          tooltip="Annualized root mean squared negative excess return below risk-free rate."
        />
        <MetricCard
          label="Max Drawdown"
          value={metrics && metrics.analyticalCoverageComplete !== false ? `-${(metrics.maxDrawdown * 100).toFixed(2)}%` : "—"}
          subvalue={metrics && metrics.analyticalCoverageComplete !== false ? `${metrics.maxDrawdownDurationDays}d longest` : undefined}
          tone="risk"
        />
        <MetricCard
          label="Sharpe Ratio"
          value={metrics?.sharpeRatio !== null && metrics && metrics.analyticalCoverageComplete !== false ? metrics.sharpeRatio.toFixed(2) : "N/A"}
          tone="cyan"
          tooltip="(R_annual - R_f) / Vol_annual"
        />
        <MetricCard
          label="Sortino Ratio"
          value={metrics?.sortinoRatio !== null && metrics && metrics.analyticalCoverageComplete !== false ? metrics.sortinoRatio.toFixed(2) : "N/A"}
          tooltip="(R_annual - R_f) / DownsideDev_annual"
        />
        <MetricCard
          label="Calmar Ratio"
          value={metrics?.calmarRatio !== null && metrics && metrics.analyticalCoverageComplete !== false ? metrics.calmarRatio.toFixed(2) : "N/A"}
          tooltip="Annualized Return / Max Drawdown"
        />
        <MetricCard
          label="Beta (vs BTC)"
          value={
            metrics?.betaToBenchmark !== null && metrics && metrics.analyticalCoverageComplete !== false ? metrics.betaToBenchmark.toFixed(2) : "N/A"
          }
          subvalue={
            metrics?.trackingErrorAnnual !== null && metrics
              ? `TE ${(metrics.trackingErrorAnnual * 100).toFixed(1)}%`
              : undefined
          }
        />
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bs-panel p-4 space-y-2">
          <h2 className="font-display text-sm font-semibold">Pairwise Correlation Matrix</h2>
          {isLoadingHistory ? (
            <div className="h-[270px] flex items-center justify-center text-xs text-[#8792A5]">
              Aligning historical observations...
            </div>
          ) : (
            <EChartBox option={corrHeatmapOption} height={270} ariaLabel="Correlation heatmap" />
          )}
        </div>

        <div className="bs-panel p-4 space-y-2">
          <h2 className="font-display text-sm font-semibold">
            Weight vs Component Risk Contribution (Euler Decomposition)
          </h2>
          <EChartBox option={riskContribOption} height={270} ariaLabel="Risk contribution bar chart" />
        </div>

        <div className="bs-panel p-4 space-y-2">
          <h2 className="font-display text-sm font-semibold">Underwater Drawdown Curve</h2>
          <EChartBox option={drawdownAndRollingOption} height={250} ariaLabel="Portfolio drawdown curve" />
        </div>

        <div className="bs-panel p-4 space-y-2">
          <h2 className="font-display text-sm font-semibold">Daily Return Distribution</h2>
          <EChartBox option={lossHistogramOption} height={250} ariaLabel="Daily loss distribution" />
        </div>
      </div>

      {/* Value at Risk & Expected Shortfall Matrix */}
      <div className="bs-panel overflow-x-auto">
        <div className="p-4 border-b border-[#28313E] flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold">
            Value at Risk (VaR) &amp; Expected Shortfall (CVaR) Matrix
          </h2>
          <span className="text-[11px] text-[#8792A5]">
            Portfolio Baseline: $
            {valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}
          </span>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E]">
            <tr>
              <th className="p-3">Horizon</th>
              <th className="p-3">Confidence</th>
              <th className="p-3 text-right">Historical VaR</th>
              <th className="p-3 text-right">Parametric Normal VaR</th>
              <th className="p-3 text-right">Empirical Expected Shortfall (CVaR)</th>
              <th className="p-3 text-right">Parametric ES</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#28313E]/60 font-mono-num">
            {(metrics?.varMetrics ?? []).map((row) => (
              <tr key={`${row.horizonDays}-${row.confidence}`}>
                <td className="p-3">{row.horizonDays}d</td>
                <td className="p-3 text-[#38C7D9]">{(row.confidence * 100).toFixed(0)}%</td>
                <td className="p-3 text-right text-[#FF5263]">
                  {row.historicalVarPct !== null
                    ? `-${(row.historicalVarPct * 100).toFixed(2)}% ($${(row.historicalVarUsd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })})`
                    : "Insufficient window"}
                </td>
                <td className="p-3 text-right">
                  {row.parametricVarPct !== null
                    ? `-${(row.parametricVarPct * 100).toFixed(2)}% ($${(row.parametricVarUsd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })})`
                    : "N/A"}
                </td>
                <td className="p-3 text-right text-[#D4AE63]">
                  {row.expectedShortfallPct !== null
                    ? `-${(row.expectedShortfallPct * 100).toFixed(2)}% ($${(row.expectedShortfallUsd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })})`
                    : "Insufficient window"}
                </td>
                <td className="p-3 text-right text-[#8792A5]">
                  {row.parametricEsPct !== null
                    ? `-${(row.parametricEsPct * 100).toFixed(2)}%`
                    : "N/A"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </TerminalShell>
  );
}
