import { PortfolioSchema, RiskReportRecordSchema, FullWorkspaceSnapshotSchema } from "@/lib/validation/schemas";
import { openDB, type DBSchema } from "idb";
import type {
  BacktestResult,
  CrisisResult,
  MonteCarloResult,
  OptimizationResult,
  Portfolio,
  RiskReportRecord,
  TreasuryLiability,
} from "@/lib/types";

export interface UserPreferences {
  riskFreeRateAnnual: number;
  annualizationDays: number;
  currency: "usd";
  solanaNetwork: "mainnet-beta" | "devnet";
  defaultBenchmarkId: string;
  activePortfolioId?: string;
}

interface BlackswanVaultSchema extends DBSchema {
  portfolios: { key: string; value: Portfolio };
  watchlists: { key: string; value: { id: string; assetIds: string[]; updatedAt: number } };
  crisisRuns: { key: string; value: CrisisResult };
  monteCarloRuns: { key: string; value: { id: string; portfolioId: string; createdAt: number; result: MonteCarloResult } };
  optimizationRuns: { key: string; value: { id: string; portfolioId: string; createdAt: number; result: OptimizationResult } };
  backtestRuns: { key: string; value: { id: string; portfolioId: string; createdAt: number; result: BacktestResult } };
  reports: { key: string; value: RiskReportRecord };
  treasuryLiabilities: { key: string; value: TreasuryLiability };
  preferences: { key: string; value: UserPreferences };
}

const DB_NAME = "blackswan_vault_v1";
const DB_VERSION = 1;

async function getDb() {
  return openDB<BlackswanVaultSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("portfolios")) db.createObjectStore("portfolios", { keyPath: "id" });
      if (!db.objectStoreNames.contains("watchlists")) db.createObjectStore("watchlists", { keyPath: "id" });
      if (!db.objectStoreNames.contains("crisisRuns")) db.createObjectStore("crisisRuns", { keyPath: "id" });
      if (!db.objectStoreNames.contains("monteCarloRuns")) db.createObjectStore("monteCarloRuns", { keyPath: "id" });
      if (!db.objectStoreNames.contains("optimizationRuns")) db.createObjectStore("optimizationRuns", { keyPath: "id" });
      if (!db.objectStoreNames.contains("backtestRuns")) db.createObjectStore("backtestRuns", { keyPath: "id" });
      if (!db.objectStoreNames.contains("reports")) db.createObjectStore("reports", { keyPath: "payload.id" });
      if (!db.objectStoreNames.contains("treasuryLiabilities")) db.createObjectStore("treasuryLiabilities", { keyPath: "id" });
      if (!db.objectStoreNames.contains("preferences")) db.createObjectStore("preferences");
    },
  });
}

export interface FullWorkspaceSnapshot {
  version: 1;
  exportedAt: number;
  portfolios: Portfolio[];
  watchlistIds: string[];
  crisisRuns: CrisisResult[];
  monteCarloRuns: { id: string; portfolioId: string; createdAt: number; result: MonteCarloResult }[];
  optimizationRuns: { id: string; portfolioId: string; createdAt: number; result: OptimizationResult }[];
  backtestRuns: { id: string; portfolioId: string; createdAt: number; result: BacktestResult }[];
  reports: RiskReportRecord[];
  treasuryLiabilities: TreasuryLiability[];
  preferences: UserPreferences | null;
}

