import type { PricePoint } from "@/lib/types";

export interface HistoricalCrisisWindow {
  id: string;
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  description: string;
}

export const HISTORICAL_CRISIS_WINDOWS: HistoricalCrisisWindow[] = [
  {
    id: "covid_2020",
    name: "March 2020 COVID Liquidity Crash",
    startDate: "2020-02-15",
    endDate: "2020-04-30",
    description: "Global cross-asset liquidity dash; BTC fell >50% in 48 hours on March 12.",
  },
  {
    id: "may_2021",
    name: "May 2021 Leverage Unwind",
    startDate: "2021-05-01",
    endDate: "2021-07-20",
    description: "Sharp >50% selloff driven by perpetual funding wipeouts and mining migration.",
  },
  {
    id: "terra_2022",
    name: "May 2022 Terra / LUNA Collapse",
    startDate: "2022-05-01",
    endDate: "2022-06-30",
    description: "Algorithmic stablecoin UST death spiral erasing ~$40B+ and triggering contagion.",
  },
  {
    id: "liquidity_2022",
    name: "June 2022 3AC / Celsius Liquidity Crisis",
    startDate: "2022-06-01",
    endDate: "2022-07-31",
    description: "CeFi lender freezes and forced fund liquidations across BTC, ETH, and SOL.",
  },
  {
    id: "ftx_2022",
    name: "November 2022 FTX Collapse",
    startDate: "2022-11-01",
    endDate: "2022-12-31",
    description: "Exchange insolvency triggering acute Solana ecosystem drawdown and custody shock.",
  },
  {
    id: "aug_2024",
    name: "August 2024 Global Carry Unwind",
    startDate: "2024-07-25",
    endDate: "2024-09-15",
    description: "Macro volatility spike and weekend crypto liquidation sweep.",
  },
];

export interface ReplayPoint {
  timestamp: number;
  dateStr: string;
  portfolioValueUsd: number;
  portfolioReturnPct: number;
  drawdownPct: number;
  benchmarkReturnPct: number | null;
}

export interface HistoricalReplayResult {
  startDate: string;
  endDate: string;
  includedAssets: { assetId: string; symbol: string; normalizedWeight: number; startPrice: number; endPrice: number; assetReturnPct: number }[];
  excludedAssets: { assetId: string; symbol: string; reason: string }[];
  missingDayGaps: number;
  initialCapitalUsd: number;
  finalValueUsd: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  recoveryDays: number | null;
  benchmarkReturnPct: number | null;
  timeline: ReplayPoint[];
  disclosures: string[];
}

