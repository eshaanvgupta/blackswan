import type { DexPoolInfo, TokenSecurityIndicator, TokenSecurityReport } from "@/lib/types";

export interface SecurityEvidenceInput {
  mint: string;
  retrievedAt: number;
  tokenProgram: "spl-token" | "token-2022" | "unknown";
  decimals: number | null;
  supplyFormatted: string | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string[];
  topHolders: {
    address: string;
    amountUi: number;
    percentageOfSupply: number | null;
  }[];
  pools: DexPoolInfo[];
  coingeckoGtScore: number | null;
  holderSource: "coingecko_pro" | "solana_rpc" | "unavailable";
}

export function buildTokenSecurityReport(input: SecurityEvidenceInput): TokenSecurityReport {
  const totalDexLiquidityUsd =
    input.pools.length > 0
      ? input.pools.reduce((acc, p) => acc + (p.reserveInUsd ?? 0), 0)
      : null;

  const poolTimestamps = input.pools
    .map((p) => (p.poolCreatedAt ? Date.parse(p.poolCreatedAt) : NaN))
    .filter((t) => Number.isFinite(t));
  const oldestPoolCreatedAt =
    poolTimestamps.length > 0 ? new Date(Math.min(...poolTimestamps)).toISOString() : null;

  const top10List = input.topHolders.slice(0, 10);
  const hasHolderPct = top10List.some((h) => h.percentageOfSupply !== null);
  const top10ConcentrationPct = hasHolderPct
    ? top10List.reduce((acc, h) => acc + (h.percentageOfSupply ?? 0), 0)
    : null;

  const dangerousExtensions = input.extensions.filter((e) =>
    ["permanentDelegate", "nonTransferable", "transferHook", "transferFeeConfig", "defaultAccountState"].includes(e)
  );

  const indicators: TokenSecurityIndicator[] = [
    {
      key: "mint_authority",
      label: "Mint Authority Status",
      weight: 0.25,
      status: input.mintAuthority === null ? "pass" : "risk",
      valueText: input.mintAuthority === null ? "Revoked (null)" : `Active (${input.mintAuthority.slice(0, 8)}…)`,
      source: "solana_rpc",
      detail:
        input.mintAuthority === null
          ? "Supply cannot be arbitrarily inflated by an active mint authority."
          : "Active mint authority retains permission to mint additional supply.",
    },
    {
      key: "freeze_authority",
      label: "Freeze Authority Status",
      weight: 0.2,
      status: input.freezeAuthority === null ? "pass" : "risk",
      valueText: input.freezeAuthority === null ? "Revoked (null)" : `Active (${input.freezeAuthority.slice(0, 8)}…)`,
      source: "solana_rpc",
      detail:
        input.freezeAuthority === null
          ? "Token accounts cannot be frozen by an issuer freeze key."
          : "Freeze authority can freeze holder token accounts.",
    },
    {
      key: "token_extensions",
      label: "Token-2022 Transfer Restrictions",
      weight: 0.15,
      status:
        input.tokenProgram === "unknown"
          ? "unavailable"
          : dangerousExtensions.length === 0
            ? "pass"
            : "warn",
      valueText:
        input.tokenProgram === "spl-token"
          ? "Standard SPL Token (no extensions)"
          : input.extensions.length === 0
            ? "Token-2022 (no restricted extensions)"
            : dangerousExtensions.join(", "),
      source: "solana_rpc",
      detail:
        dangerousExtensions.length > 0
          ? `Detected Token-2022 extensions affecting transfer/custody semantics: ${dangerousExtensions.join(", ")}.`
          : "No permanent delegate, transfer hook, or non-transferable extension detected.",
    },
    {
      key: "holder_concentration",
      label: "Top-10 Holder Concentration",
      weight: 0.2,
      status:
        top10ConcentrationPct === null
          ? "unavailable"
          : top10ConcentrationPct > 50
            ? "risk"
            : top10ConcentrationPct > 25
              ? "warn"
              : "pass",
      valueText:
        top10ConcentrationPct === null
          ? "Unavailable"
          : `${top10ConcentrationPct.toFixed(2)}% of supply`,
      source: input.holderSource === "coingecko_pro" ? "coingecko_pro" : "solana_rpc",
      detail:
        top10ConcentrationPct === null
          ? "Supply distribution could not be verified from available endpoints."
          : "Sum of top 10 largest observed accounts relative to total supply (may include DEX pool vaults).",
    },
    {
      key: "dex_liquidity",
      label: "Available DEX Pool Liquidity",
      weight: 0.15,
      status:
        totalDexLiquidityUsd === null
          ? "unavailable"
          : totalDexLiquidityUsd < 50_000
            ? "risk"
            : totalDexLiquidityUsd < 500_000
              ? "warn"
              : "pass",
      valueText:
        totalDexLiquidityUsd === null
          ? "Unavailable"
          : `$${totalDexLiquidityUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
      source: input.pools[0]?.attribution.source ?? "geckoterminal_public_v2",
      detail:
        totalDexLiquidityUsd === null
          ? "No indexed Solana DEX pools returned."
          : `Aggregated across ${input.pools.length} observed Solana DEX pool(s).`,
    },
    {
      key: "pool_age",
      label: "Oldest Observed Pool Age",
      weight: 0.05,
      status:
        oldestPoolCreatedAt === null
          ? "unavailable"
          : Date.now() - Date.parse(oldestPoolCreatedAt) < 14 * 86_400_000
            ? "risk"
            : Date.now() - Date.parse(oldestPoolCreatedAt) < 90 * 86_400_000
              ? "warn"
              : "pass",
      valueText: oldestPoolCreatedAt ? oldestPoolCreatedAt.slice(0, 10) : "Unavailable",
      source: input.pools[0]?.attribution.source ?? "geckoterminal_public_v2",
      detail: "Earliest pool creation timestamp observed in DEX index.",
    },
  ];

  let availableWeight = 0;
  let weightedRisk = 0;
  for (const ind of indicators) {
    if (ind.status === "unavailable") continue;
    availableWeight += ind.weight;
    const score = ind.status === "risk" ? 100 : ind.status === "warn" ? 50 : 0;
    weightedRisk += ind.weight * score;
  }

  const coveragePct = Math.round(availableWeight * 100);
  const compositeRiskIndex =
    availableWeight > 0 ? Math.round((weightedRisk / availableWeight) * 10) / 10 : null;

  return {
    dataReferences: [
      { assetId: input.mint, source: "solana_rpc", retrievedAt: input.retrievedAt, observationAt: input.retrievedAt, freshness: "live", currency: "usd" },
      ...input.pools.map((p) => p.attribution),
    ],
    mint: input.mint,
    retrievedAt: input.retrievedAt,
    tokenProgram: input.tokenProgram,
    decimals: input.decimals,
    supplyFormatted: input.supplyFormatted,
    mintAuthority: input.mintAuthority,
    freezeAuthority: input.freezeAuthority,
    extensions: input.extensions,
    topHolders: input.topHolders,
    top10ConcentrationPct,
    poolCount: input.pools.length,
    totalDexLiquidityUsd,
    oldestPoolCreatedAt,
    coingeckoGtScore: input.coingeckoGtScore,
    indicators,
    compositeRiskIndex,
    coveragePct,
    disclaimer:
      "Observed indicator index only. Does NOT measure fraud probability, audit smart contracts, or guarantee token safety.",
  };
}
