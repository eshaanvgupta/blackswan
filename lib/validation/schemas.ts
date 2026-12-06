import { z } from "zod";
import type * as Types from "@/lib/types";
import type { FullWorkspaceSnapshot, UserPreferences } from "@/lib/storage/vault-db";

export const FreshnessStateSchema: z.ZodType<Types.FreshnessState> = z.union([z.literal("live"), z.literal("historical"), z.literal("cached"), z.literal("stale")]);

export const DataSourceKindSchema: z.ZodType<Types.DataSourceKind> = z.union([z.literal("coingecko_pro"), z.literal("coingecko_demo"), z.literal("coingecko_public"), z.literal("geckoterminal_public_v2"), z.literal("solana_rpc"), z.literal("user_input"), z.literal("computed")]);

export const DataAttributionSchema: z.ZodType<Types.DataAttribution> = z.object({
  assetId: z.string().max(10000),
  source: z.lazy(() => DataSourceKindSchema),
  retrievedAt: z.number().finite().min(-1e15).max(1e15),
  observationAt: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  currency: z.string().max(10000),
  freshness: z.lazy(() => FreshnessStateSchema),
  resolution: z.string().max(10000).optional(),
  poolOrExchangeId: z.string().max(10000).optional(),
}).strict();

export const AssetClassSchema: z.ZodType<Types.AssetClass> = z.union([z.literal("major"), z.literal("solana"), z.literal("stablecoin"), z.literal("long_tail"), z.literal("tokenized"), z.literal("other")]);

export const MarketAssetSchema: z.ZodType<Types.MarketAsset> = z.object({
  id: z.string().max(10000),
  symbol: z.string().max(10000),
  name: z.string().max(10000),
  image: z.string().max(10000).optional(),
  currentPrice: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  marketCap: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  fullyDilutedValuation: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  marketCapRank: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  totalVolume24h: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  priceChange24hPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  priceChange7dPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  priceChange30dPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  high24h: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  low24h: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  circulatingSupply: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  totalSupply: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  solanaMint: z.string().max(10000).optional(),
  assetClass: z.lazy(() => AssetClassSchema),
  dexLiquidityUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]).optional(),
  liquidityPools: z.array(z.lazy(() => DexPoolInfoSchema)).max(100000).optional(),
  realizedVolAnnual: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]).optional(),
  maxDrawdown: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]).optional(),
  attribution: z.lazy(() => DataAttributionSchema),
}).strict();

export const PricePointSchema: z.ZodType<Types.PricePoint> = z.object({
  timestamp: z.number().finite().min(-1e15).max(1e15),
  price: z.number().finite().min(-1e15).max(1e15),
  marketCap: z.number().finite().min(-1e15).max(1e15).optional(),
  volume: z.number().finite().min(-1e15).max(1e15).optional(),
}).strict();

export const OhlcPointSchema: z.ZodType<Types.OhlcPoint> = z.object({
  timestamp: z.number().finite().min(-1e15).max(1e15),
  open: z.number().finite().min(-1e15).max(1e15),
  high: z.number().finite().min(-1e15).max(1e15),
  low: z.number().finite().min(-1e15).max(1e15),
  close: z.number().finite().min(-1e15).max(1e15),
  volume: z.number().finite().min(-1e15).max(1e15).optional(),
}).strict();

export const DexTradeSchema: z.ZodType<Types.DexTrade> = z.object({
  txHash: z.string().max(10000),
  timestamp: z.number().finite().min(-1e15).max(1e15),
  kind: z.union([z.literal("buy"), z.literal("sell")]),
  volumeUsd: z.number().finite().min(-1e15).max(1e15),
  fromAmount: z.number().finite().min(-1e15).max(1e15),
  toAmount: z.number().finite().min(-1e15).max(1e15),
  priceUsd: z.number().finite().min(-1e15).max(1e15),
  makerAddress: z.string().max(10000).optional(),
}).strict();

export const PoolTypeSchema: z.ZodType<Types.PoolType> = z.union([z.literal("constant_product"), z.literal("concentrated_liquidity"), z.literal("dlmm"), z.literal("stable_swap"), z.literal("unknown")]);

export const DexPoolInfoSchema: z.ZodType<Types.DexPoolInfo> = z.object({
  address: z.string().max(10000),
  network: z.literal("solana"),
  dexId: z.string().max(10000),
  poolType: z.lazy(() => PoolTypeSchema),
  name: z.string().max(10000),
  baseTokenAddress: z.string().max(10000),
  baseTokenSymbol: z.string().max(10000),
  quoteTokenAddress: z.string().max(10000),
  quoteTokenSymbol: z.string().max(10000),
  baseTokenPriceUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  quoteTokenPriceUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  reserveInUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  volume24hUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  volume1hUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  priceChange24hPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  feeRateBps: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  poolCreatedAt: z.union([z.string().max(10000), z.null()]),
  transactions24h: z.union([z.object({
  buys: z.number().finite().min(-1e15).max(1e15),
  sells: z.number().finite().min(-1e15).max(1e15),
  buyers: z.number().finite().min(-1e15).max(1e15).optional(),
  sellers: z.number().finite().min(-1e15).max(1e15).optional(),
}).strict(), z.null()]).optional(),
  attribution: z.lazy(() => DataAttributionSchema),
}).strict();

