import type { PortfolioValuation, TreasuryLiability, TreasuryReport } from "@/lib/types";
import { CRISIS_PRESETS, runCrisisSimulation } from "@/lib/scenarios/crisis-engine";

export function analyzeTreasury(options: {
  valuation: PortfolioValuation;
  liabilities: TreasuryLiability[];
  expectedNearTermWithdrawalUsd: number;
  portfolioName: string;
}): TreasuryReport {
  const { valuation, liabilities, expectedNearTermWithdrawalUsd, portfolioName } = options;
  const monthlyBurnUsd = liabilities.reduce((acc, l) => acc + Math.max(0, l.monthlyUsd), 0);

  const liquidStablecoinUsd =
    valuation.cashUsd +
    valuation.rows
      .filter((r) => r.isPriced && r.assetClass === "stablecoin")
      .reduce((acc, r) => acc + r.valueUsd, 0);

  const nonStableLiquidUsd = Math.max(0, valuation.totalPricedValueUsd - liquidStablecoinUsd);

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

  return {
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
