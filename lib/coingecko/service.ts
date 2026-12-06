import "server-only";
import { z } from "zod";
import {
  coinGeckoClient,
  CoinGeckoApiError,
  resolveCoinGeckoConfig,
} from "@/lib/coingecko/client";
import {
  CategoriesSchema,
  CoinMarketItemSchema,
  DerivativesSchema,
  MarketChartSchema,
  OhlcSchema,
  OnchainOhlcvSchema,
  OnchainPoolResourceSchema,
  OnchainPoolsListSchema,
  OnchainSinglePoolSchema,
  OnchainTokenInfoSchema,
  OnchainTokenPriceSchema,
  OnchainTopHoldersSchema,
  OnchainTradesSchema,
  SearchResponseSchema,
  SimplePriceResponseSchema,
} from "@/lib/coingecko/schemas";
import {
  classifyAsset,
  KNOWN_COINGECKO_TO_SOLANA_MINT,
  KNOWN_SOLANA_MINTS,
} from "@/lib/solana/known-mints";
import { isValidSolanaAddress } from "@/lib/solana/decimals";
import type {
  DataAttribution,
  DexPoolInfo,
  DexTrade,
  MarketAsset,
  OhlcPoint,
  PoolType,
  PricePoint,
} from "@/lib/types";

function parsePoolType(dexId: string): PoolType {
  const lower = dexId.toLowerCase();
  if (lower.includes("dlmm")) return "dlmm";
  if (
    lower.includes("clmm") ||
    lower.includes("whirlpool") ||
    lower === "orca" ||
    lower.includes("concentrated")
  ) {
    return "concentrated_liquidity";
  }
  if (lower.includes("stable")) return "stable_swap";
  if (lower.includes("raydium") || lower.includes("meteora")) {
    return "constant_product";
  }
  return "unknown";
}

function parseFeeBps(poolName: string, dexId: string): number | null {
  const pctMatch = poolName.match(/(\d+(?:\.\d+)?)%/);
  if (pctMatch?.[1]) {
    const bps = Math.round(Number(pctMatch[1]) * 100);
    if (Number.isFinite(bps) && bps > 0 && bps <= 1000) return bps;
  }
  if (dexId.toLowerCase().includes("raydium") && !dexId.toLowerCase().includes("clmm")) {
    return 25;
  }
  return null;
}

function extractAddressFromRelId(relId?: string): string {
  if (!relId) return "";
  const idx = relId.indexOf("_");
  return idx >= 0 ? relId.slice(idx + 1) : relId;
}

function mapPoolResource(
  item: z.infer<typeof OnchainPoolResourceSchema>,
  source: DataAttribution["source"],
  freshness: DataAttribution["freshness"],
  retrievedAt: number,
  observationAt: number | null
): DexPoolInfo {
  const attr = item.attributes;
  const dexId = item.relationships?.dex?.data?.id ?? "solana-dex";
  const baseAddr = extractAddressFromRelId(item.relationships?.base_token?.data?.id);
  const quoteAddr = extractAddressFromRelId(item.relationships?.quote_token?.data?.id);
  const nameParts = attr.name.split("/").map((s) => s.trim());
  const baseSym = nameParts[0]?.split(" ")[0] || "BASE";
  const quoteSym = nameParts[1]?.split(" ")[0] || "QUOTE";

  return {
    address: attr.address,
    network: "solana",
    dexId,
    poolType: parsePoolType(dexId),
    name: attr.name,
    baseTokenAddress: baseAddr,
    baseTokenSymbol: baseSym,
    quoteTokenAddress: quoteAddr,
    quoteTokenSymbol: quoteSym,
    baseTokenPriceUsd: attr.base_token_price_usd ? Number(attr.base_token_price_usd) : null,
    quoteTokenPriceUsd: attr.quote_token_price_usd ? Number(attr.quote_token_price_usd) : null,
    reserveInUsd: attr.reserve_in_usd ? Number(attr.reserve_in_usd) : null,
    volume24hUsd: attr.volume_usd?.h24 ? Number(attr.volume_usd.h24) : null,
    volume1hUsd: attr.volume_usd?.h1 ? Number(attr.volume_usd.h1) : null,
    priceChange24hPct: attr.price_change_percentage?.h24
      ? Number(attr.price_change_percentage.h24)
      : null,
    feeRateBps: parseFeeBps(attr.name, dexId),
    poolCreatedAt: attr.pool_created_at ?? null,
    transactions24h: attr.transactions?.h24 ?? null,
    attribution: {
      assetId: attr.address,
      source,
      retrievedAt,
      observationAt,
      currency: "usd",
      freshness,
      resolution: "spot",
      poolOrExchangeId: `${dexId}:${attr.address}`,
    },
  };
}