export const SolanaTokenHoldingSchema: z.ZodType<Types.SolanaTokenHolding> = z.object({
  mint: z.string().max(10000),
  tokenProgram: z.union([z.literal("spl-token"), z.literal("token-2022"), z.literal("native")]),
  rawAmount: z.string().max(10000),
  decimals: z.number().finite().min(-1e15).max(1e15),
  uiAmount: z.number().finite().min(-1e15).max(1e15),
  accountCount: z.number().finite().min(-1e15).max(1e15),
  symbol: z.string().max(10000).optional(),
  name: z.string().max(10000).optional(),
  coingeckoId: z.string().max(10000).optional(),
  priceUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  valueUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  isPriced: z.boolean(),
  isStablecoin: z.boolean(),
  assetClass: z.lazy(() => AssetClassSchema),
  attribution: z.lazy(() => DataAttributionSchema),
}).strict();

export const WalletAnalysisResultSchema: z.ZodType<Types.WalletAnalysisResult> = z.object({
  address: z.string().max(10000),
  network: z.union([z.literal("mainnet-beta"), z.literal("devnet")]),
  retrievedAt: z.number().finite().min(-1e15).max(1e15),
  solBalanceLamports: z.string().max(10000),
  solBalance: z.number().finite().min(-1e15).max(1e15),
  solPriceUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  solValueUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  pricedHoldings: z.array(z.lazy(() => SolanaTokenHoldingSchema)).max(100000),
  unpricedHoldings: z.array(z.lazy(() => SolanaTokenHoldingSchema)).max(100000),
  totalPricedValueUsd: z.number().finite().min(-1e15).max(1e15),
  coverageNote: z.string().max(10000),
}).strict();

export const PortfolioPositionSchema: z.ZodType<Types.PortfolioPosition> = z.object({
  id: z.string().min(1).max(160),
  assetId: z.string().min(1).max(100),
  symbol: z.string().min(1).max(24),
  name: z.string().min(1).max(160),
  solanaMint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).optional(),
  inputMode: z.union([z.literal("quantity"), z.literal("weight")]),
  quantity: z.number().finite().min(0).max(1e12),
  targetWeight: z.number().min(0).max(1),
  currentPrice: z.union([z.number().finite().min(0).max(1e12), z.null()]),
  isPriced: z.boolean(),
  assetClass: z.lazy(() => AssetClassSchema),
  dexLiquidityUsd: z.union([z.number().finite().min(0).max(1e15), z.null()]).optional(),
  acquisitionPrice: z.union([z.number().finite().min(0).max(1e12), z.null()]).optional(),
}).strict();

export const RebalancingModeSchema: z.ZodType<Types.RebalancingMode> = z.union([z.literal("fixed_holdings"), z.literal("constant_weight"), z.literal("periodic_monthly")]);

export const PortfolioSchema: z.ZodType<Types.Portfolio> = z.object({
  id: z.string().min(1).max(160),
  name: z.string().min(1).max(160),
  description: z.string().max(2000).optional(),
  kind: z.union([z.literal("wallet"), z.literal("manual"), z.literal("hypothetical"), z.literal("treasury"), z.literal("optimized_snapshot")]),
  walletAddress: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).optional(),
  capitalUsd: z.number().finite().min(0).max(1e12),
  cashUsd: z.number().finite().min(0).max(1e12),
  rebalancingMode: z.lazy(() => RebalancingModeSchema),
  lastRebalancedAt: z.number().finite().min(-1e15).max(1e15).optional(),
  positions: z.array(z.lazy(() => PortfolioPositionSchema)).max(100),
  unpricedHoldings: z.array(z.lazy(() => SolanaTokenHoldingSchema)).max(1000).optional(),
  createdAt: z.number().finite().min(-1e15).max(1e15),
  updatedAt: z.number().finite().min(-1e15).max(1e15),
}).strict().refine((portfolio) => portfolio.cashUsd <= portfolio.capitalUsd + 1e-8,
  { message: "Cash cannot exceed unlevered portfolio capital.", path: ["cashUsd"] });

export const PortfolioValuationRowSchema: z.ZodType<Types.PortfolioValuationRow> = z.object({
  attribution: z.lazy(() => DataAttributionSchema).optional(),
  positionId: z.string().max(10000),
  assetId: z.string().max(10000),
  symbol: z.string().max(10000),
  name: z.string().max(10000),
  assetClass: z.lazy(() => AssetClassSchema),
  quantity: z.number().finite().min(0).max(1e12),
  priceUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  valueUsd: z.number().finite().min(-1e15).max(1e15),
  weight: z.number().finite().min(-1e15).max(1e15),
  isPriced: z.boolean(),
  realizedPnlUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  dexLiquidityUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
}).strict();

export const PortfolioValuationSchema: z.ZodType<Types.PortfolioValuation> = z.object({
  portfolioId: z.string().max(10000),
  totalPricedValueUsd: z.number().finite().min(-1e15).max(1e15),
  investedValueUsd: z.number().finite().min(-1e15).max(1e15),
  cashUsd: z.number().finite().min(0).max(1e12),
  unpricedCount: z.number().finite().min(-1e15).max(1e15),
  valuationComplete: z.boolean(),
  rows: z.array(z.lazy(() => PortfolioValuationRowSchema)).max(100000),
  stablecoinExposure: z.number().finite().min(-1e15).max(1e15),
  solanaExposure: z.number().finite().min(-1e15).max(1e15),
  longTailExposure: z.number().finite().min(-1e15).max(1e15),
  hhiConcentration: z.number().finite().min(-1e15).max(1e15),
  effectiveAssets: z.number().finite().min(-1e15).max(1e15),
}).strict();

