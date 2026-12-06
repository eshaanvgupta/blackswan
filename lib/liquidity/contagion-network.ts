import type { DexPoolInfo, PortfolioPosition, PortfolioValuation } from "@/lib/types";

export interface PoolDependencyNetwork {
  assetNodes: { id: string; symbol: string; valueUsd: number; mint: string }[];
  poolNodes: { address: string; name: string; dexId: string; reserveUsd: number | null;
    volume24hUsd: number | null; heldAssetIds: string[]; source: string; retrievedAt: number }[];
  edges: { assetId: string; poolAddress: string }[];
  sharedPools: { address: string; heldSymbols: string[]; dependentExposureUsd: number; reserveUsd: number | null }[];
  coveredSolanaValueUsd: number;
  uncoveredSolanaValueUsd: number;
  disclosure: string;
}

export function buildPoolDependencyNetwork(
  valuation: PortfolioValuation,
  positions: readonly PortfolioPosition[],
  poolsByAssetId: Record<string, DexPoolInfo[]>
): PoolDependencyNetwork {
  const positionById = new Map(positions.map((position) => [position.id, position]));
  const assetMap = new Map<string, { id: string; symbol: string; valueUsd: number; mint: string }>();
  for (const row of valuation.rows) {
    const mint = positionById.get(row.positionId)?.solanaMint;
    if (!mint || !row.isPriced || row.valueUsd <= 0) continue;
    const previous = assetMap.get(row.assetId);
    assetMap.set(row.assetId, { id: row.assetId, symbol: row.symbol, mint,
      valueUsd: (previous?.valueUsd ?? 0) + row.valueUsd });
  }
  const assetNodes = [...assetMap.values()];
  const poolMap = new Map<string, DexPoolInfo>();
  const heldByPool = new Map<string, Set<string>>();
  const edges: PoolDependencyNetwork["edges"] = [];
  const covered = new Set<string>();
  for (const asset of assetNodes) {
    const unique = new Map((poolsByAssetId[asset.id] ?? [])
      .filter((pool) => pool.baseTokenAddress === asset.mint || pool.quoteTokenAddress === asset.mint)
      .map((pool) => [pool.address, pool]));
    for (const pool of unique.values()) {
      poolMap.set(pool.address, pool);
      if (!heldByPool.has(pool.address)) heldByPool.set(pool.address, new Set());
      heldByPool.get(pool.address)!.add(asset.id);
      edges.push({ assetId: asset.id, poolAddress: pool.address });
      covered.add(asset.id);
    }
  }
  const poolNodes = [...poolMap.values()].map((pool) => ({
    address: pool.address, name: pool.name, dexId: pool.dexId,
    reserveUsd: pool.reserveInUsd, volume24hUsd: pool.volume24hUsd,
    heldAssetIds: [...(heldByPool.get(pool.address) ?? [])],
    source: pool.attribution.source, retrievedAt: pool.attribution.retrievedAt,
  }));
  const sharedPools = poolNodes.filter((pool) => pool.heldAssetIds.length > 1).map((pool) => ({
    address: pool.address,
    heldSymbols: pool.heldAssetIds.map((id) => assetNodes.find((asset) => asset.id === id)?.symbol ?? id),
    dependentExposureUsd: pool.heldAssetIds.reduce((sum, id) => sum + (assetMap.get(id)?.valueUsd ?? 0), 0),
    reserveUsd: pool.reserveUsd,
  }));
  return {
    assetNodes, poolNodes, edges, sharedPools,
    coveredSolanaValueUsd: assetNodes.filter((asset) => covered.has(asset.id))
      .reduce((sum, asset) => sum + asset.valueUsd, 0),
    uncoveredSolanaValueUsd: assetNodes.filter((asset) => !covered.has(asset.id))
      .reduce((sum, asset) => sum + asset.valueUsd, 0),
    disclosure: "Edges reflect currently indexed Solana pool memberships, not causal price transmission. Multiple pools can share routing or market makers; dependent exposure must not be summed across pools as an independent loss estimate.",
  };
}