export async function fetchMarketAssets(options: {
  ids?: string[];
  category?: string;
  page?: number;
  perPage?: number;
  order?: string;
  vsCurrency?: string;
  signal?: AbortSignal;
}): Promise<{ assets: MarketAsset[]; warning?: string }> {
  const vsCurrency = options.vsCurrency ?? "usd";
  const res = await coinGeckoClient.request({
    path: "/coins/markets",
    params: {
      vs_currency: vsCurrency,
      ids: options.ids?.length ? options.ids.join(",") : undefined,
      category: options.category || undefined,
      order: options.order ?? "market_cap_desc",
      per_page: options.perPage ?? 50,
      page: options.page ?? 1,
      sparkline: false,
      price_change_percentage: "24h,7d,30d",
    },
    schema: z.array(CoinMarketItemSchema),
    ttlMs: 120_000,
    signal: options.signal,
  });

  const assets: MarketAsset[] = res.data.map((coin) => {
    const solMint = KNOWN_COINGECKO_TO_SOLANA_MINT[coin.id];
    const obsAt = coin.last_updated ? Date.parse(coin.last_updated) : res.observationAt;
    return {
      id: coin.id,
      symbol: coin.symbol.toUpperCase(),
      name: coin.name,
      image: coin.image ?? undefined,
      currentPrice: coin.current_price,
      marketCap: coin.market_cap,
      fullyDilutedValuation: coin.fully_diluted_valuation ?? null,
      marketCapRank: coin.market_cap_rank ?? null,
      totalVolume24h: coin.total_volume,
      priceChange24hPct: coin.price_change_percentage_24h ?? null,
      priceChange7dPct: coin.price_change_percentage_7d_in_currency ?? null,
      priceChange30dPct: coin.price_change_percentage_30d_in_currency ?? null,
      high24h: coin.high_24h ?? null,
      low24h: coin.low_24h ?? null,
      circulatingSupply: coin.circulating_supply ?? null,
      totalSupply: coin.total_supply ?? null,
      solanaMint: solMint,
      assetClass: classifyAsset(coin.id, coin.market_cap_rank ?? null, Boolean(solMint)),
      attribution: {
        assetId: coin.id,
        source: res.source,
        retrievedAt: res.retrievedAt,
        observationAt: Number.isFinite(obsAt) ? obsAt : res.retrievedAt,
        currency: vsCurrency,
        freshness: res.freshness,
        resolution: "spot",
      },
    };
  });

  return { assets, warning: res.warning };
}

export async function searchMarketAssets(query: string, signal?: AbortSignal) {
  const res = await coinGeckoClient.request({
    path: "/search",
    params: { query },
    schema: SearchResponseSchema,
    ttlMs: 120_000,
    signal,
  });
  return {
    coins: res.data.coins,
    attribution: {
      assetId: `search:${query}`,
      source: res.source,
      retrievedAt: res.retrievedAt,
      observationAt: res.observationAt,
      currency: "usd",
      freshness: res.freshness,
    } satisfies DataAttribution,
    warning: res.warning,
  };
}

export async function fetchSimplePrices(
  ids: string[],
  vsCurrency = "usd",
  signal?: AbortSignal
): Promise<{
  prices: Record<string, { price: number | null; marketCap: number | null; vol24h: number | null; change24h: number | null }>;
  attribution: DataAttribution;
  warning?: string;
}> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const out: Record<string, { price: number | null; marketCap: number | null; vol24h: number | null; change24h: number | null }> = {};
  if (uniqueIds.length === 0) {
    return {
      prices: out,
      attribution: {
        assetId: "empty",
        source: "coingecko_public",
        retrievedAt: Date.now(),
        observationAt: null,
        currency: vsCurrency,
        freshness: "live",
      },
    };
  }

  let latestAttr: DataAttribution = {
    assetId: uniqueIds.join(","),
    source: "coingecko_public",
    retrievedAt: Date.now(),
    observationAt: Date.now(),
    currency: vsCurrency,
    freshness: "live",
  };
  let warning: string | undefined;

  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunk = uniqueIds.slice(i, i + 100);
    const res = await coinGeckoClient.request({
      path: "/simple/price",
      params: {
        ids: chunk.join(","),
        vs_currencies: vsCurrency,
        include_market_cap: true,
        include_24hr_vol: true,
        include_24hr_change: true,
        include_last_updated_at: true,
      },
      schema: SimplePriceResponseSchema,
      ttlMs: 30_000,
      signal,
    });
    latestAttr = {
      assetId: chunk.join(","),
      source: res.source,
      retrievedAt: res.retrievedAt,
      observationAt: res.observationAt,
      currency: vsCurrency,
      freshness: res.freshness,
    };
    if (res.warning) warning = res.warning;
    for (const id of chunk) {
      const row = res.data[id];
      if (!row) continue;
      out[id] = {
        price: row[vsCurrency] ?? null,
        marketCap: row[`${vsCurrency}_market_cap`] ?? null,
        vol24h: row[`${vsCurrency}_24h_vol`] ?? null,
        change24h: row[`${vsCurrency}_24h_change`] ?? null,
      };
    }
  }

  return { prices: out, attribution: latestAttr, warning };
}

