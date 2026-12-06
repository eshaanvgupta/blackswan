export type FreshnessState = "live" | "historical" | "cached" | "stale";

export type DataSourceKind =
  | "coingecko_pro"
  | "coingecko_demo"
  | "coingecko_public"
  | "geckoterminal_public_v2"
  | "solana_rpc"
  | "user_input"
  | "computed";

export interface DataAttribution {
  assetId: string;
  source: DataSourceKind;
  retrievedAt: number;
  observationAt: number | null;
  currency: string;
  freshness: FreshnessState;
  resolution?: string;
  poolOrExchangeId?: string;
}

export type AssetClass =
  | "major"
  | "solana"
  | "stablecoin"
  | "long_tail"
  | "tokenized"
  | "other";

export interface MarketAsset {
  id: string;
  symbol: string;
  name: string;
  image?: string;
  currentPrice: number | null;
  marketCap: number | null;
  fullyDilutedValuation: number | null;
  marketCapRank: number | null;
  totalVolume24h: number | null;
  priceChange24hPct: number | null;
  priceChange7dPct: number | null;
  priceChange30dPct: number | null;
  high24h: number | null;
  low24h: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  solanaMint?: string;
  assetClass: AssetClass;
  dexLiquidityUsd?: number | null;
  liquidityPools?: DexPoolInfo[];
  realizedVolAnnual?: number | null;
  maxDrawdown?: number | null;
  attribution: DataAttribution;
}

export interface PricePoint {
  timestamp: number;
  price: number;
  marketCap?: number;
  volume?: number;
}

