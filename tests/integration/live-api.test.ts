import { describe, expect, it } from "vitest";
import { resolveCoinGeckoConfig } from "@/lib/coingecko/client";
import {
  fetchMarketAssets,
  fetchSolanaPoolsForToken,
} from "@/lib/coingecko/service";
import { fetchOnChainMintSecurity, fetchWalletOnChainBalances } from "@/lib/solana/rpc";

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

  it("queries live public Solana wallet balances without signature", async () => {
    // Public Solana System/Validator/Foundation address (read-only)
    const pubkey = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
    const wallet = await fetchWalletOnChainBalances(pubkey, "mainnet-beta");
    expect(wallet.solBalance).toBeGreaterThanOrEqual(0);
  });
});