export async function fetchAssetMarketChart(
  id: string,
  days: number,
  vsCurrency = "usd",
  signal?: AbortSignal,
  forceRefresh = false
): Promise<{ points: PricePoint[]; attribution: DataAttribution; warning?: string }> {
  const res = await coinGeckoClient.request({
    path: `/coins/${encodeURIComponent(id)}/market_chart`,
    params: {
      vs_currency: vsCurrency,
      days,
      interval: days >= 90 ? "daily" : undefined,
    },
    schema: MarketChartSchema,
    ttlMs: days <= 7 ? 120_000 : 900_000,
    signal,
    forceRefresh,
    observationAtExtractor: (d) =>
      d.prices.length ? d.prices[d.prices.length - 1]![0] : null,
  });

  const points: PricePoint[] = res.data.prices.map(([ts, price], idx) => ({
    timestamp: ts,
    price,
    marketCap: res.data.market_caps?.[idx]?.[1] ?? undefined,
    volume: res.data.total_volumes?.[idx]?.[1] ?? undefined,
  }));

  return {
    points,
    attribution: {
      assetId: id,
      source: res.source,
      retrievedAt: res.retrievedAt,
      observationAt: res.observationAt,
      currency: vsCurrency,
      freshness: res.freshness,
      resolution: days >= 90 ? "1d" : days > 1 ? "1h" : "5m",
    },
    warning: res.warning,
  };
}

export async function fetchAssetMarketChartRange(
  id: string,
  fromSec: number,
  toSec: number,
  vsCurrency = "usd",
  signal?: AbortSignal
): Promise<{ points: PricePoint[]; attribution: DataAttribution; warning?: string }> {
  const res = await coinGeckoClient.request({
    path: `/coins/${encodeURIComponent(id)}/market_chart/range`,
    params: {
      vs_currency: vsCurrency,
      from: Math.floor(fromSec),
      to: Math.floor(toSec),
    },
    schema: MarketChartSchema,
    ttlMs: 600_000,
    signal,
    observationAtExtractor: (d) =>
      d.prices.length ? d.prices[d.prices.length - 1]![0] : null,
  });

  const points: PricePoint[] = res.data.prices.map(([ts, price], idx) => ({
    timestamp: ts,
    price,
    marketCap: res.data.market_caps?.[idx]?.[1] ?? undefined,
    volume: res.data.total_volumes?.[idx]?.[1] ?? undefined,
  }));

  return {
    points,
    attribution: {
      assetId: id,
      source: res.source,
      retrievedAt: res.retrievedAt,
      observationAt: res.observationAt,
      currency: vsCurrency,
      freshness: "historical",
      resolution: "range",
    },
    warning: res.warning,
  };
}

export async function fetchAssetOhlc(
  id: string,
  days: number,
  vsCurrency = "usd",
  signal?: AbortSignal
): Promise<{ candles: OhlcPoint[]; attribution: DataAttribution; warning?: string }> {
  const validDays = [1, 7, 14, 30, 90, 180, 365].includes(days) ? days : 30;
  const res = await coinGeckoClient.request({
    path: `/coins/${encodeURIComponent(id)}/ohlc`,
    params: { vs_currency: vsCurrency, days: validDays },
    schema: OhlcSchema,
    ttlMs: 120_000,
    signal,
    observationAtExtractor: (d) => (d.length ? d[d.length - 1]![0] : null),
  });

  const candles: OhlcPoint[] = res.data.map(([timestamp, open, high, low, close]) => ({
    timestamp,
    open,
    high,
    low,
    close,
  }));

  return {
    candles,
    attribution: {
      assetId: id,
      source: res.source,
      retrievedAt: res.retrievedAt,
      observationAt: res.observationAt,
      currency: vsCurrency,
      freshness: res.freshness,
      resolution: validDays <= 2 ? "30m" : validDays <= 30 ? "4h" : "4d",
    },
    warning: res.warning,
  };
}