export function runHistoricalReplay(options: {
  seriesByAsset: Record<string, PricePoint[]>;
  assetIds: string[];
  symbols: string[];
  weights: number[];
  initialCapitalUsd: number;
  startDate: string;
  endDate: string;
  benchmarkSeries?: PricePoint[];
  feeBps?: number;
}): HistoricalReplayResult {
  const startMs = Date.parse(`${options.startDate}T00:00:00Z`);
  const endMs = Date.parse(`${options.endDate}T23:59:59Z`);

  const included: { id: string; symbol: string; rawWeight: number; dayMap: Map<number, number> }[] = [];
  const excludedAssets: { assetId: string; symbol: string; reason: string }[] = [];

  for (let i = 0; i < options.assetIds.length; i++) {
    const id = options.assetIds[i]!;
    const sym = options.symbols[i] ?? id.toUpperCase();
    const w = options.weights[i] ?? 0;
    if (w <= 0) continue;

    const pts = (options.seriesByAsset[id] ?? []).filter(
      (p) => p.timestamp >= startMs && p.timestamp <= endMs && p.price > 0
    );
    const dayMap = new Map<number, number>();
    for (const p of pts) {
      const dayTs = Math.floor(p.timestamp / 86_400_000) * 86_400_000;
      dayMap.set(dayTs, p.price);
    }

    if (dayMap.size < 2) {
      excludedAssets.push({
        assetId: id,
        symbol: sym,
        reason: "Asset did not exist or lacked sufficient CoinGecko price data in this historical window.",
      });
    } else {
      included.push({ id, symbol: sym, rawWeight: w, dayMap });
    }
  }

  const disclosures = [
    "Retrospective hypothetical portfolio simulation using historical spot observations — NOT genuine past trading performance.",
    "Survivorship bias applies: delisted or collapsed tokens outside the current portfolio selection are not automatically added.",
  ];

  if (included.length === 0) {
    return {
      startDate: options.startDate,
      endDate: options.endDate,
      includedAssets: [],
      excludedAssets,
      missingDayGaps: 0,
      initialCapitalUsd: options.initialCapitalUsd,
      finalValueUsd: options.initialCapitalUsd,
      totalReturnPct: 0,
      maxDrawdownPct: 0,
      recoveryDays: null,
      benchmarkReturnPct: null,
      timeline: [],
      disclosures,
    };
  }

  // Intersect dates across all included assets
  const dayCounts = new Map<number, number>();
  for (const asset of included) {
    for (const d of asset.dayMap.keys()) {
      dayCounts.set(d, (dayCounts.get(d) ?? 0) + 1);
    }
  }
  const commonDays: number[] = [];
  let missingDayGaps = 0;
  for (const [d, cnt] of dayCounts.entries()) {
    if (cnt === included.length) commonDays.push(d);
    else missingDayGaps += 1;
  }
  commonDays.sort((a, b) => a - b);

  if (commonDays.length < 2) {
    return {
      startDate: options.startDate,
      endDate: options.endDate,
      includedAssets: [],
      excludedAssets: [
        ...excludedAssets,
        ...included.map((a) => ({
          assetId: a.id,
          symbol: a.symbol,
          reason: "Insufficient overlapping timestamps across selected assets.",
        })),
      ],
      missingDayGaps,
      initialCapitalUsd: options.initialCapitalUsd,
      finalValueUsd: options.initialCapitalUsd,
      totalReturnPct: 0,
      maxDrawdownPct: 0,
      recoveryDays: null,
      benchmarkReturnPct: null,
      timeline: [],
      disclosures,
    };
  }

  const totalRawW = included.reduce((acc, a) => acc + a.rawWeight, 0);
  const normWeights = included.map((a) => (totalRawW > 0 ? a.rawWeight / totalRawW : 1 / included.length));
  const entryFeeMult = 1 - (options.feeBps ?? 0) / 10_000;
  const startCap = options.initialCapitalUsd * entryFeeMult;

  const firstDay = commonDays[0]!;
  const lastDay = commonDays[commonDays.length - 1]!;
  const shares = included.map((a, i) => {
    const p0 = a.dayMap.get(firstDay)!;
    return (startCap * normWeights[i]!) / p0;
  });

  const bmMap = new Map<number, number>();
  if (options.benchmarkSeries) {
    for (const p of options.benchmarkSeries) {
      if (p.timestamp >= startMs && p.timestamp <= endMs && p.price > 0) {
        bmMap.set(Math.floor(p.timestamp / 86_400_000) * 86_400_000, p.price);
      }
    }
  }
  const bmStart = bmMap.get(firstDay) ?? null;

  let peak = options.initialCapitalUsd;
  let maxDd = 0;
  let peakIndex = 0;
  let troughIndex = 0;
  let recoveryDays: number | null = null;

  const timeline: ReplayPoint[] = commonDays.map((d, idx) => {
    let val = 0;
    for (let i = 0; i < included.length; i++) {
      val += shares[i]! * included[i]!.dayMap.get(d)!;
    }
    if (val >= peak) {
      if (maxDd > 0 && recoveryDays === null && idx > troughIndex) {
        recoveryDays = Math.round((d - commonDays[peakIndex]!) / 86_400_000);
      }
      peak = val;
      peakIndex = idx;
    }
    const dd = peak > 0 ? val / peak - 1 : 0;
    if (-dd > maxDd) {
      maxDd = -dd;
      troughIndex = idx;
    }
    const bmCurr = bmMap.get(d);
    const bmRet = bmStart && bmCurr ? bmCurr / bmStart - 1 : null;
    return {
      timestamp: d,
      dateStr: new Date(d).toISOString().slice(0, 10),
      portfolioValueUsd: val,
      portfolioReturnPct: val / options.initialCapitalUsd - 1,
      drawdownPct: dd,
      benchmarkReturnPct: bmRet,
    };
  });

  const finalVal = timeline[timeline.length - 1]!.portfolioValueUsd;
  const includedAssets = included.map((a, i) => {
    const p0 = a.dayMap.get(firstDay)!;
    const p1 = a.dayMap.get(lastDay)!;
    return {
      assetId: a.id,
      symbol: a.symbol,
      normalizedWeight: normWeights[i]!,
      startPrice: p0,
      endPrice: p1,
      assetReturnPct: p0 > 0 ? p1 / p0 - 1 : 0,
    };
  });

  return {
    startDate: new Date(firstDay).toISOString().slice(0, 10),
    endDate: new Date(lastDay).toISOString().slice(0, 10),
    includedAssets,
    excludedAssets,
    missingDayGaps,
    initialCapitalUsd: options.initialCapitalUsd,
    finalValueUsd: finalVal,
    totalReturnPct: finalVal / options.initialCapitalUsd - 1,
    maxDrawdownPct: maxDd,
    recoveryDays,
    benchmarkReturnPct: timeline[timeline.length - 1]!.benchmarkReturnPct,
    timeline,
    disclosures,
  };
}
