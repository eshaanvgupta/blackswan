"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EChartBox } from "@/components/charts/EChartBox";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { FreshnessBadge, MetricCard } from "@/components/ui/MetricCard";
import { analyzeLpPosition, analyzePoolLiquidity } from "@/lib/liquidity/liquidity-engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { DexPoolInfo, DexTrade, QuoteVenue, ReadonlyQuote } from "@/lib/types";

export default function LiquidityObservatoryPage() {
  const [subTab, setSubTab] = useState<"exit" | "lp">("exit");
  const [mintInput, setMintInput] = useState("So11111111111111111111111111111111111111112");
  const [positionUsd, setPositionUsd] = useState(50_000);
  const [exitMode, setExitMode] = useState<"immediate" | "staged">("immediate");
  const [stagedDays, setStagedDays] = useState(5);
  const [liquidityShockPct, setLiquidityShockPct] = useState(0);
  const [quoteAmount, setQuoteAmount] = useState("0.1");
  const [quoteOutputOverride, setQuoteOutputOverride] = useState("");
  const [quoteVenue, setQuoteVenue] = useState<QuoteVenue>("auto");
  const [quoteResult, setQuoteResult] = useState<ReadonlyQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  // LP Position Intelligence controls
  const [lpDepositUsd, setLpDepositUsd] = useState(25_000);
  const [lpHoldingDays, setLpHoldingDays] = useState(90);
  const [lpPriceRatio, setLpPriceRatio] = useState(0.65);

  const selectedPool = useWorkspaceStore((s) => s.selectedPool);
  const setSelectedPool = useWorkspaceStore((s) => s.setSelectedPool);
  const setLatestLiquidity = useWorkspaceStore((s) => s.setLatestLiquidity);

  const poolsQuery = useQuery({
    queryKey: ["liquidity-pools", mintInput],
    queryFn: async () => {
      const url = mintInput.trim()
        ? `/api/cg/pools?mode=token&mint=${encodeURIComponent(mintInput.trim())}`
        : "/api/cg/pools?mode=trending";
      const res = await fetch(url);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Pool lookup failed (${res.status})`);
      }
      return (await res.json()) as { pools: DexPoolInfo[] };
    },
    staleTime: 45_000,
  });

  const activePool = selectedPool ?? poolsQuery.data?.pools[0] ?? null;
  const quoteInputMint = activePool && [activePool.baseTokenAddress, activePool.quoteTokenAddress].includes(mintInput.trim())
    ? mintInput.trim() : activePool?.baseTokenAddress ?? "";
  const quoteOutputMint = activePool?.baseTokenAddress === quoteInputMint
    ? activePool?.quoteTokenAddress ?? "" : activePool?.baseTokenAddress ?? "";
  const quoteTargetMint = quoteOutputOverride.trim() || quoteOutputMint;
  const handleFetchQuote = async () => {
    if (!activePool) return;
    setQuoteLoading(true);
    setQuoteError(null);
    setQuoteResult(null);
    try {
      const params = new URLSearchParams({ inputMint: quoteInputMint, outputMint: quoteTargetMint,
        amount: quoteAmount.trim(), venue: quoteVenue });
      const response = await fetch(`/api/solana/quote?${params.toString()}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `Quote failed (${response.status})`);
      setQuoteResult(body as ReadonlyQuote);
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : "Quote unavailable.");
    } finally {
      setQuoteLoading(false);
    }
  };

  const tradesQuery = useQuery({
    queryKey: ["liquidity-pool-trades", activePool?.address],
    queryFn: async () => {
      if (!activePool) return { trades: [] as DexTrade[] };
      const res = await fetch(
        `/api/cg/pools?mode=trades&pool=${encodeURIComponent(activePool.address)}`
      );
      if (!res.ok) return { trades: [] as DexTrade[] };
      return (await res.json()) as { trades: DexTrade[] };
    },
    enabled: Boolean(activePool?.address),
    staleTime: 30_000,
  });

  const liquidityAnalysis = useMemo(() => {
    if (!activePool) return null;
    return analyzePoolLiquidity({
      pool: activePool,
      positionUsd,
      exitMode,
      stagedDays,
      liquidityShockPct: liquidityShockPct / 100,
    });
  }, [activePool, positionUsd, exitMode, stagedDays, liquidityShockPct]);

  useEffect(() => {
    setLatestLiquidity(liquidityAnalysis);
  }, [liquidityAnalysis, setLatestLiquidity]);

  const lpResult = useMemo(() => {
    if (!activePool) return null;
    return analyzeLpPosition({
      pool: activePool,
      depositUsd: lpDepositUsd,
      holdingDays: lpHoldingDays,
      priceRatioChange: lpPriceRatio,
    });
  }, [activePool, lpDepositUsd, lpHoldingDays, lpPriceRatio]);

  const cliffOption = useMemo(() => {
    const curve = liquidityAnalysis?.cliffCurve ?? [];
    return {
      grid: { left: 56, right: 56, top: 28, bottom: 32 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      legend: { textStyle: { color: "#8792A5" }, top: 0 },
      xAxis: {
        type: "category" as const,
        data: curve.map((p) => `$${(p.sizeUsd / 1000).toFixed(0)}k`),
      },
      yAxis: [
        {
          type: "value" as const,
          name: "Price Impact %",
          axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` },
          splitLine: { lineStyle: { color: "#171D27" } },
        },
        {
          type: "value" as const,
          name: "Recoverable $",
          axisLabel: { formatter: (v: number) => `$${(v / 1000).toFixed(0)}k` },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Slippage Impact %",
          type: "line" as const,
          yAxisIndex: 0,
          smooth: true,
          lineStyle: { color: "#FF5263", width: 2.2 },
          areaStyle: { color: "rgba(255,82,99,0.14)" },
          data: curve.map((p) => Number(p.impactPct.toFixed(4))),
        },
        {
          name: "Modeled Recoverable Value",
          type: "line" as const,
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { color: "#40CB95", width: 2 },
          data: curve.map((p) => Math.round(p.recoverableUsd)),
        },
      ],
    };
  }, [liquidityAnalysis]);

  const ilOption = useMemo(() => {
    const curve = lpResult?.curve ?? [];
    return {
      grid: { left: 56, right: 20, top: 28, bottom: 32 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      legend: { textStyle: { color: "#8792A5" }, top: 0 },
      xAxis: {
        type: "category" as const,
        data: curve.map((p) => `${p.priceRatio.toFixed(2)}x`),
      },
      yAxis: {
        type: "value" as const,
        axisLabel: { formatter: (v: number) => `$${(v / 1000).toFixed(1)}k` },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "HODL Value",
          type: "line" as const,
          lineStyle: { color: "#38C7D9", width: 2 },
          data: curve.map((p) => Math.round(p.hodlUsd)),
        },
        {
          name: "Net LP Value (incl. Est. Fees)",
          type: "line" as const,
          lineStyle: { color: "#D4AE63", width: 2 },
          data: curve.map((p) => Math.round(p.lpNetUsd)),
        },
      ],
    };
  }, [lpResult]);

  return (
    <TerminalShell
      title="Liquidity Observatory & LP Intelligence"
      subtitle="Solana Raydium, Orca & Meteora pool depth analysis, Liquidity Cliff exit curves & Impermanent Loss modeling"
    >
      {/* Search Mint + Sub-View Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={mintInput}
            onChange={(e) => setMintInput(e.target.value)}
            placeholder="Solana token mint address..."
            className="bs-input w-80 font-mono-num text-xs"
          />
          {[
            ["SOL", "So11111111111111111111111111111111111111112"],
            ["JUP", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"],
            ["BONK", "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"],
            ["WIF", "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"],
          ].map(([sym, addr]) => (
            <button
              key={addr}
              type="button"
              onClick={() => {
                setMintInput(addr!);
                setSelectedPool(null);
              }}
              className="bs-btn-ghost text-xs py-1 px-2"
            >
              {sym}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab("exit")}
            className={`px-3 py-1.5 rounded text-xs font-medium border cursor-pointer ${
              subTab === "exit"
                ? "bg-[#171D27] border-[#D4AE63] text-[#D4AE63]"
                : "border-[#28313E] text-[#8792A5]"
            }`}
          >
            Exit Liquidity Cliff
          </button>
          <button
            type="button"
            onClick={() => setSubTab("lp")}
            className={`px-3 py-1.5 rounded text-xs font-medium border cursor-pointer ${
              subTab === "lp"
                ? "bg-[#171D27] border-[#38C7D9] text-[#38C7D9]"
                : "border-[#28313E] text-[#8792A5]"
            }`}
          >
            LP Position Intelligence
          </button>
        </div>
      </div>

      {/* Pools List + Selected Pool Analysis */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bs-panel p-3 space-y-2 max-h-[540px] overflow-y-auto">
          <div className="text-[11px] uppercase tracking-wider text-[#8792A5]">
            Discovered Solana DEX Pools ({poolsQuery.data?.pools.length ?? 0})
          </div>
          {poolsQuery.error && (
            <div className="text-xs text-[#FF5263]">
              {poolsQuery.error instanceof Error ? poolsQuery.error.message : "Failed to load pools"}
            </div>
          )}
          {(poolsQuery.data?.pools ?? []).map((pool) => {
            const active = activePool?.address === pool.address;
            return (
              <button
                key={pool.address}
                type="button"
                onClick={() => setSelectedPool(pool)}
                className={`w-full text-left p-2.5 rounded border text-xs space-y-1 cursor-pointer ${
                  active
                    ? "bg-[#171D27] border-[#D4AE63]"
                    : "bg-[#0B0E14] border-[#28313E] hover:border-[#38C7D9]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#F1F4F8] truncate">{pool.name}</span>
                  <span className="text-[10px] text-[#38C7D9]">{pool.dexId}</span>
                </div>
                <div className="flex justify-between font-mono-num text-[11px] text-[#8792A5]">
                  <span>
                    TVL: $
                    {(pool.reserveInUsd ?? 0).toLocaleString("en-US", {
                      maximumFractionDigits: 0,
                    })}
                  </span>
                  <span>
                    24h Vol: $
                    {(pool.volume24hUsd ?? 0).toLocaleString("en-US", {
                      maximumFractionDigits: 0,
                    })}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 space-y-4">
          {activePool && (
            <div className="bs-panel p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-[#F1F4F8]">{activePool.name}</span>{" "}
                <span className="text-[#8792A5]">({activePool.poolType})</span>
              </div>
              <FreshnessBadge
                freshness={activePool.attribution.freshness}
                source={activePool.attribution.source}
                timestamp={activePool.attribution.retrievedAt}
              />
            </div>
          )}

          {subTab === "exit" && liquidityAnalysis && (
            <>
              <div className="bs-panel p-3 text-xs space-y-2">
                <h2 className="font-display text-sm font-semibold">Observed Read-Only Swap Quote</h2>
                <p className="text-[#8792A5]">Quote {quoteInputMint === activePool?.baseTokenAddress ? activePool?.baseTokenSymbol : activePool?.quoteTokenSymbol} into {quoteOutputOverride ? quoteTargetMint : quoteOutputMint === activePool?.baseTokenAddress ? activePool?.baseTokenSymbol : activePool?.quoteTokenSymbol}. Venue quotes may use another pool on the same DEX and do not execute a trade.</p>
                <div className="flex flex-wrap gap-2 items-end">
                  <label className="text-[#8792A5]">Input token quantity
                    <input aria-label="Quote input token quantity" className="bs-input block w-36" value={quoteAmount}
                      onChange={(event) => { setQuoteAmount(event.target.value); setQuoteResult(null); }} />
                  </label>
                  <label className="text-[#8792A5]">Output mint override
                    <input aria-label="Quote output mint override" className="bs-input block w-72 font-mono-num" value={quoteOutputOverride}
                      onChange={(event) => { setQuoteOutputOverride(event.target.value); setQuoteResult(null); }} placeholder="Selected pool counter-asset by default" />
                  </label>
                  <label className="text-[#8792A5]">Route venue
                    <select aria-label="Quote route venue" className="bs-input block" value={quoteVenue}
                      onChange={(event) => { setQuoteVenue(event.target.value as QuoteVenue); setQuoteResult(null); }}>
                      <option value="auto">Jupiter best route</option>
                      <option value="raydium">Raydium direct</option>
                      <option value="orca">Orca direct</option>
                      <option value="meteora">Meteora direct</option>
                    </select>
                  </label>
                  <button type="button" disabled={quoteLoading} onClick={() => void handleFetchQuote()} className="bs-btn-gold text-xs">
                    {quoteLoading ? "Requesting quote..." : "Get read-only quote"}
                  </button>
                </div>
                {quoteError && <p role="alert" className="text-[#FF5263]">{quoteError}</p>}
                {quoteResult && quoteResult.inputMint === quoteInputMint && quoteResult.outputMint === quoteTargetMint && <div className="bs-panel-2 p-2 space-y-1">
                  <strong>{quoteResult.inputQuantity} input → {quoteResult.outputQuantity} output</strong>
                  <div>Reported price impact: {quoteResult.priceImpactPct === null ? "Unavailable" : `${(quoteResult.priceImpactPct * 100).toFixed(3)}%`}</div>
                  <div>Route: {quoteResult.route.map((step) => `${step.dex}${step.percent === null ? "" : ` ${step.percent}%`}`).join(" → ")}</div>
                  <div className="text-[#8792A5]">{quoteResult.source} · {quoteResult.freshness} · {new Date(quoteResult.retrievedAt).toLocaleString()}</div>
                  <p className="text-[#8792A5]">{quoteResult.disclosure}</p>
                </div>}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricCard
                  label="Effective Pool Depth"
                  value={`$${liquidityAnalysis.effectiveLiquidityUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
                  subvalue={`24h Vol/TVL: ${liquidityAnalysis.volumeToLiquidityRatio?.toFixed(2) ?? "N/A"}x`}
                  tone="cyan"
                />
                <MetricCard
                  label="Modeled Slippage"
                  value={`${(liquidityAnalysis.estimatedPriceImpactPct * 100).toFixed(2)}%`}
                  subvalue={`Fee $${liquidityAnalysis.estimatedFeesUsd.toFixed(0)}`}
                  tone={liquidityAnalysis.estimatedPriceImpactPct > 0.05 ? "risk" : "gold"}
                />
                <MetricCard
                  label="Recoverable Value"
                  value={`$${liquidityAnalysis.recoverableValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
                  subvalue={`MTM $${liquidityAnalysis.positionUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
                  tone="positive"
                />
                <MetricCard
                  label="Exit Horizon (10% ADV)"
                  value={
                    liquidityAnalysis.daysToExitAtTenPctAdv !== null
                      ? `${liquidityAnalysis.daysToExitAtTenPctAdv.toFixed(2)} days`
                      : "N/A"
                  }
                />
              </div>

              <div className="bs-panel p-4 space-y-3">
                <div className="grid sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <label className="text-[10px] text-[#8792A5]">Hypothetical Position ($)</label>
                    <input
                      type="number"
                      min={100}
                      step={5000}
                      value={positionUsd}
                      onChange={(e) => setPositionUsd(Math.max(0, Number(e.target.value) || 0))}
                      className="bs-input w-full font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[#8792A5]">Exit Mode</label>
                    <select
                      value={exitMode}
                      onChange={(e) => setExitMode(e.target.value as "immediate" | "staged")}
                      className="bs-input w-full"
                    >
                      <option value="immediate">Immediate Market Exit</option>
                      <option value="staged">Staged Tranche Exit</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-[#8792A5]">Staged Days</label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      disabled={exitMode === "immediate"}
                      value={stagedDays}
                      onChange={(e) => setStagedDays(Math.max(1, Number(e.target.value) || 1))}
                      className="bs-input w-full font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[#8792A5]">Liquidity Shock (-%)</label>
                    <input
                      type="number"
                      min={0}
                      max={95}
                      value={liquidityShockPct}
                      onChange={(e) => setLiquidityShockPct(Math.max(0, Math.min(95, Number(e.target.value) || 0)))}
                      className="bs-input w-full font-mono-num"
                    />
                  </div>
                </div>

                <h2 className="font-display text-sm font-semibold">
                  Signature Liquidity Cliff (Execution Cost vs Position Size)
                </h2>
                <EChartBox option={cliffOption} height={250} ariaLabel="Liquidity Cliff curve" />
                <div className="text-[11px] text-[#8792A5] bg-[#0B0E14] p-2.5 rounded border border-[#28313E]">
                  <strong>Model Note ({liquidityAnalysis.modelType}):</strong>{" "}
                  {liquidityAnalysis.assumptionsNote}
                </div>
              </div>
            </>
          )}

          {subTab === "lp" && lpResult && (
            <div className="bs-panel p-4 space-y-4">
              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-[10px] text-[#8792A5]">LP Deposit ($)</label>
                  <input
                    type="number"
                    min={100}
                    value={lpDepositUsd}
                    onChange={(e) => setLpDepositUsd(Math.max(0, Number(e.target.value) || 0))}
                    className="bs-input w-full font-mono-num"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#8792A5]">Holding Period (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={lpHoldingDays}
                    onChange={(e) => setLpHoldingDays(Math.max(1, Number(e.target.value) || 1))}
                    className="bs-input w-full font-mono-num"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#8792A5]">Price Ratio Change (r = P_end / P_0)</label>
                  <input
                    type="number"
                    step="0.05"
                    min={0.1}
                    max={5}
                    value={lpPriceRatio}
                    onChange={(e) => setLpPriceRatio(Math.max(0.1, Number(e.target.value) || 1))}
                    className="bs-input w-full font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricCard
                  label="Impermanent Loss"
                  value={`${(lpResult.impermanentLossPct * 100).toFixed(2)}%`}
                  tone="risk"
                />
                <MetricCard
                  label="Est. Fee APR"
                  value={lpResult.estimatedFeeApr !== null ? `${(lpResult.estimatedFeeApr * 100).toFixed(1)}%` : "N/A"}
                  subvalue={`Fees $${lpResult.estimatedFeeIncomeUsd.toFixed(0)}`}
                  tone="positive"
                />
                <MetricCard
                  label="Net LP Value"
                  value={`$${lpResult.netLpValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
                  tone="gold"
                />
                <MetricCard
                  label="LP vs HODL"
                  value={`${lpResult.netVsHodlUsd >= 0 ? "+" : ""}$${lpResult.netVsHodlUsd.toFixed(0)}`}
                  tone={lpResult.netVsHodlUsd >= 0 ? "positive" : "risk"}
                />
              </div>

              <EChartBox option={ilOption} height={240} ariaLabel="LP vs HODL comparison chart" />
              <div className="text-[11px] text-[#D4AE63] bg-[#D4AE63]/10 border border-[#D4AE63]/30 p-2.5 rounded">
                {lpResult.disclosure}
              </div>
            </div>
          )}

          {/* Recent Pool Trades */}
          {tradesQuery.data?.trades?.length ? (
            <div className="bs-panel overflow-x-auto max-h-56">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E] sticky top-0">
                  <tr>
                    <th className="p-2.5">Time</th>
                    <th className="p-2.5">Side</th>
                    <th className="p-2.5 text-right">Volume (USD)</th>
                    <th className="p-2.5 text-right">Price (USD)</th>
                    <th className="p-2.5">Tx Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#28313E]/60 font-mono-num">
                  {tradesQuery.data.trades.slice(0, 20).map((t) => (
                    <tr key={t.txHash}>
                      <td className="p-2.5 text-[#8792A5]">
                        {new Date(t.timestamp).toISOString().slice(11, 19)}
                      </td>
                      <td className={`p-2.5 ${t.kind === "buy" ? "text-[#40CB95]" : "text-[#FF5263]"}`}>
                        {t.kind.toUpperCase()}
                      </td>
                      <td className="p-2.5 text-right">${t.volumeUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                      <td className="p-2.5 text-right">${t.priceUsd.toFixed(4)}</td>
                      <td className="p-2.5 text-[#38C7D9]">{t.txHash.slice(0, 12)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>
    </TerminalShell>
  );
}