export const VarHorizonMetricSchema: z.ZodType<Types.VarHorizonMetric> = z.object({
  confidence: z.union([z.literal(0.9), z.literal(0.95), z.literal(0.99)]),
  horizonDays: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)]),
  historicalVarPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  historicalVarUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  parametricVarPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  parametricVarUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  monteCarloVarPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  monteCarloVarUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  expectedShortfallPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  expectedShortfallUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  parametricEsPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
}).strict();

export const AssetRiskContributionSchema: z.ZodType<Types.AssetRiskContribution> = z.object({
  assetId: z.string().max(10000),
  symbol: z.string().max(10000),
  weight: z.number().finite().min(-1e15).max(1e15),
  marginalRiskContribution: z.number().finite().min(-1e15).max(1e15),
  componentRiskContribution: z.number().finite().min(-1e15).max(1e15),
  percentageRiskContribution: z.number().finite().min(-1e15).max(1e15),
  standaloneVolAnnual: z.number().finite().min(-1e15).max(1e15),
}).strict();

export const QuantitativeMetricsSchema: z.ZodType<Types.QuantitativeMetrics> = z.object({
  coveredPortfolioWeight: z.number().finite().min(-1e15).max(1e15).optional(),
  excludedExposureUsd: z.number().finite().min(-1e15).max(1e15).optional(),
  analyticalCoverageComplete: z.boolean().optional(),
  observationsAligned: z.number().finite().min(-1e15).max(1e15),
  missingObservationsFlagged: z.number().finite().min(-1e15).max(1e15),
  annualizationDays: z.number().finite().min(-1e15).max(1e15),
  riskFreeRateAnnual: z.number().finite().min(-1e15).max(1e15),
  portfolioValueUsd: z.number().finite().min(-1e15).max(1e15),
  meanArithmeticDaily: z.number().finite().min(-1e15).max(1e15),
  meanLogDaily: z.number().finite().min(-1e15).max(1e15),
  compoundedReturn: z.number().finite().min(-1e15).max(1e15),
  annualizedReturn: z.number().finite().min(-1e15).max(1e15),
  dailyVolatility: z.number().finite().min(-1e15).max(1e15),
  annualizedVolatility: z.number().finite().min(-1e15).max(1e15),
  downsideDeviationAnnual: z.number().finite().min(-1e15).max(1e15),
  maxDrawdown: z.number().finite().min(-1e15).max(1e15),
  maxDrawdownDurationDays: z.number().finite().min(-1e15).max(1e15),
  sharpeRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  sortinoRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  calmarRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  betaToBenchmark: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  trackingErrorAnnual: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  hhiConcentration: z.number().finite().min(-1e15).max(1e15),
  effectiveAssetCount: z.number().finite().min(-1e15).max(1e15),
  assetIds: z.array(z.string().max(10000)).max(100000),
  symbols: z.array(z.string().max(10000)).max(100000),
  covarianceMatrixDaily: z.array(z.array(z.number().finite().min(-1e15).max(1e15)).max(100000)).max(100000),
  correlationMatrix: z.array(z.array(z.number().finite().min(-1e15).max(1e15)).max(100000)).max(100000),
  riskContributions: z.array(z.lazy(() => AssetRiskContributionSchema)).max(100000),
  varMetrics: z.array(z.lazy(() => VarHorizonMetricSchema)).max(100000),
  portfolioReturnsDaily: z.array(z.object({
  timestamp: z.number().finite().min(-1e15).max(1e15),
  ret: z.number().finite().min(-1e15).max(1e15),
  equityIndex: z.number().finite().min(-1e15).max(1e15),
  drawdown: z.number().finite().min(-1e15).max(1e15),
}).strict()).max(100000),
  rollingCorrelation30d: z.array(z.object({
  timestamp: z.number().finite().min(-1e15).max(1e15),
  avgPairwiseCorr: z.number().finite().min(-1e15).max(1e15),
}).strict()).max(100000),
  warnings: z.array(z.string().max(10000)).max(100000),
}).strict();

export const OptimizationObjectiveSchema: z.ZodType<Types.OptimizationObjective> = z.union([z.literal("min_variance"), z.literal("target_return_min_variance"), z.literal("mean_variance"), z.literal("max_sharpe"), z.literal("min_cvar"), z.literal("risk_parity"), z.literal("equal_weight"), z.literal("liquidity_constrained")]);

