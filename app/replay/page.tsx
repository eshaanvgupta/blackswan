"use client";

import React, { useMemo, useState } from "react";
import { Pause, Play } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MetricCard } from "@/components/ui/MetricCard";
import {
  HISTORICAL_CRISIS_WINDOWS,
  runHistoricalReplay,
  type HistoricalReplayResult,
} from "@/lib/scenarios/historical-replay";
import type { PricePoint } from "@/lib/types";

export default function HistoricalReplayPage() {
  const { portfolio, valuation } = usePortfolioData(90);

  const [selectedWindowId, setSelectedWindowId] = useState("aug_2024");
  const [startDate, setStartDate] = useState("2024-07-25");
  const [endDate, setEndDate] = useState("2024-09-15");
  const [feeBps, setFeeBps] = useState(10);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replay, setReplay] = useState<HistoricalReplayResult | null>(null);
  const [playbackIdx, setPlaybackIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const selectWindow = (id: string) => {
    setSelectedWindowId(id);
    const w = HISTORICAL_CRISIS_WINDOWS.find((item) => item.id === id);
    if (w) {
      setStartDate(w.startDate);
      setEndDate(w.endDate);
    }
  };

  const handleRunReplay = async () => {
    setError(null);
    setIsLoading(true);
    setIsPlaying(false);
    try {
      const fromSec = Math.floor(Date.parse(`${startDate}T00:00:00Z`) / 1000);
      const toSec = Math.floor(Date.parse(`${endDate}T23:59:59Z`) / 1000);
      if (!Number.isFinite(fromSec) || !Number.isFinite(toSec) || toSec <= fromSec) {
        throw new Error("Invalid start/end dates.");
      }

      const pricedRows = valuation.rows.filter((r) => r.isPriced && r.weight > 0);
      const ids = Array.from(new Set([...pricedRows.map((r) => r.assetId), "bitcoin"]));
      const seriesByAsset: Record<string, PricePoint[]> = {};
      const entitlementErrors: string[] = [];

      for (const id of ids) {
        const res = await fetch(
          `/api/cg/history?id=${encodeURIComponent(id)}&type=range&from=${fromSec}&to=${toSec}`
        );
        if (res.status === 401 || res.status === 403) {
          const errJson = await res.json().catch(() => ({}));
          entitlementErrors.push(errJson.error || "CoinGecko Analyst Plan required for >365d history.");
          break;
        }
        if (res.ok) {
          const json = (await res.json()) as { points: PricePoint[] };
          seriesByAsset[id] = json.points;
        }
      }

      if (entitlementErrors.length > 0) {
        throw new Error(
          `${entitlementErrors[0]} Try a window within the past 365 days or configure COINGECKO_API_KEY (Analyst Plan) in .env.local.`
        );
      }

      const result = runHistoricalReplay({
        seriesByAsset,
        assetIds: pricedRows.map((r) => r.assetId),
        symbols: pricedRows.map((r) => r.symbol),
        weights: pricedRows.map((r) => r.weight),
        initialCapitalUsd: valuation.totalPricedValueUsd || portfolio.capitalUsd || 100_000,
        startDate,
        endDate,
        benchmarkSeries: seriesByAsset.bitcoin,
        feeBps,
      });
      setReplay(result);
      setPlaybackIdx(result.timeline.length > 0 ? result.timeline.length - 1 : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run historical replay");
    } finally {
      setIsLoading(false);
    }
  };

  React.useEffect(() => {
    if (!isPlaying || !replay || replay.timeline.length === 0) return;
    const timer = setInterval(() => {
      setPlaybackIdx((prev) => {
        const cur = prev ?? 0;
        if (cur >= replay.timeline.length - 1) {
          setIsPlaying(false);
          return cur;
        }
        return cur + 1;
      });
    }, 180);
    return () => clearInterval(timer);
  }, [isPlaying, replay]);

  const visibleTimeline = useMemo(() => {
    if (!replay) return [];
    const end = playbackIdx !== null ? playbackIdx + 1 : replay.timeline.length;
    return replay.timeline.slice(0, end);
  }, [replay, playbackIdx]);

  const replayChartOption = useMemo(() => {
    return {
      grid: { left: 56, right: 20, top: 28, bottom: 32 },
      tooltip: { trigger: "axis" as const, backgroundColor: "#10141B", borderColor: "#28313E" },
      legend: { textStyle: { color: "#8792A5" }, top: 0 },
      xAxis: {
        type: "category" as const,
        data: visibleTimeline.map((p) => p.dateStr),
      },
      yAxis: {
        type: "value" as const,
        axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "Portfolio Return",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#D4AE63", width: 2 },
          data: visibleTimeline.map((p) => Number(p.portfolioReturnPct.toFixed(4))),
        },
        {
          name: "BTC Benchmark Return",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#38C7D9", width: 1.5, type: "dashed" as const },
          data: visibleTimeline.map((p) =>
            p.benchmarkReturnPct !== null ? Number(p.benchmarkReturnPct.toFixed(4)) : null
          ),
        },
        {
          name: "Drawdown",
          type: "line" as const,
          showSymbol: false,
          lineStyle: { color: "#FF5263", width: 1.5 },
          areaStyle: { color: "rgba(255,82,99,0.12)" },
          data: visibleTimeline.map((p) => Number(p.drawdownPct.toFixed(4))),
        },
      ],
    };
  }, [visibleTimeline]);

  const activePoint = visibleTimeline[visibleTimeline.length - 1] ?? null;

  return (
    <TerminalShell
      title="Historical Crisis Replay"
      subtitle="Retrospective CoinGecko crisis timeline playback with pre-launch asset detection and survivorship disclosure"
    >
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bs-panel p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold">Crisis Event Window</h2>
          <div className="space-y-1.5">
            {HISTORICAL_CRISIS_WINDOWS.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => selectWindow(w.id)}
                className={`w-full text-left p-2.5 rounded border text-xs cursor-pointer ${
                  selectedWindowId === w.id
                    ? "bg-[#171D27] border-[#D4AE63] text-[#F1F4F8]"
                    : "bg-[#0B0E14] border-[#28313E] text-[#8792A5] hover:text-[#F1F4F8]"
                }`}
              >
                <div className="font-semibold">{w.name}</div>
                <div className="text-[10px] font-mono-num text-[#38C7D9]">
                  {w.startDate} → {w.endDate}
                </div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#28313E]">
            <div>
              <label className="text-[10px] text-[#8792A5]">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="bs-input w-full font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#8792A5]">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="bs-input w-full font-mono-num text-xs"
              />
            </div>
            <div className="col-span-2">
              <label className="text-[10px] text-[#8792A5]">Entry Fee (bps)</label>
              <input
                type="number"
                value={feeBps}
                onChange={(e) => setFeeBps(Math.max(0, Number(e.target.value) || 0))}
                className="bs-input w-full font-mono-num text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleRunReplay()}
            className="bs-btn-gold w-full py-2"
          >
            {isLoading ? "Retrieving Historical Series..." : "Replay Historical Crisis"}
          </button>

          {error && (
            <div className="text-xs text-[#FF5263] bg-[#FF5263]/10 border border-[#FF5263]/30 p-2 rounded">
              {error}
            </div>
          )}
        </div>

        <div className="lg:col-span-8 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricCard
              label="Total Replay Return"
              value={replay ? `${(replay.totalReturnPct * 100).toFixed(2)}%` : "—"}
              tone={(replay?.totalReturnPct ?? 0) >= 0 ? "positive" : "risk"}
            />
            <MetricCard
              label="Max Window Drawdown"
              value={replay ? `-${(replay.maxDrawdownPct * 100).toFixed(2)}%` : "—"}
              tone="risk"
            />
            <MetricCard
              label="Recovery Days"
              value={
                replay
                  ? replay.recoveryDays !== null
                    ? `${replay.recoveryDays}d`
                    : "Unrecovered in window"
                  : "—"
              }
              tone="gold"
            />
            <MetricCard
              label="Benchmark (BTC)"
              value={
                replay?.benchmarkReturnPct !== null && replay
                  ? `${(replay.benchmarkReturnPct * 100).toFixed(2)}%`
                  : "—"
              }
              tone="cyan"
            />
          </div>

          <div className="bs-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold">
                Replay Trajectory {activePoint ? `· ${activePoint.dateStr}` : ""}
              </h2>
              {replay && replay.timeline.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPlaying && (playbackIdx ?? 0) >= replay.timeline.length - 1) {
                        setPlaybackIdx(0);
                      }
                      setIsPlaying(!isPlaying);
                    }}
                    className="bs-btn-ghost text-xs flex items-center gap-1 py-1"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? "Pause" : "Playback"}</span>
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, replay.timeline.length - 1)}
                    value={playbackIdx ?? replay.timeline.length - 1}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setPlaybackIdx(Number(e.target.value));
                    }}
                    className="w-36"
                  />
                </div>
              )}
            </div>

            <EChartBox option={replayChartOption} height={260} ariaLabel="Historical crisis replay chart" />

            {replay && (
              <div className="space-y-2 text-xs">
                {replay.excludedAssets.length > 0 && (
                  <div className="bs-panel-2 p-2.5 border border-[#D4AE63]/40 text-[#D4AE63]">
                    <strong>Pre-Launch / Missing Assets Excluded:</strong>{" "}
                    {replay.excludedAssets.map((a) => `${a.symbol} (${a.reason})`).join(" · ")}
                  </div>
                )}
                <div className="text-[11px] text-[#8792A5]">
                  {replay.disclosures.join(" ")}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </TerminalShell>
  );
}
