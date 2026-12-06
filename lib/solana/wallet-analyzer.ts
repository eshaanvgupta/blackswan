import "server-only";
import { fetchSolanaTokenPricesByMint } from "@/lib/coingecko/service";
import { aggregateTokenAccountsByMint, rawTokenAmountToUiNumber } from "@/lib/solana/decimals";
import { KNOWN_SOLANA_MINTS } from "@/lib/solana/known-mints";
import { fetchWalletOnChainBalances } from "@/lib/solana/rpc";
import type { SolanaTokenHolding, WalletAnalysisResult } from "@/lib/types";

const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";

export async function analyzeSolanaWallet(
  address: string,
  network: "mainnet-beta" | "devnet" = "mainnet-beta",
  signal?: AbortSignal
): Promise<WalletAnalysisResult> {
  const onChain = await fetchWalletOnChainBalances(address, network, signal);
  const aggregated = aggregateTokenAccountsByMint(onChain.rawAccounts);
  const mintsToPrice = Array.from(new Set([WRAPPED_SOL_MINT, ...aggregated.map((a) => a.mint)]));

  const { pricesByMint } = network === "mainnet-beta"
    ? await fetchSolanaTokenPricesByMint(mintsToPrice, signal)
    : { pricesByMint: {} as Awaited<ReturnType<typeof fetchSolanaTokenPricesByMint>>["pricesByMint"] };

  const solPriceInfo = pricesByMint[WRAPPED_SOL_MINT];
  const solPriceUsd = solPriceInfo?.priceUsd ?? null;
  const solValueUsd =
    solPriceUsd !== null ? onChain.solBalance * solPriceUsd : null;

  const pricedHoldings: SolanaTokenHolding[] = [];
  const unpricedHoldings: SolanaTokenHolding[] = [];

  if (onChain.solBalance > 0) {
    const solHolding: SolanaTokenHolding = {
      mint: WRAPPED_SOL_MINT,
      tokenProgram: "native",
      rawAmount: onChain.lamports,
      decimals: 9,
      uiAmount: onChain.solBalance,
      accountCount: 1,
      symbol: "SOL",
      name: "Solana (Native)",
      coingeckoId: "solana",
      priceUsd: solPriceUsd,
      valueUsd: solValueUsd,
      isPriced: solPriceUsd !== null,
      isStablecoin: false,
      assetClass: "solana",
      attribution: {
        assetId: "solana",
        source: solPriceInfo?.source ?? "solana_rpc",
        retrievedAt: solPriceInfo?.retrievedAt ?? onChain.retrievedAt,
        observationAt: solPriceInfo?.observationAt ?? null,
        currency: "usd",
        freshness: solPriceInfo?.freshness ?? "cached",
      },
    };
    if (solHolding.isPriced) pricedHoldings.push(solHolding);
    else unpricedHoldings.push(solHolding);
  }

  for (const token of aggregated) {
    const known = KNOWN_SOLANA_MINTS[token.mint];
    const priceEntry = pricesByMint[token.mint];
    const priceUsd = priceEntry?.priceUsd ?? null;
    const isPriced = priceUsd !== null && Number.isFinite(priceUsd);
    const valueUsd = isPriced ? token.uiAmount * priceUsd : null;
    const uiAmount = rawTokenAmountToUiNumber(token.rawAmount, token.decimals);

    const holding: SolanaTokenHolding = {
      mint: token.mint,
      tokenProgram: token.tokenProgram,
      rawAmount: token.rawAmount,
      decimals: token.decimals,
      uiAmount,
      accountCount: token.accountCount,
      symbol: known?.symbol ?? `${token.mint.slice(0, 4)}…${token.mint.slice(-4)}`,
      name: known?.name ?? `SPL Token (${token.mint.slice(0, 6)}…)`,
      coingeckoId: known?.coingeckoId,
      priceUsd,
      valueUsd,
      isPriced,
      isStablecoin: known?.isStablecoin ?? false,
      assetClass: known?.assetClass ?? "long_tail",
      attribution: {
        assetId: known?.coingeckoId ?? token.mint,
        source: priceEntry?.source ?? "solana_rpc",
        retrievedAt: priceEntry?.retrievedAt ?? onChain.retrievedAt,
        observationAt: priceEntry?.observationAt ?? null,
        currency: "usd",
        freshness: priceEntry?.freshness ?? "cached",
      },
    };

    if (isPriced) pricedHoldings.push(holding);
    else unpricedHoldings.push(holding);
  }

  pricedHoldings.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  unpricedHoldings.sort((a, b) => b.uiAmount - a.uiAmount);

  const totalPricedValueUsd = pricedHoldings.reduce((acc, h) => acc + (h.valueUsd ?? 0), 0);
  const coverageNote =
    unpricedHoldings.length === 0
      ? "All detected native and SPL/Token-2022 balances were priced by verified mint address."
      : `${unpricedHoldings.length} token mint(s) lack verified USD pricing and are separated from total portfolio value rather than omitted or estimated.`;

  return {
    address,
    network,
    retrievedAt: onChain.retrievedAt,
    solBalanceLamports: onChain.lamports,
    solBalance: onChain.solBalance,
    solPriceUsd,
    solValueUsd,
    pricedHoldings,
    unpricedHoldings,
    totalPricedValueUsd,
    coverageNote: network === "devnet" ? "Devnet test balances have no mainnet USD valuation." : coverageNote,
  };
}
