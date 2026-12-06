import type { Portfolio } from "@/lib/types";
import { valuatePortfolio } from "./valuation";

export function rebalancePortfolio(portfolio: Portfolio, prices: Record<string, number>, now = Date.now()): Portfolio {
  const weighted = portfolio.positions.filter((p) => p.inputMode === "weight");
  if (!weighted.length) return portfolio;
  if (portfolio.positions.some((p) => (prices[p.assetId] ?? p.currentPrice ?? 0) <= 0)) return portfolio;
  const initial = weighted.some((p) => p.quantity <= 0);
  const month = (time: number) => new Date(time).toISOString().slice(0, 7);
  const monthlyDue = portfolio.rebalancingMode === "periodic_monthly" &&
    month(portfolio.lastRebalancedAt ?? portfolio.createdAt) !== month(now);
  if (!initial && portfolio.rebalancingMode !== "constant_weight" && !monthlyDue) return portfolio;
  const current = valuatePortfolio({ ...portfolio, positions: portfolio.positions.map((p) => ({ ...p, inputMode: "quantity" })) }, prices);
  const capital = initial ? portfolio.capitalUsd : current.totalPricedValueUsd;
  const target = valuatePortfolio({ ...portfolio, capitalUsd: capital, rebalancingMode: "constant_weight" }, prices);
  return {
    ...portfolio,
    capitalUsd: capital,
    lastRebalancedAt: now,
    positions: portfolio.positions.map((p, i) => ({
      ...p,
      quantity: target.rows[i]!.quantity,
      currentPrice: prices[p.assetId] ?? p.currentPrice,
    })),
  };
}