export const OptimizationConstraintsSchema: z.ZodType<Types.OptimizationConstraints> = z.object({
  fullyInvested: z.boolean(),
  longOnly: z.boolean(),
  minWeight: z.number().finite().min(-1e15).max(1e15),
  maxWeight: z.number().finite().min(-1e15).max(1e15),
  maxConcentration: z.number().finite().min(-1e15).max(1e15),
  minStablecoinExposure: z.number().finite().min(-1e15).max(1e15),
  maxLongTailExposure: z.number().finite().min(-1e15).max(1e15),
  maxTurnover: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  useLiquidityCaps: z.boolean(),
  maxPoolShare: z.number().finite().min(-1e15).max(1e15),
  excludedAssetIds: z.array(z.string().max(10000)).max(100000),
  assetBounds: z.record(z.string().max(10000), z.object({
  min: z.number().finite().min(-1e15).max(1e15),
  max: z.number().finite().min(-1e15).max(1e15),
}).strict()).optional(),
  targetReturnAnnual: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  riskAversion: z.number().finite().min(-1e15).max(1e15),
  cvarConfidence: z.number().finite().min(-1e15).max(1e15),
  transactionCostBps: z.number().finite().min(-1e15).max(1e15),
}).strict();

export const EfficientFrontierPointSchema: z.ZodType<Types.EfficientFrontierPoint> = z.object({
  expectedReturnAnnual: z.number().finite().min(-1e15).max(1e15),
  volatilityAnnual: z.number().finite().min(-1e15).max(1e15),
  sharpeRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  weights: z.array(z.number().finite().min(-1e15).max(1e15)).max(100000),
}).strict();

export const OptimizationResultSchema: z.ZodType<Types.OptimizationResult> = z.object({
  objective: z.lazy(() => OptimizationObjectiveSchema),
  solverEngine: z.union([z.literal("highs_wasm"), z.literal("rust_wasm_fista"), z.literal("rust_wasm_erc"), z.literal("analytical")]),
  status: z.union([z.literal("Optimal"), z.literal("Feasible"), z.literal("Converged"), z.literal("Nonconverged"), z.literal("Infeasible"), z.literal("Suboptimal"), z.literal("Error")]),
  solvedObjective: z.lazy(() => OptimizationObjectiveSchema).optional(),
  convergenceResidual: z.number().finite().min(-1e15).max(1e15).optional(),
  feasible: z.boolean(),
  diagnostics: z.array(z.string().max(10000)).max(100000),
  runtimeMs: z.number().finite().min(-1e15).max(1e15),
  assetIds: z.array(z.string().max(10000)).max(100000),
  symbols: z.array(z.string().max(10000)).max(100000),
  currentWeights: z.array(z.number().finite().min(-1e15).max(1e15)).max(100000),
  optimalWeights: z.array(z.number().finite().min(-1e15).max(1e15)).max(100000),
  expectedReturnAnnual: z.number().finite().min(-1e15).max(1e15),
  expectedVolatilityAnnual: z.number().finite().min(-1e15).max(1e15),
  sharpeRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  empiricalCvar95Daily: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  turnover: z.number().finite().min(-1e15).max(1e15),
  estimatedTransactionCostUsd: z.number().finite().min(-1e15).max(1e15),
  objectiveValue: z.number().finite().min(-1e15).max(1e15),
  maxConstraintResidual: z.number().finite().min(-1e15).max(1e15),
  sumWeights: z.number().finite().min(-1e15).max(1e15),
  riskContributions: z.array(z.lazy(() => AssetRiskContributionSchema)).max(100000),
  efficientFrontier: z.array(z.lazy(() => EfficientFrontierPointSchema)).max(100000),
}).strict();

export const MonteCarloMethodSchema: z.ZodType<Types.MonteCarloMethod> = z.union([z.literal("historical_bootstrap"), z.literal("block_bootstrap"), z.literal("parametric_gaussian"), z.literal("student_t")]);

export const MonteCarloConfigSchema: z.ZodType<Types.MonteCarloConfig> = z.object({
  numPaths: z.union([z.literal(100), z.literal(1000), z.literal(5000), z.literal(10000), z.literal(25000), z.literal(50000)]),
  horizonDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(180), z.literal(365)]),
  method: z.lazy(() => MonteCarloMethodSchema),
  seed: z.number().finite().min(-1e15).max(1e15),
  driftShockAnnual: z.number().finite().min(-1e15).max(1e15),
  volatilityMultiplier: z.number().finite().min(-1e15).max(1e15),
  correlationStress: z.number().finite().min(-1e15).max(1e15),
  studentTDf: z.number().finite().min(-1e15).max(1e15),
  blockLength: z.number().finite().min(-1e15).max(1e15),
  annualFeeBps: z.number().finite().min(-1e15).max(1e15),
  rebalanceCadence: z.union([z.literal("none"), z.literal("weekly"), z.literal("monthly")]),
  periodicCashFlowDailyUsd: z.number().finite().min(-1e15).max(1e15),
  lossThresholdPct: z.number().finite().min(-1e15).max(1e15),
  drawdownBreachPct: z.number().finite().min(-1e15).max(1e15),
}).strict();

export const MonteCarloFanPointSchema: z.ZodType<Types.MonteCarloFanPoint> = z.object({
  day: z.number().finite().min(-1e15).max(1e15),
  p1: z.number().finite().min(-1e15).max(1e15),
  p5: z.number().finite().min(-1e15).max(1e15),
  p25: z.number().finite().min(-1e15).max(1e15),
  p50: z.number().finite().min(-1e15).max(1e15),
  p75: z.number().finite().min(-1e15).max(1e15),
  p95: z.number().finite().min(-1e15).max(1e15),
  p99: z.number().finite().min(-1e15).max(1e15),
}).strict();

