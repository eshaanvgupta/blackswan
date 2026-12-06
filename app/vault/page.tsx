"use client";

import React, { useState } from "react";
import { CheckCircle2, Download, FileText, ShieldCheck, Trash2, Upload } from "lucide-react";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { useSolanaWallet } from "@/components/wallet/WalletProvider";
import {
  createRiskReportRecord,
  exportReportToCsv,
  exportReportToPdfBlob,
  METHODOLOGY_VERSION,
  verifyRiskReportHash,
} from "@/lib/reports/report-engine";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { RiskReportRecordSchema } from "@/lib/validation/schemas";
import type { RiskReportRecord } from "@/lib/types";

export default function RiskVaultPage() {
  const { portfolio, valuation, metrics } = usePortfolioData(90);
  const crisisRuns = useWorkspaceStore((s) => s.crisisRuns);
  const latestMonteCarlo = useWorkspaceStore((s) => s.monteCarloRuns.find((r) => r.portfolioId === portfolio.id)?.result ?? null);
  const latestOptimization = useWorkspaceStore((s) => s.optimizationRuns.find((r) => r.portfolioId === portfolio.id)?.result ?? null);
  const reports = useWorkspaceStore((s) => s.reports);
  const saveReportRecord = useWorkspaceStore((s) => s.saveReportRecord);
  const deleteReportRecord = useWorkspaceStore((s) => s.deleteReportRecord);

  const { connectedAddress, signAndAttestDevnetProof } = useSolanaWallet();

  const [reportTitle, setReportTitle] = useState("Institutional Portfolio Risk Assessment");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [verifyTxSig, setVerifyTxSig] = useState("");
  const [verifyExpectedHash, setVerifyExpectedHash] = useState("");
  const [verifyOutcome, setVerifyOutcome] = useState<{
    verified: boolean;
    detail: string;
    explorerUrl?: string;
  } | null>(null);
  const [attestingId, setAttestingId] = useState<string | null>(null);

  const handleGenerateReport = async () => {
    const matchedCrisis = crisisRuns.find((c) => c.portfolioId === portfolio.id) ?? null;
    const datasetFingerprint = `${portfolio.id}:${valuation.rows.length}:${metrics?.observationsAligned ?? 0}:${Date.now()}`;

    const record = await createRiskReportRecord({
      id: `rep-${Date.now()}`,
      title: reportTitle.trim() || "Portfolio Risk Report",
      createdAt: Date.now(),
      methodologyVersion: METHODOLOGY_VERSION,
      portfolio,
      valuation,
      metrics,
      crisisResult: matchedCrisis,
      monteCarloResult: latestMonteCarlo,
      optimizationResult: latestOptimization,
      dataReferences: [...valuation.rows.flatMap((row) => row.attribution ? [row.attribution] : []),
        {
          assetId: portfolio.id,
          source: "computed",
          retrievedAt: Date.now(),
          observationAt: Date.now(),
          currency: "usd",
          freshness: "live",
        },
      ],
      datasetFingerprint,
    });

    await saveReportRecord(record);
    setStatusMessage(`Generated & stored report SHA-256 ${record.sha256.slice(0, 16)}…`);
  };

  const handleExportJson = (rec: RiskReportRecord) => {
    const blob = new Blob([JSON.stringify(rec, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${rec.payload.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = (rec: RiskReportRecord) => {
    const csv = exportReportToCsv(rec);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${rec.payload.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = (rec: RiskReportRecord) => {
    const blob = exportReportToPdfBlob(rec);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${rec.payload.id}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportReport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error("Report exceeds the 5 MB import limit.");
      const parsed = RiskReportRecordSchema.parse(JSON.parse(await file.text()));
      if (!parsed.payload || !parsed.sha256) {
        throw new Error("Invalid BLACKSWAN report JSON format.");
      }
      const check = await verifyRiskReportHash(parsed);
      if (!check.matchesStoredHash) throw new Error("Report rejected because its SHA-256 hash does not match its contents.");
      await saveReportRecord(parsed);
      setStatusMessage(
        check.matchesStoredHash
          ? `Imported & SHA-256 verified (${check.recalculatedSha256.slice(0, 16)}…).`
          : `WARNING: Imported report hash mismatch! Stored ${parsed.sha256.slice(0, 12)} vs Recalculated ${check.recalculatedSha256.slice(0, 12)}`
      );
      setVerifyExpectedHash(check.recalculatedSha256);
      if (parsed.attestation?.signature) {
        setVerifyTxSig(parsed.attestation.signature);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Failed to import report");
    }
  };

  const handleAttestDevnet = async (rec: RiskReportRecord) => {
    setAttestingId(rec.payload.id);
    setStatusMessage(null);
    try {
      const check = await verifyRiskReportHash(rec);
      if (!check.matchesStoredHash) throw new Error("Invalid report hash. Attestation refused.");
      const attestation = await signAndAttestDevnetProof({
        reportId: rec.payload.id,
        sha256: rec.sha256,
        methodologyVersion: rec.payload.methodologyVersion,
      });
      await saveReportRecord({ ...rec, attestation });
      setVerifyTxSig(attestation.signature);
      setVerifyExpectedHash(rec.sha256);
      setStatusMessage(`Attested SHA-256 on Solana Devnet: ${attestation.signature}`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Devnet attestation failed or cancelled");
    } finally {
      setAttestingId(null);
    }
  };

  const handleVerifyOnChain = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyOutcome(null);
    const qs = new URLSearchParams({
      signature: verifyTxSig.trim(),
      network: "devnet",
    });
    qs.set("expectedSha256", verifyExpectedHash.trim());
    try {
      const res = await fetch(`/api/solana/verify-proof?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Verification query failed");
      setVerifyOutcome({
        verified: Boolean(json.verified),
        detail: json.verified
          ? `Verified on Solana Devnet (Slot ${json.slot}). ${json.disclosure}`
          : `Memo mismatch or transaction failed: ${json.matchedMemo ?? "No matching memo"}`,
        explorerUrl: json.explorerUrl,
      });
    } catch (err) {
      setVerifyOutcome({
        verified: false,
        detail: err instanceof Error ? err.message : "Verification error",
      });
    }
  };

  return (
    <TerminalShell
      title="Risk Vault & BLACKSWAN Risk Proof"
      subtitle="Persistent report archive, CSV/JSON/PDF institutional exports, SHA-256 canonical verification & optional Solana Devnet attestation"
    >
      {/* Report Generator + Import */}
      <div className="bs-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold">Generate Verifiable Risk Report</h2>
          <label className="bs-btn-ghost text-xs flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Import &amp; Verify JSON Report</span>
            <input type="file" accept=".json" onChange={handleImportReport} className="hidden" />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={reportTitle}
            onChange={(e) => setReportTitle(e.target.value)}
            placeholder="Report title..."
            className="bs-input flex-1 text-xs"
          />
          <button type="button" onClick={() => void handleGenerateReport()} className="bs-btn-gold text-xs flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5" />
            <span>Generate &amp; Save Report</span>
          </button>
        </div>

        <p className="text-[11px] text-[#8792A5]">
          Canonical SHA-256 is computed over the full report payload locally. Optional Solana Devnet
          attestation writes ONLY the SHA-256 hash and methodology version to SPL Memo — never
          portfolio holdings or balances. On-chain inclusion proves timestamped content match, not
          financial correctness.
        </p>

        {statusMessage && (
          <div className="text-xs text-[#38C7D9] bg-[#38C7D9]/10 border border-[#38C7D9]/30 p-2 rounded font-mono-num">
            {statusMessage}
          </div>
        )}
      </div>

      {/* Saved Reports Archive */}
      <div className="space-y-3">
        {reports.length === 0 ? (
          <div className="bs-panel p-6 text-center text-xs text-[#8792A5]">
            No reports archived yet. Click &ldquo;Generate &amp; Save Report&rdquo; above to create
            your first verifiable report.
          </div>
        ) : (
          reports.map((rec) => (
            <div key={rec.payload.id} className="bs-panel p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-semibold text-[#F1F4F8]">
                      {rec.payload.title}
                    </h3>
                    {rec.attestation && (
                      <a
                        href={rec.attestation.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#40CB95]/15 border border-[#40CB95]/50 text-[#40CB95] text-[10px] font-mono-num"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Devnet Attested</span>
                      </a>
                    )}
                  </div>
                  <div className="text-[11px] text-[#8792A5]">
                    {rec.payload.portfolio.name} · Value: $
                    {rec.payload.valuation.totalPricedValueUsd.toLocaleString("en-US", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    · {new Date(rec.payload.createdAt).toLocaleString()}
                  </div>
                  <div className="font-mono-num text-[11px] text-[#D4AE63] break-all">
                    SHA-256: {rec.sha256}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => handleExportCsv(rec)} className="bs-btn-ghost text-xs flex items-center gap-1">
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  <button type="button" onClick={() => handleExportJson(rec)} className="bs-btn-ghost text-xs flex items-center gap-1">
                    <Download className="w-3 h-3" />
                    <span>JSON</span>
                  </button>
                  <button type="button" onClick={() => handleExportPdf(rec)} className="bs-btn-ghost text-xs flex items-center gap-1">
                    <Download className="w-3 h-3" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={!connectedAddress || attestingId === rec.payload.id}
                    title={
                      connectedAddress
                        ? "Submit SHA-256 Memo on Solana Devnet"
                        : "Connect wallet in top bar to attest on Devnet"
                    }
                    onClick={() => void handleAttestDevnet(rec)}
                    className="bs-btn-gold text-xs flex items-center gap-1"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>
                      {attestingId === rec.payload.id ? "Signing..." : "Attest Devnet"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteReportRecord(rec.payload.id)}
                    className="bs-btn-ghost text-xs text-[#FF5263]"
                    aria-label="Delete report"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* On-Chain Solana Devnet Verifier */}
      <form onSubmit={handleVerifyOnChain} className="bs-panel p-4 space-y-3">
        <h2 className="font-display text-sm font-semibold">
          Verify BLACKSWAN Risk Proof on Solana Devnet
        </h2>
        <div className="grid sm:grid-cols-2 gap-2 text-xs">
          <input
            type="text"
            value={verifyTxSig}
            onChange={(e) => setVerifyTxSig(e.target.value)}
            placeholder="Solana Devnet transaction signature..."
            className="bs-input font-mono-num"
          />
          <input
            type="text"
            value={verifyExpectedHash}
            onChange={(e) => setVerifyExpectedHash(e.target.value)}
            placeholder="Expected report SHA-256 hex (required)..."
            required
            pattern="[a-fA-F0-9]{64}"
            className="bs-input font-mono-num"
          />
        </div>
        <button type="submit" className="bs-btn-ghost text-xs">
          Verify Transaction Memo on Devnet RPC
        </button>

        {verifyOutcome && (
          <div
            className={`p-3 rounded border text-xs ${
              verifyOutcome.verified
                ? "bg-[#40CB95]/10 border-[#40CB95]/40 text-[#40CB95]"
                : "bg-[#FF5263]/10 border-[#FF5263]/40 text-[#FF5263]"
            }`}
          >
            <div>{verifyOutcome.detail}</div>
            {verifyOutcome.explorerUrl && (
              <a
                href={verifyOutcome.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="underline text-[#38C7D9] mt-1 inline-block"
              >
                Inspect on Solana Explorer (Devnet)
              </a>
            )}
          </div>
        )}
      </form>
    </TerminalShell>
  );
}