export interface OhlcPoint {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface DexTrade {
  txHash: string;
  timestamp: number;
  kind: "buy" | "sell";
  volumeUsd: number;
  fromAmount: number;
  toAmount: number;
  priceUsd: number;
  makerAddress?: string;
}

export type PoolType =
  | "constant_product"
  | "concentrated_liquidity"
  | "dlmm"
  | "stable_swap"
  | "unknown";

export interface DexPoolInfo {
  address: string;
  network: "solana";
  dexId: string;
  poolType: PoolType;
  name: string;
  baseTokenAddress: string;
  baseTokenSymbol: string;
  quoteTokenAddress: string;
  quoteTokenSymbol: string;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  reserveInUsd: number | null;
  volume24hUsd: number | null;
  volume1hUsd: number | null;
  priceChange24hPct: number | null;
  feeRateBps: number | null;
  poolCreatedAt: string | null;
  transactions24h?: {
    buys: number;
    sells: number;
    buyers?: number;
    sellers?: number;
  } | null;
  attribution: DataAttribution;
}

export type QuoteVenue = "auto" | "raydium" | "orca" | "meteora";

export interface ReadonlyQuote {
  inputMint: string;
  outputMint: string;
  inputQuantity: string;
  outputQuantity: string;
  inputAtoms: string;
  outputAtoms: string;
  priceImpactPct: number | null;
  venue: QuoteVenue;
  route: { dex: string; ammKey: string | null; percent: number | null }[];
  source: "jupiter_swap_v2_order" | "jupiter_metis_v1_quote";
  retrievedAt: number;
  freshness: "live" | "cached";
  disclosure: string;
}

export interface SolanaTokenHolding {
  mint: string;
  tokenProgram: "spl-token" | "token-2022" | "native";
  rawAmount: string;
  decimals: number;
  uiAmount: number;
  accountCount: number;
  symbol?: string;
  name?: string;
  coingeckoId?: string;
  priceUsd: number | null;
  valueUsd: number | null;
  isPriced: boolean;
  isStablecoin: boolean;
  assetClass: AssetClass;
  attribution: DataAttribution;
}

export interface WalletAnalysisResult {
  address: string;
  network: "mainnet-beta" | "devnet";
  retrievedAt: number;
  solBalanceLamports: string;
  solBalance: number;
  solPriceUsd: number | null;
  solValueUsd: number | null;
  pricedHoldings: SolanaTokenHolding[];
  unpricedHoldings: SolanaTokenHolding[];
  totalPricedValueUsd: number;
  coverageNote: string;
}

export interface PortfolioPosition {
  id: string;
  assetId: string;
  symbol: string;
  name: string;
  solanaMint?: string;
  inputMode: "quantity" | "weight";
  quantity: number;
  targetWeight: number;
  currentPrice: number | null;
  isPriced: boolean;
  assetClass: AssetClass;
  dexLiquidityUsd?: number | null;
  acquisitionPrice?: number | null;
}

export type RebalancingMode =
  | "fixed_holdings"
  | "constant_weight"
  | "periodic_monthly";

export interface Portfolio {
  id: string;
  name: string;
  description?: string;
  kind: "wallet" | "manual" | "hypothetical" | "treasury" | "optimized_snapshot";
  walletAddress?: string;
  capitalUsd: number;
  cashUsd: number;
  rebalancingMode: RebalancingMode;
  lastRebalancedAt?: number;
  positions: PortfolioPosition[];
  unpricedHoldings?: SolanaTokenHolding[];
  createdAt: number;
  updatedAt: number;
}

export interface PortfolioValuationRow {
  attribution?: DataAttribution;
  positionId: string;
  assetId: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  quantity: number;
  priceUsd: number | null;
  valueUsd: number;
  weight: number;
  isPriced: boolean;
  realizedPnlUsd: number | null;
  dexLiquidityUsd: number | null;
}

export interface PortfolioValuation {
  portfolioId: string;
  totalPricedValueUsd: number;
  investedValueUsd: number;
  cashUsd: number;
  unpricedCount: number;
  valuationComplete: boolean;
  rows: PortfolioValuationRow[];
  stablecoinExposure: number;
  solanaExposure: number;
  longTailExposure: number;
  hhiConcentration: number;
  effectiveAssets: number;
}

export interface VarHorizonMetric {
  confidence: 0.9 | 0.95 | 0.99;
  horizonDays: 1 | 7 | 30 | 90;
  historicalVarPct: number | null;
  historicalVarUsd: number | null;
  parametricVarPct: number | null;
  parametricVarUsd: number | null;
  monteCarloVarPct: number | null;
  monteCarloVarUsd: number | null;
  expectedShortfallPct: number | null;
  expectedShortfallUsd: number | null;
  parametricEsPct: number | null;
}

export interface AssetRiskContribution {
  assetId: string;
  symbol: string;
  weight: number;
  marginalRiskContribution: number;
  componentRiskContribution: number;
  percentageRiskContribution: number;
  standaloneVolAnnual: number;
}

export interface QuantitativeMetrics {
  coveredPortfolioWeight?: number;
  excludedExposureUsd?: number;
  analyticalCoverageComplete?: boolean;
  observationsAligned: number;
  missingObservationsFlagged: number;
  annualizationDays: number;
  riskFreeRateAnnual: number;
  portfolioValueUsd: number;
  meanArithmeticDaily: number;
  meanLogDaily: number;
  compoundedReturn: number;
  annualizedReturn: number;
  dailyVolatility: number;
  annualizedVolatility: number;
  downsideDeviationAnnual: number;
  maxDrawdown: number;
  maxDrawdownDurationDays: number;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  calmarRatio: number | null;
  betaToBenchmark: number | null;
  trackingErrorAnnual: number | null;
  hhiConcentration: number;
  effectiveAssetCount: number;
  assetIds: string[];
  symbols: string[];
  covarianceMatrixDaily: number[][];
  correlationMatrix: number[][];
  riskContributions: AssetRiskContribution[];
  varMetrics: VarHorizonMetric[];
  portfolioReturnsDaily: { timestamp: number; ret: number; equityIndex: number; drawdown: number }[];
  rollingCorrelation30d: { timestamp: number; avgPairwiseCorr: number }[];
  warnings: string[];
}

export type OptimizationObjective =
  | "min_variance"
  | "target_return_min_variance"
  | "mean_variance"
  | "max_sharpe"
  | "min_cvar"
  | "risk_parity"
  | "equal_weight"
  | "liquidity_constrained";

export interface OptimizationConstraints {
  fullyInvested: boolean;
  longOnly: boolean;
  minWeight: number;
  maxWeight: number;
  maxConcentration: number;
  minStablecoinExposure: number;
  maxLongTailExposure: number;
  maxTurnover: number | null;
  useLiquidityCaps: boolean;
  maxPoolShare: number;
  excludedAssetIds: string[];
  assetBounds?: Record<string, { min: number; max: number }>;
  targetReturnAnnual: number | null;
  riskAversion: number;
  cvarConfidence: number;
  transactionCostBps: number;
}

export interface EfficientFrontierPoint {
  expectedReturnAnnual: number;
  volatilityAnnual: number;
  sharpeRatio: number | null;
  weights: number[];
}

export interface OptimizationResult {
  objective: OptimizationObjective;
  solverEngine: "highs_wasm" | "rust_wasm_fista" | "rust_wasm_erc" | "analytical";
  status: "Optimal" | "Feasible" | "Converged" | "Nonconverged" | "Infeasible" | "Suboptimal" | "Error";
  solvedObjective?: OptimizationObjective;
  convergenceResidual?: number;
  feasible: boolean;
  diagnostics: string[];
  runtimeMs: number;
  assetIds: string[];
  symbols: string[];
  currentWeights: number[];
  optimalWeights: number[];
  expectedReturnAnnual: number;
  expectedVolatilityAnnual: number;
  sharpeRatio: number | null;
  empiricalCvar95Daily: number | null;
  turnover: number;
  estimatedTransactionCostUsd: number;
  objectiveValue: number;
  maxConstraintResidual: number;
  sumWeights: number;
  riskContributions: AssetRiskContribution[];
  efficientFrontier: EfficientFrontierPoint[];
}

export type MonteCarloMethod =
  | "historical_bootstrap"
  | "block_bootstrap"
  | "parametric_gaussian"
  | "student_t";

export interface MonteCarloConfig {
  numPaths: 100 | 1000 | 5000 | 10000 | 25000 | 50000;
  horizonDays: 7 | 30 | 90 | 180 | 365;
  method: MonteCarloMethod;
  seed: number;
  driftShockAnnual: number;
  volatilityMultiplier: number;
  correlationStress: number; // 0..1 shrinkage toward +1 correlation
  studentTDf: number;
  blockLength: number;
  annualFeeBps: number;
  rebalanceCadence: "none" | "weekly" | "monthly";
  periodicCashFlowDailyUsd: number;
  lossThresholdPct: number;
  drawdownBreachPct: number;
}

export interface MonteCarloFanPoint {
  day: number;
  p1: number;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
  p99: number;
}

export interface MonteCarloResult {
  config: MonteCarloConfig;
  initialCapitalUsd: number;
  runtimeMs: number;
  engine: "rust_wasm" | "typescript_fallback";
  matrixStabilized: boolean;
  minEigenvalueBefore: number;
  minEigenvalueAfter: number;
  expectedTerminalValue: number;
  medianTerminalValue: number;
  p1: number;
  p5: number;
  p25: number;
  p75: number;
  p95: number;
  p99: number;
  probabilityOfLoss: number;
  probabilityOfThresholdLoss: number;
  probabilityOfDrawdownBreach: number;
  expectedShortfall95Usd: number;
  worstSampledOutcomeUsd: number;
  medianMaxDrawdown: number;
  p95MaxDrawdown: number;
  fanChart: MonteCarloFanPoint[];
  histogramBins: { min: number; max: number; count: number }[];
  limitationsNote: string;
}

export type CrisisScenarioId =
  | "bitcoin_collapse"
  | "solana_winter"
  | "stablecoin_depeg"
  | "liquidity_apocalypse"
  | "correlation_collapse"
  | "long_tail_extinction"
  | "treasury_run"
  | "leverage_cascade"
  | "tokenized_dislocation"
  | "blackswan_protocol";

export interface CrisisScenarioConfig {
  id: CrisisScenarioId;
  name: string;
  description: string;
  marketShockPct: number; // e.g. -0.55
  solanaBetaShockPct: number;
  longTailShockPct: number;
  tokenizedShockPct: number;
  stablecoinDepegPct: number; // e.g. -0.15
  liquidityReductionPct: number; // e.g. 0.75 (75% depth wiped)
  correlationOverride: number; // e.g. 0.95
  recoveryDays: number;
  withdrawalPressurePct: number;
  leverageMultiple: number; // 1 = unlevered
  maintenanceMarginPct: number; // e.g. 0.12
  executionCostBps: number;
  assetOverrides: Record<string, number>; // assetId -> shock pct (-0.99..+2)
}

export interface CrisisAssetImpact {
  assetId: string;
  symbol: string;
  assetClass: AssetClass;
  initialValueUsd: number;
  shockPct: number;
  postShockValueUsd: number;
  mtmLossUsd: number;
  estimatedExecutionCostUsd: number;
  recoverableValueUsd: number;
  postShockWeight: number;
}

export interface CrisisResult {
  id: string;
  timestamp: number;
  scenario: CrisisScenarioConfig;
  portfolioId: string;
  portfolioName: string;
  initialValueUsd: number;
  postShockValueUsd: number;
  mtmLossUsd: number;
  mtmLossPct: number;
  estimatedExecutionCostUsd: number;
  recoverableValueUsd: number;
  recoverableLossPct: number;
  stressedPortfolioVolAnnual: number | null;
  leverageEquityUsd: number;
  leverageDebtUsd: number;
  marginRatio: number;
  marginBreached: boolean;
  withdrawalShortfallUsd: number;
  cascadeStages: { stage: string; valueUsd: number; deltaUsd: number; detail: string }[];
  assetImpacts: CrisisAssetImpact[];
}

export type BacktestStrategyId =
  | "buy_and_hold"
  | "equal_weight_rebalance"
  | "ma_crossover"
  | "momentum"
  | "mean_reversion"
  | "volatility_targeting"
  | "risk_budget"
  | "drawdown_defensive";

export interface BacktestConfig {
  strategy: BacktestStrategyId;
  startingCapitalUsd: number;
  feeBps: number;
  slippageBps: number;
  executionDelayDays: number;
  rebalanceEveryDays: number;
  shortMaWindow: number;
  longMaWindow: number;
  lookbackWindow: number;
  targetVolAnnual: number;
  drawdownTriggerPct: number;
  maxPositionWeight: number;
  liquidityParticipationCap: number;
  walkForwardEnabled: boolean;
  walkForwardInSampleDays: number;
  annualizationDays?: number;
  riskFreeRateAnnual?: number;
  evaluationStartTimestamp?: number;
}

export interface BacktestTrade {
  timestamp: number;
  assetId: string;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  executionPrice: number;
  notionalUsd: number;
  feeUsd: number;
  slippageUsd: number;
  reason: string;
}

export interface BacktestResult {
  config: BacktestConfig;
  startTimestamp: number;
  endTimestamp: number;
  tradingDays: number;
  grossTotalReturn: number;
  netTotalReturn: number;
  netAnnualizedReturn: number;
  benchmarkReturn: number;
  maxDrawdown: number;
  annualizedVolatility: number;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  tradeCount: number;
  winRate: number | null;
  positiveReturnDayRatio?: number | null;
  profitFactor: number | null;
  totalTurnoverUsd: number;
  totalTransactionCostUsd: number;
  finalEquityUsd: number;
  equityCurve: { timestamp: number; equity: number; grossEquity: number; benchmark: number; drawdown: number }[];
  trades: BacktestTrade[];
  walkForwardSummary?: { folds: number; avgOutOfSampleReturn: number; avgInSampleReturn: number };
}

export interface LiquidityAnalysis {
  pool: DexPoolInfo;
  positionUsd: number;
  exitMode: "immediate" | "staged";
  stagedDays: number;
  liquidityShockPct: number;
  effectiveLiquidityUsd: number;
  volumeToLiquidityRatio: number | null;
  positionToLiquidityRatio: number | null;
  estimatedPriceImpactPct: number;
  estimatedFeesUsd: number;
  estimatedTotalExecutionCostUsd: number;
  recoverableValueUsd: number;
  daysToExitAtTenPctAdv: number | null;
  modelType: "constant_product_tvl_approximation" | "clmm_depth_approximation";
  assumptionsNote: string;
  cliffCurve: {
    sizeUsd: number;
    impactPct: number;
    executionCostUsd: number;
    recoverableUsd: number;
  }[];
}

export interface TokenSecurityIndicator {
  key: string;
  label: string;
  weight: number;
  status: "pass" | "warn" | "risk" | "unavailable";
  valueText: string;
  source: DataSourceKind;
  detail: string;
}

export interface TokenSecurityReport {
  dataReferences?: DataAttribution[];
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
  top10ConcentrationPct: number | null;
  poolCount: number;
  totalDexLiquidityUsd: number | null;
  oldestPoolCreatedAt: string | null;
  coingeckoGtScore: number | null;
  indicators: TokenSecurityIndicator[];
  compositeRiskIndex: number | null; // 0 (lower observed indicator risk) .. 100 (higher observed risk)
  coveragePct: number;
  disclaimer: string;
}

export interface TreasuryLiability {
  dueDate?: string;
  recurrence?: "once" | "monthly";
  direction?: "expense" | "funding" | "withdrawal";
  id: string;
  label: string;
  monthlyUsd: number;
  category: "payroll" | "grants" | "infrastructure" | "debt_service" | "other";
}

export interface TreasuryReport {
  immediateCashUsd?: number;
  liquidityCoverageWeight?: number;
  cashFlowProjection?: { date: string; baseUsd: number; bearUsd: number; stressedUsd: number; inflowUsd: number; outflowUsd: number }[];
  solvencyHorizons?: { days: number; baseUsd: number; bearUsd: number; stressedUsd: number }[];
  portfolioId: string;
  totalValueUsd: number;
  liquidStablecoinUsd: number;
  nonStableLiquidUsd: number;
  monthlyBurnUsd: number;
  baseRunwayMonths: number | null;
  stablecoinRunwayMonths: number | null;
  bearRunwayMonths: number | null;
  blackSwanRunwayMonths: number | null;
  withdrawalShockCoverageRatio: number | null;
  concentrationWarning: string | null;
}

export interface CouncilFinding {
  specialist: "SENTINEL" | "ABYSS" | "ORACLE" | "ATLAS" | "WARDEN" | "BLACKSWAN";
  title: string;
  severity: "info" | "elevated" | "critical";
  observedIssue: string;
  numericalEvidence: string;
  dataSource: string;
  assumptions: string;
  limitations: string;
  suggestedAction: {
    label: string;
    route: string;
    scenarioId?: CrisisScenarioId;
  };
}

export interface RiskReportPayload {
  id: string;
  title: string;
  createdAt: number;
  methodologyVersion: string;
  portfolio: Portfolio;
  valuation: PortfolioValuation;
  metrics: QuantitativeMetrics | null;
  crisisResult: CrisisResult | null;
  monteCarloResult: MonteCarloResult | null;
  optimizationResult: OptimizationResult | null;
  dataReferences: DataAttribution[];
  datasetFingerprint: string;
}

export interface RiskProofAttestation {
  reportId: string;
  sha256: string;
  signature: string;
  network: "devnet";
  signerAddress: string;
  attestedAt: number;
  explorerUrl: string;
  verifiedOnChain?: boolean;
  onChainMemoFound?: string;
}

export interface RiskReportRecord {
  payload: RiskReportPayload;
  canonicalJson: string;
  sha256: string;
  attestation?: RiskProofAttestation;
}