export const MonteCarloResultSchema: z.ZodType<Types.MonteCarloResult> = z.object({
  config: z.lazy(() => MonteCarloConfigSchema),
  initialCapitalUsd: z.number().finite().min(-1e15).max(1e15),
  runtimeMs: z.number().finite().min(-1e15).max(1e15),
  engine: z.union([z.literal("rust_wasm"), z.literal("typescript_fallback")]),
  matrixStabilized: z.boolean(),
  minEigenvalueBefore: z.number().finite().min(-1e15).max(1e15),
  minEigenvalueAfter: z.number().finite().min(-1e15).max(1e15),
  expectedTerminalValue: z.number().finite().min(-1e15).max(1e15),
  medianTerminalValue: z.number().finite().min(-1e15).max(1e15),
  p1: z.number().finite().min(-1e15).max(1e15),
  p5: z.number().finite().min(-1e15).max(1e15),
  p25: z.number().finite().min(-1e15).max(1e15),
  p75: z.number().finite().min(-1e15).max(1e15),
  p95: z.number().finite().min(-1e15).max(1e15),
  p99: z.number().finite().min(-1e15).max(1e15),
  probabilityOfLoss: z.number().finite().min(-1e15).max(1e15),
  probabilityOfThresholdLoss: z.number().finite().min(-1e15).max(1e15),
  probabilityOfDrawdownBreach: z.number().finite().min(-1e15).max(1e15),
  expectedShortfall95Usd: z.number().finite().min(-1e15).max(1e15),
  worstSampledOutcomeUsd: z.number().finite().min(-1e15).max(1e15),
  medianMaxDrawdown: z.number().finite().min(-1e15).max(1e15),
  p95MaxDrawdown: z.number().finite().min(-1e15).max(1e15),
  fanChart: z.array(z.lazy(() => MonteCarloFanPointSchema)).max(100000),
  histogramBins: z.array(z.object({
  min: z.number().finite().min(-1e15).max(1e15),
  max: z.number().finite().min(-1e15).max(1e15),
  count: z.number().finite().min(-1e15).max(1e15),
}).strict()).max(100000),
  limitationsNote: z.string().max(10000),
}).strict();

export const CrisisScenarioIdSchema: z.ZodType<Types.CrisisScenarioId> = z.union([z.literal("bitcoin_collapse"), z.literal("solana_winter"), z.literal("stablecoin_depeg"), z.literal("liquidity_apocalypse"), z.literal("correlation_collapse"), z.literal("long_tail_extinction"), z.literal("treasury_run"), z.literal("leverage_cascade"), z.literal("tokenized_dislocation"), z.literal("blackswan_protocol")]);

export const CrisisScenarioConfigSchema: z.ZodType<Types.CrisisScenarioConfig> = z.object({
  id: z.lazy(() => CrisisScenarioIdSchema),
  name: z.string().max(10000),
  description: z.string().max(10000),
  marketShockPct: z.number().finite().min(-1e15).max(1e15),
  solanaBetaShockPct: z.number().finite().min(-1e15).max(1e15),
  longTailShockPct: z.number().finite().min(-1e15).max(1e15),
  tokenizedShockPct: z.number().finite().min(-1e15).max(1e15),
  stablecoinDepegPct: z.number().finite().min(-1e15).max(1e15),
  liquidityReductionPct: z.number().finite().min(-1e15).max(1e15),
  correlationOverride: z.number().finite().min(-1e15).max(1e15),
  recoveryDays: z.number().finite().min(-1e15).max(1e15),
  withdrawalPressurePct: z.number().finite().min(-1e15).max(1e15),
  leverageMultiple: z.number().finite().min(-1e15).max(1e15),
  maintenanceMarginPct: z.number().finite().min(-1e15).max(1e15),
  executionCostBps: z.number().finite().min(-1e15).max(1e15),
  assetOverrides: z.record(z.string().max(10000), z.number().finite().min(-1e15).max(1e15)),
}).strict();

export const CrisisAssetImpactSchema: z.ZodType<Types.CrisisAssetImpact> = z.object({
  assetId: z.string().max(10000),
  symbol: z.string().max(10000),
  assetClass: z.lazy(() => AssetClassSchema),
  initialValueUsd: z.number().finite().min(-1e15).max(1e15),
  shockPct: z.number().finite().min(-1e15).max(1e15),
  postShockValueUsd: z.number().finite().min(-1e15).max(1e15),
  mtmLossUsd: z.number().finite().min(-1e15).max(1e15),
  estimatedExecutionCostUsd: z.number().finite().min(-1e15).max(1e15),
  recoverableValueUsd: z.number().finite().min(-1e15).max(1e15),
  postShockWeight: z.number().finite().min(-1e15).max(1e15),
}).strict();

