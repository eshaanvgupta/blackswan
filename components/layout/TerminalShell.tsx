"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Archive,
  BarChart3,
  Briefcase,
  Cpu,
  Droplets,
  Flame,
  History,
  Home,
  Landmark,
  Menu,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { BlackswanLogo } from "@/components/brand/BlackswanLogo";
import { usePortfolioData } from "@/components/hooks/usePortfolioData";
import { useSolanaWallet } from "@/components/wallet/WalletProvider";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: string;
}

export const TERMINAL_NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", icon: Home, group: "Core" },
  { href: "/terminal", label: "Market Terminal", icon: BarChart3, group: "Core" },
  { href: "/portfolio", label: "Portfolio Command", icon: Briefcase, group: "Core" },
  { href: "/risk", label: "Risk Laboratory", icon: Activity, group: "Quantitative" },
  { href: "/optimizer", label: "Portfolio Optimizer", icon: SlidersHorizontal, group: "Quantitative" },
  { href: "/monte-carlo", label: "Monte Carlo Explorer", icon: Cpu, group: "Quantitative" },
  { href: "/simulator", label: "Black Swan Simulator", icon: Flame, group: "Stress & Replay" },
  { href: "/replay", label: "Historical Replay", icon: History, group: "Stress & Replay" },
  { href: "/backtester", label: "Strategy Backtester", icon: TrendingUp, group: "Stress & Replay" },
  { href: "/liquidity", label: "Liquidity Observatory", icon: Droplets, group: "Solana On-Chain" },
  { href: "/security", label: "Token Security", icon: ShieldAlert, group: "Solana On-Chain" },
  { href: "/treasury", label: "Treasury Desk", icon: Landmark, group: "Solana On-Chain" },
  { href: "/council", label: "Intelligence Council", icon: Users, group: "Governance" },
  { href: "/vault", label: "Risk Vault", icon: Archive, group: "Governance" },
  { href: "/methodology", label: "Settings & Methodology", icon: Settings, group: "Governance" },
];

