import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CoinGeckoApiError } from "@/lib/coingecko/client";
import { fetchMarketAssets } from "@/lib/coingecko/service";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  ids: z.string().max(1500).optional(),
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
  const raw = Object.fromEntries(req.nextUrl.searchParams.entries());
  const parsed = QuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid market query parameters", details: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const ids = parsed.data.ids
      ? parsed.data.ids
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter((s) => /^[a-z0-9-]+$/.test(s))
          .slice(0, 50)
      : undefined;

    const result = await fetchMarketAssets({
      ids,
      category: parsed.data.category,
      page: parsed.data.page,
      perPage: parsed.data.perPage,
      order: parsed.data.order,
      vsCurrency: parsed.data.vsCurrency,
      signal: req.signal,
    });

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