export const CrisisResultSchema: z.ZodType<Types.CrisisResult> = z.object({
  id: z.string().max(10000),
  timestamp: z.number().finite().min(-1e15).max(1e15),
  scenario: z.lazy(() => CrisisScenarioConfigSchema),
  portfolioId: z.string().max(10000),
  portfolioName: z.string().max(10000),
  initialValueUsd: z.number().finite().min(-1e15).max(1e15),
  postShockValueUsd: z.number().finite().min(-1e15).max(1e15),
  mtmLossUsd: z.number().finite().min(-1e15).max(1e15),
  mtmLossPct: z.number().finite().min(-1e15).max(1e15),
  estimatedExecutionCostUsd: z.number().finite().min(-1e15).max(1e15),
  recoverableValueUsd: z.number().finite().min(-1e15).max(1e15),
  recoverableLossPct: z.number().finite().min(-1e15).max(1e15),
  stressedPortfolioVolAnnual: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  leverageEquityUsd: z.number().finite().min(-1e15).max(1e15),
  leverageDebtUsd: z.number().finite().min(-1e15).max(1e15),
  marginRatio: z.number().finite().min(-1e15).max(1e15),
  marginBreached: z.boolean(),
  withdrawalShortfallUsd: z.number().finite().min(-1e15).max(1e15),
  cascadeStages: z.array(z.object({
  stage: z.string().max(10000),
  valueUsd: z.number().finite().min(-1e15).max(1e15),
  deltaUsd: z.number().finite().min(-1e15).max(1e15),
  detail: z.string().max(10000),
}).strict()).max(100000),
  assetImpacts: z.array(z.lazy(() => CrisisAssetImpactSchema)).max(100000),
}).strict();

export const BacktestStrategyIdSchema: z.ZodType<Types.BacktestStrategyId> = z.union([z.literal("buy_and_hold"), z.literal("equal_weight_rebalance"), z.literal("ma_crossover"), z.literal("momentum"), z.literal("mean_reversion"), z.literal("volatility_targeting"), z.literal("risk_budget"), z.literal("drawdown_defensive")]);

export const BacktestConfigSchema: z.ZodType<Types.BacktestConfig> = z.object({
  strategy: z.lazy(() => BacktestStrategyIdSchema),
  startingCapitalUsd: z.number().finite().min(-1e15).max(1e15),
  feeBps: z.number().finite().min(-1e15).max(1e15),
  slippageBps: z.number().finite().min(-1e15).max(1e15),
  executionDelayDays: z.number().finite().min(-1e15).max(1e15),
  rebalanceEveryDays: z.number().finite().min(-1e15).max(1e15),
  shortMaWindow: z.number().finite().min(-1e15).max(1e15),
  longMaWindow: z.number().finite().min(-1e15).max(1e15),
  lookbackWindow: z.number().finite().min(-1e15).max(1e15),
  targetVolAnnual: z.number().finite().min(-1e15).max(1e15),
  drawdownTriggerPct: z.number().finite().min(-1e15).max(1e15),
  maxPositionWeight: z.number().finite().min(-1e15).max(1e15),
  liquidityParticipationCap: z.number().finite().min(-1e15).max(1e15),
  walkForwardEnabled: z.boolean(),
  walkForwardInSampleDays: z.number().finite().min(-1e15).max(1e15),
  annualizationDays: z.number().finite().min(-1e15).max(1e15).optional(),
  riskFreeRateAnnual: z.number().finite().min(-1e15).max(1e15).optional(),
  evaluationStartTimestamp: z.number().finite().min(-1e15).max(1e15).optional(),
}).strict();

export const BacktestTradeSchema: z.ZodType<Types.BacktestTrade> = z.object({
  timestamp: z.number().finite().min(-1e15).max(1e15),
  assetId: z.string().max(10000),
  symbol: z.string().max(10000),
  side: z.union([z.literal("BUY"), z.literal("SELL")]),
  quantity: z.number().finite().min(0).max(1e12),
  executionPrice: z.number().finite().min(-1e15).max(1e15),
  notionalUsd: z.number().finite().min(-1e15).max(1e15),
  feeUsd: z.number().finite().min(-1e15).max(1e15),
  slippageUsd: z.number().finite().min(-1e15).max(1e15),
  reason: z.string().max(10000),
}).strict();

export const BacktestResultSchema: z.ZodType<Types.BacktestResult> = z.object({
  config: z.lazy(() => BacktestConfigSchema),
  startTimestamp: z.number().finite().min(-1e15).max(1e15),
  endTimestamp: z.number().finite().min(-1e15).max(1e15),
  tradingDays: z.number().finite().min(-1e15).max(1e15),
  grossTotalReturn: z.number().finite().min(-1e15).max(1e15),
  netTotalReturn: z.number().finite().min(-1e15).max(1e15),
  netAnnualizedReturn: z.number().finite().min(-1e15).max(1e15),
  benchmarkReturn: z.number().finite().min(-1e15).max(1e15),
  maxDrawdown: z.number().finite().min(-1e15).max(1e15),
  annualizedVolatility: z.number().finite().min(-1e15).max(1e15),
  sharpeRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  sortinoRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  tradeCount: z.number().finite().min(-1e15).max(1e15),
  winRate: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  positiveReturnDayRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]).optional(),
  profitFactor: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  totalTurnoverUsd: z.number().finite().min(-1e15).max(1e15),
  totalTransactionCostUsd: z.number().finite().min(-1e15).max(1e15),
  finalEquityUsd: z.number().finite().min(-1e15).max(1e15),
  equityCurve: z.array(z.object({
  timestamp: z.number().finite().min(-1e15).max(1e15),
  equity: z.number().finite().min(-1e15).max(1e15),
  grossEquity: z.number().finite().min(-1e15).max(1e15),
  benchmark: z.number().finite().min(-1e15).max(1e15),
  drawdown: z.number().finite().min(-1e15).max(1e15),
}).strict()).max(100000),
  trades: z.array(z.lazy(() => BacktestTradeSchema)).max(100000),
  walkForwardSummary: z.object({
  folds: z.number().finite().min(-1e15).max(1e15),
  avgOutOfSampleReturn: z.number().finite().min(-1e15).max(1e15),
  avgInSampleReturn: z.number().finite().min(-1e15).max(1e15),
}).strict().optional(),
}).strict();