function shouldUseGeckoTerminalFallback(): boolean {
  const cfg = resolveCoinGeckoConfig();
  return !cfg.apiKey && cfg.allowGeckoTerminalFallback;
}

export async function fetchSolanaTokenPricesByMint(
  mints: string[],
  signal?: AbortSignal
): Promise<{
  pricesByMint: Record<
    string,
    { priceUsd: number | null; marketCapUsd: number | null; h24VolUsd: number | null; source: DataAttribution["source"]; retrievedAt: number; observationAt: number | null; freshness: DataAttribution["freshness"] }
  >;
  warning?: string;
}> {
  const validMints = Array.from(new Set(mints.filter(isValidSolanaAddress)));
  const pricesByMint: Record<
    string,
    { priceUsd: number | null; marketCapUsd: number | null; h24VolUsd: number | null; source: DataAttribution["source"]; retrievedAt: number; observationAt: number | null; freshness: DataAttribution["freshness"] }
  > = {};
  if (validMints.length === 0) return { pricesByMint };

  const cfg = resolveCoinGeckoConfig();
  const useGt = shouldUseGeckoTerminalFallback();
  let warning: string | undefined;

  if (cfg.apiKey || useGt) {
    for (let i = 0; i < validMints.length; i += 30) {
      const chunk = validMints.slice(i, i + 30);
      const path = useGt
        ? `/simple/networks/solana/token_price/${chunk.join(",")}`
        : `/onchain/simple/networks/solana/token_price/${chunk.join(",")}`;
      try {
        const res = await coinGeckoClient.request({
          path,
          params: {
            include_market_cap: true,
            include_24hr_vol: true,
          },
          schema: OnchainTokenPriceSchema,
          ttlMs: 30_000,
          useGeckoTerminal: useGt,
          signal,
        });
        const attrs = res.data.data.attributes;
        for (const mint of chunk) {
          const rawPrice = attrs.token_prices[mint];
          const rawMc = attrs.market_cap_usd?.[mint];
          const rawVol = attrs.h24_volume_usd?.[mint];
          if (rawPrice !== undefined && rawPrice !== null) {
            const p = Number(rawPrice);
            pricesByMint[mint] = {
              priceUsd: Number.isFinite(p) ? p : null,
              marketCapUsd: rawMc ? Number(rawMc) : null,
              h24VolUsd: rawVol ? Number(rawVol) : null,
              freshness: res.freshness,
              observationAt: res.observationAt,
              source: res.source,
              retrievedAt: res.retrievedAt,
            };
          }
        }
        if (res.warning) warning = res.warning;
      } catch (err) {
        warning =
          err instanceof Error
            ? err.message
            : "On-chain token price endpoint partially unavailable.";
      }
    }
  }

  // Verified mint-registry fallback via CoinGecko /simple/price for any missing known mints
  const missingKnownIds = validMints
    .filter((m) => pricesByMint[m]?.priceUsd == null && KNOWN_SOLANA_MINTS[m])
    .map((m) => ({ mint: m, cgId: KNOWN_SOLANA_MINTS[m]!.coingeckoId }));

  if (missingKnownIds.length > 0) {
    try {
      const simple = await fetchSimplePrices(
        missingKnownIds.map((x) => x.cgId),
        "usd",
        signal
      );
      for (const { mint, cgId } of missingKnownIds) {
        const row = simple.prices[cgId];
        if (row && row.price !== null) {
          pricesByMint[mint] = {
            priceUsd: row.price,
            marketCapUsd: row.marketCap,
            h24VolUsd: row.vol24h,
            freshness: simple.attribution.freshness,
            observationAt: simple.attribution.observationAt,
            source: simple.attribution.source,
            retrievedAt: simple.attribution.retrievedAt,
          };
        }
      }
    } catch (err) {
      warning = warning ?? (err instanceof Error ? err.message : undefined);
    }
  }

  return { pricesByMint, warning };
}

