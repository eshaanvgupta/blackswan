import { guardRequest } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { matchesRiskProofMemo } from "@/lib/solana/proof-schema";
import { fetchSolanaTransactionMemo } from "@/lib/solana/rpc";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  signature: z.string().trim().min(64).max(100),
  expectedSha256: z.string().regex(/^[a-f0-9]{64}$/i),
  network: z.enum(["devnet", "mainnet-beta"]).optional().default("devnet"),
});

export async function GET(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const parsed = QuerySchema.safeParse({
    signature: req.nextUrl.searchParams.get("signature") ?? "",
    expectedSha256: req.nextUrl.searchParams.get("expectedSha256") ?? undefined,
    network: req.nextUrl.searchParams.get("network") ?? "devnet",
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid transaction signature or SHA-256 hash format." },
      { status: 400 }
    );
  }

  try {
    const tx = await fetchSolanaTransactionMemo(
      parsed.data.signature,
      parsed.data.network,
      req.signal
    );
    if (!tx) {
      return NextResponse.json(
        { found: false, verified: false, reason: "Transaction not found on selected cluster." },
        { status: 404 }
      );
    }

    const expected = parsed.data.expectedSha256.toLowerCase();
    const matchedMemo = tx.memos.find((memo) => matchesRiskProofMemo(memo, expected));

    return NextResponse.json(
      {
        found: true,
        succeeded: tx.succeeded,
        verified: Boolean(tx.succeeded && matchedMemo),
        slot: tx.slot,
        blockTime: tx.blockTime,
        memos: tx.memos,
        matchedMemo: matchedMemo ?? null,
        explorerUrl: `https://explorer.solana.com/tx/${tx.signature}${
          parsed.data.network === "devnet" ? "?cluster=devnet" : ""
        }`,
        disclosure:
          "On-chain Memo inclusion verifies timestamped hash equality only; it does not certify financial accuracy.",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to verify Solana attestation" },
      { status: 502 }
    );
  }
}