export const LiquidityAnalysisSchema: z.ZodType<Types.LiquidityAnalysis> = z.object({
  pool: z.lazy(() => DexPoolInfoSchema),
  positionUsd: z.number().finite().min(-1e15).max(1e15),
  exitMode: z.union([z.literal("immediate"), z.literal("staged")]),
  stagedDays: z.number().finite().min(-1e15).max(1e15),
  liquidityShockPct: z.number().finite().min(-1e15).max(1e15),
  effectiveLiquidityUsd: z.number().finite().min(-1e15).max(1e15),
  volumeToLiquidityRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  positionToLiquidityRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  estimatedPriceImpactPct: z.number().finite().min(-1e15).max(1e15),
  estimatedFeesUsd: z.number().finite().min(-1e15).max(1e15),
  estimatedTotalExecutionCostUsd: z.number().finite().min(-1e15).max(1e15),
  recoverableValueUsd: z.number().finite().min(-1e15).max(1e15),
  daysToExitAtTenPctAdv: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  modelType: z.union([z.literal("constant_product_tvl_approximation"), z.literal("clmm_depth_approximation")]),
  assumptionsNote: z.string().max(10000),
  cliffCurve: z.array(z.object({
  sizeUsd: z.number().finite().min(-1e15).max(1e15),
  impactPct: z.number().finite().min(-1e15).max(1e15),
  executionCostUsd: z.number().finite().min(-1e15).max(1e15),
  recoverableUsd: z.number().finite().min(-1e15).max(1e15),
}).strict()).max(100000),
}).strict();

export const TokenSecurityIndicatorSchema: z.ZodType<Types.TokenSecurityIndicator> = z.object({
  key: z.string().max(10000),
  label: z.string().max(10000),
  weight: z.number().finite().min(-1e15).max(1e15),
  status: z.union([z.literal("pass"), z.literal("warn"), z.literal("risk"), z.literal("unavailable")]),
  valueText: z.string().max(10000),
  source: z.lazy(() => DataSourceKindSchema),
  detail: z.string().max(10000),
}).strict();

export const TokenSecurityReportSchema: z.ZodType<Types.TokenSecurityReport> = z.object({
  dataReferences: z.array(z.lazy(() => DataAttributionSchema)).max(100).optional(),
  mint: z.string().max(10000),
  retrievedAt: z.number().finite().min(-1e15).max(1e15),
  tokenProgram: z.union([z.literal("spl-token"), z.literal("token-2022"), z.literal("unknown")]),
  decimals: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  supplyFormatted: z.union([z.string().max(10000), z.null()]),
  mintAuthority: z.union([z.string().max(10000), z.null()]),
  freezeAuthority: z.union([z.string().max(10000), z.null()]),
  extensions: z.array(z.string().max(10000)).max(100000),
  topHolders: z.array(z.object({
  address: z.string().max(10000),
  amountUi: z.number().finite().min(-1e15).max(1e15),
  percentageOfSupply: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
}).strict()).max(100000),
  top10ConcentrationPct: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  poolCount: z.number().finite().min(-1e15).max(1e15),
  totalDexLiquidityUsd: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  oldestPoolCreatedAt: z.union([z.string().max(10000), z.null()]),
  coingeckoGtScore: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  indicators: z.array(z.lazy(() => TokenSecurityIndicatorSchema)).max(100000),
  compositeRiskIndex: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  coveragePct: z.number().finite().min(-1e15).max(1e15),
  disclaimer: z.string().max(10000),
}).strict();

export const TreasuryLiabilitySchema: z.ZodType<Types.TreasuryLiability> = z.object({
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  recurrence: z.enum(["once", "monthly"]).optional(),
  direction: z.enum(["expense", "funding", "withdrawal"]).optional(),
  id: z.string().max(10000),
  label: z.string().max(10000),
  monthlyUsd: z.number().finite().min(0).max(1e12),
  category: z.union([z.literal("payroll"), z.literal("grants"), z.literal("infrastructure"), z.literal("debt_service"), z.literal("other")]),
}).strict();

export const TreasuryReportSchema: z.ZodType<Types.TreasuryReport> = z.object({
  immediateCashUsd: z.number().nonnegative().optional(),
  liquidityCoverageWeight: z.number().min(0).max(1).optional(),
  cashFlowProjection: z.array(z.object({ date: z.string(), baseUsd: z.number(), bearUsd: z.number(), stressedUsd: z.number(), inflowUsd: z.number(), outflowUsd: z.number() }).strict()).max(366).optional(),
  solvencyHorizons: z.array(z.object({ days: z.number(), baseUsd: z.number(), bearUsd: z.number(), stressedUsd: z.number() }).strict()).max(4).optional(),
  portfolioId: z.string().max(10000),
  totalValueUsd: z.number().finite().min(-1e15).max(1e15),
  liquidStablecoinUsd: z.number().finite().min(-1e15).max(1e15),
  nonStableLiquidUsd: z.number().finite().min(-1e15).max(1e15),
  monthlyBurnUsd: z.number().finite().min(-1e15).max(1e15),
  baseRunwayMonths: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  stablecoinRunwayMonths: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  bearRunwayMonths: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  blackSwanRunwayMonths: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  withdrawalShockCoverageRatio: z.union([z.number().finite().min(-1e15).max(1e15), z.null()]),
  concentrationWarning: z.union([z.string().max(10000), z.null()]),
}).strict();

