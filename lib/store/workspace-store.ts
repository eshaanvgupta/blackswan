"use client";

import { create } from "zustand";
import { vaultDb, type FullWorkspaceSnapshot, type UserPreferences } from "@/lib/storage/vault-db";
import { PortfolioSchema, FullWorkspaceSnapshotSchema } from "@/lib/validation/schemas";
import { rebalancePortfolio } from "@/lib/portfolio/rebalancing";
import type {
  BacktestResult,
  DataAttribution,
  CrisisResult,
  DexPoolInfo,
  LiquidityAnalysis,
  MarketAsset,
  MonteCarloResult,
  OptimizationResult,
  Portfolio,
  PricePoint,
  QuantitativeMetrics,
  RiskReportRecord,
  TokenSecurityReport,
  TreasuryLiability,
  WalletAnalysisResult,
} from "@/lib/types";

export const DEFAULT_PREFERENCES: UserPreferences = {
  riskFreeRateAnnual: 0.04,
  annualizationDays: 365,
  currency: "usd",
  solanaNetwork: "mainnet-beta",
  defaultBenchmarkId: "bitcoin",
};

export const EXAMPLE_PORTFOLIO: Portfolio = {
  id: "example-multi-asset-solana",
  name: "Example Hypothetical Portfolio (BTC / SOL / USDC / JUP)",
  description:
    "Pre-loaded hypothetical target-weight portfolio priced live from CoinGecko API. Edit, duplicate, or replace with your Solana wallet holdings.",
  kind: "hypothetical",
  capitalUsd: 100_000,
  cashUsd: 0,
  rebalancingMode: "constant_weight",
  positions: [
    {
      id: "pos-btc",
      assetId: "bitcoin",
      symbol: "BTC",
      name: "Bitcoin",
      inputMode: "weight",
      quantity: 0,
      targetWeight: 0.4,
      currentPrice: null,
      isPriced: false,
      assetClass: "major",
      acquisitionPrice: null,
    },
    {
      id: "pos-sol",
      assetId: "solana",
      symbol: "SOL",
      name: "Solana",
      solanaMint: "So11111111111111111111111111111111111111112",
      inputMode: "weight",
      quantity: 0,
      targetWeight: 0.35,
      currentPrice: null,
      isPriced: false,
      assetClass: "solana",
      acquisitionPrice: null,
    },
    {
      id: "pos-usdc",
      assetId: "usd-coin",
      symbol: "USDC",
      name: "USD Coin",
      solanaMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      inputMode: "weight",
      quantity: 0,
      targetWeight: 0.15,
      currentPrice: null,
      isPriced: false,
      assetClass: "stablecoin",
      acquisitionPrice: null,
    },
    {
      id: "pos-jup",
      assetId: "jupiter-exchange-solana",
      symbol: "JUP",
      name: "Jupiter",
      solanaMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
      inputMode: "weight",
      quantity: 0,
      targetWeight: 0.1,
      currentPrice: null,
      isPriced: false,
      assetClass: "solana",
      acquisitionPrice: null,
    },
  ],
  createdAt: 1733356800000,
  updatedAt: 1733356800000,
};

export const DEFAULT_WATCHLIST_IDS = [
  "bitcoin",
  "ethereum",
  "solana",
  "usd-coin",
  "tether",
  "jupiter-exchange-solana",
  "raydium",
  "bonk",
  "dogwifcoin",
  "pyth-network",
];

export const DEFAULT_TREASURY_LIABILITIES: TreasuryLiability[] = [
  { id: "liab-eng", label: "Core Protocol Engineering & Audits", monthlyUsd: 18_000, category: "payroll" },
  { id: "liab-grants", label: "Ecosystem Developer Grants", monthlyUsd: 8_000, category: "grants" },
  { id: "liab-infra", label: "Solana RPC & Data Infrastructure", monthlyUsd: 3_500, category: "infrastructure" },
];

