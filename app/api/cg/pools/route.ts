import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CoinGeckoApiError } from "@/lib/coingecko/client";
import {
  fetchSolanaPoolDetail,
  fetchSolanaPoolOhlcv,
  fetchSolanaPoolsForToken,
  fetchSolanaPoolTrades,
  fetchTrendingSolanaPools,
} from "@/lib/coingecko/service";
import { isValidSolanaAddress } from "@/lib/solana/decimals";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  mode: z.enum(["trending", "token", "pool", "ohlcv", "trades"]).default("trending"),
  mint: z.string().optional(),
  pool: z.string().optional(),
  timeframe: z.enum(["day", "hour", "minute"]).optional().default("hour"),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const raw = Object.fromEntries(req.nextUrl.searchParams.entries());
  const parsed = QuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid pools query" }, { status: 400 });
  }

  try {
    const { mode, mint, pool, timeframe } = parsed.data;

    if (mode === "trending") {
      const res = await fetchTrendingSolanaPools(req.signal);
      return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
    }

    if (mode === "token") {
      if (!mint || !isValidSolanaAddress(mint)) {
        return NextResponse.json({ error: "Valid Solana token mint is required" }, { status: 400 });
      }
      const res = await fetchSolanaPoolsForToken(mint, req.signal);
      return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
    }

    if (!pool || !isValidSolanaAddress(pool)) {
      return NextResponse.json({ error: "Valid Solana pool address is required" }, { status: 400 });
    }

    if (mode === "pool") {
      const res = await fetchSolanaPoolDetail(pool, req.signal);
      return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
    }
    if (mode === "ohlcv") {
      const res = await fetchSolanaPoolOhlcv(pool, timeframe, req.signal);
      return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
    }
    const res = await fetchSolanaPoolTrades(pool, req.signal);
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CoinGeckoApiError) {
      return NextResponse.json(
        { error: err.message, code: err.kind },
        { status: err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch Solana pool data" },
      { status: 500 }
    );
  }
}