export const CouncilFindingSchema: z.ZodType<Types.CouncilFinding> = z.object({
  specialist: z.union([z.literal("SENTINEL"), z.literal("ABYSS"), z.literal("ORACLE"), z.literal("ATLAS"), z.literal("WARDEN"), z.literal("BLACKSWAN")]),
  title: z.string().max(10000),
  severity: z.union([z.literal("info"), z.literal("elevated"), z.literal("critical")]),
  observedIssue: z.string().max(10000),
  numericalEvidence: z.string().max(10000),
  dataSource: z.string().max(10000),
  assumptions: z.string().max(10000),
  limitations: z.string().max(10000),
  suggestedAction: z.object({
  label: z.string().max(10000),
  route: z.string().max(10000),
  scenarioId: z.lazy(() => CrisisScenarioIdSchema).optional(),
}).strict(),
}).strict();

export const RiskReportPayloadSchema: z.ZodType<Types.RiskReportPayload> = z.object({
  id: z.string().max(10000),
  title: z.string().max(10000),
  createdAt: z.number().finite().min(-1e15).max(1e15),
  methodologyVersion: z.string().max(10000),
  portfolio: z.lazy(() => PortfolioSchema),
  valuation: z.lazy(() => PortfolioValuationSchema),
  metrics: z.union([z.lazy(() => QuantitativeMetricsSchema), z.null()]),
  crisisResult: z.union([z.lazy(() => CrisisResultSchema), z.null()]),
  monteCarloResult: z.union([z.lazy(() => MonteCarloResultSchema), z.null()]),
  optimizationResult: z.union([z.lazy(() => OptimizationResultSchema), z.null()]),
  dataReferences: z.array(z.lazy(() => DataAttributionSchema)).max(100000),
  datasetFingerprint: z.string().max(10000),
}).strict();

export const RiskProofAttestationSchema: z.ZodType<Types.RiskProofAttestation> = z.object({
  reportId: z.string().max(10000),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  signature: z.string().max(10000),
  network: z.literal("devnet"),
  signerAddress: z.string().max(10000),
  attestedAt: z.number().finite().min(-1e15).max(1e15),
  explorerUrl: z.string().max(10000),
  verifiedOnChain: z.boolean().optional(),
  onChainMemoFound: z.string().max(10000).optional(),
}).strict();

export const RiskReportRecordSchema: z.ZodType<Types.RiskReportRecord> = z.object({
  payload: z.lazy(() => RiskReportPayloadSchema),
  canonicalJson: z.string().max(5000000),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  attestation: z.lazy(() => RiskProofAttestationSchema).optional(),
}).strict();

export const UserPreferencesSchema: z.ZodType<UserPreferences> = z.object({
  riskFreeRateAnnual: z.number().finite().min(-1e15).max(1e15),
  annualizationDays: z.number().finite().min(-1e15).max(1e15),
  currency: z.literal("usd"),
  solanaNetwork: z.union([z.literal("mainnet-beta"), z.literal("devnet")]),
  defaultBenchmarkId: z.string().max(10000),
  activePortfolioId: z.string().max(10000).optional(),
}).strict();

export const FullWorkspaceSnapshotSchema: z.ZodType<FullWorkspaceSnapshot> = z.object({
  version: z.literal(1),
  exportedAt: z.number().finite().min(-1e15).max(1e15),
  portfolios: z.array(z.lazy(() => PortfolioSchema)).max(100000),
  watchlistIds: z.array(z.string().max(10000)).max(100000),
  crisisRuns: z.array(z.lazy(() => CrisisResultSchema)).max(100000),
  monteCarloRuns: z.array(z.object({
  id: z.string().max(10000),
  portfolioId: z.string().max(10000),
  createdAt: z.number().finite().min(-1e15).max(1e15),
  result: z.lazy(() => MonteCarloResultSchema),
}).strict()).max(100000),
  optimizationRuns: z.array(z.object({
  id: z.string().max(10000),
  portfolioId: z.string().max(10000),
  createdAt: z.number().finite().min(-1e15).max(1e15),
  result: z.lazy(() => OptimizationResultSchema),
}).strict()).max(100000),
  backtestRuns: z.array(z.object({
  id: z.string().max(10000),
  portfolioId: z.string().max(10000),
  createdAt: z.number().finite().min(-1e15).max(1e15),
  result: z.lazy(() => BacktestResultSchema),
}).strict()).max(100000),
  reports: z.array(z.lazy(() => RiskReportRecordSchema)).max(100000),
  treasuryLiabilities: z.array(z.lazy(() => TreasuryLiabilitySchema)).max(100000),
  preferences: z.union([z.lazy(() => UserPreferencesSchema), z.null()]),
}).strict();