interface WorkspaceState {
  hydrated: boolean;
  portfolios: Portfolio[];
  activePortfolioId: string;
  watchlistIds: string[];
  marketAssets: MarketAsset[];
  livePricesById: Record<string, number>;
  liquidityById: Record<string, number>;
  poolsByAssetId: Record<string, DexPoolInfo[]>;
  marketAttributionById: Record<string, DataAttribution>;
  assetHistories: Record<string, PricePoint[]>;
  historyRetrievedAt: Record<string, number>;
  historyAttributionByKey: Record<string, DataAttribution>;
  latestWalletAnalysis: WalletAnalysisResult | null;
  latestQuantMetrics: QuantitativeMetrics | null;
  latestOptimization: OptimizationResult | null;
  latestMonteCarlo: MonteCarloResult | null;
  latestLiquidity: LiquidityAnalysis | null;
  latestTokenSecurity: TokenSecurityReport | null;
  selectedPool: DexPoolInfo | null;
  crisisRuns: CrisisResult[];
  monteCarloRuns: { id: string; portfolioId: string; createdAt: number; result: MonteCarloResult }[];
  optimizationRuns: { id: string; portfolioId: string; createdAt: number; result: OptimizationResult }[];
  backtestRuns: { id: string; portfolioId: string; createdAt: number; result: BacktestResult }[];
  reports: RiskReportRecord[];
  treasuryLiabilities: TreasuryLiability[];
  preferences: UserPreferences;

  hydrateFromVault: () => Promise<void>;
  setMarketAssets: (assets: MarketAsset[]) => void;
  mergeLivePrices: (prices: Record<string, number>) => void;
  setAssetHistory: (assetId: string, daysKey: number, points: PricePoint[], attribution?: DataAttribution) => void;
  setActivePortfolioId: (id: string) => void;
  upsertPortfolio: (p: Portfolio) => Promise<void>;
  deletePortfolio: (id: string) => Promise<void>;
  duplicatePortfolio: (id: string) => Promise<Portfolio | null>;
  importWalletAsPortfolio: (wallet: WalletAnalysisResult, name?: string) => Promise<Portfolio>;
  toggleWatchlist: (assetId: string) => Promise<void>;
  setLatestQuantMetrics: (m: QuantitativeMetrics | null) => void;
  recordOptimizationRun: (portfolioId: string, res: OptimizationResult) => Promise<void>;
  recordMonteCarloRun: (portfolioId: string, res: MonteCarloResult) => Promise<void>;
  recordCrisisRun: (res: CrisisResult) => Promise<void>;
  recordBacktestRun: (portfolioId: string, res: BacktestResult) => Promise<void>;
  setSelectedPool: (pool: DexPoolInfo | null) => void;
  setLatestLiquidity: (analysis: LiquidityAnalysis | null) => void;
  setLatestTokenSecurity: (report: TokenSecurityReport | null) => void;
  saveReportRecord: (record: RiskReportRecord) => Promise<void>;
  deleteReportRecord: (reportId: string) => Promise<void>;
  setTreasuryLiabilities: (items: TreasuryLiability[]) => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  importWorkspaceSnapshot: (snap: FullWorkspaceSnapshot) => Promise<void>;
  resetWorkspace: () => Promise<void>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  hydrated: false,
  portfolios: [EXAMPLE_PORTFOLIO],
  activePortfolioId: EXAMPLE_PORTFOLIO.id,
  watchlistIds: DEFAULT_WATCHLIST_IDS,
  marketAssets: [],
  livePricesById: {},
  liquidityById: {},
  poolsByAssetId: {},
  marketAttributionById: {},
  assetHistories: {},
  historyRetrievedAt: {},
  historyAttributionByKey: {},
  latestWalletAnalysis: null,
  latestQuantMetrics: null,
  latestOptimization: null,
  latestMonteCarlo: null,
  latestLiquidity: null,
  latestTokenSecurity: null,
  selectedPool: null,
  crisisRuns: [],
  monteCarloRuns: [],
  optimizationRuns: [],
  backtestRuns: [],
  reports: [],
  treasuryLiabilities: DEFAULT_TREASURY_LIABILITIES,
  preferences: DEFAULT_PREFERENCES,

