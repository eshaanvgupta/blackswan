"use client";

import React, { useMemo, useState } from "react";
import { Download, Plus, Trash2 } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { analyzeTreasury } from "@/lib/treasury/treasury-engine";
import type { TreasuryLiability } from "@/lib/types";

export default function TreasuryManagementPage() {
  const { portfolio, valuation } = usePortfolioData(90, { includeHistory: false });
  const liabilities = useWorkspaceStore((s) => s.treasuryLiabilities);
  const setTreasuryLiabilities = useWorkspaceStore((s) => s.setTreasuryLiabilities);

  const [expectedWithdrawalUsd, setExpectedWithdrawalUsd] = useState(25_000);
  const [newLabel, setNewLabel] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [recurrence, setRecurrence] = useState<"once" | "monthly">("monthly");
  const [direction, setDirection] = useState<"expense" | "funding" | "withdrawal">("expense");
  const [newMonthly, setNewMonthly] = useState("5000");
  const [newCat, setNewCat] = useState<TreasuryLiability["category"]>("payroll");

  const report = useMemo(
    () =>
      analyzeTreasury({
        valuation,
        liabilities,
        expectedNearTermWithdrawalUsd: expectedWithdrawalUsd,
        portfolioName: portfolio.name,
      }),
    [valuation, liabilities, expectedWithdrawalUsd, portfolio.name]
  );

  const runwayChartOption = useMemo(() => {
    const scenarios = ["Base MTM", "Stablecoin Only", "Bitcoin Collapse", "BLACKSWAN PROTOCOL"];
    const values = [
      report.baseRunwayMonths ?? 0,
      report.stablecoinRunwayMonths ?? 0,
      report.bearRunwayMonths ?? 0,
      report.blackSwanRunwayMonths ?? 0,
    ];
    return {
      grid: { left: 50, right: 20, top: 24, bottom: 28 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      xAxis: { type: "category" as const, data: scenarios },
      yAxis: {
        type: "value" as const,
        name: "Months",
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "Runway (Months)",
          type: "bar" as const,
          barWidth: "44%",
          data: values.map((v, i) => ({
            value: Number(v.toFixed(1)),
            itemStyle: {
              color: i === 0 ? "#38C7D9" : i === 1 ? "#40CB95" : i === 2 ? "#D4AE63" : "#FF5263",
            },
          })),
        },
      ],
    };
  }, [report]);

  const handleAddLiability = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    await setTreasuryLiabilities([
      ...liabilities,
      {
        id: `liab-${Date.now()}`,
        label: newLabel.trim(),
        monthlyUsd: Math.max(0, Number(newMonthly) || 0),
        category: newCat,
        dueDate: dueDate || undefined, recurrence, direction,
      },
    ]);
    setNewLabel("");
  };

  const handleExport = () => {
    const blob = new Blob(
      [JSON.stringify({ generatedAt: Date.now(), report, liabilities }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `blackswan-treasury-${portfolio.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <TerminalShell
      title="Treasury Management"
      subtitle="DAO & protocol treasury solvency, stablecoin runway monitoring & withdrawal shock analysis (read-only)"
    >
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <MetricCard
          label="Treasury Value"
          value={`$${report.totalValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
          tone="gold"
        />
        <MetricCard
          label="Stablecoin + Cash"
          value={`$${report.liquidStablecoinUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
          subvalue={`${(report.totalValueUsd > 0 ? (report.liquidStablecoinUsd / report.totalValueUsd) * 100 : 0).toFixed(1)}% liquid reserve`}
          tone="positive"
        />
        <MetricCard
          label="Monthly Burn"
          value={`$${report.monthlyBurnUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}/mo`}
        />
        <MetricCard
          label="Base Runway"
          value={report.baseRunwayMonths !== null ? `${report.baseRunwayMonths.toFixed(1)} mo` : "∞"}
          tone="cyan"
        />
        <MetricCard
          label="Stablecoin Runway"
          value={
            report.stablecoinRunwayMonths !== null
              ? `${report.stablecoinRunwayMonths.toFixed(1)} mo`
              : "∞"
          }
        />
        <MetricCard
          label="BLACKSWAN Runway"
          value={
            report.blackSwanRunwayMonths !== null
              ? `${report.blackSwanRunwayMonths.toFixed(1)} mo`
              : "∞"
          }
          subvalue={
            report.withdrawalShockCoverageRatio !== null
              ? `Withdrawal cov: ${report.withdrawalShockCoverageRatio.toFixed(2)}x`
              : undefined
          }
          tone={(report.blackSwanRunwayMonths ?? 99) < 6 ? "risk" : "gold"}
        />
      </div>

      <section className="bs-panel p-4 space-y-2">
        <h2>Solvency by horizon</h2>
        <p className="text-xs text-[#8792A5]">Immediately available cash is ${report.immediateCashUsd?.toLocaleString()}. Pool-backed exit estimates cover {((report.liquidityCoverageWeight ?? 0) * 100).toFixed(1)}% of marked assets. Funding entries are assumptions. Negative balances indicate a funding shortfall.</p>
        <table className="w-full text-xs"><thead><tr><th>Days</th><th>Base cash balance</th><th>Bear</th><th>BLACKSWAN</th></tr></thead>
          <tbody>{report.solvencyHorizons?.map((row) => <tr key={row.days}><td>{row.days}</td><td>${row.baseUsd.toFixed(0)}</td><td>${row.bearUsd.toFixed(0)}</td><td>${row.stressedUsd.toFixed(0)}</td></tr>)}</tbody></table>
      </section>
      {report.concentrationWarning && (
        <div className="bs-panel p-3 text-xs text-[#FF5263] border-[#FF5263]/40">
          {report.concentrationWarning}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bs-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">Scheduled Liabilities &amp; Burn</h2>
            <button type="button" onClick={handleExport} className="bs-btn-ghost text-xs flex items-center gap-1">
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>

          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {liabilities.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between bg-[#0B0E14] p-2.5 rounded border border-[#28313E] text-xs"
              >
                <div>
                  <div className="font-medium text-[#F1F4F8]">{item.label}</div>
                  <div className="text-[10px] text-[#8792A5] uppercase">{item.category}</div>
                </div>
                <div className="flex items-center gap-2 font-mono-num">
                  <span>${item.monthlyUsd.toLocaleString("en-US")}/mo</span>
                  <button
                    type="button"
                    onClick={() =>
                      void setTreasuryLiabilities(liabilities.filter((l) => l.id !== item.id))
                    }
                    className="text-[#8792A5] hover:text-[#FF5263]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddLiability} className="space-y-2 pt-2 border-t border-[#28313E]">
            <label className="text-xs">First due date<input aria-label="First due date" className="bs-input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
            <select aria-label="Cash flow recurrence" className="bs-input" value={recurrence} onChange={(e) => setRecurrence(e.target.value as typeof recurrence)}><option value="monthly">Monthly</option><option value="once">One time</option></select>
            <select aria-label="Cash flow direction" className="bs-input" value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}><option value="expense">Expenditure</option><option value="funding">Assumed funding</option><option value="withdrawal">Withdrawal</option></select>
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Liability description..."
              className="bs-input w-full text-xs"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={newMonthly}
                onChange={(e) => setNewMonthly(e.target.value)}
                placeholder="Monthly USD"
                className="bs-input w-28 font-mono-num text-xs"
              />
              <select
                value={newCat}
                onChange={(e) => setNewCat(e.target.value as TreasuryLiability["category"])}
                className="bs-input flex-1 text-xs"
              >
                <option value="payroll">payroll</option>
                <option value="grants">grants</option>
                <option value="infrastructure">infrastructure</option>
                <option value="debt_service">debt_service</option>
                <option value="other">other</option>
              </select>
              <button type="submit" className="bs-btn-gold text-xs flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </form>

          <div className="pt-2 border-t border-[#28313E] text-xs">
            <label className="text-[11px] text-[#8792A5] block mb-1">
              Expected Near-Term Withdrawal Demand ($)
            </label>
            <input
              type="number"
              min={0}
              value={expectedWithdrawalUsd}
              onChange={(e) => setExpectedWithdrawalUsd(Math.max(0, Number(e.target.value) || 0))}
              className="bs-input w-full font-mono-num"
            />
          </div>
        </div>

        <div className="lg:col-span-7 bs-panel p-4 space-y-2">
          <h2 className="font-display text-sm font-semibold">
            Liquidity Runway Stress Comparison (Months of Solvency)
          </h2>
          <EChartBox option={runwayChartOption} height={310} ariaLabel="Treasury runway chart" />
        </div>
      </div>
    </TerminalShell>
  );
}
