"use client";

import React from "react";
import { HelpCircle } from "lucide-react";
import type { FreshnessState } from "@/lib/types";

export function FreshnessBadge({
  freshness,
  source,
  timestamp,
}: {
  freshness: FreshnessState;
  source?: string;
  timestamp?: number | null;
}) {
  const styles: Record<FreshnessState, string> = {
    live: "text-[#40CB95] border-[#40CB95]/40 bg-[#40CB95]/10",
    cached: "text-[#38C7D9] border-[#38C7D9]/40 bg-[#38C7D9]/10",
    historical: "text-[#D4AE63] border-[#D4AE63]/40 bg-[#D4AE63]/10",
    stale: "text-[#FF5263] border-[#FF5263]/40 bg-[#FF5263]/10",
  };
  return (
    <span
      title={
        timestamp
          ? `Source: ${source ?? "CoinGecko"} · Retrieved ${new Date(timestamp).toISOString()}`
          : source
      }
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono-num uppercase ${styles[freshness]}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {freshness}
      {source ? ` · ${source.replace("_", " ")}` : ""}
    </span>
  );
}

export function MetricCard({
  label,
  value,
  subvalue,
  tone = "neutral",
  tooltip,
}: {
  label: string;
  value: string;
  subvalue?: string;
  tone?: "neutral" | "gold" | "cyan" | "positive" | "risk";
  tooltip?: string;
}) {
  const colorMap = {
    neutral: "text-[#F1F4F8]",
    gold: "text-[#D4AE63]",
    cyan: "text-[#38C7D9]",
    positive: "text-[#40CB95]",
    risk: "text-[#FF5263]",
  };
  return (
    <div className="bs-panel p-3.5 space-y-1">
      <div className="flex items-center justify-between gap-1 text-[11px] text-[#8792A5] uppercase tracking-wider">
        <span className="truncate">{label}</span>
        {tooltip && (
          <span title={tooltip} className="cursor-help text-[#8792A5] hover:text-[#38C7D9]">
            <HelpCircle className="w-3.5 h-3.5" />
          </span>
        )}
      </div>
      <div className={`font-mono-num text-lg sm:text-xl font-semibold ${colorMap[tone]}`}>
        {value}
      </div>
      {subvalue && <div className="text-[11px] text-[#8792A5] truncate">{subvalue}</div>}
    </div>
  );
}
