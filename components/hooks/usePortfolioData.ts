"use client";

import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { valuatePortfolio } from "@/lib/portfolio/valuation";
import { computeQuantitativeMetrics } from "@/lib/quantitative/risk-engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { MarketAsset, PricePoint } from "@/lib/types";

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
  const assetHistories = useWorkspaceStore((s) => s.assetHistories);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const setMarketAssets = useWorkspaceStore((s) => s.setMarketAssets);
  const setAssetHistory = useWorkspaceStore((s) => s.setAssetHistory);
  const setLatestQuantMetrics = useWorkspaceStore((s) => s.setLatestQuantMetrics);

  const assetIds = useMemo(
    () =>
      Array.from(
        new Set(
          portfolio.positions
            .map((p) => p.assetId)
            .filter((id) => /^[a-z0-9-]+$/.test(id))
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
      const ids = priceIdsKey.split(",").filter(Boolean).slice(0, 10);
      const out: Record<string, PricePoint[]> = {};
      for (const id of ids) {
        const cached = assetHistories[`${id}:${historyDays}`];
        if (cached && cached.length >= 10) {
          out[id] = cached;
          continue;
        }
        try {
          const res = await fetch(
            `/api/cg/history?id=${encodeURIComponent(id)}&type=chart&days=${historyDays}`
          );
          if (res.ok) {
            const json = (await res.json()) as { points: PricePoint[] };
            out[id] = json.points;
            setAssetHistory(id, historyDays, json.points);
          }
        } catch {
          // Leave missing asset series empty so alignment discloses it cleanly
        }
      }
      return out;
    },
    enabled: includeHistory && priceIdsKey.length > 0,
    staleTime: 300_000,
  });

  const valuation = useMemo(
    () => valuatePortfolio(portfolio, livePricesById),
    [portfolio, livePricesById]
  );

  const seriesByAsset = useMemo(() => {
    const merged: Record<string, PricePoint[]> = { ...(historyQuery.data ?? {}) };
    for (const id of assetIds) {
      const cached = assetHistories[`${id}:${historyDays}`];
      if (cached && (!merged[id] || merged[id]!.length < cached.length)) {
        merged[id] = cached;
      }
    }
    return merged;
  }, [historyQuery.data, assetHistories, assetIds, historyDays]);

  const metrics = useMemo(() => {
    const pricedRows = valuation.rows.filter((r) => r.isPriced && r.weight > 0);
    if (pricedRows.length === 0) return null;
    const bmId = preferences.defaultBenchmarkId || "bitcoin";
    const bmSeries =
      seriesByAsset[bmId] ?? assetHistories[`${bmId}:${historyDays}`] ?? undefined;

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
  }, [valuation, seriesByAsset, assetHistories, historyDays, preferences]);

  useEffect(() => {
    setLatestQuantMetrics(metrics);
  }, [metrics, setLatestQuantMetrics]);

  return {
    portfolio,
    valuation,
    metrics,
    seriesByAsset,
    isLoadingPrices: marketsQuery.isLoading,
    isLoadingHistory: historyQuery.isLoading,
    priceError: marketsQuery.error instanceof Error ? marketsQuery.error.message : null,
    priceWarning: marketsQuery.data?.warning ?? null,
    refetchAll: async () => {
      await Promise.all([marketsQuery.refetch(), historyQuery.refetch()]);
    },
  };
}
