import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CoinGeckoApiError } from "@/lib/coingecko/client";
import { searchMarketAssets } from "@/lib/coingecko/service";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  query: z.string().trim().min(1).max(80),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const parsed = QuerySchema.safeParse({
    query: req.nextUrl.searchParams.get("query") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid search query" }, { status: 400 });
  }

  try {
    const result = await searchMarketAssets(parsed.data.query, req.signal);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CoinGeckoApiError) {
      return NextResponse.json({ error: err.message, code: err.kind }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Search request failed" }, { status: 500 });
  }
}
