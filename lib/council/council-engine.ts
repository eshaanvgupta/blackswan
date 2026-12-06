import type {
  CouncilFinding,
  LiquidityAnalysis,
  MonteCarloResult,
  OptimizationResult,
  PortfolioValuation,
  QuantitativeMetrics,
  TokenSecurityReport,
} from "@/lib/types";
import type { PoolDependencyNetwork } from "@/lib/liquidity/contagion-network";

export function generateCouncilFindings(inputs: {
  valuation: PortfolioValuation;
  metrics: QuantitativeMetrics | null;
  liquidity: LiquidityAnalysis | null;
  monteCarlo: MonteCarloResult | null;
  optimization: OptimizationResult | null;
  tokenSecurity: TokenSecurityReport | null;
  poolNetwork?: PoolDependencyNetwork;
}): CouncilFinding[] {
  const { valuation, metrics, liquidity, monteCarlo, optimization, tokenSecurity, poolNetwork } = inputs;
  const findings: CouncilFinding[] = [];

  // 1. SENTINEL — Market Risk
  const var95 = metrics?.varMetrics.find((v) => v.confidence === 0.95 && v.horizonDays === 1);
  const topRiskRow = metrics?.riskContributions
    ? [...metrics.riskContributions].sort(
        (a, b) => b.percentageRiskContribution - a.percentageRiskContribution
      )[0]
    : undefined;

  if (metrics && metrics.analyticalCoverageComplete !== false && metrics.observationsAligned >= 5) {
    const annVol = metrics.annualizedVolatility;
    const severity =
      annVol > 0.75 || metrics.maxDrawdown > 0.45 || valuation.hhiConcentration > 0.5
        ? "critical"
        : annVol > 0.4 || valuation.hhiConcentration > 0.3
          ? "elevated"
          : "info";

    findings.push({
      specialist: "SENTINEL",
      title: "Portfolio Volatility & Risk Concentration Profile",
      severity,
      observedIssue:
        topRiskRow && topRiskRow.percentageRiskContribution > 0.5
          ? `${topRiskRow.symbol} drives ${(topRiskRow.percentageRiskContribution * 100).toFixed(1)}% of total portfolio risk variance.`
          : `Annualized volatility stands at ${(annVol * 100).toFixed(1)}% with HHI concentration ${valuation.hhiConcentration.toFixed(2)}.`,
      numericalEvidence: `Ann. Vol: ${(annVol * 100).toFixed(2)}% | Max Drawdown: ${(metrics.maxDrawdown * 100).toFixed(2)}% | 1d 95% Hist VaR: ${var95?.historicalVarUsd != null ? `$${var95.historicalVarUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "N/A"} | Effective N: ${valuation.effectiveAssets.toFixed(2)}`,
      dataSource: "CoinGecko historical spot series & aligned sample covariance matrix",
      assumptions: `${metrics.annualizationDays}-day annualization convention; aligned overlapping calendar days (${metrics.observationsAligned} pts).`,
      limitations:
        metrics.missingObservationsFlagged > 0
          ? `${metrics.missingObservationsFlagged} calendar days lacked full coverage and were excluded.`
          : "Historical sample covariance can underestimate sudden regime shifts.",
      suggestedAction: {
        label: "Test Correlation Collapse",
        route: "/simulator",
        scenarioId: "correlation_collapse",
      },
    });
  } else {
    findings.push({
      specialist: "SENTINEL",
      title: "Market Risk Coverage Pending",
      severity: "info",
      observedIssue: metrics?.analyticalCoverageComplete === false
        ? "Historical coverage excludes part of the marked portfolio; whole-portfolio covariance risk cannot be inferred."
        : "Insufficient aligned historical observations to evaluate full covariance risk.",
      numericalEvidence: `Total priced value: $${valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} across ${valuation.rows.length} asset(s). Covered weight ${((metrics?.coveredPortfolioWeight ?? 0) * 100).toFixed(1)}%; excluded $${(metrics?.excludedExposureUsd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}.`,
      dataSource: "CoinGecko market data",
      assumptions: "Requires at least 5 aligned daily return observations.",
      limitations: "New or unpriced tokens cannot contribute to covariance risk without price history.",
      suggestedAction: { label: "Inspect Risk Laboratory", route: "/risk" },
    });
  }

  // 2. ABYSS — Liquidity Risk
  if (liquidity) {
    const impactPct = liquidity.estimatedPriceImpactPct * 100;
    const severity = impactPct > 15 ? "critical" : impactPct > 3 ? "elevated" : "info";
    findings.push({
      specialist: "ABYSS",
      title: `DEX Exit Slippage (${liquidity.pool.name})`,
      severity,
      observedIssue:
        impactPct > 5
          ? `Immediate exit of $${liquidity.positionUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} faces ${impactPct.toFixed(2)}% modeled slippage against $${(liquidity.effectiveLiquidityUsd / 1e3).toFixed(1)}k effective depth.`
          : `Immediate exit slippage is ${impactPct.toFixed(2)}% under current observed pool depth.`,
      numericalEvidence: `Exec Cost: $${liquidity.estimatedTotalExecutionCostUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} | Recoverable: $${liquidity.recoverableValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} | Days at 10% ADV: ${liquidity.daysToExitAtTenPctAdv?.toFixed(2) ?? "N/A"} | Shared held pools: ${poolNetwork?.sharedPools.length ?? 0}`,
      dataSource: `Solana DEX pool ${liquidity.pool.address.slice(0, 8)}… (${liquidity.pool.attribution.source})`,
      assumptions: liquidity.assumptionsNote,
      limitations: "TVL-based execution model is approximate; selected pool does not capture cross-venue routing or private OTC depth. Shared pool dependencies are structural, not an additive loss estimate.",
      suggestedAction: {
        label: "Simulate Liquidity Apocalypse",
        route: "/simulator",
        scenarioId: "liquidity_apocalypse",
      },
    });
  } else {
    const longTailPct = valuation.longTailExposure * 100;
    findings.push({
      specialist: "ABYSS",
      title: "On-Chain Exit Capacity Diagnostic",
      severity: longTailPct > 25 ? "elevated" : "info",
      observedIssue:
        longTailPct > 25
          ? `${longTailPct.toFixed(1)}% of portfolio sits in long-tail assets exposed to thin DEX orderbooks.`
          : `${poolNetwork?.poolNodes.length ?? 0} indexed Solana pool dependencies observed; long-tail allocation is ${longTailPct.toFixed(1)}%.`,
      numericalEvidence: `Solana exposure: ${(valuation.solanaExposure * 100).toFixed(1)}% | Long-tail: ${longTailPct.toFixed(1)}% | Shared held pools: ${poolNetwork?.sharedPools.length ?? 0} | Solana exposure without indexed pools: $${(poolNetwork?.uncoveredSolanaValueUsd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
      dataSource: "Portfolio holdings, verified Solana mint mappings & CoinGecko indexed pool dependencies",
      assumptions: "Requires pool inspection in Liquidity Observatory for token-specific exit curves.",
      limitations: "Pool edges show observed dependencies; aggregate market cap and TVL do not guarantee executable exit liquidity.",
      suggestedAction: { label: "Open Liquidity Observatory", route: "/liquidity" },
    });
  }

  // 3. ORACLE — Stochastic Scenario Intelligence
  if (monteCarlo) {
    const lossProb = monteCarlo.probabilityOfLoss * 100;
    const p5LossPct =
      monteCarlo.initialCapitalUsd > 0
        ? ((monteCarlo.initialCapitalUsd - monteCarlo.p5) / monteCarlo.initialCapitalUsd) * 100
        : 0;
    findings.push({
      specialist: "ORACLE",
      title: `Stochastic Tail Profile (${monteCarlo.config.numPaths.toLocaleString()} Paths, ${monteCarlo.config.horizonDays}d)`,
      severity: p5LossPct > 45 || lossProb > 65 ? "critical" : p5LossPct > 25 ? "elevated" : "info",
      observedIssue: `P5 terminal outcome implies a ${p5LossPct.toFixed(1)}% drawdown ($${monteCarlo.p5.toLocaleString("en-US", { maximumFractionDigits: 0 })}) with ${lossProb.toFixed(1)}% simulated probability of ending below starting capital.`,
      numericalEvidence: `Median: $${monteCarlo.medianTerminalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })} | P1: $${monteCarlo.p1.toLocaleString("en-US", { maximumFractionDigits: 0 })} | ES(95%): $${monteCarlo.expectedShortfall95Usd.toLocaleString("en-US", { maximumFractionDigits: 0 })} | Method: ${monteCarlo.config.method}`,
      dataSource: `WebAssembly ${monteCarlo.engine} stochastic simulation (seed ${monteCarlo.config.seed})`,
      assumptions: `Vol mult ${monteCarlo.config.volatilityMultiplier}x, corr stress ${monteCarlo.config.correlationStress}, df=${monteCarlo.config.studentTDf}.`,
      limitations: monteCarlo.limitationsNote,
      suggestedAction: {
        label: "Explore Student-t Tails",
        route: "/monte-carlo",
      },
    });
  } else {
    findings.push({
      specialist: "ORACLE",
      title: "Forward Path Distribution",
      severity: "info",
      observedIssue: "Run a 10,000-path Student-t or Block Bootstrap simulation to inspect tail divergence.",
      numericalEvidence: `Baseline capital: $${valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
      dataSource: "Monte Carlo WASM Worker Engine",
      assumptions: "Supports deterministic seeds up to 50,000 paths.",
      limitations: "No active simulation run cached in workspace yet.",
      suggestedAction: { label: "Run 10,000 Simulations", route: "/monte-carlo" },
    });
  }

  // 4. ATLAS — Portfolio Optimization
  if (optimization && optimization.feasible) {
    const currVol = metrics?.annualizedVolatility ?? null;
    const volDelta =
      currVol !== null ? (optimization.expectedVolatilityAnnual - currVol) * 100 : null;
    findings.push({
      specialist: "ATLAS",
      title: `Constrained ${optimization.objective.replace(/_/g, " ").toUpperCase()} Allocation`,
      severity: volDelta !== null && volDelta < -10 ? "elevated" : "info",
      observedIssue:
        volDelta !== null && volDelta < -2
          ? `Constrained optimization reduces modeled annualized volatility by ${Math.abs(volDelta).toFixed(1)} percentage points at ${(optimization.turnover * 100).toFixed(1)}% turnover.`
          : `Solver returned ${optimization.status.toLowerCase()} feasible weights (max residual ${optimization.maxConstraintResidual.toExponential(1)}).`,
      numericalEvidence: `Opt Vol: ${(optimization.expectedVolatilityAnnual * 100).toFixed(2)}% | Opt Ret: ${(optimization.expectedReturnAnnual * 100).toFixed(2)}% | Tx Cost Est: $${optimization.estimatedTransactionCostUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} | Requested: ${optimization.objective} | Solved: ${optimization.solvedObjective ?? optimization.objective} | Engine: ${optimization.solverEngine}`,
      dataSource: `WebAssembly solver (${optimization.solverEngine}) on aligned empirical moments`,
      assumptions: "In-sample expected returns and covariance are subject to estimation error.",
      limitations: "Does not execute trades; re-test out-of-sample before rebalancing.",
      suggestedAction: { label: "Inspect Efficient Frontier", route: "/optimizer" },
    });
  } else {
    findings.push({
      specialist: "ATLAS",
      title: "Allocation Efficiency Assessment",
      severity: optimization && !optimization.feasible ? "elevated" : "info",
      observedIssue:
        optimization && !optimization.feasible
          ? `Current optimization constraints are infeasible: ${optimization.diagnostics[0] ?? "check bounds"}`
          : "Compare current weights against Risk Parity and Minimum Empirical CVaR benchmarks.",
      numericalEvidence: `Current HHI: ${valuation.hhiConcentration.toFixed(3)} | Stablecoin Buffer: ${(valuation.stablecoinExposure * 100).toFixed(1)}%`,
      dataSource: "Portfolio valuation & constraint set",
      assumptions: "Requires aligned historical asset returns for covariance / CVaR estimation.",
      limitations: "Single-asset portfolios cannot be diversified without adding eligible assets.",
      suggestedAction: { label: "Open Portfolio Optimizer", route: "/optimizer" },
    });
  }

  // 5. WARDEN — Token Security
  if (tokenSecurity) {
    const activeFlags = tokenSecurity.indicators.filter((i) => i.status === "risk");
    findings.push({
      specialist: "WARDEN",
      title: `On-Chain Mint Evidence (${tokenSecurity.mint.slice(0, 8)}…)`,
      severity:
        activeFlags.length >= 2 || (tokenSecurity.compositeRiskIndex ?? 0) >= 60
          ? "critical"
          : activeFlags.length >= 1
            ? "elevated"
            : "info",
      observedIssue:
        activeFlags.length > 0
          ? `${activeFlags.length} elevated on-chain risk indicator(s): ${activeFlags.map((f) => f.label).join(", ")}.`
          : `No active mint/freeze authority or restricted Token-2022 extensions detected across ${tokenSecurity.coveragePct}% indicator coverage.`,
      numericalEvidence: `Risk Index: ${tokenSecurity.compositeRiskIndex ?? "N/A"}/100 | Coverage: ${tokenSecurity.coveragePct}% | Top-10 Holders: ${tokenSecurity.top10ConcentrationPct?.toFixed(1) ?? "N/A"}%`,
      dataSource: "Solana RPC getAccountInfo / getTokenLargestAccounts & CoinGecko pool metadata",
      assumptions: "Weighted indicator model across authority, extension, concentration, and liquidity signals.",
      limitations: tokenSecurity.disclaimer,
      suggestedAction: { label: "Inspect Token Security Scanner", route: "/security" },
    });
  } else {
    findings.push({
      specialist: "WARDEN",
      title: "Solana Mint Control Coverage",
      severity: valuation.unpricedCount > 0 ? "elevated" : "info",
      observedIssue:
        valuation.unpricedCount > 0
          ? `${valuation.unpricedCount} unpriced token(s) require mint/freeze authority and liquidity verification.`
          : "Scan individual SPL / Token-2022 mints for active authorities and transfer hooks.",
      numericalEvidence: `Unpriced tokens in portfolio: ${valuation.unpricedCount} | Solana exposure: ${(valuation.solanaExposure * 100).toFixed(1)}%`,
      dataSource: "Portfolio holdings manifest",
      assumptions: "Read-only inspection via Solana RPC.",
      limitations: "Run a mint scan in Token Security Scanner to obtain live authority evidence.",
      suggestedAction: { label: "Scan Token Mint", route: "/security" },
    });
  }

  // 6. BLACKSWAN — Chief Risk Officer Synthesis
  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const elevatedCount = findings.filter((f) => f.severity === "elevated").length;
  const evidenceGaps = [
    (!metrics || metrics.analyticalCoverageComplete === false) && "whole-portfolio history",
    !monteCarlo && "forward simulation",
    !optimization && "verified optimization",
    !tokenSecurity && "portfolio token-security scan",
    valuation.solanaExposure > 0 && !poolNetwork?.poolNodes.length && "indexed Solana pool dependencies",
  ].filter((gap): gap is string => Boolean(gap));
  findings.push({
    specialist: "BLACKSWAN",
    title: "Cross-Domain Compound Fragility Synthesis",
    severity: criticalCount > 0 ? "critical" : elevatedCount >= 2 ? "elevated" : "info",
    observedIssue:
      criticalCount > 0
        ? `Identified ${criticalCount} critical and ${elevatedCount} elevated vulnerabilities where market volatility, concentration, or liquidity constraints could compound during systemic stress.`
        : `Observed specialists identified ${elevatedCount} elevated flags. Missing evidence prevents a resilience conclusion.`,
    numericalEvidence: `Portfolio Value: $${valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} | Stablecoin Share: ${(valuation.stablecoinExposure * 100).toFixed(1)}% | Long-Tail Share: ${(valuation.longTailExposure * 100).toFixed(1)}% | Shared held pools: ${poolNetwork?.sharedPools.length ?? 0}`,
    dataSource: "Integrated BLACKSWAN analytical pipeline (SENTINEL + ABYSS + ORACLE + ATLAS + WARDEN)",
    assumptions: "Synthesizes real portfolio metrics without synthetic projections.",
    limitations: `Deterministic diagnostic synthesis; does not replace independent auditing or custody risk management. Missing evidence: ${evidenceGaps.length ? evidenceGaps.join(", ") : "none of the tracked specialist inputs"}.`,
    suggestedAction: {
      label: "Execute BLACKSWAN PROTOCOL",
      route: "/simulator",
      scenarioId: "blackswan_protocol",
    },
  });

  return findings;
}