export async function fetchSolanaPoolsForToken(
  mint: string,
  signal?: AbortSignal
): Promise<{ pools: DexPoolInfo[]; warning?: string }> {
  if (!isValidSolanaAddress(mint)) {
    throw new CoinGeckoApiError("Invalid Solana mint address", "validation_error", 400, "pools");
  }
  const useGt = shouldUseGeckoTerminalFallback();
  const path = useGt
    ? `/networks/solana/tokens/${mint}/pools`
    : `/onchain/networks/solana/tokens/${mint}/pools`;

  const res = await coinGeckoClient.request({
    path,
    params: { page: 1 },
    schema: OnchainPoolsListSchema,
    ttlMs: 45_000,
    useGeckoTerminal: useGt,
    signal,
  });

  return {
    pools: res.data.data.map((item) =>
      mapPoolResource(item, res.source, res.freshness, res.retrievedAt, res.observationAt)
    ),
    warning: res.warning,
  };
}

export async function fetchTrendingSolanaPools(
  signal?: AbortSignal
): Promise<{ pools: DexPoolInfo[]; warning?: string }> {
  const useGt = shouldUseGeckoTerminalFallback();
  const path = useGt
    ? "/networks/solana/trending_pools"
    : "/onchain/networks/solana/trending_pools";

  const res = await coinGeckoClient.request({
    path,
    params: { page: 1 },
    schema: OnchainPoolsListSchema,
    ttlMs: 45_000,
    useGeckoTerminal: useGt,
    signal,
  });

  return {
    pools: res.data.data.map((item) =>
      mapPoolResource(item, res.source, res.freshness, res.retrievedAt, res.observationAt)
    ),
    warning: res.warning,
  };
}

export async function fetchSolanaPoolDetail(
  poolAddress: string,
  signal?: AbortSignal
): Promise<{ pool: DexPoolInfo; warning?: string }> {
  if (!isValidSolanaAddress(poolAddress)) {
    throw new CoinGeckoApiError("Invalid Solana pool address", "validation_error", 400, "pool");
  }
  const useGt = shouldUseGeckoTerminalFallback();
  const path = useGt
    ? `/networks/solana/pools/${poolAddress}`
    : `/onchain/networks/solana/pools/${poolAddress}`;

  const res = await coinGeckoClient.request({
    path,
    schema: OnchainSinglePoolSchema,
    ttlMs: 30_000,
    useGeckoTerminal: useGt,
    signal,
  });

  return {
    pool: mapPoolResource(res.data.data, res.source, res.freshness, res.retrievedAt, res.observationAt),
    warning: res.warning,
  };
}

export async function fetchSolanaPoolOhlcv(
  poolAddress: string,
  timeframe: "day" | "hour" | "minute" = "hour",
  signal?: AbortSignal,
  token: string = "base",
  limit = 120,
  forceRefresh = false
): Promise<{ candles: (OhlcPoint & { volume: number })[]; attribution: DataAttribution; warning?: string }> {
  if (!isValidSolanaAddress(poolAddress)) {
    throw new CoinGeckoApiError("Invalid Solana pool address", "validation_error", 400, "ohlcv");
  }
  const useGt = shouldUseGeckoTerminalFallback();
  const path = useGt
    ? `/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}`
    : `/onchain/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}`;

  const res = await coinGeckoClient.request({
    path,
    params: { limit: Math.min(1000, Math.max(1, limit)), token, currency: "usd", include_empty_intervals: false },
    schema: OnchainOhlcvSchema,
    ttlMs: 60_000,
    useGeckoTerminal: useGt,
    signal,
    forceRefresh,
  });

  const candles = res.data.data.attributes.ohlcv_list
    .map(([tsSec, open, high, low, close, volume]) => ({
      timestamp: tsSec * 1000,
      open,
      high,
      low,
      close,
      volume,
    }))
    .sort((a, b) => a.timestamp - b.timestamp);

  return {
    candles,
    attribution: {
      assetId: poolAddress,
      source: res.source,
      retrievedAt: res.retrievedAt,
      observationAt: candles.length ? candles[candles.length - 1]!.timestamp : res.observationAt,
      currency: "usd",
      freshness: res.freshness,
      resolution: timeframe,
      poolOrExchangeId: poolAddress,
    },
    warning: res.warning,
  };
}

