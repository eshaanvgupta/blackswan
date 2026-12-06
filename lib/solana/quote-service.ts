import "server-only";
import { z } from "zod";
import { isValidSolanaAddress } from "./decimals";
import { fetchOnChainMintSecurity } from "./rpc";
import type { QuoteVenue, ReadonlyQuote } from "@/lib/types";

const VENUE_LABELS: Record<Exclude<QuoteVenue, "auto">, string[]> = {
  raydium: ["Raydium", "Raydium CP", "Raydium CLMM"],
  orca: ["Orca V1", "Orca V2", "Whirlpool"],
  meteora: ["Meteora", "Meteora DAMM v2", "Meteora DLMM", "Meteora DLMM Pro"],
};

const QuoteResponseSchema = z.object({
  inputMint: z.string(), outputMint: z.string(),
  inAmount: z.string().regex(/^\d+$/), outAmount: z.string().regex(/^\d+$/),
  priceImpactPct: z.union([z.string(), z.number()]).optional(),
  routePlan: z.array(z.object({
    swapInfo: z.object({ label: z.string(), ammKey: z.string().optional() }).passthrough(),
    percent: z.number().optional(),
  }).passthrough()),
}).passthrough();

const cache = new Map<string, { value: ReadonlyQuote; expiresAt: number }>();
let lastUpstreamAt = 0;

function toAtoms(value: string, decimals: number): string {
  if (!/^(?:0|[1-9]\d{0,12})(?:\.\d{1,18})?$/.test(value) || decimals < 0 || decimals > 18) {
    throw new Error("Invalid token amount or mint decimals.");
  }
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) throw new Error(`Amount has more than ${decimals} decimal places.`);
  const atoms = BigInt(whole!) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
  if (atoms <= 0n || atoms > 18_446_744_073_709_551_615n) throw new Error("Amount is outside Solana u64 token limits.");
  return atoms.toString();
}

function fromAtoms(value: string, decimals: number): string {
  const padded = value.padStart(decimals + 1, "0");
  if (decimals === 0) return padded;
  return `${padded.slice(0, -decimals)}.${padded.slice(-decimals)}`.replace(/\.?0+$/, "");
}

export async function fetchReadonlyQuote(input: {
  inputMint: string;
  outputMint: string;
  amount: string;
  venue: QuoteVenue;
  signal?: AbortSignal;
}): Promise<ReadonlyQuote> {
  if (!isValidSolanaAddress(input.inputMint) || !isValidSolanaAddress(input.outputMint) ||
      input.inputMint === input.outputMint) throw new Error("Quote requires two distinct valid Solana mints.");
  const [inputInfo, outputInfo] = await Promise.all([
    fetchOnChainMintSecurity(input.inputMint, "mainnet-beta", input.signal),
    fetchOnChainMintSecurity(input.outputMint, "mainnet-beta", input.signal),
  ]);
  if (inputInfo.decimals === null || outputInfo.decimals === null) throw new Error("Token decimals unavailable on Solana mainnet.");
  const amountAtoms = toAtoms(input.amount, inputInfo.decimals);
  const key = `${input.inputMint}:${input.outputMint}:${amountAtoms}:${input.venue}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return { ...cached.value, freshness: "cached" };
  if (Date.now() - lastUpstreamAt < 2_000) throw new Error("Jupiter keyless quote budget reached. Retry in two seconds.");
  lastUpstreamAt = Date.now();

  const filtered = input.venue !== "auto";
  const url = new URL(filtered ? "https://api.jup.ag/swap/v1/quote" : "https://api.jup.ag/swap/v2/order");
  url.searchParams.set("inputMint", input.inputMint);
  url.searchParams.set("outputMint", input.outputMint);
  url.searchParams.set("amount", amountAtoms);
  if (filtered) {
    url.searchParams.set("slippageBps", "50");
    url.searchParams.set("onlyDirectRoutes", "true");
    url.searchParams.set("dexes", VENUE_LABELS[input.venue as Exclude<QuoteVenue, "auto">].join(","));
  }
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...(process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {}) },
    cache: "no-store", signal: input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error("Jupiter quote rate limit reached. Retry shortly.");
    if (response.status === 404 || response.status === 400) throw new Error("No direct quote is available for this pair and venue.");
    throw new Error(`Jupiter quote service returned HTTP ${response.status}.`);
  }
  const parsed = QuoteResponseSchema.safeParse(await response.json());
  if (!parsed.success || parsed.data.inputMint !== input.inputMint || parsed.data.outputMint !== input.outputMint ||
      parsed.data.inAmount !== amountAtoms) throw new Error("Jupiter returned an invalid or mismatched quote.");
  const quote = parsed.data;
  const labels = filtered ? VENUE_LABELS[input.venue as Exclude<QuoteVenue, "auto">] : null;
  if (!quote.routePlan.length || (labels && quote.routePlan.some((step) => !labels.includes(step.swapInfo.label)))) {
    throw new Error("No verified route exists through the selected venue.");
  }
  const impact = quote.priceImpactPct == null ? null : Number(quote.priceImpactPct);
  const now = Date.now();
  const value: ReadonlyQuote = {
    inputMint: input.inputMint, outputMint: input.outputMint,
    inputQuantity: fromAtoms(quote.inAmount, inputInfo.decimals),
    outputQuantity: fromAtoms(quote.outAmount, outputInfo.decimals),
    inputAtoms: quote.inAmount, outputAtoms: quote.outAmount,
    priceImpactPct: impact !== null && Number.isFinite(impact) ? impact : null,
    venue: input.venue,
    route: quote.routePlan.map((step) => ({ dex: step.swapInfo.label, ammKey: step.swapInfo.ammKey ?? null, percent: step.percent ?? null })),
    source: filtered ? "jupiter_metis_v1_quote" : "jupiter_swap_v2_order",
    retrievedAt: now, freshness: "live",
    disclosure: filtered
      ? "Read-only Jupiter Metis venue-filtered direct route quote. It may use a different pool on the same DEX. This endpoint is deprecated by Jupiter; availability can change. No swap is submitted."
      : "Read-only Jupiter Swap V2 best-route quote; it can include RFQ or multiple DEX venues. No swap is submitted.",
  };
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  cache.set(key, { value, expiresAt: now + 15_000 });
  return value;
}
