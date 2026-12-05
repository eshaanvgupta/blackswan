"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Briefcase,
  Cpu,
  Droplets,
  Flame,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { BlackswanLogo } from "@/components/brand/BlackswanLogo";
import { EChartBox } from "@/components/charts/EChartBox";
import { FreshnessBadge } from "@/components/ui/MetricCard";
import { useSolanaWallet } from "@/components/wallet/WalletProvider";
import { computeQuantitativeMetrics } from "@/lib/quantitative/risk-engine";
import { isValidSolanaAddress } from "@/lib/solana/decimals";
import type { MarketAsset, PricePoint } from "@/lib/types";

export default function LandingPage() {
  const router = useRouter();
  const { connectedAddress, connectWallet, isConnecting, wallets } = useSolanaWallet();
  const [addressInput, setAddressInput] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);

  const pulseQuery = useQuery({
    queryKey: ["landing-live-pulse"],
    queryFn: async () => {
      const [mkRes, btcRes, solRes] = await Promise.all([
        fetch("/api/cg/markets?ids=bitcoin,jupiter-exchange-solana,solana,usd-coin&perPage=50"),
        fetch("/api/cg/history?id=bitcoin&type=chart&days=90"),
        fetch("/api/cg/history?id=solana&type=chart&days=90"),
      ]);
      const mk = mkRes.ok
        ? ((await mkRes.json()) as { assets: MarketAsset[]; warning?: string })
        : { assets: [] };
      const btc = btcRes.ok
        ? ((await btcRes.json()) as { points: PricePoint[] })
        : { points: [] };
      const sol = solRes.ok
        ? ((await solRes.json()) as { points: PricePoint[] })
        : { points: [] };
      return { assets: mk.assets, btcPoints: btc.points, solPoints: sol.points };
    },
    staleTime: 60_000,
  });

  const liveMetrics = useMemo(() => {
    const btcPts = pulseQuery.data?.btcPoints ?? [];
    const solPts = pulseQuery.data?.solPoints ?? [];
    if (btcPts.length < 5 || solPts.length < 5) return null;
    return computeQuantitativeMetrics({
      seriesByAsset: { bitcoin: btcPts, solana: solPts },
      assetIds: ["bitcoin", "solana"],
      symbols: ["BTC", "SOL"],
      weights: [0.5, 0.5],
      portfolioValueUsd: 100_000,
      benchmarkSeries: btcPts,
    });
  }, [pulseQuery.data]);

  const drawdownOption = useMemo(() => {
    const series = liveMetrics?.portfolioReturnsDaily ?? [];
    return {
      grid: { left: 48, right: 18, top: 24, bottom: 28 },
      tooltip: {
        trigger: "axis" as const,
        backgroundColor: "#10141B",
        borderColor: "#28313E",
        textStyle: { color: "#F1F4F8", fontSize: 11 },
      },
      xAxis: {
        type: "category" as const,
        data: series.map((p) => new Date(p.timestamp).toISOString().slice(5, 10)),
        axisLine: { lineStyle: { color: "#28313E" } },
      },
      yAxis: {
        type: "value" as const,
        axisLabel: {
          formatter: (v: number) => `${(v * 100).toFixed(0)}%`,
        },
        splitLine: { lineStyle: { color: "#171D27" } },
      },
      series: [
        {
          name: "50/50 BTC-SOL Underwater Drawdown",
          type: "line" as const,
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#FF5263", width: 2 },
          areaStyle: { color: "rgba(255, 82, 99, 0.16)" },
          data: series.map((p) => Number(p.drawdown.toFixed(4))),
        },
      ],
    };
  }, [liveMetrics]);

  const handleAnalyzeAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = addressInput.trim();
    if (!isValidSolanaAddress(trimmed)) {
      setAddressError("Enter a valid Solana base58 public wallet address.");
      return;
    }
    setAddressError(null);
    router.push(`/portfolio?wallet=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="min-h-screen bg-[#07090D] text-[#F1F4F8] flex flex-col">
      {/* Top Navigation */}
      <header className="border-b border-[#28313E] bg-[#0B0E14]/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BlackswanLogo size={34} animated showWordmark />
          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[#8792A5]">
            <Link href="/terminal" className="hover:text-[#F1F4F8]">
              Market Terminal
            </Link>
            <Link href="/simulator" className="hover:text-[#F1F4F8]">
              Crisis Simulator
            </Link>
            <Link href="/liquidity" className="hover:text-[#F1F4F8]">
              Liquidity Observatory
            </Link>
            <Link href="/optimizer" className="hover:text-[#F1F4F8]">
              Optimizer
            </Link>
            <Link href="/methodology" className="hover:text-[#F1F4F8]">
              Methodology
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isConnecting}
              onClick={() => {
                if (connectedAddress) {
                  router.push(`/portfolio?wallet=${encodeURIComponent(connectedAddress)}`);
                } else if (wallets.length > 0) {
                  void connectWallet().then((addr) => {
                    if (addr) router.push(`/portfolio?wallet=${encodeURIComponent(addr)}`);
                  });
                } else {
                  router.push("/portfolio");
                }
              }}
              className="bs-btn-ghost text-xs flex items-center gap-1.5"
            >
              <Wallet className="w-3.5 h-3.5 text-[#38C7D9]" />
              <span>
                {connectedAddress
                  ? `${connectedAddress.slice(0, 4)}…${connectedAddress.slice(-4)}`
                  : "Connect Wallet"}
              </span>
            </button>
            <Link href="/terminal" className="bs-btn-gold text-xs flex items-center gap-1.5">
              <span>Enter Terminal</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-12 lg:py-16 grid lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-[#28313E] bg-[#10141B] text-[11px] font-mono-num text-[#D4AE63]">
            <span>COINGECKO MARKET DATA + SOLANA ON-CHAIN INTELLIGENCE</span>
          </div>

          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.08] text-[#F1F4F8]">
            EVERY PORTFOLIO LOOKS SAFE UNTIL IT ISN&apos;T.
          </h1>

          <p className="text-base sm:text-lg text-[#8792A5] max-w-2xl leading-relaxed">
            See the crash before you live through it. BLACKSWAN is an institutional-grade
            quantitative risk terminal combining real-time CoinGecko pricing, Solana SPL &amp;
            Token-2022 holdings, WebAssembly constrained optimization, 50,000-path Student-t Monte
            Carlo simulation, and DEX Liquidity Cliff exit modeling.
          </p>

          <div className="flex flex-wrap gap-3">
            <Link href="/terminal" className="bs-btn-gold px-5 py-2.5 text-sm inline-flex items-center gap-2">
              <span>Enter Terminal</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/portfolio" className="bs-btn-ghost px-4 py-2.5 text-sm inline-flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-[#D4AE63]" />
              <span>Create Portfolio</span>
            </Link>
            <Link href="/methodology" className="bs-btn-ghost px-4 py-2.5 text-sm inline-flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#38C7D9]" />
              <span>Research Methodology</span>
            </Link>
          </div>

          {/* Direct Read-Only Wallet Address Analyzer */}
          <form onSubmit={handleAnalyzeAddress} className="bs-panel p-3.5 space-y-2 max-w-xl">
            <label
              htmlFor="landing-wallet-input"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#8792A5]"
            >
              Analyze Any Public Solana Wallet Address (No Signature Required)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="landing-wallet-input"
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                placeholder="Paste Solana public address (base58)..."
                className="bs-input flex-1 font-mono-num text-xs"
              />
              <button type="submit" className="bs-btn-gold text-xs whitespace-nowrap">
                Analyze Wallet Address
              </button>
            </div>
            {addressError && <p className="text-xs text-[#FF5263]">{addressError}</p>}
          </form>
        </div>

        {/* Live Quantitative Risk Telemetry Panel */}
        <div className="lg:col-span-5 bs-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[#F1F4F8]">
                Live 90-Day BTC / SOL Drawdown Curve
              </div>
              <div className="text-[11px] text-[#8792A5]">
                Equal-weight benchmark computed from live CoinGecko series
              </div>
            </div>
            {pulseQuery.data?.assets[0] && (
              <FreshnessBadge
                freshness={pulseQuery.data.assets[0].attribution.freshness}
                source={pulseQuery.data.assets[0].attribution.source}
                timestamp={pulseQuery.data.assets[0].attribution.retrievedAt}
              />
            )}
          </div>

          {liveMetrics ? (
            <>
              <EChartBox
                option={drawdownOption}
                height={220}
                ariaLabel="Live 90-day BTC and SOL portfolio drawdown chart"
              />
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#28313E] text-center">
                <div>
                  <div className="text-[10px] text-[#8792A5] uppercase">Ann. Vol</div>
                  <div className="font-mono-num text-sm font-semibold text-[#D4AE63]">
                    {(liveMetrics.annualizedVolatility * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8792A5] uppercase">Max Drawdown</div>
                  <div className="font-mono-num text-sm font-semibold text-[#FF5263]">
                    -{(liveMetrics.maxDrawdown * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#8792A5] uppercase">BTC/SOL Corr</div>
                  <div className="font-mono-num text-sm font-semibold text-[#38C7D9]">
                    {(liveMetrics.correlationMatrix[0]?.[1] ?? 0).toFixed(2)}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="h-[260px] flex items-center justify-center text-xs text-[#8792A5]">
              {pulseQuery.isLoading
                ? "Retrieving live CoinGecko market history..."
                : "Live market chart unavailable (rate limited or offline). Enter terminal to retry."}
            </div>
          )}

          {/* Live Ticker Strip from retrieved CoinGecko Markets */}
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#28313E]">
            {(pulseQuery.data?.assets ?? []).slice(0, 4).map((asset) => (
              <div key={asset.id} className="bs-panel-2 px-2.5 py-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#F1F4F8]">{asset.symbol}</span>
                <span className="font-mono-num text-[#8792A5]">
                  {asset.currentPrice !== null
                    ? `$${asset.currentPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
                    : "N/A"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Capabilities Grid */}
      <section className="max-w-7xl mx-auto w-full px-4 sm:px-6 pb-14">
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: Flame,
              title: "Black Swan Crisis Simulator",
              desc: "10 configurable systemic scenarios including stablecoin depegs, correlation collapse, leverage liquidations, and BLACKSWAN PROTOCOL.",
              href: "/simulator",
            },
            {
              icon: SlidersHorizontal,
              title: "WebAssembly Portfolio Optimizer",
              desc: "HiGHS LP/QP and Rust WASM solvers for Minimum Variance, Max Sharpe, Minimum Empirical CVaR, Risk Parity, and Liquidity-Capped weights.",
              href: "/optimizer",
            },
            {
              icon: Cpu,
              title: "Monte Carlo Future Explorer",
              desc: "Up to 50,000 reproducible paths using Historical Bootstrap, Block Bootstrap, Parametric Gaussian, and heavy-tailed Student-t engines.",
              href: "/monte-carlo",
            },
            {
              icon: Droplets,
              title: "Solana Liquidity Observatory",
              desc: "Real Raydium, Orca, and Meteora pool depth analysis, constant-product exit slippage, Liquidity Cliff curves, and LP Impermanent Loss.",
              href: "/liquidity",
            },
            {
              icon: Activity,
              title: "Quantitative Risk Lab & Backtester",
              desc: "Aligned covariance, component risk contributions, 90/95/99% VaR & Expected Shortfall, plus strict no-lookahead walk-forward backtests.",
              href: "/risk",
            },
            {
              icon: ShieldCheck,
              title: "Token Security & Devnet Risk Proof",
              desc: "SPL & Token-2022 mint/freeze/extension inspection, deterministic Intelligence Council, PDF/CSV/JSON exports, and optional Solana Devnet attestation.",
              href: "/security",
            },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <Link
                key={feat.title}
                href={feat.href}
                className="bs-panel p-5 space-y-2 hover:border-[#38C7D9] transition-colors"
              >
                <Icon className="w-5 h-5 text-[#D4AE63]" />
                <h2 className="font-display text-sm font-semibold text-[#F1F4F8]">{feat.title}</h2>
                <p className="text-xs text-[#8792A5] leading-relaxed">{feat.desc}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <footer className="mt-auto border-t border-[#28313E] bg-[#0B0E14] py-4 px-6 text-xs text-[#8792A5]">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>BLACKSWAN — Quantitative Crypto Risk Intelligence · CoinGecko × Superteam Long Tail</span>
          <span>No registration required · Market data attributed to CoinGecko &amp; Solana RPC</span>
        </div>
      </footer>
    </div>
  );
}