export function TerminalShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [walletModalOpen, setWalletModalOpen] = useState(false);

  const portfolios = useWorkspaceStore((s) => s.portfolios);
  const activePortfolioId = useWorkspaceStore((s) => s.activePortfolioId);
  const setActivePortfolioId = useWorkspaceStore((s) => s.setActivePortfolioId);
  const { valuation, isLoadingPrices, refetchAll } = usePortfolioData(90, {
    includeHistory: false,
  });

  const {
    wallets,
    connectedAddress,
    connectedWalletName,
    isConnecting,
    error: walletError,
    connectWallet,
    disconnectWallet,
  } = useSolanaWallet();

  const groups = ["Core", "Quantitative", "Stress & Replay", "Solana On-Chain", "Governance"];

  const filteredNav = TERMINAL_NAV_ITEMS.filter(
    (item) =>
      item.label.toLowerCase().includes(paletteQuery.toLowerCase()) ||
      item.group.toLowerCase().includes(paletteQuery.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#07090D] text-[#F1F4F8] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-[#28313E] bg-[#0B0E14]">
        <div className="h-14 px-4 flex items-center justify-between border-b border-[#28313E]">
          <Link href="/" className="flex items-center">
            <BlackswanLogo size={28} animated={false} showWordmark />
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4" aria-label="Primary Terminal Navigation">
          {groups.map((grp) => (
            <div key={grp}>
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8792A5]">
                {grp}
              </div>
              <div className="space-y-0.5">
                {TERMINAL_NAV_ITEMS.filter((i) => i.group === grp).map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                        active
                          ? "bg-[#171D27] text-[#D4AE63] border border-[#28313E]"
                          : "text-[#8792A5] hover:text-[#F1F4F8] hover:bg-[#10141B] border border-transparent"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[#28313E] text-[10px] text-[#8792A5] space-y-1">
          <div className="flex items-center justify-between">
            <span>Market Data</span>
            <span className="text-[#40CB95] font-mono-num">CoinGecko API</span>
          </div>
          <div className="flex items-center justify-between">
            <span>On-Chain</span>
            <span className="text-[#38C7D9] font-mono-num">Solana RPC</span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#0B0E14] border-r border-[#28313E] flex flex-col h-full">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#28313E]">
              <BlackswanLogo size={26} animated={false} showWordmark />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1 text-[#8792A5] hover:text-[#F1F4F8]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {TERMINAL_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileNavOpen(false)}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded text-xs font-medium ${
                      active
                        ? "bg-[#171D27] text-[#D4AE63] border border-[#28313E]"
                        : "text-[#8792A5] hover:text-[#F1F4F8]"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Terminal Bar */}
        <header className="h-14 shrink-0 border-b border-[#28313E] bg-[#10141B] px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded border border-[#28313E] text-[#8792A5] hover:text-[#F1F4F8]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-semibold tracking-tight text-[#F1F4F8] truncate">
                {title}
              </h1>
              {subtitle && (
                <p className="hidden md:block text-[11px] text-[#8792A5] truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Active Portfolio Selector */}
            <div className="hidden sm:flex items-center gap-1.5 bg-[#07090D] border border-[#28313E] rounded px-2 py-1">
              <Briefcase className="w-3.5 h-3.5 text-[#D4AE63]" />
              <select
                aria-label="Active Portfolio"
                value={activePortfolioId}
                onChange={(e) => setActivePortfolioId(e.target.value)}
                className="bg-transparent text-xs text-[#F1F4F8] outline-none max-w-[170px] truncate cursor-pointer"
              >
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#10141B] text-[#F1F4F8]">
                    {p.name}
                  </option>
                ))}
              </select>
              <span className="font-mono-num text-[11px] text-[#40CB95] border-l border-[#28313E] pl-2">
                ${valuation.totalPricedValueUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void refetchAll()}
              title="Refresh market prices and history"
              aria-label="Refresh market data"
              className="bs-btn-ghost px-2 py-1.5 flex items-center gap-1 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingPrices ? "animate-spin text-[#38C7D9]" : ""}`} />
              <span className="hidden xl:inline">Sync</span>
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="bs-btn-ghost px-2 py-1.5 flex items-center gap-1.5 text-xs"
              aria-label="Quick navigate"
            >
              <Search className="w-3.5 h-3.5 text-[#8792A5]" />
              <span className="hidden md:inline text-[#8792A5]">Jump</span>
            </button>

            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 border cursor-pointer ${
                connectedAddress
                  ? "bg-[#171D27] border-[#40CB95]/60 text-[#40CB95]"
                  : "bg-[#171D27] border-[#D4AE63]/60 text-[#D4AE63] hover:bg-[#1e2634]"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span className="font-mono-num">
                {connectedAddress
                  ? `${connectedAddress.slice(0, 4)}…${connectedAddress.slice(-4)}`
                  : "Wallet"}
              </span>
            </button>
          </div>
        </header>

        {/* Main Workspace Body */}
        <main className="flex-1 p-3 sm:p-5 space-y-5 max-w-[1600px] w-full mx-auto">
          {children}
        </main>

        {/* Institutional Attribution Bar */}
        <footer className="border-t border-[#28313E] bg-[#0B0E14] px-4 py-2.5 text-[11px] text-[#8792A5] flex flex-wrap items-center justify-between gap-2">
          <span>
            BLACKSWAN Quantitative Crypto Risk Intelligence · Powered by{" "}
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="text-[#D4AE63] hover:underline"
            >
              CoinGecko API
            </a>{" "}
            &amp; Solana RPC
          </span>
          <span>Read-only analytics · No custody · No financial advice</span>
        </footer>
      </div>

      {/* Quick Navigation Palette */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-20 p-4"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-lg bs-panel p-3 space-y-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-[#28313E] pb-2">
              <Search className="w-4 h-4 text-[#8792A5]" />
              <input
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                placeholder="Jump to workspace section..."
                className="w-full bg-transparent text-sm text-[#F1F4F8] outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="text-xs text-[#8792A5] hover:text-[#F1F4F8]"
              >
                ESC
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1">
              {filteredNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => {
                      router.push(item.href);
                      setPaletteOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded text-left text-xs hover:bg-[#171D27] cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-[#F1F4F8]">
                      <Icon className="w-3.5 h-3.5 text-[#D4AE63]" />
                      {item.label}
                    </span>
                    <span className="text-[10px] text-[#8792A5]">{item.group}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Solana Wallet Modal */}
      {walletModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setWalletModalOpen(false)}
        >
          <div
            className="w-full max-w-md bs-panel p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Solana Wallet Standard</h2>
              <button
                type="button"
                onClick={() => setWalletModalOpen(false)}
                className="text-[#8792A5] hover:text-[#F1F4F8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {connectedAddress ? (
              <div className="space-y-3">
                <div className="bs-panel-2 p-3 space-y-1">
                  <div className="text-[11px] text-[#8792A5]">
                    Connected via {connectedWalletName}
                  </div>
                  <div className="font-mono-num text-xs break-all text-[#40CB95]">
                    {connectedAddress}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWalletModalOpen(false);
                      router.push(`/portfolio?wallet=${encodeURIComponent(connectedAddress)}`);
                    }}
                    className="bs-btn-gold flex-1"
                  >
                    Analyze Wallet Holdings
                  </button>
                  <button
                    type="button"
                    onClick={() => void disconnectWallet()}
                    className="bs-btn-ghost"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-[#8792A5]">
                  Connect Phantom, Solflare, or any Wallet Standard browser wallet. Connecting
                  never requests seed phrases or initiates automatic transactions.
                </p>

                {wallets.length > 0 ? (
                  <div className="space-y-2">
                    {wallets.map((w) => (
                      <button
                        key={w.name}
                        type="button"
                        disabled={isConnecting}
                        onClick={() => void connectWallet(w.name)}
                        className="w-full bs-btn-ghost flex items-center justify-between py-2.5"
                      >
                        <span className="font-medium">{w.name}</span>
                        <span className="text-[11px] text-[#38C7D9]">Connect</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="bs-panel-2 p-3 text-xs text-[#8792A5] space-y-2">
                    <div>
                      No Wallet Standard browser extension detected in this browser session.
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setWalletModalOpen(false);
                        router.push("/portfolio");
                      }}
                      className="bs-btn-gold w-full"
                    >
                      Analyze Any Public Solana Address (No Signature Needed)
                    </button>
                  </div>
                )}

                {walletError && (
                  <div className="text-xs text-[#FF5263] bg-[#FF5263]/10 border border-[#FF5263]/30 p-2 rounded">
                    {walletError}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
