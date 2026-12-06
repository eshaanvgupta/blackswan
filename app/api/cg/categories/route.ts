import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { CoinGeckoApiError } from "@/lib/coingecko/client";
import { fetchCategories } from "@/lib/coingecko/service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  try {
    const result = await fetchCategories(req.signal);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CoinGeckoApiError) {
      return NextResponse.json({ error: err.message, code: err.kind }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Failed to fetch categories" }, { status: 500 });
  }
}
