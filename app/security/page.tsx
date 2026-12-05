"use client";

import React, { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { isValidSolanaAddress } from "@/lib/solana/decimals";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import type { TokenSecurityReport } from "@/lib/types";

export default function TokenSecurityScannerPage() {
  const [mintInput, setMintInput] = useState("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const preferences = useWorkspaceStore((s) => s.preferences);
  const latestTokenSecurity = useWorkspaceStore((s) => s.latestTokenSecurity);
  const setLatestTokenSecurity = useWorkspaceStore((s) => s.setLatestTokenSecurity);
  const [report, setReport] = useState<TokenSecurityReport | null>(latestTokenSecurity);

  const handleScan = async (mintToScan: string) => {
    const clean = mintToScan.trim();
    if (!isValidSolanaAddress(clean)) {
      setError("Enter a valid Solana base58 mint address.");
      return;
    }
    setError(null);
    setNote(null);
    setIsScanning(true);
    try {
      const res = await fetch(
        `/api/solana/token-security?mint=${encodeURIComponent(clean)}&network=${preferences.solanaNetwork}`
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Security scan failed (${res.status})`);
      setReport(json.report as TokenSecurityReport);
      setLatestTokenSecurity(json.report as TokenSecurityReport);
      setNote(json.notes ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Token security scan failed");
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <TerminalShell
      title="Token Security Scanner"
      subtitle="Read-only Solana RPC mint/freeze/Token-2022 extension verification + holder & DEX liquidity evidence"
    >
      <div className="bs-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#D4AE63]" />
            <h2 className="font-display text-sm font-semibold">Inspect Solana Token Mint</h2>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              ["USDC", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"],
              ["PYUSD (Token-2022)", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"],
              ["JUP", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"],
              ["BONK", "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"],
            ].map(([sym, addr]) => (
              <button
                key={addr}
                type="button"
                onClick={() => {
                  setMintInput(addr!);
                  void handleScan(addr!);
                }}
                className="bs-btn-ghost text-xs py-1 px-2"
              >
                {sym}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={mintInput}
            onChange={(e) => setMintInput(e.target.value)}
            placeholder="Paste Solana SPL or Token-2022 mint address..."
            className="bs-input flex-1 font-mono-num text-xs"
          />
          <button
            type="button"
            disabled={isScanning}
            onClick={() => void handleScan(mintInput)}
            className="bs-btn-gold text-xs whitespace-nowrap"
          >
            {isScanning ? "Scanning On-Chain..." : "Scan Mint Evidence"}
          </button>
        </div>

        {error && (
          <div className="text-xs text-[#FF5263] bg-[#FF5263]/10 border border-[#FF5263]/30 p-2 rounded">
            {error}
          </div>
        )}
        {note && <div className="text-xs text-[#8792A5]">{note}</div>}
      </div>

      {report && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <MetricCard
              label="Observed Risk Index"
              value={report.compositeRiskIndex !== null ? `${report.compositeRiskIndex}/100` : "N/A"}
              subvalue={`Indicator coverage ${report.coveragePct}%`}
              tone={
                (report.compositeRiskIndex ?? 0) >= 60
                  ? "risk"
                  : (report.compositeRiskIndex ?? 0) >= 25
                    ? "gold"
                    : "positive"
              }
            />
            <MetricCard
              label="Token Program"
              value={report.tokenProgram}
              subvalue={report.decimals !== null ? `${report.decimals} decimals` : undefined}
              tone="cyan"
            />
            <MetricCard
              label="Mint Authority"
              value={report.mintAuthority === null ? "REVOKED" : "ACTIVE"}
              tone={report.mintAuthority === null ? "positive" : "risk"}
            />
            <MetricCard
              label="Freeze Authority"
              value={report.freezeAuthority === null ? "REVOKED" : "ACTIVE"}
              tone={report.freezeAuthority === null ? "positive" : "risk"}
            />
            <MetricCard
              label="Top-10 Concentration"
              value={
                report.top10ConcentrationPct !== null
                  ? `${report.top10ConcentrationPct.toFixed(1)}%`
                  : "Unavailable"
              }
            />
            <MetricCard
              label="DEX Liquidity"
              value={
                report.totalDexLiquidityUsd !== null
                  ? `$${report.totalDexLiquidityUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                  : "Unavailable"
              }
              subvalue={`${report.poolCount} pool(s)`}
            />
          </div>

          <div className="bs-panel p-3 text-xs text-[#D4AE63] border-[#D4AE63]/40">
            <strong>Methodology Disclosure:</strong> {report.disclaimer}
          </div>

          <div className="grid lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 bs-panel overflow-x-auto">
              <div className="p-3 border-b border-[#28313E] font-display text-sm font-semibold">
                Weighted Security Indicators &amp; Evidence
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E]">
                  <tr>
                    <th className="p-2.5">Indicator</th>
                    <th className="p-2.5 text-right">Weight</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Observed Value</th>
                    <th className="p-2.5">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#28313E]/60">
                  {report.indicators.map((ind) => (
                    <tr key={ind.key}>
                      <td className="p-2.5">
                        <div className="font-medium text-[#F1F4F8]">{ind.label}</div>
                        <div className="text-[10px] text-[#8792A5]">{ind.detail}</div>
                      </td>
                      <td className="p-2.5 text-right font-mono-num">
                        {(ind.weight * 100).toFixed(0)}%
                      </td>
                      <td className="p-2.5 font-mono-num uppercase">
                        <span
                          className={
                            ind.status === "pass"
                              ? "text-[#40CB95]"
                              : ind.status === "warn"
                                ? "text-[#D4AE63]"
                                : ind.status === "risk"
                                  ? "text-[#FF5263]"
                                  : "text-[#8792A5]"
                          }
                        >
                          {ind.status}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono-num">{ind.valueText}</td>
                      <td className="p-2.5 text-[11px] text-[#8792A5]">{ind.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-5 bs-panel overflow-x-auto">
              <div className="p-3 border-b border-[#28313E] font-display text-sm font-semibold">
                Largest Observed Accounts ({report.topHolders.length})
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B0E14] text-[#8792A5] text-[10px] uppercase border-b border-[#28313E]">
                  <tr>
                    <th className="p-2.5">Account</th>
                    <th className="p-2.5 text-right">Balance</th>
                    <th className="p-2.5 text-right">% Supply</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#28313E]/60 font-mono-num">
                  {report.topHolders.map((h) => (
                    <tr key={h.address}>
                      <td className="p-2.5 text-[#38C7D9]">
                        {h.address.slice(0, 8)}…{h.address.slice(-6)}
                      </td>
                      <td className="p-2.5 text-right">
                        {h.amountUi.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                      </td>
                      <td className="p-2.5 text-right">
                        {h.percentageOfSupply !== null ? `${h.percentageOfSupply.toFixed(2)}%` : "N/A"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </TerminalShell>
  );
}
