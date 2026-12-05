import { NextResponse } from "next/server";
import { coinGeckoClient } from "@/lib/coingecko/client";
import { resolveSolanaRpcUrl } from "@/lib/solana/rpc";

export const dynamic = "force-dynamic";

export async function GET() {
  const cg = coinGeckoClient.getHealth();
  let mainnetHost = "unavailable";
  let devnetHost = "unavailable";
  try {
    mainnetHost = new URL(resolveSolanaRpcUrl("mainnet-beta")).hostname;
  } catch {
    mainnetHost = "invalid";
  }
  try {
    devnetHost = new URL(resolveSolanaRpcUrl("devnet")).hostname;
  } catch {
    devnetHost = "invalid";
  }

  return NextResponse.json(
    {
      status: "ok",
      service: "BLACKSWAN — Quantitative Crypto Risk Intelligence",
      timestamp: Date.now(),
      coingecko: cg,
      solana: {
        mainnetRpcHost: mainnetHost,
        devnetRpcHost: devnetHost,
      },
      councilLlmConfigured: Boolean(
        process.env.COUNCIL_LLM_API_URL && process.env.COUNCIL_LLM_API_KEY
      ),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
