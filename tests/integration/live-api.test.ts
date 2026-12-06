import { describe, expect, it } from "vitest";
import { resolveCoinGeckoConfig } from "@/lib/coingecko/client";
import {
  fetchMarketAssets,
  fetchSolanaPoolsForToken,
  fetchSolanaTokenInfoAndHolders,
  fetchSolanaPoolOhlcv,
  fetchSolanaTokenPricesByMint,
} from "@/lib/coingecko/service";
import { fetchOnChainMintSecurity, fetchWalletOnChainBalances } from "@/lib/solana/rpc";
import { fetchReadonlyQuote } from "@/lib/solana/quote-service";

const SHOULD_RUN = process.env.RUN_LIVE_API_TESTS === "1";

describe.skipIf(!SHOULD_RUN)("Live CoinGecko & Solana RPC Verification", () => {
  it("reports configured CoinGecko tier honestly and fetches live markets", async () => {
    const cfg = resolveCoinGeckoConfig();
    expect(["analyst", "pro", "demo", "public"]).toContain(cfg.tier);

    const res = await fetchMarketAssets({ ids: ["bitcoin", "solana"], perPage: 5 });
    expect(res.assets.length).toBeGreaterThanOrEqual(2);
    const btc = res.assets.find((a) => a.id === "bitcoin");
    expect(btc?.currentPrice).toBeGreaterThan(0);
    console.log("LIVE COINGECKO CHECK:", {
      tier: cfg.tier,
      apiKeyConfigured: Boolean(cfg.apiKey),
      btcPrice: btc?.currentPrice,
      source: btc?.attribution.source,
    });
  });

  it("retrieves live Solana USDC mint security and DEX pools", async () => {
    const usdcMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const [mintInfo, pools] = await Promise.all([
      fetchOnChainMintSecurity(usdcMint, "mainnet-beta"),
      fetchSolanaPoolsForToken("So11111111111111111111111111111111111111112"),
    ]);
    expect(mintInfo.tokenProgram).toBe("spl-token");
    expect(mintInfo.decimals).toBe(6);
    expect(pools.pools.length).toBeGreaterThan(0);
    console.log("LIVE SOLANA CHECK:", {
      usdcDecimals: mintInfo.decimals,
      solPoolsFound: pools.pools.length,
      topPool: pools.pools[0]?.name,
    });
  });

  it("validates authenticated mint prices, token security, pool history and entitlements", async () => {
    const mint = "So11111111111111111111111111111111111111112";
    const config = resolveCoinGeckoConfig();
    if (!config.apiKey || (config.tier !== "analyst" && config.tier !== "pro")) return;
    const quote = await fetchSolanaTokenPricesByMint([mint]);
    expect(quote.pricesByMint[mint]?.priceUsd).toBeGreaterThan(0);
    expect(quote.pricesByMint[mint]?.source).toBe("coingecko_pro");
    const pools = await fetchSolanaPoolsForToken(mint);
    expect(pools.pools.length).toBeGreaterThan(0);
    const pool = pools.pools.find((item) => item.baseTokenAddress === mint || item.quoteTokenAddress === mint);
    expect(pool).toBeDefined();
    if (pool) {
      const candles = await fetchSolanaPoolOhlcv(pool.address, "day", undefined, mint, 5);
      expect(candles.candles.length).toBeGreaterThan(0);
      expect(candles.attribution.poolOrExchangeId).toBe(pool.address);
    }
    const info = await fetchSolanaTokenInfoAndHolders(mint);
    expect(info.tokenInfoSource).toBe("coingecko_pro");
    expect(info.entitlementNote).toBeNull();
    expect(info.gtHolders.length).toBeGreaterThan(0);
  });

  it("queries live public Solana wallet balances without signature", async () => {
    // Public Solana System/Validator/Foundation address (read-only)
    const pubkey = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
    const wallet = await fetchWalletOnChainBalances(pubkey, "mainnet-beta");
    expect(wallet.solBalance).toBeGreaterThanOrEqual(0);
  });

  it("gets a real read-only Raydium venue quote without signing or sending a swap", async () => {
    const quote = await fetchReadonlyQuote({
      inputMint: "So11111111111111111111111111111111111111112",
      outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      amount: "0.1", venue: "raydium",
    });
    expect(BigInt(quote.outputAtoms)).toBeGreaterThan(0n);
    expect(quote.source).toBe("jupiter_metis_v1_quote");
    expect(quote.route.length).toBeGreaterThan(0);
    expect(quote.route.every((step) => step.dex.startsWith("Raydium"))).toBe(true);
  });
});
