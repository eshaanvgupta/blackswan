"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { generateCouncilFindings } from "@/lib/council/council-engine";
import { buildPoolDependencyNetwork } from "@/lib/liquidity/contagion-network";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

export default function IntelligenceCouncilPage() {
  const { portfolio, valuation, metrics } = usePortfolioData(90);
  const latestLiquidity = useWorkspaceStore((s) => s.latestLiquidity);
  const latestMonteCarlo = useWorkspaceStore((s) => s.monteCarloRuns.find((r) => r.portfolioId === portfolio.id)?.result ?? null);
  const latestOptimization = useWorkspaceStore((s) => s.optimizationRuns.find((r) => r.portfolioId === portfolio.id)?.result ?? null);
  const latestTokenSecurity = useWorkspaceStore((s) => s.latestTokenSecurity);
  const poolsByAssetId = useWorkspaceStore((s) => s.poolsByAssetId);

  const [llmNarrative, setLlmNarrative] = useState<string | null>(null);
  const [llmStatus, setLlmStatus] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const poolNetwork = useMemo(() => buildPoolDependencyNetwork(valuation, portfolio.positions, poolsByAssetId),
    [valuation, portfolio.positions, poolsByAssetId]);
  const networkOption = useMemo(() => ({
    tooltip: { formatter: "{b}" },
    series: [{ type: "graph" as const, layout: "force" as const, roam: true,
      force: { repulsion: 170, edgeLength: 100 },
      label: { show: true, color: "#F1F4F8", fontSize: 10 },
      lineStyle: { color: "#8792A5", opacity: 0.55 },
      data: [
        ...poolNetwork.assetNodes.map((asset) => ({ id: `asset:${asset.id}`, name: asset.symbol,
          detail: `$${asset.valueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} marked`,
          symbolSize: 38, itemStyle: { color: "#D4AE63" } })),
        ...poolNetwork.poolNodes.map((pool) => ({ id: `pool:${pool.address}`, name: pool.dexId,
          detail: `${pool.name}; observed TVL ${pool.reserveUsd === null ? "unknown" : `$${pool.reserveUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}`,
          symbolSize: 26, itemStyle: { color: "#38C7D9" } })),
      ],
      links: poolNetwork.edges.map((edge) => ({ source: `asset:${edge.assetId}`, target: `pool:${edge.poolAddress}` })),
    }],
  }), [poolNetwork]);

  const findings = useMemo(
    () =>
      generateCouncilFindings({
        valuation,
        metrics,
        liquidity: latestLiquidity && portfolio.positions.some((p) => p.solanaMint && (p.solanaMint === latestLiquidity.pool.baseTokenAddress || p.solanaMint === latestLiquidity.pool.quoteTokenAddress)) ? latestLiquidity : null,
        monteCarlo: latestMonteCarlo,
        optimization: latestOptimization,
        tokenSecurity: latestTokenSecurity && portfolio.positions.some((p) => p.solanaMint === latestTokenSecurity.mint) ? latestTokenSecurity : null,
        poolNetwork,
      }),
    [
      valuation,
      metrics,
      latestLiquidity,
      latestMonteCarlo,
      latestOptimization,
      latestTokenSecurity,
      portfolio.positions,
      poolNetwork,
    ]
  );

  const handleRequestSynthesis = async () => {
    setIsGenerating(true);
    setLlmStatus(null);
    try {
      const v95 = metrics?.varMetrics.find((v) => v.confidence === 0.95 && v.horizonDays === 1);
      const res = await fetch("/api/council/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          portfolioName: portfolio.name,
          totalValueUsd: valuation.totalPricedValueUsd,
          annualizedVol: metrics?.annualizedVolatility ?? null,
          var95_1dUsd: v95?.historicalVarUsd ?? null,
          cvar95_1dUsd: v95?.expectedShortfallUsd ?? null,
          findingsSummary: findings.map((f) => ({
            specialist: f.specialist,
            title: f.title,
            evidence: f.numericalEvidence,
          })),
        }),
      });
      const json = await res.json();
      if (json.available && json.narrative) {
        setLlmNarrative(json.narrative);
      } else {
        setLlmStatus(json.message || json.error || "Optional model endpoint not configured.");
      }
    } catch (err) {
      setLlmStatus(err instanceof Error ? err.message : "Failed to query optional narrative service");
    } finally {
      setIsGenerating(false);
    }
  };

  const severityStyles = {
    info: "border-[#38C7D9]/40 text-[#38C7D9]",
    elevated: "border-[#D4AE63]/50 text-[#D4AE63]",
    critical: "border-[#FF5263]/60 text-[#FF5263]",
  };

  return (
    <TerminalShell
      title="Intelligence Council"
      subtitle="Six deterministic quantitative risk specialists evaluating live shared portfolio calculations"
    >
      <div className="bs-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#8792A5]">
          All findings below are computed deterministically from{" "}
          <strong className="text-[#F1F4F8]">{portfolio.name}</strong> ($
          {valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })})
          without requiring any LLM.
        </div>
        <button
          type="button"
          disabled={isGenerating}
          onClick={() => void handleRequestSynthesis()}
          className="bs-btn-ghost text-xs flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#D4AE63]" />
          <span>{isGenerating ? "Checking Model..." : "Optional Model Summary"}</span>
        </button>
      </div>

      {llmStatus && (
        <div className="bs-panel-2 p-3 text-xs text-[#8792A5]">{llmStatus}</div>
      )}
      {llmNarrative && (
        <div className="bs-panel p-4 text-xs space-y-1 border-[#D4AE63]/50">
          <div className="text-[11px] uppercase text-[#D4AE63] font-semibold">
            Model-Assisted Briefing (Strictly Grounded Inputs)
          </div>
          <p className="text-[#F1F4F8] leading-relaxed whitespace-pre-wrap">{llmNarrative}</p>
        </div>
      )}

      <section className="bs-panel p-4 space-y-2 text-xs">
        <h2 className="font-display text-sm font-semibold">Observed Portfolio Pool Dependency Network</h2>
        <p>{poolNetwork.assetNodes.length} held Solana mint(s), {poolNetwork.poolNodes.length} indexed pool(s), {poolNetwork.sharedPools.length} shared pool(s).
          Pool-covered marked exposure ${poolNetwork.coveredSolanaValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })};
          uncovered Solana exposure ${poolNetwork.uncoveredSolanaValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}.</p>
        {poolNetwork.edges.length > 0 && <EChartBox option={networkOption} height={280} ariaLabel="Portfolio Solana asset and pool dependency network" />}
        {poolNetwork.sharedPools.map((pool) => <p key={pool.address} className="text-[#D4AE63]">
          Shared pool {pool.address.slice(0, 8)}: {pool.heldSymbols.join(" / ")} depend on one ${pool.reserveUsd === null ? "unmeasured" : `$${pool.reserveUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`} TVL pool; combined marked exposure ${pool.dependentExposureUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}.
        </p>)}
        {poolNetwork.poolNodes.length > 0 && <p className="text-[#8792A5]">
          Pool evidence: {poolNetwork.poolNodes.map((pool) => `${pool.dexId} ${pool.address.slice(0, 8)} (${pool.source}, fetched ${new Date(pool.retrievedAt).toLocaleString()})`).join("; ")}.
        </p>}
        <p className="text-[#8792A5]">{poolNetwork.disclosure}</p>
      </section>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {findings.map((f) => (
          <div key={f.specialist} className="bs-panel p-4 flex flex-col justify-between space-y-3">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold tracking-wider text-[#D4AE63]">
                  {f.specialist}
                </span>
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono-num uppercase ${severityStyles[f.severity]}`}
                >
                  {f.severity}
                </span>
              </div>

              <h2 className="text-sm font-semibold text-[#F1F4F8]">{f.title}</h2>
              <p className="text-xs text-[#F1F4F8]/90 leading-relaxed">{f.observedIssue}</p>

              <div className="bs-panel-2 p-2.5 font-mono-num text-[11px] text-[#38C7D9]">
                {f.numericalEvidence}
              </div>

              <div className="text-[11px] text-[#8792A5] space-y-1">
                <div>
                  <strong className="text-[#F1F4F8]/80">Source:</strong> {f.dataSource}
                </div>
                <div>
                  <strong className="text-[#F1F4F8]/80">Assumptions:</strong> {f.assumptions}
                </div>
                <div>
                  <strong className="text-[#F1F4F8]/80">Limitations:</strong> {f.limitations}
                </div>
              </div>
            </div>

            <Link
              href={f.suggestedAction.route}
              className="bs-btn-ghost text-xs flex items-center justify-between py-2"
            >
              <span>{f.suggestedAction.label}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#D4AE63]" />
            </Link>
          </div>
        ))}
      </div>
    </TerminalShell>
  );
}
