"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpDown, Plus, Search, Star } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { FreshnessBadge, MetricCard } from "@/components/ui/MetricCard";
import { sampleStdDev } from "@/lib/quantitative/math";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { DexPoolInfo, MarketAsset, OhlcPoint, PricePoint } from "@/lib/types";

type TerminalTab = "markets" | "solana" | "stablecoins" | "long_tail" | "pools" | "watchlist";

export default function MarketTerminalPage() {
  const [tab, setTab] = useState<TerminalTab>("markets");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedAssetId, setSelectedAssetId] = useState("solana");
  const [compareAssetId, setCompareAssetId] = useState<string>("");
  const [days, setDays] = useState<number>(30);
  const [chartMode, setChartMode] = useState<"ohlc" | "line">("ohlc");
  const [sortBy, setSortBy] = useState<"market_cap" | "volume" | "change24h">("market_cap");
  const [page, setPage] = useState(1);

  const watchlistIds = useWorkspaceStore((s) => s.watchlistIds);
  const toggleWatchlist = useWorkspaceStore((s) => s.toggleWatchlist);
  const setMarketAssets = useWorkspaceStore((s) => s.setMarketAssets);
  const activePortfolioId = useWorkspaceStore((s) => s.activePortfolioId);
  const portfolios = useWorkspaceStore((s) => s.portfolios);
  const upsertPortfolio = useWorkspaceStore((s) => s.upsertPortfolio);

  const categoryParam =
    tab === "solana"
      ? "solana-ecosystem"
      : tab === "stablecoins"
        ? "stablecoins"
        : undefined;

  const marketsQuery = useQuery({
    queryKey: ["terminal-markets", tab, categoryParam, page, watchlistIds.join(",")],
    queryFn: async () => {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: "40",
      });
      if (tab === "watchlist" && watchlistIds.length > 0) {
        qs.set("ids", watchlistIds.join(","));
      } else if (categoryParam) {
        qs.set("category", categoryParam);
      } else if (tab === "long_tail") {
        qs.set("page", String(page + 2)); // Deeper market cap ranks 81+
      }
      const res = await fetch(`/api/cg/markets?${qs.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to load markets (${res.status})`);
      }
      const json = (await res.json()) as { assets: MarketAsset[]; warning?: string };
      setMarketAssets(json.assets);
      return json;
    },
    enabled: tab !== "pools",
    staleTime: 45_000,
  });

  const searchResultsQuery = useQuery({
    queryKey: ["terminal-search", searchQuery],
    queryFn: async () => {
      const res = await fetch(`/api/cg/search?query=${encodeURIComponent(searchQuery.trim())}`);
      if (!res.ok) throw new Error("Search failed");
      return (await res.json()) as {
        coins: { id: string; name: string; symbol: string; market_cap_rank?: number | null }[];
      };
    },
    enabled: searchQuery.trim().length >= 2,
    staleTime: 60_000,
  });

  const poolsQuery = useQuery({
    queryKey: ["terminal-solana-pools"],
    queryFn: async () => {
      const res = await fetch("/api/cg/pools?mode=trending");
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to fetch Solana DEX pools");
      }
      return (await res.json()) as { pools: DexPoolInfo[]; warning?: string };
    },
    enabled: tab === "pools",
    staleTime: 45_000,
  });

  const chartQuery = useQuery({
    queryKey: ["terminal-asset-chart", selectedAssetId, days, chartMode],
    queryFn: async () => {
      const [histRes, ohlcRes] = await Promise.all([
        fetch(`/api/cg/history?id=${encodeURIComponent(selectedAssetId)}&type=chart&days=${days}`),
        fetch(`/api/cg/history?id=${encodeURIComponent(selectedAssetId)}&type=ohlc&days=${days}`),
      ]);
      const hist = histRes.ok
        ? ((await histRes.json()) as { points: PricePoint[]; attribution?: MarketAsset["attribution"] })
        : { points: [] };
      const ohlc = ohlcRes.ok
        ? ((await ohlcRes.json()) as { candles: OhlcPoint[] })
        : { candles: [] };
      return { points: hist.points, candles: ohlc.candles, attribution: hist.attribution };
    },
    staleTime: 60_000,
  });

  const compareChartQuery = useQuery({
    queryKey: ["terminal-compare-chart", compareAssetId, days],
    queryFn: async () => {
      const res = await fetch(
        `/api/cg/history?id=${encodeURIComponent(compareAssetId)}&type=chart&days=${days}`
      );
      if (!res.ok) return { points: [] as PricePoint[] };
      return (await res.json()) as { points: PricePoint[] };
    },
    enabled: Boolean(compareAssetId && compareAssetId !== selectedAssetId),
    staleTime: 60_000,
  });

  const displayedAssets = useMemo(() => {
    const raw = marketsQuery.data?.assets ?? [];
    const filtered = searchQuery.trim()
      ? raw.filter(
          (a) =>
            a.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            a.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
            a.id.toLowerCase().includes(searchQuery.toLowerCase())
        )
      : raw;

    return [...filtered].sort((a, b) => {
      if (sortBy === "volume") return (b.totalVolume24h ?? 0) - (a.totalVolume24h ?? 0);
      if (sortBy === "change24h") return (b.priceChange24hPct ?? -999) - (a.priceChange24hPct ?? -999);
      return (b.marketCap ?? 0) - (a.marketCap ?? 0);
    });
  }, [marketsQuery.data, searchQuery, sortBy]);

  const selectedAsset = useMemo(
    () => (marketsQuery.data?.assets ?? []).find((a) => a.id === selectedAssetId) ?? null,
    [marketsQuery.data, selectedAssetId]
  );

  // Compute realized volatility & max drawdown directly from retrieved historical prices
  const computedAssetStats = useMemo(() => {
    const pts = chartQuery.data?.points ?? [];
    if (pts.length < 3) return { realizedVol: null, maxDd: null };
    const rets: number[] = [];
    let peak = pts[0]!.price;
    let maxDd = 0;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1]!.price;
      const p1 = pts[i]!.price;
      if (p0 > 0) rets.push(p1 / p0 - 1);
      if (p1 > peak) peak = p1;
      if (peak > 0) maxDd = Math.max(maxDd, 1 - p1 / peak);
    }
    // Infer periods/year from median delta
    const dtMs = (pts[pts.length - 1]!.timestamp - pts[0]!.timestamp) / (pts.length - 1);
    const periodsPerYear = dtMs > 0 ? (365 * 86_400_000) / dtMs : 365;
    const realizedVol = sampleStdDev(rets) * Math.sqrt(periodsPerYear);
    return { realizedVol, maxDd };
  }, [chartQuery.data]);

  const chartOption = useMemo(() => {
    const candles = chartQuery.data?.candles ?? [];
    const pts = chartQuery.data?.points ?? [];
    const cmpPts = compareChartQuery.data?.points ?? [];

    if (chartMode === "ohlc" && candles.length > 0 && !compareAssetId) {
      return {
        grid: { left: 56, right: 20, top: 24, bottom: 32 },
        tooltip: {
          trigger: "axis" as const,
          backgroundColor: "#10141B",
          borderColor: "#28313E",
          textStyle: { color: "#F1F4F8", fontSize: 11 },
        },
        xAxis: {
          type: "category" as const,
          data: candles.map((c) => new Date(c.timestamp).toISOString().slice(0, 16).replace("T", " ")),
          axisLine: { lineStyle: { color: "#28313E" } },
        },
        yAxis: {
          scale: true,
          splitLine: { lineStyle: { color: "#171D27" } },
        },
        series: [
          {
            name: selectedAssetId.toUpperCase(),
            type: "candlestick" as const,
            data: candles.map((c) => [c.open, c.close, c.low, c.high]),
            itemStyle: {
              color: "#40CB95",
              color0: "#FF5263",
              borderColor: "#40CB95",
              borderColor0: "#FF5263",
            },
          },
        ],
      };
    }

    // Normalized comparison if compareAssetId is set, else USD price + volume bars
    if (compareAssetId && pts.length > 0 && cmpPts.length > 0) {
      const p0 = pts[0]!.price || 1;
      const c0 = cmpPts[0]!.price || 1;
      return {
        grid: { left: 50, right: 20, top: 30, bottom: 28 },
        tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
        legend: { textStyle: { color: "#8792A5" }, top: 0 },
        xAxis: {
          type: "category" as const,
          data: pts.map((p) => new Date(p.timestamp).toISOString().slice(0, 10)),
        },
        yAxis: {
          type: "value" as const,
          axisLabel: { formatter: (v: number) => `${v.toFixed(0)}%` },
          splitLine: { lineStyle: { color: "#171D27" } },
        },
        series: [
          {
            name: `${selectedAssetId} (Indexed = 100)`,
            type: "line" as const,
            showSymbol: false,
            lineStyle: { color: "#D4AE63", width: 2 },
            data: pts.map((p) => Number(((p.price / p0) * 100).toFixed(2))),
          },
          {
            name: `${compareAssetId} (Indexed = 100)`,
            type: "line" as const,
            showSymbol: false,
            lineStyle: { color: "#38C7D9", width: 2 },
            data: cmpPts.map((p) => Number(((p.price / c0) * 100).toFixed(2))),
          },
        ],
      };
    }

    return {
      grid: [
        { left: 56, right: 20, top: 20, height: "60%" },
        { left: 56, right: 20, top: "74%", height: "18%" },
      ],
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      xAxis: [
        {
          type: "category" as const,
          data: pts.map((p) => new Date(p.timestamp).toISOString().slice(0, 10)),
          gridIndex: 0,
        },
        {
          type: "category" as const,
          data: pts.map((p) => new Date(p.timestamp).toISOString().slice(0, 10)),
          gridIndex: 1,
          axisLabel: { show: false },
        },
      ],
      yAxis: [
        { scale: true, gridIndex: 0, splitLine: { lineStyle: { color: "#171D27" } } },
        { scale: true, gridIndex: 1, splitLine: { show: false } },
      ],
      series: [
        {
          name: "Price (USD)",
          type: "line" as const,
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          lineStyle: { color: "#D4AE63", width: 2 },
          areaStyle: { color: "rgba(212, 174, 99, 0.1)" },
          data: pts.map((p) => p.price),
        },
        {
          name: "Volume",
          type: "bar" as const,
          xAxisIndex: 1,
          yAxisIndex: 1,
          itemStyle: { color: "#38C7D9", opacity: 0.45 },
          data: pts.map((p) => p.volume ?? 0),
        },
      ],
    };
  }, [chartQuery.data, compareChartQuery.data, chartMode, selectedAssetId, compareAssetId]);

  const handleAddToPortfolio = async (asset: MarketAsset) => {
    const active = portfolios.find((p) => p.id === activePortfolioId) ?? portfolios[0];
    if (!active) return;
    if (active.positions.some((pos) => pos.assetId === asset.id)) return;
    await upsertPortfolio({
      ...active,
      positions: [
        ...active.positions,
        {
          id: `pos-${asset.id}-${Date.now()}`,
          assetId: asset.id,
          symbol: asset.symbol,
          name: asset.name,
          solanaMint: asset.solanaMint,
          inputMode: "weight",
          quantity: 0,
          targetWeight: 0.1,
          currentPrice: asset.currentPrice,
          isPriced: asset.currentPrice !== null,
          assetClass: asset.assetClass,
          acquisitionPrice: null,
        },
      ],
    });
  };

  return (
    <TerminalShell
      title="Market Terminal"
      subtitle="Live CoinGecko spot intelligence, Solana long-tail discovery, OHLC candlesticks & DEX pools"
    >
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["markets", "All Markets"],
              ["solana", "Solana Ecosystem"],
              ["stablecoins", "Stablecoins"],
              ["long_tail", "Long-Tail (Rank 80+)"],
              ["pools", "Solana DEX Pools"],
              ["watchlist", `Watchlist (${watchlistIds.length})`],
            ] as [TerminalTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded text-xs font-medium border cursor-pointer ${
                tab === id
                  ? "bg-[#171D27] border-[#D4AE63] text-[#D4AE63]"
                  : "bg-[#10141B] border-[#28313E] text-[#8792A5] hover:text-[#F1F4F8]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8792A5] absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search CoinGecko assets..."
              className="bs-input pl-8 w-56 text-xs"
            />
          </div>
          {tab !== "pools" && (
            <button
              type="button"
              onClick={() =>
                setSortBy((s) =>
                  s === "market_cap" ? "volume" : s === "volume" ? "change24h" : "market_cap"
                )
              }
              className="bs-btn-ghost text-xs flex items-center gap-1"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>Sort: {sortBy === "market_cap" ? "MCap" : sortBy === "volume" ? "Vol" : "24h"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Global Search Hits */}
      {searchQuery.trim().length >= 2 && searchResultsQuery.data?.coins?.length ? (
        <div className="bs-panel p-3 space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-[#8792A5]">
            CoinGecko Directory Matches
          </div>
          <div className="flex flex-wrap gap-1.5">
            {searchResultsQuery.data.coins.slice(0, 12).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setSelectedAssetId(c.id);
                  setSearchQuery("");
                }}
                className="bs-btn-ghost text-xs py-1 px-2.5"
              >
                {c.symbol.toUpperCase()} · {c.name}
                {c.market_cap_rank ? ` (#${c.market_cap_rank})` : ""}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Selected Asset Inspector + Candlestick Chart */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bs-panel p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-semibold text-[#F1F4F8]">
                {selectedAsset ? `${selectedAsset.name} (${selectedAsset.symbol})` : selectedAssetId.toUpperCase()}
              </h2>
              {chartQuery.data?.attribution && (
                <FreshnessBadge
                  freshness={chartQuery.data.attribution.freshness}
                  source={chartQuery.data.attribution.source}
                  timestamp={chartQuery.data.attribution.retrievedAt}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Compare against asset"
                value={compareAssetId}
                onChange={(e) => setCompareAssetId(e.target.value)}
                className="bs-input text-xs py-1"
              >
                <option value="">No comparison</option>
                <option value="bitcoin">Compare: BTC</option>
                <option value="ethereum">Compare: ETH</option>
                <option value="solana">Compare: SOL</option>
              </select>
              <button
                type="button"
                onClick={() => setChartMode(chartMode === "ohlc" ? "line" : "ohlc")}
                className="bs-btn-ghost text-xs py-1 px-2"
              >
                {chartMode === "ohlc" ? "OHLC" : "Price/Vol"}
              </button>
              {[1, 7, 30, 90, 365].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`px-2 py-1 rounded text-xs font-mono-num border cursor-pointer ${
                    days === d
                      ? "bg-[#171D27] border-[#38C7D9] text-[#38C7D9]"
                      : "border-[#28313E] text-[#8792A5]"
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>
          </div>

          <EChartBox
            option={chartOption}
            height={300}
            ariaLabel={`${selectedAssetId} market chart`}
          />
        </div>

        <div className="lg:col-span-4 grid grid-cols-2 gap-3 content-start">
          <MetricCard
            label="Spot Price"
            value={
              selectedAsset?.currentPrice != null
                ? `$${selectedAsset.currentPrice.toLocaleString("en-US", { maximumFractionDigits: 4 })}`
                : chartQuery.data?.points?.length
                  ? `$${chartQuery.data.points[chartQuery.data.points.length - 1]!.price.toLocaleString("en-US", { maximumFractionDigits: 4 })}`
                  : "N/A"
            }
            tone="gold"
          />
          <MetricCard
            label="24h Return"
            value={
              selectedAsset?.priceChange24hPct != null
                ? `${selectedAsset.priceChange24hPct >= 0 ? "+" : ""}${selectedAsset.priceChange24hPct.toFixed(2)}%`
                : "N/A"
            }
            tone={
              (selectedAsset?.priceChange24hPct ?? 0) >= 0 ? "positive" : "risk"
            }
          />
          <MetricCard
            label="Market Cap"
            value={
              selectedAsset?.marketCap != null
                ? `$${(selectedAsset.marketCap / 1e9).toFixed(2)}B`
                : "Unavailable"
            }
            subvalue={
              selectedAsset?.fullyDilutedValuation != null
                ? `FDV $${(selectedAsset.fullyDilutedValuation / 1e9).toFixed(2)}B`
                : undefined
            }
          />
          <MetricCard
            label="24h Volume"
            value={
              selectedAsset?.totalVolume24h != null
                ? `$${(selectedAsset.totalVolume24h / 1e6).toFixed(1)}M`
                : "Unavailable"
            }
          />
          <MetricCard
            label={`Realized Vol (${days}D)`}
            value={
              computedAssetStats.realizedVol !== null
                ? `${(computedAssetStats.realizedVol * 100).toFixed(1)}%`
                : "N/A"
            }
            tone="cyan"
            tooltip="Annualized sample volatility computed from retrieved historical CoinGecko observations."
          />
          <MetricCard
            label={`Max Drawdown (${days}D)`}
            value={
              computedAssetStats.maxDd !== null
                ? `-${(computedAssetStats.maxDd * 100).toFixed(1)}%`
                : "N/A"
            }
            tone="risk"
          />
        </div>
      </div>

      {/* Markets Table or Pools Table */}
      {tab === "pools" ? (
        <div className="bs-panel overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#28313E] text-[#8792A5] uppercase text-[10px]">
              <tr>
                <th className="p-3">Pool</th>
                <th className="p-3">DEX</th>
                <th className="p-3">Model</th>
                <th className="p-3 text-right">Liquidity (USD)</th>
                <th className="p-3 text-right">24h Volume</th>
                <th className="p-3 text-right">24h Change</th>
                <th className="p-3">Freshness</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#28313E]/60">
              {(poolsQuery.data?.pools ?? []).map((pool) => (
                <tr key={pool.address} className="hover:bg-[#171D27]/60">
                  <td className="p-3 font-medium text-[#F1F4F8]">
                    <div>{pool.name}</div>
                    <div className="font-mono-num text-[10px] text-[#8792A5]">
                      {pool.address}
                    </div>
                  </td>
                  <td className="p-3 text-[#38C7D9]">{pool.dexId}</td>
                  <td className="p-3 text-[#8792A5]">{pool.poolType}</td>
                  <td className="p-3 text-right font-mono-num">
                    {pool.reserveInUsd != null
                      ? `$${pool.reserveInUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                      : "N/A"}
                  </td>
                  <td className="p-3 text-right font-mono-num">
                    {pool.volume24hUsd != null
                      ? `$${pool.volume24hUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                      : "N/A"}
                  </td>
                  <td
                    className={`p-3 text-right font-mono-num ${
                      (pool.priceChange24hPct ?? 0) >= 0 ? "text-[#40CB95]" : "text-[#FF5263]"
                    }`}
                  >
                    {pool.priceChange24hPct != null
                      ? `${pool.priceChange24hPct >= 0 ? "+" : ""}${pool.priceChange24hPct.toFixed(2)}%`
                      : "N/A"}
                  </td>
                  <td className="p-3">
                    <FreshnessBadge
                      freshness={pool.attribution.freshness}
                      source={pool.attribution.source}
                      timestamp={pool.attribution.retrievedAt}
                    />
                  </td>
                </tr>
              ))}
              {!poolsQuery.isLoading && (poolsQuery.data?.pools ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#8792A5]">
                    {poolsQuery.error instanceof Error
                      ? poolsQuery.error.message
                      : "No trending Solana DEX pools returned."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bs-panel overflow-x-auto">
          {marketsQuery.error && (
            <div className="p-3 bg-[#FF5263]/10 border-b border-[#FF5263]/40 text-xs text-[#FF5263]">
              {marketsQuery.error instanceof Error
                ? marketsQuery.error.message
                : "Failed to load market rankings."}
            </div>
          )}
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#28313E] text-[#8792A5] uppercase text-[10px]">
              <tr>
                <th className="p-3">#</th>
                <th className="p-3">Asset</th>
                <th className="p-3 text-right">Price</th>
                <th className="p-3 text-right">24h</th>
                <th className="p-3 text-right">7d</th>
                <th className="p-3 text-right">30d</th>
                <th className="p-3 text-right">Market Cap</th>
                <th className="p-3 text-right">24h Volume</th>
                <th className="p-3">Source</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#28313E]/60">
              {displayedAssets.map((asset) => {
                const watched = watchlistIds.includes(asset.id);
                return (
                  <tr
                    key={asset.id}
                    onClick={() => setSelectedAssetId(asset.id)}
                    className={`cursor-pointer hover:bg-[#171D27]/70 ${
                      selectedAssetId === asset.id ? "bg-[#171D27]" : ""
                    }`}
                  >
                    <td className="p-3 font-mono-num text-[#8792A5]">
                      {asset.marketCapRank ?? "—"}
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-[#F1F4F8]">
                        {asset.name}{" "}
                        <span className="font-mono-num text-[#D4AE63]">{asset.symbol}</span>
                      </div>
                      <div className="text-[10px] text-[#8792A5]">{asset.assetClass}</div>
                    </td>
                    <td className="p-3 text-right font-mono-num">
                      {asset.currentPrice != null
                        ? `$${asset.currentPrice.toLocaleString("en-US", { maximumFractionDigits: 4 })}`
                        : "N/A"}
                    </td>
                    <td
                      className={`p-3 text-right font-mono-num ${
                        (asset.priceChange24hPct ?? 0) >= 0 ? "text-[#40CB95]" : "text-[#FF5263]"
                      }`}
                    >
                      {asset.priceChange24hPct != null
                        ? `${asset.priceChange24hPct.toFixed(2)}%`
                        : "—"}
                    </td>
                    <td
                      className={`p-3 text-right font-mono-num ${
                        (asset.priceChange7dPct ?? 0) >= 0 ? "text-[#40CB95]" : "text-[#FF5263]"
                      }`}
                    >
                      {asset.priceChange7dPct != null ? `${asset.priceChange7dPct.toFixed(2)}%` : "—"}
                    </td>
                    <td
                      className={`p-3 text-right font-mono-num ${
                        (asset.priceChange30dPct ?? 0) >= 0 ? "text-[#40CB95]" : "text-[#FF5263]"
                      }`}
                    >
                      {asset.priceChange30dPct != null ? `${asset.priceChange30dPct.toFixed(2)}%` : "—"}
                    </td>
                    <td className="p-3 text-right font-mono-num">
                      {asset.marketCap != null
                        ? `$${asset.marketCap.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                        : "—"}
                    </td>
                    <td className="p-3 text-right font-mono-num">
                      {asset.totalVolume24h != null
                        ? `$${asset.totalVolume24h.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                        : "—"}
                    </td>
                    <td className="p-3">
                      <FreshnessBadge
                        freshness={asset.attribution.freshness}
                        source={asset.attribution.source}
                        timestamp={asset.attribution.retrievedAt}
                      />
                    </td>
                    <td
                      className="p-3 text-right space-x-1 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void toggleWatchlist(asset.id)}
                        aria-label={`Toggle watchlist for ${asset.symbol}`}
                        className="p-1 rounded hover:bg-[#28313E]"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            watched ? "fill-[#D4AE63] text-[#D4AE63]" : "text-[#8792A5]"
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAddToPortfolio(asset)}
                        aria-label={`Add ${asset.symbol} to portfolio`}
                        className="p-1 rounded hover:bg-[#28313E] text-[#38C7D9]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {marketsQuery.isLoading && (
                <tr>
                  <td colSpan={10} className="p-6 text-center text-[#8792A5]">
                    Fetching live CoinGecko markets...
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {tab !== "watchlist" && (
            <div className="p-3 border-t border-[#28313E] flex items-center justify-between text-xs">
              <span className="text-[#8792A5]">Page {page}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="bs-btn-ghost py-1 px-2.5 text-xs"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => p + 1)}
                  className="bs-btn-ghost py-1 px-2.5 text-xs"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </TerminalShell>
  );
}