  hydrateFromVault: async () => {
    if (get().hydrated) return;
    try {
      const [
        portfolios,
        watchlist,
        crisisRuns,
        monteCarloRuns,
        optimizationRuns,
        backtestRuns,
        reports,
        liabilities,
        prefs,
      ] = await Promise.all([
        vaultDb.getAllPortfolios(),
        vaultDb.getWatchlist(),
        vaultDb.getCrisisRuns(),
        vaultDb.getMonteCarloRuns(),
        vaultDb.getOptimizationRuns(),
        vaultDb.getBacktestRuns(),
        vaultDb.getReports(),
        vaultDb.getTreasuryLiabilities(),
        vaultDb.getPreferences(),
      ]);

      const finalPortfolios = portfolios.length > 0 ? portfolios : [EXAMPLE_PORTFOLIO];
      if (portfolios.length === 0) {
        await vaultDb.savePortfolio(EXAMPLE_PORTFOLIO);
      }
      const finalWatchlist = watchlist.length > 0 ? watchlist : DEFAULT_WATCHLIST_IDS;
      const finalLiabilities = liabilities.length > 0 ? liabilities : DEFAULT_TREASURY_LIABILITIES;
      const savedActiveId = prefs?.activePortfolioId;
      const validActiveId =
        savedActiveId && finalPortfolios.some((p) => p.id === savedActiveId)
          ? savedActiveId
          : finalPortfolios[0]!.id;

      set({
        hydrated: true,
        portfolios: finalPortfolios,
        activePortfolioId: validActiveId,
        watchlistIds: finalWatchlist,
        crisisRuns,
        monteCarloRuns,
        optimizationRuns,
        backtestRuns,
        reports,
        treasuryLiabilities: finalLiabilities,
        preferences: prefs ?? DEFAULT_PREFERENCES,
        latestOptimization: optimizationRuns[0]?.result ?? null,
        latestMonteCarlo: monteCarloRuns[0]?.result ?? null,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  setMarketAssets: (assets) => {
    const nextPrices = { ...get().livePricesById };
    const liquidityById = { ...get().liquidityById };
    const poolsByAssetId = { ...get().poolsByAssetId };
    const marketAttributionById = { ...get().marketAttributionById };
    for (const a of assets) {
      marketAttributionById[a.id] = a.attribution;
      if (a.dexLiquidityUsd != null) liquidityById[a.id] = a.dexLiquidityUsd;
      if (a.liquidityPools) poolsByAssetId[a.id] = a.liquidityPools;
      if (a.currentPrice !== null && Number.isFinite(a.currentPrice)) {
        nextPrices[a.id] = a.currentPrice;
      }
    }
    const previousPortfolios = get().portfolios;
    const portfolios = previousPortfolios.map((p) => rebalancePortfolio(p, nextPrices));
    set({ marketAssets: assets, livePricesById: nextPrices, portfolios, liquidityById, poolsByAssetId, marketAttributionById });
    for (let i = 0; i < portfolios.length; i++) {
      if (portfolios[i] !== previousPortfolios[i]) void vaultDb.savePortfolio(portfolios[i]!);
    }
  },

  mergeLivePrices: (prices) => {
    set({ livePricesById: { ...get().livePricesById, ...prices } });
  },

  setAssetHistory: (assetId, daysKey, points, attribution) => {
    const key = `${assetId}:${daysKey}`;
    set({
      historyRetrievedAt: { ...get().historyRetrievedAt, [key]: attribution?.retrievedAt ?? Date.now() },
      historyAttributionByKey: attribution
        ? { ...get().historyAttributionByKey, [key]: attribution }
        : get().historyAttributionByKey,
      assetHistories: {
        ...get().assetHistories,
        [key]: points,
      },
    });
  },

  setActivePortfolioId: (id) => {
    const nextPrefs = { ...get().preferences, activePortfolioId: id };
    set({ activePortfolioId: id, preferences: nextPrefs, latestQuantMetrics: null });
    void vaultDb.savePreferences(nextPrefs);
  },

  upsertPortfolio: async (p) => {
    const updated = PortfolioSchema.parse({ ...rebalancePortfolio(p, get().livePricesById), updatedAt: Date.now() });
    const existing = get().portfolios;
    const exists = existing.some((item) => item.id === updated.id);
    const next = exists
      ? existing.map((item) => (item.id === updated.id ? updated : item))
      : [updated, ...existing];
    const nextPrefs = { ...get().preferences, activePortfolioId: updated.id };
    await Promise.all([vaultDb.savePortfolio(updated), vaultDb.savePreferences(nextPrefs)]);
    set({ portfolios: next, activePortfolioId: updated.id, preferences: nextPrefs });
  },

  deletePortfolio: async (id) => {
    const remaining = get().portfolios.filter((p) => p.id !== id);
    const nextList = remaining.length > 0 ? remaining : [EXAMPLE_PORTFOLIO];
    const active =
      get().activePortfolioId === id ? nextList[0]!.id : get().activePortfolioId;
    set({ portfolios: nextList, activePortfolioId: active });
    await vaultDb.deletePortfolio(id);
    if (remaining.length === 0) await vaultDb.savePortfolio(EXAMPLE_PORTFOLIO);
  },

  duplicatePortfolio: async (id) => {
    const src = get().portfolios.find((p) => p.id === id);
    if (!src) return null;
    const copy: Portfolio = {
      ...src,
      id: `pf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${src.name} (Copy)`,
      positions: src.positions.map((pos) => ({ ...pos, id: `${pos.id}-cp-${Date.now()}` })),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await get().upsertPortfolio(copy);
    return copy;
  },

  importWalletAsPortfolio: async (wallet, name) => {
    const pricesPatch: Record<string, number> = {};
    const positions = wallet.pricedHoldings.map((h) => {
      const assetId = h.coingeckoId ?? `solana:${h.mint}`;
      if (h.priceUsd !== null) pricesPatch[assetId] = h.priceUsd;
      return {
        id: `sol-${h.mint.slice(0, 8)}-${Date.now()}`,
        assetId,
        symbol: h.symbol ?? h.mint.slice(0, 4),
        name: h.name ?? h.mint,
        solanaMint: h.mint,
        inputMode: "quantity" as const,
        quantity: h.uiAmount,
        targetWeight: 0,
        currentPrice: h.priceUsd,
        isPriced: h.isPriced,
        assetClass: h.assetClass,
        acquisitionPrice: null,
      };
    });

    const portfolio: Portfolio = {
      id: `wallet-${wallet.address.slice(0, 8)}-${Date.now()}`,
      name: name ?? `Solana Wallet (${wallet.address.slice(0, 4)}…${wallet.address.slice(-4)})`,
      description: `Read-only on-chain balances retrieved from Solana ${wallet.network}`,
      kind: "wallet",
      walletAddress: wallet.address,
      capitalUsd: wallet.totalPricedValueUsd,
      cashUsd: 0,
      rebalancingMode: "fixed_holdings",
      positions,
      unpricedHoldings: wallet.unpricedHoldings,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    set({
      latestWalletAnalysis: wallet,
      livePricesById: { ...get().livePricesById, ...pricesPatch },
      marketAttributionById: { ...get().marketAttributionById,
        ...Object.fromEntries(wallet.pricedHoldings.map((holding) =>
          [holding.coingeckoId ?? `solana:${holding.mint}`, holding.attribution])) },
    });
    await get().upsertPortfolio(portfolio);
    return portfolio;
  },

  toggleWatchlist: async (assetId) => {
    const cur = get().watchlistIds;
    const next = cur.includes(assetId)
      ? cur.filter((id) => id !== assetId)
      : [...cur, assetId];
    set({ watchlistIds: next });
    await vaultDb.saveWatchlist(next);
  },

  setLatestQuantMetrics: (m) => set({ latestQuantMetrics: m }),

  recordOptimizationRun: async (portfolioId, res) => {
    const id = await vaultDb.saveOptimizationRun(portfolioId, res);
    set({
      latestOptimization: res,
      optimizationRuns: [{ id, portfolioId, createdAt: Date.now(), result: res }, ...get().optimizationRuns].slice(0, 40),
    });
  },

  recordMonteCarloRun: async (portfolioId, res) => {
    const id = await vaultDb.saveMonteCarloRun(portfolioId, res);
    set({
      latestMonteCarlo: res,
      monteCarloRuns: [{ id, portfolioId, createdAt: Date.now(), result: res }, ...get().monteCarloRuns].slice(0, 40),
    });
  },

  recordCrisisRun: async (res) => {
    await vaultDb.saveCrisisRun(res);
    set({ crisisRuns: [res, ...get().crisisRuns].slice(0, 50) });
  },

  recordBacktestRun: async (portfolioId, res) => {
    const id = await vaultDb.saveBacktestRun(portfolioId, res);
    set({
      backtestRuns: [{ id, portfolioId, createdAt: Date.now(), result: res }, ...get().backtestRuns].slice(0, 40),
    });
  },

  setSelectedPool: (pool) => set({ selectedPool: pool }),
  setLatestLiquidity: (analysis) => set({ latestLiquidity: analysis }),
  setLatestTokenSecurity: (report) => set({ latestTokenSecurity: report }),

  saveReportRecord: async (record) => {
    await vaultDb.saveReport(record);
    const others = get().reports.filter((r) => r.payload.id !== record.payload.id);
    set({ reports: [record, ...others] });
  },

  deleteReportRecord: async (reportId) => {
    await vaultDb.deleteReport(reportId);
    set({ reports: get().reports.filter((r) => r.payload.id !== reportId) });
  },

  setTreasuryLiabilities: async (items) => {
    set({ treasuryLiabilities: items });
    await vaultDb.saveTreasuryLiabilities(items);
  },

  updatePreferences: async (patch) => {
    const next = { ...get().preferences, ...patch };
    set({ preferences: next });
    await vaultDb.savePreferences(next);
  },

  importWorkspaceSnapshot: async (snap) => {
    snap = FullWorkspaceSnapshotSchema.parse(snap);
    await vaultDb.importWorkspace(snap);

    const finalPortfolios = snap.portfolios.length ? snap.portfolios : [EXAMPLE_PORTFOLIO];
    set({
      portfolios: finalPortfolios,
      activePortfolioId: finalPortfolios[0]!.id,
      watchlistIds: snap.watchlistIds.length ? snap.watchlistIds : DEFAULT_WATCHLIST_IDS,
      crisisRuns: snap.crisisRuns,
      monteCarloRuns: snap.monteCarloRuns,
      optimizationRuns: snap.optimizationRuns,
      backtestRuns: snap.backtestRuns,
      latestQuantMetrics: null, latestMonteCarlo: null, latestOptimization: null,
      latestWalletAnalysis: null, latestLiquidity: null, latestTokenSecurity: null,
      assetHistories: {}, historyRetrievedAt: {}, historyAttributionByKey: {}, livePricesById: {}, liquidityById: {}, poolsByAssetId: {}, marketAttributionById: {},
      reports: snap.reports,
      treasuryLiabilities: snap.treasuryLiabilities.length
        ? snap.treasuryLiabilities
        : DEFAULT_TREASURY_LIABILITIES,
      preferences: snap.preferences ?? DEFAULT_PREFERENCES,
    });
  },

  resetWorkspace: async () => {
    await vaultDb.clearAll();
    await vaultDb.savePortfolio(EXAMPLE_PORTFOLIO);
    await vaultDb.saveWatchlist(DEFAULT_WATCHLIST_IDS);
    await vaultDb.saveTreasuryLiabilities(DEFAULT_TREASURY_LIABILITIES);
    await vaultDb.savePreferences(DEFAULT_PREFERENCES);
    set({
      portfolios: [EXAMPLE_PORTFOLIO],
      activePortfolioId: EXAMPLE_PORTFOLIO.id,
      watchlistIds: DEFAULT_WATCHLIST_IDS,
      crisisRuns: [],
      monteCarloRuns: [],
      optimizationRuns: [],
      backtestRuns: [],
      reports: [],
      treasuryLiabilities: DEFAULT_TREASURY_LIABILITIES,
      preferences: DEFAULT_PREFERENCES,
      latestQuantMetrics: null,
      latestOptimization: null,
      latestMonteCarlo: null,
      latestLiquidity: null,
      latestTokenSecurity: null,
      latestWalletAnalysis: null,
      marketAssets: [],
      livePricesById: {},
      liquidityById: {},
      poolsByAssetId: {},
      marketAttributionById: {},
      assetHistories: {},
      historyRetrievedAt: {},
      historyAttributionByKey: {},
    });
  },
}));
