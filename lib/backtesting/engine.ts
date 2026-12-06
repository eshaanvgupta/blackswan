import type { BacktestConfig, BacktestResult, BacktestTrade, DexPoolInfo, PricePoint } from "@/lib/types";
import { alignAssetPriceSeries } from "@/lib/quantitative/risk-engine";
import { mean, sampleStdDev } from "@/lib/quantitative/math";

function sma(arr: readonly number[]): number {
  return arr.length > 0 ? mean(arr) : 0;
}

/**
 * Computes target risky weights strictly from completed bars [0 .. signalEndIdx] (inclusive).
 * Never accesses prices at t > signalEndIdx, preventing look-ahead bias.
 */
function computeStrategyWeights(
  config: BacktestConfig,
  priceHistoryUpToSignal: readonly (readonly number[])[],
  equityCurveUpToSignal: readonly number[],
  nAssets: number,
  initialWeights: readonly number[]
): { targetWeights: number[]; reason: string } {
  const len = priceHistoryUpToSignal.length;
  const maxW = Math.max(0.05, Math.min(1, config.maxPositionWeight));

  const capAndNormalize = (raw: number[]): number[] => {
    const capped = raw.map((w) => Math.max(0, Math.min(maxW, w)));
    const sum = capped.reduce((a, b) => a + b, 0);
    if (sum > 1) {
      return capped.map((w) => w / sum);
    }
    return capped;
  };

  switch (config.strategy) {
    case "buy_and_hold": {
      return { targetWeights: capAndNormalize([...initialWeights]), reason: "Initial allocation" };
    }
    case "equal_weight_rebalance": {
      const w = 1 / nAssets;
      return {
        targetWeights: capAndNormalize(new Array(nAssets).fill(w)),
        reason: "Scheduled equal-weight rebalance",
      };
    }
    case "ma_crossover": {
      const shortW = Math.max(2, config.shortMaWindow);
      const longW = Math.max(shortW + 1, config.longMaWindow);
      if (len < longW) {
        return { targetWeights: new Array(nAssets).fill(0), reason: "MA warmup -> cash" };
      }
      const active: number[] = new Array(nAssets).fill(0);
      let activeCount = 0;
      for (let i = 0; i < nAssets; i++) {
        const series = priceHistoryUpToSignal.map((row) => row[i]!);
        const sMa = sma(series.slice(len - shortW));
        const lMa = sma(series.slice(len - longW));
        if (sMa > lMa) {
          active[i] = 1;
          activeCount += 1;
        }
      }
      if (activeCount === 0) {
        return { targetWeights: active, reason: "All assets below long MA -> 100% cash" };
      }
      return {
        targetWeights: capAndNormalize(active.map((a) => (a > 0 ? 1 / activeCount : 0))),
        reason: `MA(${shortW}/${longW}) bullish on ${activeCount}/${nAssets} assets`,
      };
    }
    case "momentum": {
      const lb = Math.max(2, config.lookbackWindow);
      if (len <= lb) {
        return { targetWeights: new Array(nAssets).fill(0), reason: "Momentum warmup -> cash" };
      }
      const scores = Array.from({ length: nAssets }, (_, i) => {
        const pNow = priceHistoryUpToSignal[len - 1]![i]!;
        const pPrev = priceHistoryUpToSignal[len - 1 - lb]![i]!;
        return pPrev > 0 ? pNow / pPrev - 1 : -1;
      });
      const positive = scores.map((s) => Math.max(0, s));
      const sumPos = positive.reduce((a, b) => a + b, 0);
      if (sumPos <= 0) {
        return { targetWeights: new Array(nAssets).fill(0), reason: "Negative trailing momentum -> cash" };
      }
      return {
        targetWeights: capAndNormalize(positive.map((s) => s / sumPos)),
        reason: `Trailing ${lb}d positive momentum weighting`,
      };
    }
    case "mean_reversion": {
      const lb = Math.max(3, config.lookbackWindow);
      if (len <= lb) {
        return { targetWeights: new Array(nAssets).fill(0), reason: "Mean-reversion warmup -> cash" };
      }
      const raw = Array.from({ length: nAssets }, (_, i) => {
        const pNow = priceHistoryUpToSignal[len - 1]![i]!;
        const avg = sma(priceHistoryUpToSignal.slice(len - lb).map((r) => r[i]!));
        const dev = avg > 0 ? (avg - pNow) / avg : 0; // higher when discounted below mean
        return Math.max(0, dev + 0.02);
      });
      const sum = raw.reduce((a, b) => a + b, 0);
      if (sum <= 0) return { targetWeights: new Array(nAssets).fill(1 / nAssets), reason: "Neutral mean-reversion" };
      return {
        targetWeights: capAndNormalize(raw.map((v) => v / sum)),
        reason: `Mean-reversion discount vs ${lb}d average`,
      };
    }
    case "volatility_targeting":
    case "risk_budget": {
      const lb = Math.max(5, config.lookbackWindow);
      if (len <= lb) {
        return { targetWeights: capAndNormalize(new Array(nAssets).fill(1 / nAssets)), reason: "Vol warmup" };
      }
      const invVol = Array.from({ length: nAssets }, (_, i) => {
        const rets: number[] = [];
        for (let t = len - lb; t < len; t++) {
          const p0 = priceHistoryUpToSignal[t - 1]![i]!;
          const p1 = priceHistoryUpToSignal[t]![i]!;
          if (p0 > 0) rets.push(p1 / p0 - 1);
        }
        const annVol = sampleStdDev(rets) * Math.sqrt(config.annualizationDays ?? 365);
        return annVol > 1e-6 ? 1 / annVol : 0;
      });
      const sumInv = invVol.reduce((a, b) => a + b, 0);
      if (sumInv <= 0) return { targetWeights: new Array(nAssets).fill(0), reason: "Zero vol fallback" };
      let baseW = invVol.map((v) => v / sumInv);

      if (config.strategy === "volatility_targeting") {
        // Estimate portfolio trailing vol and scale gross exposure to targetVolAnnual
        const portRets: number[] = [];
        for (let t = len - lb; t < len; t++) {
          let pr = 0;
          for (let i = 0; i < nAssets; i++) {
            const p0 = priceHistoryUpToSignal[t - 1]![i]!;
            const p1 = priceHistoryUpToSignal[t]![i]!;
            pr += baseW[i]! * (p0 > 0 ? p1 / p0 - 1 : 0);
          }
          portRets.push(pr);
        }
        const realizedAnnVol = sampleStdDev(portRets) * Math.sqrt(config.annualizationDays ?? 365);
        const scalar = realizedAnnVol > 1e-6 ? Math.min(1, config.targetVolAnnual / realizedAnnVol) : 1;
        baseW = baseW.map((w) => w * scalar);
      }
      return {
        targetWeights: capAndNormalize(baseW),
        reason:
          config.strategy === "volatility_targeting"
            ? `Vol target ${(config.targetVolAnnual * 100).toFixed(0)}%`
            : "Inverse-volatility risk budget",
      };
    }
    case "drawdown_defensive": {
      let peak = 0;
      for (const e of equityCurveUpToSignal) {
        if (e > peak) peak = e;
      }
      const cur = equityCurveUpToSignal[equityCurveUpToSignal.length - 1] ?? peak;
      const dd = peak > 0 ? (peak - cur) / peak : 0;
      if (dd >= config.drawdownTriggerPct) {
        return {
          targetWeights: new Array(nAssets).fill(0),
          reason: `Defensive cash trigger: drawdown ${(dd * 100).toFixed(1)}% >= ${(config.drawdownTriggerPct * 100).toFixed(1)}%`,
        };
      }
      return {
        targetWeights: capAndNormalize([...initialWeights]),
        reason: "Within drawdown threshold -> invested",
      };
    }
  }
}

