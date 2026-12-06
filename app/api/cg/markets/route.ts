import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CoinGeckoApiError } from "@/lib/coingecko/client";
import { fetchMintMarket } from "@/lib/coingecko/mint-data";
import { fetchMarketAssets } from "@/lib/coingecko/service";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  ids: z.string().max(6000).optional(),
  category: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(20).optional().default(1),
  perPage: z.coerce.number().int().min(1).max(100).optional().default(50),
  order: z
    .enum(["market_cap_desc", "market_cap_asc", "volume_desc", "volume_asc"])
    .optional()
    .default("market_cap_desc"),
  vsCurrency: z.enum(["usd", "eur", "btc", "sol"]).optional().default("usd"),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const raw = Object.fromEntries(req.nextUrl.searchParams.entries());
  const parsed = QuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid market query parameters", details: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const requested = parsed.data.ids?.split(",").map((s) => s.trim()).filter(Boolean);
    if (requested && (requested.length > 100 || requested.some((id) => !/^(?:[a-z0-9-]+|solana:[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(id)))) {
      return NextResponse.json({ error: "Up to 100 valid asset IDs are supported per request." }, { status: 400 });
    }
    const mints = requested?.filter((id) => id.startsWith("solana:")) ?? [];
    const ids = requested?.filter((id) => !id.startsWith("solana:"));

    const result = requested && !ids?.length ? { assets: [] as import("@/lib/types").MarketAsset[] } : await fetchMarketAssets({
      ids,
      category: parsed.data.category,
      page: parsed.data.page,
      perPage: parsed.data.perPage,
      order: parsed.data.order,
      vsCurrency: parsed.data.vsCurrency,
      signal: req.signal,
    });

    // Serial requests bound upstream work while the shared client applies its RPM budget.
    for (const id of mints) {
      try {
        result.assets.push(await fetchMintMarket(id.slice(7), req.signal));
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "Mint market lookup failed", assetId: id },
          { status: 502, headers: { "Cache-Control": "no-store" } });
      }
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CoinGeckoApiError) {
      return NextResponse.json(
        { error: err.message, code: err.kind },
        { status: err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch market assets" },
      { status: 500 }
    );
  }
}
