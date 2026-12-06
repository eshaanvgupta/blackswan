import "server-only";
import { fetchSolanaPoolsForToken, fetchSolanaTokenPricesByMint, fetchSolanaPoolOhlcv } from "./service";
import type { MarketAsset, DataAttribution } from "@/lib/types";

export async function fetchMintMarket(mint: string, signal?: AbortSignal): Promise<MarketAsset> {
  const [prices, pools] = await Promise.all([
    fetchSolanaTokenPricesByMint([mint], signal),
    fetchSolanaPoolsForToken(mint, signal),
  ]);
  const quote = prices.pricesByMint[mint];
  const uniquePools = [...new Map(pools.pools.map((p) => [p.address, p])).values()];
  const pool = uniquePools[0];
  const attribution: DataAttribution = {
    assetId: "solana:" + mint, source: quote?.source ?? "geckoterminal_public_v2",
    retrievedAt: quote?.retrievedAt ?? Date.now(), observationAt: quote?.observationAt ?? null,
    freshness: quote?.freshness ?? "stale", currency: "usd",
  };
  return {
    id: "solana:" + mint, symbol: pool?.baseTokenAddress === mint ? pool.baseTokenSymbol : pool?.quoteTokenSymbol ?? mint.slice(0, 6),
    name: mint, solanaMint: mint, currentPrice: quote?.priceUsd ?? null,
    marketCap: quote?.marketCapUsd ?? null, marketCapRank: null, fullyDilutedValuation: null,
    totalVolume24h: quote?.h24VolUsd ?? null, priceChange24hPct: null,
    priceChange7dPct: null, priceChange30dPct: null, high24h: null, low24h: null,
    circulatingSupply: null, totalSupply: null, assetClass: "long_tail",
    dexLiquidityUsd: uniquePools.length ? uniquePools.reduce((sum, p) => sum + (p.reserveInUsd ?? 0), 0) : null,
    liquidityPools: uniquePools, attribution,
  };
}

export async function fetchMintHistory(mint: string, days: number, signal?: AbortSignal, forceRefresh = false) {
  const { pools } = await fetchSolanaPoolsForToken(mint, signal);
  const pool = pools.filter((p) => p.baseTokenAddress === mint || p.quoteTokenAddress === mint)
    .sort((a, b) => (b.reserveInUsd ?? 0) - (a.reserveInUsd ?? 0))[0];
  if (!pool) throw new Error("No indexed pool provides price history for this mint.");
  const history = await fetchSolanaPoolOhlcv(pool.address, "day", signal, mint, Math.min(days + 1, 1000), forceRefresh);
  return {
    points: history.candles.filter((p) => p.timestamp >= Date.now() - days * 86400000)
      .map((p) => ({ timestamp: p.timestamp, price: p.close, volume: p.volume })),
    attribution: { ...history.attribution, assetId: "solana:" + mint },
    warning: "History follows the deepest currently indexed pool. Trading gaps and coverage limits remain explicit.",
  };
}