export function runStrategyBacktest(options: {
  config: BacktestConfig;
  seriesByAsset: Record<string, PricePoint[]>;
  assetIds: string[];
  symbols: string[];
  initialWeights: number[];
  dailyLiquidityUsdByAsset?: Record<string, number>;
  poolsByAssetId?: Record<string, DexPoolInfo[]>;
}): BacktestResult {
  const { config } = options;
  const annualizationDays = config.annualizationDays ?? 365;
  const riskFreeRateAnnual = config.riskFreeRateAnnual ?? 0.04;
  const aligned = alignAssetPriceSeries(options.seriesByAsset, options.assetIds);
  const T = aligned.prices.length;
  const N = aligned.assetIds.length;

  if (T < 5 || N === 0) {
    throw new Error("Insufficient aligned historical observations (minimum 5 days required).");
  }

  if (aligned.assetIds.length !== options.assetIds.length) throw new Error("Backtest requires historical coverage for every selected asset.");
  const normInit = options.assetIds
    .map((id, i) => ({ id, w: options.initialWeights[i] ?? 0 }))
    .filter((x) => aligned.assetIds.includes(x.id));
  const wSum = normInit.reduce((a, b) => a + b.w, 0);
  const initW = aligned.assetIds.map((id) => {
    const found = normInit.find((x) => x.id === id);
    return wSum > 0 && found ? found.w : 1 / N;
  });

  const symbols = aligned.assetIds.map((id) => {
    const idx = options.assetIds.indexOf(id);
    return idx >= 0 ? options.symbols[idx] ?? id.toUpperCase() : id.toUpperCase();
  });

  const feeRate = Math.max(0, config.feeBps) / 10_000;
  const slipRate = Math.max(0, config.slippageBps) / 10_000;
  const delay = Math.max(0, Math.min(5, Math.round(config.executionDelayDays)));
  const rebEvery = Math.max(1, Math.round(config.rebalanceEveryDays));

  let cash = config.startingCapitalUsd;
  const shares = new Array<number>(N).fill(0);
  const costBasis = new Array<number>(N).fill(0);
  const closedTradePnl: number[] = [];
  let grossCash = config.startingCapitalUsd;
  const grossShares = new Array<number>(N).fill(0);

  // Equal-weight buy-and-hold benchmark starting on day 0
  const evaluationIndex = Math.max(0, aligned.timestamps.findIndex((t) => t >= (config.evaluationStartTimestamp ?? 0)));
  const bmShares = aligned.prices[evaluationIndex]!.map((p) =>
    p > 0 ? (config.startingCapitalUsd / N) / p : 0
  );

  // Pending target weights scheduled for execution at day execDay
  const pendingOrders = new Map<number, { weights: number[]; reason: string }>();
  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestResult["equityCurve"] = [];
  const equityHistory: number[] = [];

  let totalTurnoverUsd = 0;
  let totalTxCostUsd = 0;
  let peakEquity = config.startingCapitalUsd;
  let maxDrawdown = 0;
  let hasEnteredBuyAndHold = false;

  for (let t = Math.max(0, evaluationIndex - 1); t < T; t++) {
    const pricesToday = aligned.prices[t]!;
    const ts = aligned.timestamps[t]!;

    // 1. Execute any previously queued order scheduled for today (computed on prior completed bars!)
    const queued = pendingOrders.get(t);
    if (queued) {
      pendingOrders.delete(t);
      const equityBefore =
        cash + shares.reduce((acc, s, i) => acc + s * pricesToday[i]!, 0);
      const grossBefore =
        grossCash + grossShares.reduce((acc, s, i) => acc + s * pricesToday[i]!, 0);

      // Compute desired deltas; execute SELLs before BUYs so cash accounting never goes negative
      const desiredValues = queued.weights.map((w) => equityBefore * w);
      const orders: { idx: number; deltaUsd: number }[] = desiredValues.map((targetUsd, i) => ({
        idx: i,
        deltaUsd: targetUsd - shares[i]! * pricesToday[i]!,
      }));

      // A pool shared by two held assets has one daily capacity, not two.
      const participation = Math.max(0, Math.min(1, config.liquidityParticipationCap));
      const poolRemaining = new Map<string, number>();
      for (const assetId of aligned.assetIds) {
        for (const pool of options.poolsByAssetId?.[assetId] ?? []) {
          if (poolRemaining.has(pool.address)) continue;
          const reserveCap = pool.reserveInUsd == null ? Infinity : Math.max(0, pool.reserveInUsd) * 0.5 * participation;
          const volumeCap = pool.volume24hUsd == null ? Infinity : Math.max(0, pool.volume24hUsd) * participation;
          const cap = Math.min(reserveCap, volumeCap);
          poolRemaining.set(pool.address, Number.isFinite(cap) ? cap : 0);
        }
      }
      const poolIdsFor = (idx: number) => [...new Set((options.poolsByAssetId?.[aligned.assetIds[idx]!] ?? []).map((p) => p.address))];
      // Current pool TVL and 24h volume cap each bar. This is a disclosed snapshot constraint,
      // not historical tick-level liquidity.
      const capOrder = (idx: number, deltaUsd: number): number => {
        const liq = options.dailyLiquidityUsdByAsset?.[aligned.assetIds[idx]!];
        const dailyCap = liq === undefined ? Infinity : Math.max(0, liq) * participation;
        const poolIds = poolIdsFor(idx);
        const poolCap = poolIds.length ? poolIds.reduce((sum, id) => sum + (poolRemaining.get(id) ?? 0), 0) : Infinity;
        return Math.sign(deltaUsd) * Math.min(Math.abs(deltaUsd), dailyCap, poolCap);
      };
      const consumePoolCapacity = (idx: number, notional: number) => {
        let remaining = notional;
        for (const id of poolIdsFor(idx)) {
          if (remaining <= 0) break;
          const available = poolRemaining.get(id) ?? 0;
          const used = Math.min(available, remaining);
          poolRemaining.set(id, available - used);
          remaining -= used;
        }
      };

      // Sells first
      for (const ord of orders) {
        if (ord.deltaUsd >= -1e-6) continue;
        const p = pricesToday[ord.idx]!;
        if (p <= 0) continue;
        const cappedAbs = Math.min(shares[ord.idx]! * p, Math.abs(capOrder(ord.idx, ord.deltaUsd)));
        if (cappedAbs < 1e-6) continue;
        const qty = cappedAbs / p;
        const fee = cappedAbs * feeRate;
        const slip = cappedAbs * slipRate;
        const basisRemoved = shares[ord.idx]! > 0 ? costBasis[ord.idx]! * qty / shares[ord.idx]! : 0;
        costBasis[ord.idx]! -= basisRemoved;
        closedTradePnl.push(cappedAbs - fee - slip - basisRemoved);
        shares[ord.idx]! -= qty;
        cash += Math.max(0, cappedAbs - fee - slip);
        totalTurnoverUsd += cappedAbs;
        totalTxCostUsd += fee + slip;
        consumePoolCapacity(ord.idx, cappedAbs);
        trades.push({
          timestamp: ts,
          assetId: aligned.assetIds[ord.idx]!,
          symbol: symbols[ord.idx]!,
          side: "SELL",
          quantity: qty,
          executionPrice: p,
          notionalUsd: cappedAbs,
          feeUsd: fee,
          slippageUsd: slip,
          reason: queued.reason,
        });
      }

      // Buys second, strictly bounded by available cash
      for (const ord of orders) {
        if (ord.deltaUsd <= 1e-6) continue;
        const p = pricesToday[ord.idx]!;
        if (p <= 0) continue;
        const desired = Math.abs(capOrder(ord.idx, ord.deltaUsd));
        const maxSpend = cash / (1 + feeRate + slipRate);
        const notional = Math.min(desired, maxSpend);
        if (notional < 1e-6) continue;
        const fee = notional * feeRate;
        const slip = notional * slipRate;
        const qty = notional / p;
        shares[ord.idx]! += qty;
        costBasis[ord.idx]! += notional + fee + slip;
        cash = Math.max(0, cash - notional - fee - slip);
        totalTurnoverUsd += notional;
        totalTxCostUsd += fee + slip;
        consumePoolCapacity(ord.idx, notional);
        trades.push({
          timestamp: ts,
          assetId: aligned.assetIds[ord.idx]!,
          symbol: symbols[ord.idx]!,
          side: "BUY",
          quantity: qty,
          executionPrice: p,
          notionalUsd: notional,
          feeUsd: fee,
          slippageUsd: slip,
          reason: queued.reason,
        });
      }

      // Mirror ideal frictionless gross shares for gross vs net tracking
      for (let i = 0; i < N; i++) {
        grossShares[i] = pricesToday[i]! > 0 ? (grossBefore * queued.weights[i]!) / pricesToday[i]! : 0;
      }
      grossCash = Math.max(0, grossBefore * (1 - queued.weights.reduce((a, b) => a + b, 0)));
    }

    // 2. Mark-to-market end of day t
    const equity = cash + shares.reduce((acc, s, i) => acc + s * pricesToday[i]!, 0);
    const grossEquity = grossCash + grossShares.reduce((acc, s, i) => acc + s * pricesToday[i]!, 0);
    const benchmark = bmShares.reduce((acc, s, i) => acc + s * pricesToday[i]!, 0);
    equityHistory.push(equity);

    if (equity > peakEquity) peakEquity = equity;
    const dd = peakEquity > 0 ? equity / peakEquity - 1 : 0;
    if (-dd > maxDrawdown) maxDrawdown = -dd;

    if (t >= evaluationIndex) equityCurve.push({ timestamp: ts, equity, grossEquity, benchmark, drawdown: dd });

    // 3. After day t closes, evaluate signal using ONLY observations [0 .. t] to execute at t + 1 + delay (strictly future!)
    const execDay = t + 1 + delay;
    if (execDay < T && execDay >= evaluationIndex) {
      const shouldSchedule =
        config.strategy === "buy_and_hold"
          ? !hasEnteredBuyAndHold
          : (t - Math.max(0, evaluationIndex - 1)) % rebEvery === 0;

      if (shouldSchedule) {
        if (config.strategy === "buy_and_hold") hasEnteredBuyAndHold = true;
        const signal = computeStrategyWeights(
          config,
          aligned.prices.slice(0, t + 1),
          equityHistory,
          N,
          initW
        );
        pendingOrders.set(execDay, {
          weights: signal.targetWeights,
          reason: signal.reason,
        });
      }
    }
  }

  const dailyRets: number[] = [];
  let posDays = 0;
  let activeDays = 0;

  for (let i = 1; i < equityCurve.length; i++) {
    const e0 = equityCurve[i - 1]!.equity;
    const e1 = equityCurve[i]!.equity;
    const r = e0 > 0 ? e1 / e0 - 1 : 0;
    dailyRets.push(r);
    if (Math.abs(r) > 1e-10) {
      activeDays += 1;
      if (r > 0) posDays += 1;
    }
  }

  const finalEquity = equityCurve[equityCurve.length - 1]!.equity;
  const finalGross = equityCurve[equityCurve.length - 1]!.grossEquity;
  const finalBm = equityCurve[equityCurve.length - 1]!.benchmark;

  const netTotalReturn = finalEquity / config.startingCapitalUsd - 1;
  const grossTotalReturn = finalGross / config.startingCapitalUsd - 1;
  const benchmarkReturn = finalBm / config.startingCapitalUsd - 1;
  const tradingDays = Math.max(1, equityCurve.length - 1);
  const netAnnualizedReturn =
    finalEquity > 0 ? Math.pow(finalEquity / config.startingCapitalUsd, annualizationDays / tradingDays) - 1 : -1;

  const annVol = sampleStdDev(dailyRets) * Math.sqrt(config.annualizationDays ?? 365);
  const downside = Math.sqrt(mean(dailyRets.map((r) => Math.min(0, r) ** 2))) * Math.sqrt(config.annualizationDays ?? 365);
  const sharpeRatio = annVol > 1e-12 ? (mean(dailyRets) * annualizationDays - riskFreeRateAnnual) / annVol : null;
  const sortinoRatio = downside > 1e-12 ? (mean(dailyRets) * annualizationDays - riskFreeRateAnnual) / downside : null;

  let walkForwardSummary: BacktestResult["walkForwardSummary"];
  if (config.walkForwardEnabled && T > config.walkForwardInSampleDays + 15) {
    const foldLen = Math.max(15, Math.floor((T - config.walkForwardInSampleDays) / 3));
    let sumIs = 0;
    let sumOos = 0;
    let folds = 0;
    for (let start = 0; start + config.walkForwardInSampleDays + foldLen <= T; start += foldLen) {
      const trainingEnd = start + config.walkForwardInSampleDays;
      const outEnd = trainingEnd + foldLen;
      const sliceSeries = (from: number, to: number) => Object.fromEntries(
        aligned.assetIds.map((id, i) => [id, aligned.timestamps.slice(from, to).map((timestamp, j) => ({
          timestamp, price: aligned.prices[from + j]![i]!,
        }))]));
      const candidates = [0.5, 1, 2].map((scale) => ({
        ...config, walkForwardEnabled: false,
        lookbackWindow: Math.max(2, Math.round(config.lookbackWindow * scale)),
      }));
      const trained = candidates.map((candidate) => ({
        candidate,
        result: runStrategyBacktest({ ...options, config: candidate, seriesByAsset: sliceSeries(start, trainingEnd) }),
      })).sort((a, b) => b.result.netTotalReturn - a.result.netTotalReturn);
      const winner = trained[0]!;
      const future = runStrategyBacktest({
        ...options, config: { ...winner.candidate, evaluationStartTimestamp: aligned.timestamps[trainingEnd]! },
        seriesByAsset: sliceSeries(start, outEnd),
      });
      sumIs += winner.result.netTotalReturn;
      sumOos += future.netTotalReturn;
      folds++;
    }
    if (folds) walkForwardSummary = { folds, avgInSampleReturn: sumIs / folds, avgOutOfSampleReturn: sumOos / folds };
  }

  return {
    config,
    startTimestamp: equityCurve[0]!.timestamp,
    endTimestamp: aligned.timestamps[T - 1]!,
    tradingDays,
    grossTotalReturn,
    netTotalReturn,
    netAnnualizedReturn,
    benchmarkReturn,
    maxDrawdown,
    annualizedVolatility: annVol,
    sharpeRatio,
    sortinoRatio,
    tradeCount: trades.length,
    winRate: closedTradePnl.length ? closedTradePnl.filter((p) => p > 0).length / closedTradePnl.length : null,
    positiveReturnDayRatio: activeDays > 0 ? posDays / activeDays : null,
    profitFactor: closedTradePnl.some((p) => p < 0) ? closedTradePnl.filter((p) => p > 0).reduce((a, b) => a + b, 0) / -closedTradePnl.filter((p) => p < 0).reduce((a, b) => a + b, 0) : null,
    totalTurnoverUsd,
    totalTransactionCostUsd: totalTxCostUsd,
    finalEquityUsd: finalEquity,
    equityCurve,
    trades,
    walkForwardSummary,
  };
}
