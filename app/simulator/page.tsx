"use client";

import React, { useMemo, useState } from "react";
import { Download, Flame, Play } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { valuatePortfolio } from "@/lib/portfolio/valuation";
import { CRISIS_PRESETS, runCrisisSimulation } from "@/lib/scenarios/crisis-engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { CrisisResult, CrisisScenarioConfig, CrisisScenarioId } from "@/lib/types";

export default function BlackSwanSimulatorPage() {
  const { portfolio, valuation, metrics } = usePortfolioData(90);
  const portfolios = useWorkspaceStore((s) => s.portfolios);
  const livePricesById = useWorkspaceStore((s) => s.livePricesById);
  const recordCrisisRun = useWorkspaceStore((s) => s.recordCrisisRun);
  const crisisRuns = useWorkspaceStore((s) => s.crisisRuns);

  const [scenarioId, setScenarioId] = useState<CrisisScenarioId>("blackswan_protocol");
  const [config, setConfig] = useState<CrisisScenarioConfig>(CRISIS_PRESETS.blackswan_protocol);
  const [comparePortfolioId, setComparePortfolioId] = useState<string>("");
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const selectPreset = (id: CrisisScenarioId) => {
    setScenarioId(id);
    setConfig({ ...CRISIS_PRESETS[id], assetOverrides: {} });
  };

  const result: CrisisResult = useMemo(
    () =>
      runCrisisSimulation({
        valuation,
        scenario: config,
        portfolioName: portfolio.name,
        covMatrixDaily: metrics?.covarianceMatrixDaily,
        assetIdsInCov: metrics?.assetIds,
      }),
    [valuation, config, portfolio.name, metrics]
  );

  const comparedResult = useMemo(() => {
    const p2 = portfolios.find((p) => p.id === comparePortfolioId);
    if (!p2 || p2.id === portfolio.id) return null;
    const v2 = valuatePortfolio(p2, livePricesById);
    return runCrisisSimulation({
      valuation: v2,
      scenario: config,
      portfolioName: p2.name,
    });
  }, [portfolios, comparePortfolioId, portfolio.id, livePricesById, config]);

  const cascadeOption = useMemo(() => {
    return {
      grid: { left: 60, right: 20, top: 24, bottom: 32 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      xAxis: {
        type: "category" as const,
        data: result.cascadeStages.map((s) => s.stage),
      },
      yAxis: {
        type: "value" as const,
        axisLabel: {
          formatter: (v: number) => `$${(v / 1000).toFixed(0)}k`,
        },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "Portfolio Value (USD)",
          type: "bar" as const,
          barWidth: "46%",
          data: result.cascadeStages.map((s, idx) => ({
            value: Math.round(s.valueUsd),
            itemStyle: {
              color:
                idx === 0
                  ? "#38C7D9"
                  : idx === result.cascadeStages.length - 1
                    ? "#FF5263"
                    : "#D4AE63",
            },
          })),
        },
      ],
    };
  }, [result]);

  const handleSaveRun = async () => {
    await recordCrisisRun(result);
    setSavedToast(`Saved ${result.scenario.name} run to Risk Vault.`);
    setTimeout(() => setSavedToast(null), 3000);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `blackswan-crisis-${config.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <TerminalShell
      title="Black Swan Crisis Simulator"
      subtitle="Ten configurable systemic tail scenarios with liquidity cliffs, stablecoin depegs, correlation locks & leverage margin stress"
    >
      {/* 10 Scenario Selector Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {(Object.values(CRISIS_PRESETS) as CrisisScenarioConfig[]).map((preset) => {
          const active = scenarioId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => selectPreset(preset.id)}
              className={`p-2.5 rounded border text-left transition-colors cursor-pointer ${
                active
                  ? preset.id === "blackswan_protocol"
                    ? "bg-[#FF5263]/15 border-[#FF5263] text-[#F1F4F8]"
                    : "bg-[#171D27] border-[#D4AE63] text-[#D4AE63]"
                  : "bg-[#10141B] border-[#28313E] text-[#8792A5] hover:text-[#F1F4F8]"
              }`}
            >
              <div className="text-xs font-semibold flex items-center gap-1.5">
                {preset.id === "blackswan_protocol" && <Flame className="w-3.5 h-3.5 text-[#FF5263]" />}
                <span className="truncate">{preset.name}</span>
              </div>
              <div className="text-[10px] opacity-80 truncate mt-0.5">
                Mkt {(preset.marketShockPct * 100).toFixed(0)}% · Liq -{(preset.liquidityReductionPct * 100).toFixed(0)}%
              </div>
            </button>
          );
        })}
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <MetricCard
          label="Initial Value"
          value={`$${result.initialValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
          tone="cyan"
        />
        <MetricCard
          label="Post-Shock MTM"
          value={`$${result.postShockValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
          subvalue={`-${(result.mtmLossPct * 100).toFixed(1)}% ($${result.mtmLossUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })})`}
          tone="risk"
        />
        <MetricCard
          label="Exit Slippage Cost"
          value={`$${result.estimatedExecutionCostUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
          subvalue={`Under ${(config.liquidityReductionPct * 100).toFixed(0)}% depth drain`}
          tone="gold"
        />
        <MetricCard
          label="Recoverable Value"
          value={`$${result.recoverableValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
          subvalue={`-${(result.recoverableLossPct * 100).toFixed(1)}% total impairment`}
          tone="risk"
        />
        <MetricCard
          label="Stressed Ann. Vol"
          value={
            result.stressedPortfolioVolAnnual !== null
              ? `${(result.stressedPortfolioVolAnnual * 100).toFixed(1)}%`
              : "N/A"
          }
          subvalue={`Corr lock = ${config.correlationOverride.toFixed(2)}`}
        />
        <MetricCard
          label="Margin / Withdrawal"
          value={result.marginBreached ? "LIQUIDATION BREACH" : "SOLVENT"}
          subvalue={
            result.withdrawalShortfallUsd > 0
              ? `Shortfall $${result.withdrawalShortfallUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
              : `Margin ${(result.marginRatio * 100).toFixed(1)}%`
          }
          tone={result.marginBreached || result.withdrawalShortfallUsd > 0 ? "risk" : "positive"}
        />
      </div>

      <div className="grid lg:grid-cols-12 gap-4">
        {/* Interactive Parameter Sliders */}
        <div className="lg:col-span-5 bs-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">{config.name} Parameters</h2>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => void handleSaveRun()} className="bs-btn-gold text-xs flex items-center gap-1">
                <Play className="w-3 h-3" />
                <span>Store Run</span>
              </button>
              <button type="button" onClick={handleExportJson} className="bs-btn-ghost text-xs flex items-center gap-1">
                <Download className="w-3 h-3" />
                <span>JSON</span>
              </button>
            </div>
          </div>
          <p className="text-xs text-[#8792A5]">{config.description}</p>
          {savedToast && <div className="text-xs text-[#40CB95]">{savedToast}</div>}

          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Major Market Shock</span>
                <span className="font-mono-num text-[#FF5263]">{(config.marketShockPct * 100).toFixed(0)}%</span>
              </span>
              <input
                type="range"
                min={-95}
                max={20}
                value={Math.round(config.marketShockPct * 100)}
                onChange={(e) => setConfig({ ...config, marketShockPct: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Solana Ecosystem Shock</span>
                <span className="font-mono-num text-[#FF5263]">{(config.solanaBetaShockPct * 100).toFixed(0)}%</span>
              </span>
              <input
                type="range"
                min={-98}
                max={20}
                value={Math.round(config.solanaBetaShockPct * 100)}
                onChange={(e) => setConfig({ ...config, solanaBetaShockPct: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Long-Tail Shock</span>
                <span className="font-mono-num text-[#FF5263]">{(config.longTailShockPct * 100).toFixed(0)}%</span>
              </span>
              <input
                type="range"
                min={-99}
                max={20}
                value={Math.round(config.longTailShockPct * 100)}
                onChange={(e) => setConfig({ ...config, longTailShockPct: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Stablecoin Depeg</span>
                <span className="font-mono-num text-[#D4AE63]">{(config.stablecoinDepegPct * 100).toFixed(1)}%</span>
              </span>
              <input
                type="range"
                min={-80}
                max={0}
                step={1}
                value={Math.round(config.stablecoinDepegPct * 100)}
                onChange={(e) => setConfig({ ...config, stablecoinDepegPct: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Liquidity Drain</span>
                <span className="font-mono-num text-[#38C7D9]">{(config.liquidityReductionPct * 100).toFixed(0)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={95}
                value={Math.round(config.liquidityReductionPct * 100)}
                onChange={(e) => setConfig({ ...config, liquidityReductionPct: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Correlation Lock</span>
                <span className="font-mono-num text-[#38C7D9]">{config.correlationOverride.toFixed(2)}</span>
              </span>
              <input
                type="range"
                min={0}
                max={99}
                value={Math.round(config.correlationOverride * 100)}
                onChange={(e) => setConfig({ ...config, correlationOverride: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Leverage Multiple</span>
                <span className="font-mono-num text-[#D4AE63]">{config.leverageMultiple.toFixed(1)}x</span>
              </span>
              <input
                type="range"
                min={10}
                max={50}
                value={Math.round(config.leverageMultiple * 10)}
                onChange={(e) => setConfig({ ...config, leverageMultiple: Number(e.target.value) / 10 })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8792A5] flex justify-between">
                <span>Withdrawal Pressure</span>
                <span className="font-mono-num">{(config.withdrawalPressurePct * 100).toFixed(0)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(config.withdrawalPressurePct * 100)}
                onChange={(e) => setConfig({ ...config, withdrawalPressurePct: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#28313E] text-xs">
            <div>
              <label className="text-[10px] text-[#8792A5]">Maint. Margin %</label>
              <input
                type="number"
                value={Math.round(config.maintenanceMarginPct * 100)}
                onChange={(e) => setConfig({ ...config, maintenanceMarginPct: Number(e.target.value) / 100 })}
                className="bs-input w-full font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Exec Cost (bps)</label>
              <input
                type="number"
                value={config.executionCostBps}
                onChange={(e) => setConfig({ ...config, executionCostBps: Math.max(0, Number(e.target.value) || 0) })}
                className="bs-input w-full font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">Recovery Days</label>
              <input
                type="number"
                value={config.recoveryDays}
                onChange={(e) => setConfig({ ...config, recoveryDays: Math.max(1, Number(e.target.value) || 1) })}
                className="bs-input w-full font-mono-num text-xs"
              />
            </div>
          </div>
        </div>

        {/* Cause-and-Effect Shock Cascade Visualization */}
        <div className="lg:col-span-7 bs-panel p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold">
              Cause-and-Effect Contagion Cascade
            </h2>
            {portfolios.length >= 2 && (
              <select
                value={comparePortfolioId}
                onChange={(e) => setComparePortfolioId(e.target.value)}
                className="bs-input text-xs"
              >
                <option value="">Compare against another portfolio...</option>
                {portfolios
                  .filter((p) => p.id !== portfolio.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            )}
          </div>

          <EChartBox option={cascadeOption} height={220} ariaLabel="Crisis cascade bar chart" />

          <div className="grid sm:grid-cols-4 gap-2">
            {result.cascadeStages.map((st, idx) => (
              <div key={st.stage} className="bs-panel-2 p-2.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase text-[#8792A5]">
                  Stage {idx + 1}: {st.stage}
                </div>
                <div className="font-mono-num text-sm font-semibold text-[#F1F4F8]">
                  ${st.valueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </div>
                <div className="text-[10px] text-[#FF5263] font-mono-num">
                  {st.deltaUsd < 0
                    ? `-$${Math.abs(st.deltaUsd).toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                    : "Baseline"}
                </div>
                <div className="text-[10px] text-[#8792A5]">{st.detail}</div>
              </div>
            ))}
          </div>

          {comparedResult && (
            <div className="bs-panel-2 p-3 text-xs flex flex-wrap justify-between gap-2 border border-[#38C7D9]/40">
              <span>
                Comparison ({comparedResult.portfolioName}): Recoverable{" "}
                <strong className="font-mono-num text-[#38C7D9]">
                  ${comparedResult.recoverableValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </strong>{" "}
                (-{(comparedResult.recoverableLossPct * 100).toFixed(1)}%)
              </span>
              <span className="font-mono-num text-[#D4AE63]">
                Relative Survival Delta:{" "}
                {((comparedResult.recoverableLossPct - result.recoverableLossPct) * 100).toFixed(1)} pp
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Per-Asset Breakdown with Individual Shock Override */}
      <div className="bs-panel overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E]">
            <tr>
              <th className="p-3">Asset</th>
              <th className="p-3">Class</th>
              <th className="p-3 text-right">Initial Gross</th>
              <th className="p-3 text-right">Applied Shock % (Override)</th>
              <th className="p-3 text-right">Post-Shock MTM</th>
              <th className="p-3 text-right">Exit Slippage</th>
              <th className="p-3 text-right">Recoverable</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#28313E]/60 font-mono-num">
            {result.assetImpacts.map((imp) => (
              <tr key={imp.assetId}>
                <td className="p-3 font-semibold text-[#F1F4F8]">{imp.symbol}</td>
                <td className="p-3 text-[#8792A5]">{imp.assetClass}</td>
                <td className="p-3 text-right">
                  ${imp.initialValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </td>
                <td className="p-3 text-right">
                  <input
                    type="number"
                    step="5"
                    min={-99}
                    max={200}
                    value={Math.round(imp.shockPct * 100)}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        assetOverrides: {
                          ...config.assetOverrides,
                          [imp.assetId]: Number(e.target.value) / 100,
                        },
                      })
                    }
                    className="bs-input w-20 text-right font-mono-num text-xs py-0.5 text-[#FF5263]"
                  />
                </td>
                <td className="p-3 text-right">
                  ${imp.postShockValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </td>
                <td className="p-3 text-right text-[#D4AE63]">
                  -${imp.estimatedExecutionCostUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </td>
                <td className="p-3 text-right text-[#40CB95]">
                  ${imp.recoverableValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {crisisRuns.length > 0 && (
        <div className="text-xs text-[#8792A5]">
          Stored crisis runs in Risk Vault: <strong className="text-[#F1F4F8]">{crisisRuns.length}</strong>
        </div>
      )}
    </TerminalShell>
  );
}
