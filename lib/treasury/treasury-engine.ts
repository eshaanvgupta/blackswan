import type { PortfolioValuation, TreasuryLiability, TreasuryReport } from "@/lib/types";
import { constantProductSwapCost } from "@/lib/liquidity/liquidity-engine";
import { CRISIS_PRESETS, runCrisisSimulation } from "@/lib/scenarios/crisis-engine";

export function analyzeTreasury(options: {
  valuation: PortfolioValuation;
  liabilities: TreasuryLiability[];
  expectedNearTermWithdrawalUsd: number;
  portfolioName: string;
  asOf?: number;
}): TreasuryReport {
  const { valuation, liabilities, expectedNearTermWithdrawalUsd, portfolioName } = options;
  const monthlyBurnUsd = liabilities.filter((l) => l.direction !== "funding" && l.recurrence !== "once").reduce((acc, l) => acc + Math.max(0, l.monthlyUsd), 0);

  const liquidStablecoinUsd =
    valuation.cashUsd +
    valuation.rows
      .filter((r) => r.isPriced && r.assetClass === "stablecoin")
      .reduce((acc, r) => acc + (r.dexLiquidityUsd ? constantProductSwapCost(r.valueUsd, r.dexLiquidityUsd, 25).outputUsd : 0), 0);

  const nonStableLiquidUsd = valuation.rows.filter((r) => r.isPriced && r.assetClass !== "stablecoin" && r.dexLiquidityUsd).reduce((sum, r) => sum + constantProductSwapCost(r.valueUsd, r.dexLiquidityUsd!, 25).outputUsd, 0);

  const bearSim = runCrisisSimulation({
    valuation,
    scenario: CRISIS_PRESETS.bitcoin_collapse,
    portfolioName,
  });

  const blackSwanSim = runCrisisSimulation({
    valuation,
    scenario: CRISIS_PRESETS.blackswan_protocol,
    portfolioName,
  });

  const safeMonths = (capital: number) =>
    monthlyBurnUsd > 1e-6 ? capital / monthlyBurnUsd : null;

  const totalValueUsd = valuation.totalPricedValueUsd;
  const stableShare = totalValueUsd > 0 ? liquidStablecoinUsd / totalValueUsd : 0;

  let concentrationWarning: string | null = null;
  if (stableShare < 0.2 && monthlyBurnUsd > 0) {
    concentrationWarning = `Stablecoin & cash buffer is only ${(stableShare * 100).toFixed(1)}% of treasury; severe market drawdowns directly threaten operational runway.`;
  } else if (valuation.hhiConcentration > 0.45) {
    concentrationWarning = `High asset concentration (HHI ${valuation.hhiConcentration.toFixed(2)}); single-asset volatility dominates treasury solvency.`;
  }

  const asOf = new Date(options.asOf ?? Date.now());
  const today = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  let baseUsd = liquidStablecoinUsd + nonStableLiquidUsd;
  let bearUsd = Math.min(baseUsd, bearSim.recoverableValueUsd);
  let stressedUsd = Math.min(baseUsd, blackSwanSim.recoverableValueUsd);
  const cashFlowProjection: NonNullable<TreasuryReport["cashFlowProjection"]> = [];
  for (let day = 0; day <= 365; day++) {
    const date = new Date(today + day * 86400000);
    let inflowUsd = 0;
    let outflowUsd = day === 0 ? Math.max(0, expectedNearTermWithdrawalUsd) : 0;
    for (const liability of liabilities) {
      const due = liability.dueDate ? new Date(liability.dueDate + "T00:00:00Z") : new Date(today);
      const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      const isDue = liability.recurrence === "once"
        ? date.getTime() === due.getTime()
        : date.getTime() >= due.getTime() && date.getUTCDate() === Math.min(due.getUTCDate(), monthEnd);
      if (!isDue) continue;
      if (liability.direction === "funding") inflowUsd += liability.monthlyUsd;
      else outflowUsd += liability.monthlyUsd;
    }
    baseUsd += inflowUsd - outflowUsd;
    bearUsd += inflowUsd - outflowUsd;
    stressedUsd += inflowUsd - outflowUsd;
    cashFlowProjection.push({ date: date.toISOString().slice(0, 10), baseUsd, bearUsd, stressedUsd, inflowUsd, outflowUsd });
  }
  return {
    immediateCashUsd: valuation.cashUsd,
    liquidityCoverageWeight: valuation.totalPricedValueUsd > 0
      ? (valuation.cashUsd + valuation.rows.filter((r) => r.dexLiquidityUsd).reduce((sum, r) => sum + r.valueUsd, 0)) / valuation.totalPricedValueUsd : 0,
    cashFlowProjection,
    solvencyHorizons: [30, 90, 180, 365].map((days) => ({ days, ...cashFlowProjection[days]! })),
    portfolioId: valuation.portfolioId,
    totalValueUsd,
    liquidStablecoinUsd,
    nonStableLiquidUsd,
    monthlyBurnUsd,
    baseRunwayMonths: safeMonths(totalValueUsd),
    stablecoinRunwayMonths: safeMonths(liquidStablecoinUsd),
    bearRunwayMonths: safeMonths(bearSim.recoverableValueUsd),
    blackSwanRunwayMonths: safeMonths(blackSwanSim.recoverableValueUsd),
    withdrawalShockCoverageRatio:
      expectedNearTermWithdrawalUsd > 0
        ? blackSwanSim.recoverableValueUsd / expectedNearTermWithdrawalUsd
        : null,
    concentrationWarning,
  };
}
