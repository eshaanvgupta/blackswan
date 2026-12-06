import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { coinGeckoClient, CoinGeckoApiError, resolveCoinGeckoConfig } from "@/lib/coingecko/client";
import { buildTokenSecurityReport } from "@/lib/security/token-security";
import { resolveSolanaRpcUrl } from "@/lib/solana/rpc";

describe("Integration: CoinGecko Client, Security Allowlists & Token Security", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    coinGeckoClient.clearCache();
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
  });

  it("selects Analyst/Pro tier only when COINGECKO_API_KEY is supplied", () => {
    const publicCfg = resolveCoinGeckoConfig({});
    expect(publicCfg.tier).toBe("public");
    expect(publicCfg.apiKey).toBeUndefined();

    const analystCfg = resolveCoinGeckoConfig({
      COINGECKO_API_KEY: "test-analyst-key-placeholder",
      COINGECKO_API_TIER: "analyst",
    });
    expect(analystCfg.tier).toBe("analyst");
    expect(analystCfg.rpmLimit).toBe(450);

    const demoCfg = resolveCoinGeckoConfig({
      COINGECKO_API_KEY: "test-demo-key-placeholder",
      COINGECKO_API_TIER: "demo",
    });
    expect(demoCfg.tier).toBe("demo");
    expect(demoCfg.rpmLimit).toBe(30);
  });

  it("deduplicates concurrent CoinGecko requests, serves cached hits, and falls back to stale on 5xx", async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise((r) => setTimeout(r, 25));
        return new Response(JSON.stringify({ ok: true, price: 142.5 }), { status: 200 });
      }
      return new Response("upstream error", { status: 503 });
    }) as typeof fetch;

    const schema = z.object({ ok: z.boolean(), price: z.number() });
    // Concurrent deduplication: 2 callers -> 1 upstream fetch
    const [r1, r2] = await Promise.all([
      coinGeckoClient.request({ path: "/ping-test-dedup", schema, ttlMs: 30_000 }),
      coinGeckoClient.request({ path: "/ping-test-dedup", schema, ttlMs: 30_000 }),
    ]);
    expect(calls).toBe(1);
    expect(r1.data.price).toBe(142.5);
    expect(r2.data.price).toBe(142.5);

    // Subsequent call within TTL -> cache hit
    const r3 = await coinGeckoClient.request({ path: "/ping-test-dedup", schema, ttlMs: 30_000 });
    expect(calls).toBe(1);
    expect(r3.freshness).toBe("cached");

    // Stale fallback: prime "/stale-test" with 200, let 1ms TTL expire, then return 503
    let staleCalls = 0;
    globalThis.fetch = vi.fn(async () => {
      staleCalls += 1;
      if (staleCalls === 1) {
        return new Response(JSON.stringify({ ok: true, price: 99.1 }), { status: 200 });
      }
      return new Response("upstream error", { status: 503 });
    }) as typeof fetch;

    const first = await coinGeckoClient.request({ path: "/stale-test", schema, ttlMs: 1 });
    expect(first.freshness).toBe("live");
    await new Promise((r) => setTimeout(r, 15));
    const stale = await coinGeckoClient.request({ path: "/stale-test", schema, ttlMs: 1 });
    expect(stale.freshness).toBe("stale");
    expect(stale.data.price).toBe(99.1);
    expect(stale.warning).toContain("stale cached observation");
  });

  it("does not retry 401 entitlement errors and exposes structured CoinGeckoApiError", async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: "API key required" }), { status: 401 });
    }) as typeof fetch;

    await expect(
      coinGeckoClient.request({
        path: "/onchain/networks/solana/tokens/x/top_holders",
        schema: z.any(),
        ttlMs: 10_000,
      })
    ).rejects.toMatchObject({
      name: "CoinGeckoApiError",
      kind: "entitlement_required",
      statusCode: 401,
    } satisfies Partial<CoinGeckoApiError>);
    expect(calls).toBe(1);
  });

  it("forces a fresh upstream observation when a user refreshes history", async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ price: ++calls }), { status: 200 })) as typeof fetch;
    const schema = z.object({ price: z.number() });
    const first = await coinGeckoClient.request({ path: "/manual-refresh-check", schema, ttlMs: 60_000 });
    const cached = await coinGeckoClient.request({ path: "/manual-refresh-check", schema, ttlMs: 60_000 });
    const refreshed = await coinGeckoClient.request({ path: "/manual-refresh-check", schema, ttlMs: 60_000, forceRefresh: true });
    expect(first.data.price).toBe(1);
    expect(cached.freshness).toBe("cached");
    expect(refreshed.freshness).toBe("live");
    expect(refreshed.data.price).toBe(2);
    expect(calls).toBe(2);
  });

  it("enforces the full request window and labels budget fallback as stale", async () => {
    const later = Date.now() + 61_000;
    vi.useFakeTimers();
    vi.setSystemTime(later);
    process.env.COINGECKO_RPM = "1";
    delete process.env.COINGECKO_API_KEY;
    try {
      let calls = 0;
      globalThis.fetch = vi.fn(async () => {
        calls++;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;
      const schema = z.object({ ok: z.boolean() });
      const first = await coinGeckoClient.request({ path: "/budget-a", schema, ttlMs: 1 });
      expect(first.freshness).toBe("live");
      vi.advanceTimersByTime(2);
      const stale = await coinGeckoClient.request({ path: "/budget-a", schema, ttlMs: 1 });
      expect(stale.freshness).toBe("stale");
      await expect(coinGeckoClient.request({ path: "/budget-b", schema, ttlMs: 1 }))
        .rejects.toMatchObject({ kind: "rate_limited", statusCode: 429 });
      expect(calls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects non-allowlisted or insecure Solana RPC URLs (SSRF prevention)", () => {
    process.env.SOLANA_RPC_URL = "http://169.254.169.254/latest/meta-data";
    expect(() => resolveSolanaRpcUrl("mainnet-beta")).toThrow(/Insecure Solana RPC protocol/);

    process.env.SOLANA_RPC_URL = "https://evil-internal-ssrf.local/rpc";
    process.env.ALLOWED_SOLANA_RPC_HOSTS = "api.mainnet-beta.solana.com";
    expect(() => resolveSolanaRpcUrl("mainnet-beta")).toThrow(/Non-allowlisted/);

    delete process.env.SOLANA_RPC_URL;
    expect(resolveSolanaRpcUrl("devnet")).toBe("https://api.devnet.solana.com/");
  });

  it("distinguishes verified on-chain security indicators from unavailable fields", () => {
    const report = buildTokenSecurityReport({
      mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
      retrievedAt: 1700000000000,
      tokenProgram: "token-2022",
      decimals: 6,
      supplyFormatted: "500,000,000",
      mintAuthority: "SomeAuthorityPubkey11111111111111111111111",
      freezeAuthority: null,
      extensions: ["permanentDelegate", "transferHook"],
      topHolders: [],
      pools: [],
      coingeckoGtScore: null,
      holderSource: "unavailable",
    });

    expect(report.tokenProgram).toBe("token-2022");
    expect(report.coveragePct).toBe(60);
    expect(report.top10ConcentrationPct).toBeNull();
    expect(report.totalDexLiquidityUsd).toBeNull();
    expect(report.indicators.find((i) => i.key === "holder_concentration")?.status).toBe("unavailable");
    expect(report.indicators.find((i) => i.key === "mint_authority")?.status).toBe("risk");
    expect(report.indicators.find((i) => i.key === "token_extensions")?.status).toBe("warn");
    expect(report.disclaimer).toContain("NOT measure fraud probability");
  });
});
