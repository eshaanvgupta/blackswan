"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Copy, Download, Plus, Trash2, Upload, Wallet } from "lucide-react";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { constantProductSwapCost } from "@/lib/liquidity/liquidity-engine";
import { CRISIS_PRESETS, runCrisisSimulation } from "@/lib/scenarios/crisis-engine";
import { parsePortfolioCsvImport, valuatePortfolio } from "@/lib/portfolio/valuation";
import { PortfolioSchema } from "@/lib/validation/schemas";
import { isValidSolanaAddress } from "@/lib/solana/decimals";
import { KNOWN_SOLANA_MINTS } from "@/lib/solana/known-mints";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { AssetClass, Portfolio, RebalancingMode, WalletAnalysisResult } from "@/lib/types";

function PortfolioCommandInner() {
  const searchParams = useSearchParams();
  const initialWallet = searchParams.get("wallet") ?? "";

  const portfolios = useWorkspaceStore((s) => s.portfolios);
  const livePricesById = useWorkspaceStore((s) => s.livePricesById);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const setActivePortfolioId = useWorkspaceStore((s) => s.setActivePortfolioId);
  const upsertPortfolio = useWorkspaceStore((s) => s.upsertPortfolio);
  const deletePortfolio = useWorkspaceStore((s) => s.deletePortfolio);
  const duplicatePortfolio = useWorkspaceStore((s) => s.duplicatePortfolio);
  const importWalletAsPortfolio = useWorkspaceStore((s) => s.importWalletAsPortfolio);

  const { portfolio, valuation, metrics } = usePortfolioData(90, { includeHistory: false });

  const [walletAddr, setWalletAddr] = useState(initialWallet);
  const [walletStatus, setWalletStatus] = useState<string | null>(null);
  const [walletResult, setWalletResult] = useState<WalletAnalysisResult | null>(null);
  const [isScanningWallet, setIsScanningWallet] = useState(false);

  const [newName, setNewName] = useState("");
  const [newCapital, setNewCapital] = useState("50000");

  const [addAssetId, setAddAssetId] = useState("ethereum");
  const [addSymbol, setAddSymbol] = useState("ETH");
  const [addClass, setAddClass] = useState<AssetClass>("major");
  const [addQty, setAddQty] = useState("5");
  const [addWeight, setAddWeight] = useState("0.20");
  const [addMode, setAddMode] = useState<"quantity" | "weight">("weight");

  const [importError, setImportError] = useState<string | null>(null);
  const [comparePortfolioId, setComparePortfolioId] = useState<string>("");

  const handleAnalyzeWallet = async (addrToScan: string) => {
    const clean = addrToScan.trim();
    if (!isValidSolanaAddress(clean)) {
      setWalletStatus("Invalid Solana base58 public address.");
      return;
    }
    setIsScanningWallet(true);
    setWalletStatus(null);
    try {
      const res = await fetch(
        `/api/solana/wallet?address=${encodeURIComponent(clean)}&network=${preferences.solanaNetwork}`
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `Wallet RPC error (${res.status})`);
      }
      setWalletResult(json as WalletAnalysisResult);
    } catch (err) {
      setWalletStatus(err instanceof Error ? err.message : "Failed to inspect wallet");
    } finally {
      setIsScanningWallet(false);
    }
  };

  useEffect(() => {
    if (!initialWallet || !isValidSolanaAddress(initialWallet)) return;
    let cancelled = false;
    fetch(
      `/api/solana/wallet?address=${encodeURIComponent(initialWallet)}&network=${preferences.solanaNetwork}`
    )
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || `Wallet RPC error (${res.status})`);
        return json as WalletAnalysisResult;
      })
      .then((data) => {
        if (!cancelled) setWalletResult(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setWalletStatus(err instanceof Error ? err.message : "Failed to inspect wallet");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialWallet, preferences.solanaNetwork]);

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim() || `Portfolio ${portfolios.length + 1}`;
    const cap = Math.max(0, Number(newCapital) || 50_000);
    const created: Portfolio = {
      id: `pf-${Date.now()}`,
      name,
      kind: "manual",
      capitalUsd: cap,
      cashUsd: cap * 0.2,
      rebalancingMode: "fixed_holdings",
      positions: [
        {
          id: `pos-btc-${Date.now()}`,
          assetId: "bitcoin",
          symbol: "BTC",
          name: "Bitcoin",
          inputMode: "weight",
          quantity: 0,
          targetWeight: 0.5,
          currentPrice: livePricesById.bitcoin ?? null,
          isPriced: livePricesById.bitcoin !== undefined,
          assetClass: "major",
          acquisitionPrice: null,
        },
        {
          id: `pos-sol-${Date.now()}`,
          assetId: "solana",
          symbol: "SOL",
          name: "Solana",
          solanaMint: KNOWN_SOLANA_MINTS["So11111111111111111111111111111111111111112"]!.mint,
          inputMode: "weight",
          quantity: 0,
          targetWeight: 0.3,
          currentPrice: livePricesById.solana ?? null,
          isPriced: livePricesById.solana !== undefined,
          assetClass: "solana",
          acquisitionPrice: null,
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await upsertPortfolio(created);
    setNewName("");
  };

  const handleAddPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = addAssetId.trim().toLowerCase();
    if (!id) return;
    await upsertPortfolio({
      ...portfolio,
      positions: [
        ...portfolio.positions,
        {
          id: `pos-${id}-${Date.now()}`,
          assetId: id,
          symbol: addSymbol.trim().toUpperCase() || id.toUpperCase(),
          name: addSymbol.trim().toUpperCase() || id,
          inputMode: addMode,
          quantity: addMode === "quantity" ? Math.max(0, Number(addQty) || 0) : 0,
          targetWeight: addMode === "weight" ? Math.max(0, Math.min(1, Number(addWeight) || 0)) : 0,
          currentPrice: livePricesById[id] ?? null,
          isPriced: livePricesById[id] !== undefined,
          assetClass: addClass,
          acquisitionPrice: null,
        },
      ],
    });
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    if (file.size > 5_000_000) { setImportError("Portfolio exceeds the 5 MB import limit."); return; }
    const text = await file.text();
    if (file.name.endsWith(".json")) {
      try {
        const parsed = PortfolioSchema.parse(JSON.parse(text));
        await upsertPortfolio({
          ...parsed,
          id: `imp-json-${Date.now()}`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      } catch (err) {
        setImportError(err instanceof Error ? err.message : "Invalid JSON portfolio");
      }
    } else {
      const res = parsePortfolioCsvImport(text);
      if (res.errors.length > 0 || res.positions.length === 0) {
        setImportError(res.errors.join(" ") || "CSV contains no valid positions.");
        return;
      }
      await upsertPortfolio({
        id: `imp-csv-${Date.now()}`,
        name: file.name.replace(/\.csv$/i, ""),
        kind: "manual",
        capitalUsd: 100_000,
        cashUsd: 0,
        rebalancingMode: "fixed_holdings",
        positions: res.positions,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(portfolio, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${portfolio.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const comparedPortfolio = portfolios.find((p) => p.id === comparePortfolioId);
  const comparedValuation = comparedPortfolio
    ? valuatePortfolio(comparedPortfolio, livePricesById)
    : null;

  const coveredExitUsd = valuation.cashUsd + valuation.rows.reduce((sum, row) =>
    sum + (row.isPriced && row.dexLiquidityUsd
      ? constantProductSwapCost(row.valueUsd, row.dexLiquidityUsd, 25).outputUsd : 0), 0);
  const uncoveredExitUsd = valuation.rows.filter((row) => row.isPriced && !row.dexLiquidityUsd)
    .reduce((sum, row) => sum + row.valueUsd, 0);
  const stressed = runCrisisSimulation({
    portfolioName: portfolio.name, valuation, scenario: CRISIS_PRESETS.blackswan_protocol,
  });
  return (
    <TerminalShell
      title="Portfolio Command Center"
      subtitle="Solana wallet balance aggregation, manual portfolio construction, CSV/JSON import & risk-reconciled valuation"
    >
      {/* Top KPI Summary */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <MetricCard
          label="Priced Value"
          value={`$${valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`}
          subvalue={
            valuation.valuationComplete
              ? "100% positions priced"
              : `${valuation.unpricedCount} unpriced asset(s) excluded`
          }
          tone="gold"
        />
        <MetricCard
          label="Cash Buffer"
          value={`$${valuation.cashUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`}
          subvalue={`${(
            valuation.totalPricedValueUsd > 0
              ? (valuation.cashUsd / valuation.totalPricedValueUsd) * 100
              : 0
          ).toFixed(1)}% weight`}
        />
        <MetricCard
          label="Stablecoin Share"
          value={`${(valuation.stablecoinExposure * 100).toFixed(1)}%`}
          tone="positive"
        />
        <MetricCard
          label="Solana Ecosystem"
          value={`${(valuation.solanaExposure * 100).toFixed(1)}%`}
          tone="cyan"
        />
        <MetricCard
          label="Long-Tail Share"
          value={`${(valuation.longTailExposure * 100).toFixed(1)}%`}
          tone={valuation.longTailExposure > 0.35 ? "risk" : "neutral"}
        />
        <MetricCard
          label="HHI Concentration"
          value={valuation.hhiConcentration.toFixed(3)}
          subvalue={`Effective N = ${valuation.effectiveAssets.toFixed(2)}`}
          tooltip="Herfindahl-Hirschman Index: sum of squared asset weights. 1.0 = single-asset concentration."
        />
      </div>

      <section className="bs-panel p-4 space-y-2 text-xs">
        <h2 className="font-display text-sm">Liquidity-adjusted NAV and liquidation waterfall</h2>
        <p>Pool-covered exit estimate ${coveredExitUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}.
          Uncovered marked exposure ${uncoveredExitUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}.
          Pool TVL is a depth proxy. Shared pools and concentrated liquidity can make aggregate exit estimates optimistic.</p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {stressed.cascadeStages.map((stage) => <div className="bs-panel-2 p-2" key={stage.stage}>
            <div>{stage.stage}</div><strong>${stage.valueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}</strong>
          </div>)}
        </div>
        <p>Price loss, depeg loss, execution cost and recoverable value use the active portfolio.
          Execution costs for assets without observed pool depth use configured fees only.</p>
      </section>
      {/* Solana Read-Only Wallet Inspector */}
      <div className="bs-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#38C7D9]" />
            <h2 className="font-display text-sm font-semibold">
              Read-Only Solana Wallet Holdings Inspector ({preferences.solanaNetwork})
            </h2>
          </div>
          <span className="text-[11px] text-[#8792A5]">
            Aggregates native SOL, SPL Token &amp; Token-2022 balances by verified mint
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={walletAddr}
            onChange={(e) => setWalletAddr(e.target.value)}
            placeholder="Enter Solana public wallet address (e.g., treasury or personal public key)..."
            className="bs-input flex-1 font-mono-num text-xs"
          />
          <button
            type="button"
            disabled={isScanningWallet}
            onClick={() => void handleAnalyzeWallet(walletAddr)}
            className="bs-btn-gold text-xs whitespace-nowrap"
          >
            {isScanningWallet ? "Querying Solana RPC..." : "Retrieve On-Chain Holdings"}
          </button>
        </div>

        {walletStatus && (
          <div className="text-xs text-[#FF5263] bg-[#FF5263]/10 border border-[#FF5263]/30 p-2 rounded">
            {walletStatus}
          </div>
        )}

        {walletResult && (
          <div className="bs-panel-2 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#F1F4F8]">
                  Total Priced Wallet Value:{" "}
                  <span className="font-mono-num text-[#40CB95]">
                    ${walletResult.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="text-[11px] text-[#8792A5]">{walletResult.coverageNote}</div>
              </div>
              <button
                type="button"
                onClick={() => void importWalletAsPortfolio(walletResult)}
                className="bs-btn-gold text-xs"
              >
                Import Wallet as Active Portfolio
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[10px] uppercase text-[#40CB95] font-semibold mb-1">
                  Priced Balances ({walletResult.pricedHoldings.length})
                </div>
                <div className="space-y-1 max-h-44 overflow-y-auto">
                  {walletResult.pricedHoldings.map((h) => (
                    <div
                      key={h.mint}
                      className="flex items-center justify-between bg-[#0B0E14] px-2.5 py-1.5 rounded border border-[#28313E]"
                    >
                      <span>
                        <span className="font-semibold">{h.symbol}</span>{" "}
                        <span className="text-[10px] text-[#8792A5]">({h.tokenProgram})</span>
                      </span>
                      <span className="font-mono-num">
                        {h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })} ·{" "}
                        <span className="text-[#40CB95]">
                          ${(h.valueUsd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase text-[#D4AE63] font-semibold mb-1">
                  Unpriced / Unsupported Mints ({walletResult.unpricedHoldings.length})
                </div>
                <div className="space-y-1 max-h-44 overflow-y-auto">
                  {walletResult.unpricedHoldings.length === 0 ? (
                    <div className="text-[#8792A5] text-[11px]">None detected.</div>
                  ) : (
                    walletResult.unpricedHoldings.map((h) => (
                      <div
                        key={h.mint}
                        className="flex items-center justify-between bg-[#0B0E14] px-2.5 py-1.5 rounded border border-[#28313E]"
                      >
                        <span className="font-mono-num text-[11px] truncate max-w-[160px]" title={h.mint}>
                          {h.mint}
                        </span>
                        <span className="font-mono-num text-[#D4AE63]">
                          {h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })} (Unpriced)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Saved Portfolios Switcher + New/Import Controls */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bs-panel p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold">Saved Portfolios ({portfolios.length})</h2>
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {portfolios.map((p) => {
              const active = p.id === portfolio.id;
              return (
                <div
                  key={p.id}
                  className={`p-2.5 rounded border flex items-center justify-between gap-2 ${
                    active ? "bg-[#171D27] border-[#D4AE63]" : "bg-[#0B0E14] border-[#28313E]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActivePortfolioId(p.id)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="text-xs font-medium text-[#F1F4F8] truncate">{p.name}</div>
                    <div className="text-[10px] text-[#8792A5]">
                      {p.kind.toUpperCase()} · {p.positions.length} assets
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void duplicatePortfolio(p.id)}
                      title="Duplicate portfolio"
                      className="p-1 text-[#8792A5] hover:text-[#38C7D9]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deletePortfolio(p.id)}
                      title="Delete portfolio"
                      className="p-1 text-[#8792A5] hover:text-[#FF5263]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreatePortfolio} className="pt-2 border-t border-[#28313E] space-y-2">
            <div className="text-[11px] font-semibold uppercase text-[#8792A5]">
              Create New Portfolio
            </div>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Portfolio name..."
              className="bs-input w-full text-xs"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={newCapital}
                onChange={(e) => setNewCapital(e.target.value)}
                placeholder="Capital USD"
                className="bs-input flex-1 font-mono-num text-xs"
              />
              <button type="submit" className="bs-btn-gold text-xs">
                Create
              </button>
            </div>
          </form>

          <div className="pt-2 border-t border-[#28313E] flex flex-wrap gap-2">
            <label className="bs-btn-ghost text-xs flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Import CSV/JSON</span>
              <input type="file" accept=".csv,.json" onChange={handleFileImport} className="hidden" />
            </label>
            <button
              type="button"
              onClick={handleExportJson}
              className="bs-btn-ghost text-xs flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>
          {importError && <div role="alert" className="text-xs text-[#FF5263]">{importError}</div>}
        </div>

        {/* Active Portfolio Editor & Reconciled Holdings Table */}
        <div className="lg:col-span-8 bs-panel p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#F1F4F8]">
                {portfolio.name}
              </h2>
              <span className="text-[11px] text-[#8792A5]">
                Classification:{" "}
                <strong className="text-[#D4AE63]">
                  {portfolio.kind === "wallet"
                    ? "On-Chain Wallet Holdings"
                    : "Hypothetical / Manual Allocation"}
                </strong>
                {metrics ? ` · 90d Vol: ${(metrics.annualizedVolatility * 100).toFixed(1)}%` : ""}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="text-[#8792A5]">Capital $</label>
              <input
                type="number"
                min={0}
                value={portfolio.capitalUsd}
                onChange={(e) =>
                  void upsertPortfolio({
                    ...portfolio,
                    capitalUsd: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="bs-input w-24 font-mono-num text-xs"
              />
              <label className="text-[#8792A5]">Cash $</label>
              <input
                type="number"
                min={0}
                value={portfolio.cashUsd}
                onChange={(e) =>
                  void upsertPortfolio({
                    ...portfolio,
                    cashUsd: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="bs-input w-24 font-mono-num text-xs"
              />
              <select
                aria-label="Rebalancing Assumption"
                value={portfolio.rebalancingMode}
                onChange={(e) =>
                  void upsertPortfolio({
                    ...portfolio,
                    rebalancingMode: e.target.value as RebalancingMode,
                  })
                }
                className="bs-input text-xs"
              >
                <option value="fixed_holdings">Fixed Holdings</option>
                <option value="constant_weight">Constant Weight</option>
                <option value="periodic_monthly">Periodic Monthly Rebalance</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#28313E] rounded">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E]">
                <tr>
                  <th className="p-2.5">Asset</th>
                  <th className="p-2.5">Mode</th>
                  <th className="p-2.5 text-right">Qty / Weight</th>
                  <th className="p-2.5 text-right">Spot Price</th>
                  <th className="p-2.5 text-right">Value (USD)</th>
                  <th className="p-2.5 text-right">Actual Weight</th>
                  <th className="p-2.5 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#28313E]/60">
                {valuation.rows.map((row) => {
                  const pos = portfolio.positions.find((p) => p.id === row.positionId)!;
                  return (
                    <tr key={row.positionId}>
                      <td className="p-2.5">
                        <div className="font-semibold text-[#F1F4F8]">{row.symbol}</div>
                        <div className="text-[10px] text-[#8792A5]">{row.assetClass}</div>
                      </td>
                      <td className="p-2.5">
                        <select
                          value={pos.inputMode}
                          onChange={(e) =>
                            void upsertPortfolio({
                              ...portfolio,
                              positions: portfolio.positions.map((item) =>
                                item.id === pos.id
                                  ? { ...item, inputMode: e.target.value as "quantity" | "weight" }
                                  : item
                              ),
                            })
                          }
                          className="bs-input text-[11px] py-0.5 px-1.5"
                        >
                          <option value="weight">Weight</option>
                          <option value="quantity">Quantity</option>
                        </select>
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={pos.inputMode === "weight" ? pos.targetWeight : pos.quantity}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            void upsertPortfolio({
                              ...portfolio,
                              positions: portfolio.positions.map((item) =>
                                item.id === pos.id
                                  ? pos.inputMode === "weight"
                                    ? { ...item, targetWeight: Math.min(1, val) }
                                    : { ...item, quantity: val }
                                  : item
                              ),
                            });
                          }}
                          className="bs-input w-24 text-right font-mono-num text-xs py-0.5"
                        />
                      </td>
                      <td className="p-2.5 text-right font-mono-num">
                        {row.priceUsd !== null
                          ? `$${row.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })}`
                          : "Unpriced"}
                      </td>
                      <td className="p-2.5 text-right font-mono-num text-[#F1F4F8]">
                        ${row.valueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                      </td>
                      <td className="p-2.5 text-right font-mono-num text-[#38C7D9]">
                        {(row.weight * 100).toFixed(2)}%
                      </td>
                      <td className="p-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void upsertPortfolio({
                              ...portfolio,
                              positions: portfolio.positions.filter((i) => i.id !== pos.id),
                            })
                          }
                          className="text-[#8792A5] hover:text-[#FF5263]"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Add Asset Row */}
          <form onSubmit={handleAddPosition} className="grid sm:grid-cols-6 gap-2 pt-2 border-t border-[#28313E]">
            <input
              type="text"
              value={addAssetId}
              onChange={(e) => setAddAssetId(e.target.value)}
              placeholder="CoinGecko id (e.g. ethereum)"
              className="bs-input text-xs sm:col-span-2"
            />
            <input
              type="text"
              value={addSymbol}
              onChange={(e) => setAddSymbol(e.target.value)}
              placeholder="Symbol"
              className="bs-input text-xs"
            />
            <select
              value={addClass}
              onChange={(e) => setAddClass(e.target.value as AssetClass)}
              className="bs-input text-xs"
            >
              <option value="major">major</option>
              <option value="solana">solana</option>
              <option value="stablecoin">stablecoin</option>
              <option value="long_tail">long_tail</option>
              <option value="tokenized">tokenized</option>
            </select>
            <div className="flex gap-1">
              <select
                value={addMode}
                onChange={(e) => setAddMode(e.target.value as "quantity" | "weight")}
                className="bs-input text-xs w-20"
              >
                <option value="weight">Wt</option>
                <option value="quantity">Qty</option>
              </select>
              <input
                type="number"
                step="any"
                min={0}
                value={addMode === "weight" ? addWeight : addQty}
                onChange={(e) =>
                  addMode === "weight" ? setAddWeight(e.target.value) : setAddQty(e.target.value)
                }
                className="bs-input text-xs font-mono-num w-full"
              />
            </div>
            <button type="submit" className="bs-btn-gold text-xs flex items-center justify-center gap-1">
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>

          {/* Portfolio Comparison Strip */}
          {portfolios.length >= 2 && (
            <div className="pt-3 border-t border-[#28313E] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-[#8792A5]">Compare with:</span>
                <select
                  value={comparePortfolioId}
                  onChange={(e) => setComparePortfolioId(e.target.value)}
                  className="bs-input text-xs"
                >
                  <option value="">Select second portfolio</option>
                  {portfolios
                    .filter((p) => p.id !== portfolio.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>
              {comparedValuation && (
                <div className="font-mono-num text-[#38C7D9]">
                  Delta Value: $
                  {(
                    valuation.totalPricedValueUsd - comparedValuation.totalPricedValueUsd
                  ).toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
                  | HHI {valuation.hhiConcentration.toFixed(3)} vs{" "}
                  {comparedValuation.hhiConcentration.toFixed(3)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </TerminalShell>
  );
}

export default function PortfolioCommandPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[#8792A5]">Loading Portfolio Command Center...</div>}>
      <PortfolioCommandInner />
    </Suspense>
  );
}
