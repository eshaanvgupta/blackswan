import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { guardRequest } from "@/lib/security/request-guard";
import { fetchReadonlyQuote } from "@/lib/solana/quote-service";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  inputMint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  outputMint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  amount: z.string().max(32).regex(/^(?:0|[1-9]\d{0,12})(?:\.\d{1,18})?$/),
  venue: z.enum(["auto", "raydium", "orca", "meteora"]).default("auto"),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const parsed = QuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams.entries()));
  if (!parsed.success) return NextResponse.json({ error: "Invalid quote parameters." }, { status: 400 });
  try {
    const quote = await fetchReadonlyQuote({ ...parsed.data, signal: req.signal });
    return NextResponse.json(quote, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Quote unavailable.";
    const status = /rate limit|budget/i.test(message) ? 429 : /invalid|distinct|decimal|u64/i.test(message) ? 400 : 502;
    return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
