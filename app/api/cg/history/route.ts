import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { fetchMintHistory } from "@/lib/coingecko/mint-data";
import { CoinGeckoApiError } from "@/lib/coingecko/client";
import {
  fetchAssetMarketChart,
  fetchAssetMarketChartRange,
  fetchAssetOhlc,
} from "@/lib/coingecko/service";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  id: z.string().regex(/^(?:[a-z0-9-]+|solana:[1-9A-HJ-NP-Za-km-z]{32,44})$/).max(100),
  type: z.enum(["chart", "range", "ohlc"]).optional().default("chart"),
  days: z.coerce.number().int().min(1).max(3650).optional().default(90),
  from: z.coerce.number().int().min(1262304000).optional(),
  to: z.coerce.number().int().min(1262304000).optional(),
  vsCurrency: z.enum(["usd", "eur", "btc", "sol"]).optional().default("usd"),
  refresh: z.enum(["1"]).optional(),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const raw = Object.fromEntries(req.nextUrl.searchParams.entries());
  const parsed = QuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid history parameters", details: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const { id, type, days, from, to, vsCurrency, refresh } = parsed.data;
    if (id.startsWith("solana:")) {
      if (type !== "chart" || vsCurrency !== "usd") return NextResponse.json({ error: "Mint history supports daily USD charts." }, { status: 400 });
      return NextResponse.json(await fetchMintHistory(id.slice(7), days, req.signal, refresh === "1"),
        { headers: { "Cache-Control": "no-store" } });
    }
    if (type === "ohlc") {
      const result = await fetchAssetOhlc(id, days, vsCurrency, req.signal);
      return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    }
    if (type === "range") {
      if (!from || !to || to <= from) {
        return NextResponse.json(
          { error: "Valid from and to Unix timestamps (seconds) are required for range queries." },
          { status: 400 }
        );
      }
      const result = await fetchAssetMarketChartRange(id, from, to, vsCurrency, req.signal);
      return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    }
    const result = await fetchAssetMarketChart(id, days, vsCurrency, req.signal, refresh === "1");
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CoinGeckoApiError) {
      return NextResponse.json(
        { error: err.message, code: err.kind },
        { status: err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch historical series" },
      { status: 500 }
    );
  }
}
