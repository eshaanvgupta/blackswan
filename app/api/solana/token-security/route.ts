import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  fetchSolanaPoolsForToken,
  fetchSolanaTokenInfoAndHolders,
} from "@/lib/coingecko/service";
import { buildTokenSecurityReport } from "@/lib/security/token-security";
import { isValidSolanaAddress } from "@/lib/solana/decimals";
import { fetchOnChainMintSecurity } from "@/lib/solana/rpc";
import type { DexPoolInfo } from "@/lib/types";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  mint: z.string().trim(),
  network: z.enum(["mainnet-beta", "devnet"]).optional().default("mainnet-beta"),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const parsed = QuerySchema.safeParse({
    mint: req.nextUrl.searchParams.get("mint") ?? "",
    network: req.nextUrl.searchParams.get("network") ?? "mainnet-beta",
  });
  if (!parsed.success || !isValidSolanaAddress(parsed.data.mint)) {
    return NextResponse.json({ error: "Provide a valid Solana mint address." }, { status: 400 });
  }

  const { mint, network } = parsed.data;
  try {
    const cgTimeout = AbortSignal.any([req.signal, AbortSignal.timeout(6_000)]);
    const [rpcData, cgSecurity, poolsRes] = await Promise.all([
      fetchOnChainMintSecurity(mint, network, req.signal),
      (network === "devnet"
        ? Promise.resolve({ gtScore: null, gtHolders: [], tokenInfoSource: null,
            entitlementNote: "Devnet token security is based on devnet RPC only." })
        : fetchSolanaTokenInfoAndHolders(mint, cgTimeout)).catch(() => ({
        gtScore: null,
        gtHolders: [],
        tokenInfoSource: null,
        entitlementNote: "CoinGecko security endpoints unavailable or timed out.",
      })),
      (network === "devnet" ? Promise.resolve({ pools: [] as DexPoolInfo[] }) :
        fetchSolanaPoolsForToken(mint, cgTimeout)).catch(() => ({ pools: [] as DexPoolInfo[] })),
    ]);

    const useCgHolders = cgSecurity.gtHolders.length > 0;
    const holders = useCgHolders ? cgSecurity.gtHolders : rpcData.largestTokenAccounts;
    const holderSource = useCgHolders
      ? "coingecko_pro"
      : holders.length > 0
        ? "solana_rpc"
        : "unavailable";

    const report = buildTokenSecurityReport({
      mint,
      retrievedAt: rpcData.retrievedAt,
      tokenProgram: rpcData.tokenProgram,
      decimals: rpcData.decimals,
      supplyFormatted:
        rpcData.supplyUi !== null
          ? rpcData.supplyUi.toLocaleString("en-US", { maximumFractionDigits: 4 })
          : null,
      mintAuthority: rpcData.mintAuthority,
      freezeAuthority: rpcData.freezeAuthority,
      extensions: rpcData.extensions,
      topHolders: holders,
      pools: poolsRes.pools,
      coingeckoGtScore: cgSecurity.gtScore,
      holderSource,
    });

    return NextResponse.json(
      { report, notes: cgSecurity.entitlementNote ?? null },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to scan token security" },
      { status: 502 }
    );
  }
}
