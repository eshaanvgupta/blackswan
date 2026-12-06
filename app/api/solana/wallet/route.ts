import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidSolanaAddress } from "@/lib/solana/decimals";
import { analyzeSolanaWallet } from "@/lib/solana/wallet-analyzer";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  address: z.string().trim(),
  network: z.enum(["mainnet-beta", "devnet"]).optional().default("mainnet-beta"),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const parsed = QuerySchema.safeParse({
    address: req.nextUrl.searchParams.get("address") ?? "",
    network: req.nextUrl.searchParams.get("network") ?? "mainnet-beta",
  });
  if (!parsed.success || !isValidSolanaAddress(parsed.data.address)) {
    return NextResponse.json(
      { error: "Provide a valid Solana base58 public wallet address." },
      { status: 400 }
    );
  }

  try {
    const analysis = await analyzeSolanaWallet(
      parsed.data.address,
      parsed.data.network,
      req.signal
    );
    return NextResponse.json(analysis, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect Solana wallet" },
      { status: 502 }
    );
  }
}