export const vaultDb = {
  async savePortfolio(p: Portfolio): Promise<void> {
    p = PortfolioSchema.parse(p);
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    await db.put("portfolios", p);
  },
  async deletePortfolio(id: string): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    await db.delete("portfolios", id);
  },
  async getAllPortfolios(): Promise<Portfolio[]> {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    return db.getAll("portfolios");
  },
  async saveWatchlist(assetIds: string[]): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    await db.put("watchlists", { id: "default", assetIds, updatedAt: Date.now() });
  },
  async getWatchlist(): Promise<string[]> {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    const row = await db.get("watchlists", "default");
    return row?.assetIds ?? [];
  },
  async saveCrisisRun(run: CrisisResult): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    await db.put("crisisRuns", run);
  },
  async getCrisisRuns(): Promise<CrisisResult[]> {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    return (await db.getAll("crisisRuns")).sort((a, b) => b.timestamp - a.timestamp);
  },
  async saveMonteCarloRun(portfolioId: string, result: MonteCarloResult): Promise<string> {
    const id = `mc-${Date.now()}-${result.config.seed}`;
    if (typeof indexedDB === "undefined") return id;
    const db = await getDb();
    await db.put("monteCarloRuns", { id, portfolioId, createdAt: Date.now(), result });
    return id;
  },
  async getMonteCarloRuns() {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    return (await db.getAll("monteCarloRuns")).sort((a, b) => b.createdAt - a.createdAt);
  },
  async saveOptimizationRun(portfolioId: string, result: OptimizationResult): Promise<string> {
    const id = `opt-${Date.now()}-${result.objective}`;
    if (typeof indexedDB === "undefined") return id;
    const db = await getDb();
    await db.put("optimizationRuns", { id, portfolioId, createdAt: Date.now(), result });
    return id;
  },
  async getOptimizationRuns() {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    return (await db.getAll("optimizationRuns")).sort((a, b) => b.createdAt - a.createdAt);
  },
  async saveBacktestRun(portfolioId: string, result: BacktestResult): Promise<string> {
    const id = `bt-${Date.now()}-${result.config.strategy}`;
    if (typeof indexedDB === "undefined") return id;
    const db = await getDb();
    await db.put("backtestRuns", { id, portfolioId, createdAt: Date.now(), result });
    return id;
  },
  async getBacktestRuns() {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    return (await db.getAll("backtestRuns")).sort((a, b) => b.createdAt - a.createdAt);
  },
  async saveReport(record: RiskReportRecord): Promise<void> {
    record = RiskReportRecordSchema.parse(record);
    const { verifyRiskReportHash } = await import("@/lib/reports/report-engine");
    if (!(await verifyRiskReportHash(record)).matchesStoredHash) {
      throw new Error("Report hash mismatch. Report was not saved.");
    }
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    await db.put("reports", record);
  },
  async deleteReport(reportId: string): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    await db.delete("reports", reportId);
  },
  async getReports(): Promise<RiskReportRecord[]> {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    return (await db.getAll("reports")).sort((a, b) => b.payload.createdAt - a.payload.createdAt);
  },
  async saveTreasuryLiabilities(items: TreasuryLiability[]): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    const tx = db.transaction("treasuryLiabilities", "readwrite");
    await tx.store.clear();
    for (const item of items) await tx.store.put(item);
    await tx.done;
  },
  async getTreasuryLiabilities(): Promise<TreasuryLiability[]> {
    if (typeof indexedDB === "undefined") return [];
    const db = await getDb();
    return db.getAll("treasuryLiabilities");
  },
  async savePreferences(prefs: UserPreferences): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    await db.put("preferences", prefs, "default");
  },
  async getPreferences(): Promise<UserPreferences | null> {
    if (typeof indexedDB === "undefined") return null;
    const db = await getDb();
    return (await db.get("preferences", "default")) ?? null;
  },
  async exportWorkspace(): Promise<FullWorkspaceSnapshot> {
    const [
      portfolios,
      watchlistIds,
      crisisRuns,
      monteCarloRuns,
      optimizationRuns,
      backtestRuns,
      reports,
      treasuryLiabilities,
      preferences,
    ] = await Promise.all([
      this.getAllPortfolios(),
      this.getWatchlist(),
      this.getCrisisRuns(),
      this.getMonteCarloRuns(),
      this.getOptimizationRuns(),
      this.getBacktestRuns(),
      this.getReports(),
      this.getTreasuryLiabilities(),
      this.getPreferences(),
    ]);
    return {
      version: 1,
      exportedAt: Date.now(),
      portfolios,
      watchlistIds,
      crisisRuns,
      monteCarloRuns,
      optimizationRuns,
      backtestRuns,
      reports,
      treasuryLiabilities,
      preferences,
    };
  },
  async importWorkspace(snapshot: FullWorkspaceSnapshot): Promise<void> {
    const snap = FullWorkspaceSnapshotSchema.parse(snapshot);
    const { verifyRiskReportHash } = await import("@/lib/reports/report-engine");
    for (const record of snap.reports) {
      if (!(await verifyRiskReportHash(record)).matchesStoredHash) throw new Error("Workspace contains an invalid report hash.");
    }
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    const stores = ["portfolios", "watchlists", "crisisRuns", "monteCarloRuns", "optimizationRuns",
      "backtestRuns", "reports", "treasuryLiabilities", "preferences"] as const;
    const transaction = db.transaction(stores, "readwrite");
    try {
      for (const name of stores) await transaction.objectStore(name).clear();
      for (const row of snap.portfolios) await transaction.objectStore("portfolios").put(row);
      await transaction.objectStore("watchlists").put({ id: "default", assetIds: snap.watchlistIds, updatedAt: Date.now() });
      for (const row of snap.crisisRuns) await transaction.objectStore("crisisRuns").put(row);
      for (const row of snap.monteCarloRuns) await transaction.objectStore("monteCarloRuns").put(row);
      for (const row of snap.optimizationRuns) await transaction.objectStore("optimizationRuns").put(row);
      for (const row of snap.backtestRuns) await transaction.objectStore("backtestRuns").put(row);
      for (const row of snap.reports) await transaction.objectStore("reports").put(row);
      for (const row of snap.treasuryLiabilities) await transaction.objectStore("treasuryLiabilities").put(row);
      if (snap.preferences) await transaction.objectStore("preferences").put(snap.preferences, "default");
      await transaction.done;
    } catch (error) {
      try { transaction.abort(); } catch { /* Transaction may already have aborted. */ }
      await transaction.done.catch(() => undefined);
      throw error;
    }
  },
  async clearAll(): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await getDb();
    const stores = [
      "portfolios",
      "watchlists",
      "crisisRuns",
      "monteCarloRuns",
      "optimizationRuns",
      "backtestRuns",
      "reports",
      "treasuryLiabilities",
      "preferences",
    ] as const;
    for (const s of stores) {
      await db.clear(s);
    }
  },
};
