"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, RotateCcw, Upload } from "lucide-react";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { vaultDb } from "@/lib/storage/vault-db";
import { FullWorkspaceSnapshotSchema } from "@/lib/validation/schemas";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

export default function SettingsAndMethodologyPage() {
  const preferences = useWorkspaceStore((s) => s.preferences);
  const updatePreferences = useWorkspaceStore((s) => s.updatePreferences);
  const importWorkspaceSnapshot = useWorkspaceStore((s) => s.importWorkspaceSnapshot);
  const resetWorkspace = useWorkspaceStore((s) => s.resetWorkspace);
  const [status, setStatus] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);

  const healthQuery = useQuery({
    queryKey: ["system-health"],
    queryFn: async () => {
      const res = await fetch("/api/health");
      if (!res.ok) throw new Error("Health check failed");
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const handleExportWorkspace = async () => {
    const snap = await vaultDb.exportWorkspace();
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `blackswan-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportWorkspace = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error("Workspace exceeds the 5 MB import limit.");
      const snap = FullWorkspaceSnapshotSchema.parse(JSON.parse(await file.text()));
      await importWorkspaceSnapshot(snap);
      setStatusIsError(false);
      setStatus(`Restored ${snap.portfolios.length} portfolio(s) into IndexedDB.`);
    } catch (err) {
      setStatusIsError(true);
      setStatus(err instanceof Error ? err.message : "Import failed");
    }
  };

  return (
    <TerminalShell
      title="Settings & Quantitative Methodology"
      subtitle="Conventions, mathematical definitions, API service health & IndexedDB workspace controls"
    >
      {/* Preferences + Health */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bs-panel p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold">Risk Conventions &amp; Workspace</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-[11px] text-[#8792A5]">Risk-Free Rate (Annual %)</label>
              <input
                type="number"
                step="0.5"
                value={Number((preferences.riskFreeRateAnnual * 100).toFixed(2))}
                onChange={(e) =>
                  void updatePreferences({
                    riskFreeRateAnnual: Math.max(0, Math.min(0.3, Number(e.target.value) / 100)),
                  })
                }
                className="bs-input w-full font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Annualization Days / Yr</label>
              <select
                value={preferences.annualizationDays}
                onChange={(e) =>
                  void updatePreferences({ annualizationDays: Number(e.target.value) })
                }
                className="bs-input w-full font-mono-num"
              >
                <option value={365}>365 (24/7 Crypto Standard)</option>
                <option value={252}>252 (TradFi Equity Days)</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Solana RPC Cluster (Read-Only)</label>
              <select
                value={preferences.solanaNetwork}
                onChange={(e) =>
                  void updatePreferences({
                    solanaNetwork: e.target.value as "mainnet-beta" | "devnet",
                  })
                }
                className="bs-input w-full"
              >
                <option value="mainnet-beta">Mainnet-Beta</option>
                <option value="devnet">Devnet</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[#8792A5]">Benchmark Asset</label>
              <select
                value={preferences.defaultBenchmarkId}
                onChange={(e) =>
                  void updatePreferences({ defaultBenchmarkId: e.target.value })
                }
                className="bs-input w-full"
              >
                <option value="bitcoin">Bitcoin (BTC)</option>
                <option value="solana">Solana (SOL)</option>
                <option value="ethereum">Ethereum (ETH)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-[#28313E]">
            <button type="button" onClick={() => void handleExportWorkspace()} className="bs-btn-ghost text-xs flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" />
              <span>Export Workspace</span>
            </button>
            <label className="bs-btn-ghost text-xs flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Import Workspace</span>
              <input type="file" accept=".json" onChange={handleImportWorkspace} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() =>
                void resetWorkspace()
                  .then(() => { setStatusIsError(false); setStatus("Workspace reset to clean defaults."); })
                  .catch((error) => { setStatusIsError(true); setStatus(error instanceof Error ? error.message : "Reset failed"); })
              }
              className="bs-btn-ghost text-xs text-[#FF5263] flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Saved Data</span>
            </button>
          </div>
          {status && <div role={statusIsError ? "alert" : "status"} className={`text-xs ${statusIsError ? "text-[#FF5263]" : "text-[#40CB95]"}`}>{status}</div>}
        </div>

        <div className="bs-panel p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold">Live Data Provider Telemetry</h2>
          {healthQuery.data ? (
            <div className="grid grid-cols-2 gap-2 text-xs font-mono-num">
              <div className="bs-panel-2 p-2.5">
                <div className="text-[10px] text-[#8792A5]">COINGECKO TIER</div>
                <div className="text-[#D4AE63] uppercase">{healthQuery.data.coingecko.tier}</div>
              </div>
              <div className="bs-panel-2 p-2.5">
                <div className="text-[10px] text-[#8792A5]">API KEY STATUS</div>
                <div className={healthQuery.data.coingecko.apiKeyConfigured ? "text-[#40CB95]" : "text-[#38C7D9]"}>
                  {healthQuery.data.coingecko.apiKeyConfigured ? "Configured (Server)" : "Public Keyless Mode"}
                </div>
              </div>
              <div className="bs-panel-2 p-2.5">
                <div className="text-[10px] text-[#8792A5]">CACHE HITS / CALLS</div>
                <div>
                  {healthQuery.data.coingecko.metrics.cacheHits} /{" "}
                  {healthQuery.data.coingecko.metrics.totalCalls}
                </div>
              </div>
              <div className="bs-panel-2 p-2.5">
                <div className="text-[10px] text-[#8792A5]">SOLANA RPC HOSTS</div>
                <div className="truncate">{healthQuery.data.solana.mainnetRpcHost}</div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-[#8792A5]">Loading telemetry...</div>
          )}
        </div>
      </div>

      {/* Mathematical Methodology Reference */}
      <div className="bs-panel p-5 space-y-4">
        <h2 className="font-display text-base font-semibold text-[#D4AE63]">
          Quantitative &amp; Financial Methodology
        </h2>
        <div className="grid md:grid-cols-2 gap-4 text-xs leading-relaxed text-[#8792A5]">
          <div className="bs-panel-2 p-3.5 space-y-1.5">
            <h3 className="font-semibold text-[#F1F4F8]">1. Returns, Covariance &amp; Risk Decomposition</h3>
            <p>
              Daily prices are aligned strictly on intersecting UTC calendar days without forward-filling missing intervals. Arithmetic return r_t = P_t/P_(t-1) - 1; log return l_t = ln(P_t/P_(t-1)). Unbiased sample covariance uses denominator (T - 1). Portfolio variance is w^T Σ w with annualization factor sqrt(365). Marginal risk contribution MRC_i = (Σ w)_i / σ_p and Component Risk Contribution CRC_i = w_i · MRC_i satisfy Euler&apos;s identity Σ CRC_i = σ_p.
            </p>
          </div>
          <div className="bs-panel-2 p-3.5 space-y-1.5">
            <h3 className="font-semibold text-[#F1F4F8]">2. Value at Risk (VaR) &amp; Expected Shortfall</h3>
            <p>
              Historical VaR at confidence α ∈ &#123;0.90, 0.95, 0.99&#125; uses linear interpolation over empirical h-day compounded loss distributions (-R_h). Empirical Expected Shortfall (CVaR) averages all losses ≥ VaR_α. Parametric Normal VaR and ES use Acklam&apos;s inverse normal CDF and Gaussian tail density φ(z_α)/(1 - α).
            </p>
          </div>
          <div className="bs-panel-2 p-3.5 space-y-1.5">
            <h3 className="font-semibold text-[#F1F4F8]">3. WebAssembly Portfolio Optimization</h3>
            <p>
              Minimum Variance, Target-Return Min-Var, Mean-Variance, and Charnes-Cooper Maximum Sharpe are solved as exact convex Quadratic Programs via HiGHS WASM. Minimum Empirical CVaR solves Rockafellar-Uryasev&apos;s exact linear program over aligned return histories. Risk Parity solves Spinu&apos;s convex Equal Risk Contribution barrier problem via Rust WASM coordinate descent. All solutions undergo independent residual verification.
            </p>
          </div>
          <div className="bs-panel-2 p-3.5 space-y-1.5">
            <h3 className="font-semibold text-[#F1F4F8]">4. Stochastic Monte Carlo, AMM Liquidity &amp; Backtesting</h3>
            <p>
              Correlated Gaussian and heavy-tailed Multivariate Student-t simulations run in Rust WebAssembly (`Xoshiro256++`) using eigenvalue-stabilized Cholesky factors (preserving covariance under df &gt; 2 scaling). Constant-product swaps model exact x·y=k price impact with fees; CLMM/DLMM pools are explicitly flagged as depth-proxy approximations. Strategy backtests compute signals strictly from completed bars [0..t] and execute at future prices to eliminate look-ahead bias.
            </p>
          </div>
        </div>
      </div>
    </TerminalShell>
  );
}