export async function fetchSolanaPoolTrades(
  poolAddress: string,
  signal?: AbortSignal
): Promise<{ trades: DexTrade[]; attribution: DataAttribution; warning?: string }> {
  if (!isValidSolanaAddress(poolAddress)) {
    throw new CoinGeckoApiError("Invalid Solana pool address", "validation_error", 400, "trades");
  }
  const useGt = shouldUseGeckoTerminalFallback();
  const path = useGt
    ? `/networks/solana/pools/${poolAddress}/trades`
    : `/onchain/networks/solana/pools/${poolAddress}/trades`;

  const res = await coinGeckoClient.request({
    path,
    schema: OnchainTradesSchema,
    ttlMs: 25_000,
    useGeckoTerminal: useGt,
    signal,
  });

  const trades: DexTrade[] = res.data.data.map((t) => ({
    txHash: t.attributes.tx_hash,
    timestamp: Date.parse(t.attributes.block_timestamp),
    kind: t.attributes.kind === "sell" ? "sell" : "buy",
    volumeUsd: Number(t.attributes.volume_in_usd ?? 0),
    fromAmount: Number(t.attributes.from_token_amount ?? 0),
    toAmount: Number(t.attributes.to_token_amount ?? 0),
    priceUsd: Number(t.attributes.price_from_in_usd ?? t.attributes.price_to_in_usd ?? 0),
    makerAddress: t.attributes.tx_from_address,
  }));

  return {
    trades,
    attribution: {
      assetId: poolAddress,
      source: res.source,
      retrievedAt: res.retrievedAt,
      observationAt: trades[0]?.timestamp ?? res.observationAt,
      currency: "usd",
      freshness: res.freshness,
      poolOrExchangeId: poolAddress,
    },
    warning: res.warning,
  };
}

export async function fetchSolanaTokenInfoAndHolders(mint: string, signal?: AbortSignal) {
  if (!isValidSolanaAddress(mint)) {
    throw new CoinGeckoApiError("Invalid Solana mint address", "validation_error", 400, "token_info");
  }
  const cfg = resolveCoinGeckoConfig();
  const useGt = shouldUseGeckoTerminalFallback();

  let gtScore: number | null = null;
  let gtHolders: { address: string; amountUi: number; percentageOfSupply: number | null }[] = [];
  let tokenInfoSource: DataAttribution["source"] | null = null;
  let entitlementNote: string | null = null;

  try {
    const infoRes = await coinGeckoClient.request({
      path: useGt ? `/networks/solana/tokens/${mint}/info` : `/onchain/networks/solana/tokens/${mint}/info`,
      schema: OnchainTokenInfoSchema,
      ttlMs: 120_000,
      useGeckoTerminal: useGt,
      signal,
    });
    gtScore = infoRes.data.data.attributes.gt_score ?? null;
    tokenInfoSource = infoRes.source;
  } catch (err) {
    if (err instanceof CoinGeckoApiError && err.kind === "entitlement_required") {
      entitlementNote = err.message;
    }
  }

  // Top holders endpoint requires CoinGecko Analyst Plan
  if (cfg.apiKey && (cfg.tier === "analyst" || cfg.tier === "pro")) {
    try {
      const holdersRes = await coinGeckoClient.request({
        path: `/onchain/networks/solana/tokens/${mint}/top_holders`,
        schema: OnchainTopHoldersSchema,
        ttlMs: 120_000,
        signal,
      });
      gtHolders = holdersRes.data.data.attributes.holders.map((h) => ({
        address: h.address,
        amountUi: Number(h.amount ?? 0),
        percentageOfSupply: h.percentage !== undefined ? Number(h.percentage) : null,
      }));
    } catch (err) {
      if (err instanceof CoinGeckoApiError && err.kind === "entitlement_required") {
        entitlementNote = err.message;
      }
    }
  } else {
    entitlementNote =
      "CoinGecko /top_holders requires Analyst Plan API key; displaying Solana RPC getTokenLargestAccounts where available.";
  }

  return {
    gtScore,
    gtHolders,
    tokenInfoSource,
    entitlementNote,
  };
}

export async function fetchCategories(signal?: AbortSignal) {
  const res = await coinGeckoClient.request({
    path: "/coins/categories",
    schema: CategoriesSchema,
    ttlMs: 300_000,
    signal,
  });
  return {
    categories: res.data.slice(0, 40),
    source: res.source,
    retrievedAt: res.retrievedAt,
    freshness: res.freshness,
    warning: res.warning,
  };
}

export async function fetchDerivativesMarkets(signal?: AbortSignal) {
  const res = await coinGeckoClient.request({
    path: "/derivatives",
    params: { include_tickers: "unexpired" },
    schema: DerivativesSchema,
    ttlMs: 120_000,
    signal,
  });
  return {
    tickers: res.data.slice(0, 60),
    source: res.source,
    retrievedAt: res.retrievedAt,
    freshness: res.freshness,
    warning: res.warning,
  };
}
