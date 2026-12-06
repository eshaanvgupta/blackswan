"use client";

import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { valuatePortfolio } from "@/lib/portfolio/valuation";
import { computeQuantitativeMetrics } from "@/lib/quantitative/risk-engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { DataAttribution, MarketAsset, PricePoint } from "@/lib/types";

export function useActivePortfolio() {
  const portfolios = useWorkspaceStore((s) => s.portfolios);
  const activePortfolioId = useWorkspaceStore((s) => s.activePortfolioId);
  return useMemo(
    () => portfolios.find((p) => p.id === activePortfolioId) ?? portfolios[0]!,
    [portfolios, activePortfolioId]
  );
}

export function usePortfolioData(
  historyDays = 90,
  options: { includeHistory?: boolean } = {}
) {
  const includeHistory = options.includeHistory ?? true;
  const portfolio = useActivePortfolio();
  const livePricesById = useWorkspaceStore((s) => s.livePricesById);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const setMarketAssets = useWorkspaceStore((s) => s.setMarketAssets);
  const marketAttributionById = useWorkspaceStore((s) => s.marketAttributionById);
  const liquidityById = useWorkspaceStore((s) => s.liquidityById);
  const setAssetHistory = useWorkspaceStore((s) => s.setAssetHistory);
  const setLatestQuantMetrics = useWorkspaceStore((s) => s.setLatestQuantMetrics);
  const forceHistoryRefresh = useRef(false);

  const assetIds = useMemo(
    () =>
      Array.from(
        new Set(
          portfolio.positions
            .map((p) => p.assetId)
            .filter((id) => /^(?:[a-z0-9-]+|solana:[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(id))
        )
      ),
    [portfolio.positions]
  );

  // Fetch live CoinGecko spot prices for all active CoinGecko assets + BTC benchmark
  const priceIdsKey = useMemo(
    () => Array.from(new Set([...assetIds, preferences.defaultBenchmarkId || "bitcoin"])).sort().join(","),
    [assetIds, preferences.defaultBenchmarkId]
  );

  const marketsQuery = useQuery({
    queryKey: ["cg-portfolio-markets", priceIdsKey],
    queryFn: async () => {
      if (!priceIdsKey) return { assets: [] as MarketAsset[] };
      const res = await fetch(`/api/cg/markets?ids=${encodeURIComponent(priceIdsKey)}&perPage=50`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Market fetch failed (${res.status})`);
      }
      return (await res.json()) as { assets: MarketAsset[]; warning?: string };
    },
    enabled: priceIdsKey.length > 0,
    staleTime: 40_000,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    if (marketsQuery.data?.assets?.length) {
      setMarketAssets(marketsQuery.data.assets);
    }
  }, [marketsQuery.data, setMarketAssets]);

  // Fetch historical series sequentially/bounded for aligned risk & optimization
  const historyQuery = useQuery({
    queryKey: ["cg-portfolio-history", priceIdsKey, historyDays],
    queryFn: async () => {
      const ids = priceIdsKey.split(",").filter(Boolean);
      if (ids.length > 101) throw new Error("Portfolios support up to 100 assets plus the benchmark.");
      const out: Record<string, PricePoint[]> = {};
      const errors: Record<string, string> = {};
      for (const id of ids) {
        try {
          const res = await fetch(
            `/api/cg/history?id=${encodeURIComponent(id)}&type=chart&days=${historyDays}${forceHistoryRefresh.current ? "&refresh=1" : ""}`
          );
          if (res.ok) {
            const json = (await res.json()) as { points: PricePoint[]; attribution: DataAttribution };
            out[id] = json.points;
            setAssetHistory(id, historyDays, json.points, json.attribution);
          } else {
            const body = await res.json().catch(() => ({})) as { error?: string };
            errors[id] = `${body.error || `HTTP ${res.status}`} (${res.status})`;
          }
        } catch (error) {
          errors[id] = error instanceof Error ? error.message : "Network request failed";
        }
      }
      return { series: out, errors };
    },
    enabled: includeHistory && priceIdsKey.length > 0,
    staleTime: 300_000,
    refetchInterval: 300_000,
  });

  const mintKey = portfolio.positions.filter((p) => p.solanaMint).map((p) => `solana:${p.solanaMint}`).sort().join(",");
  const poolQuery = useQuery({
    queryKey: ["portfolio-mint-liquidity", mintKey],
    enabled: Boolean(mintKey) && !portfolio.description?.includes("Solana devnet"),
    staleTime: 120_000, refetchInterval: 120_000,
    queryFn: async () => {
      const response = await fetch(`/api/cg/markets?ids=${encodeURIComponent(mintKey)}`);
      if (!response.ok) throw new Error("Portfolio pool liquidity is unavailable.");
      return await response.json() as { assets: MarketAsset[] };
    },
  });
  const appliedPoolData = useRef<unknown>(null);
  useEffect(() => {
    if (appliedPoolData.current === poolQuery.data) return;
    appliedPoolData.current = poolQuery.data;
    if (poolQuery.data) setMarketAssets(poolQuery.data.assets.map((asset) => ({ ...asset, id: portfolio.positions.find((p) => p.solanaMint === asset.solanaMint)?.assetId ?? asset.id })));
  }, [poolQuery.data, setMarketAssets, portfolio.positions]);

  const valuation = useMemo(
    () => valuatePortfolio(portfolio, livePricesById, liquidityById, marketAttributionById),
    [portfolio, livePricesById, liquidityById, marketAttributionById]
  );

  const seriesByAsset = useMemo(() => historyQuery.data?.series ?? {}, [historyQuery.data]);

  const metrics = useMemo(() => {
    const pricedRows = valuation.rows.filter((r) => r.isPriced && r.weight > 0);
    if (pricedRows.length === 0) return null;
    const bmId = preferences.defaultBenchmarkId || "bitcoin";
    const bmSeries =
      seriesByAsset[bmId];

    return computeQuantitativeMetrics({
      seriesByAsset,
      assetIds: pricedRows.map((r) => r.assetId),
      symbols: pricedRows.map((r) => r.symbol),
      weights: pricedRows.map((r) => r.weight),
      cashWeight:
        valuation.totalPricedValueUsd > 0
          ? valuation.cashUsd / valuation.totalPricedValueUsd
          : 0,
      portfolioValueUsd: valuation.totalPricedValueUsd,
      benchmarkSeries: bmSeries,
      riskFreeRateAnnual: preferences.riskFreeRateAnnual,
      annualizationDays: preferences.annualizationDays,
    });
  }, [valuation, seriesByAsset, preferences]);

  useEffect(() => {
    setLatestQuantMetrics(metrics);
  }, [metrics, setLatestQuantMetrics]);

  return {
    portfolio,
    valuation,
    metrics,
    seriesByAsset,
    isLoadingPrices: marketsQuery.isLoading,
    isLoadingHistory: historyQuery.isFetching,
    historyErrors: historyQuery.data?.errors ?? {},
    historyError: historyQuery.error instanceof Error ? historyQuery.error.message : null,
    priceError: marketsQuery.error instanceof Error ? marketsQuery.error.message : null,
    priceWarning: marketsQuery.data?.warning ?? null,
    refetchAll: async () => {
      forceHistoryRefresh.current = true;
      try { await Promise.all([marketsQuery.refetch(), historyQuery.refetch(), poolQuery.refetch()]); }
      finally { forceHistoryRefresh.current = false; }
    },
  };
}
