# BLACKSWAN — Quantitative Crypto Risk Intelligence

> **Every portfolio looks safe until it isn't.**
> *See the crash before you live through it.*

BLACKSWAN is a cryptocurrency portfolio research application and Solana liquidity terminal built for the **CoinGecko × Superteam Long Tail Hackathon** (*Trading & Financial Markets* track). Its estimates are subject to the data coverage and execution-model limits below.

---

## Problem Statement

Most crypto portfolio tools focus on spot balances and historical green charts while masking systemic tail fragility:

- **Hidden correlation collapse** — assets that appear diversified in calm markets converge toward `+1.0` during acute selloffs.
- **Illiquid exit cliffs** — mark-to-market balances on long-tail Solana tokens ignore DEX pool depth, fee tiers, and slippage under liquidity drain.
- **Opaque token permissions** — active SPL / Token-2022 mint, freeze, or transfer-hook authorities introduce structural custody and supply risks.
- **Fragile treasury runways** — protocol and DAO treasuries heavily exposed to volatile crypto or concentrated stablecoins can rapidly breach operational runway during depeg events.

BLACKSWAN replaces superficial price tracking with independently verifiable quantitative finance, WebAssembly optimization, 50,000-path stochastic simulation, historical crisis replay, DEX Liquidity Cliff modeling, and optional Solana Devnet cryptographic report attestation.

---

## Application Screenshots

[Recorded Chromium product walkthrough (22 seconds, 1280 × 720)](public/demo.webm) shows the running terminal, portfolio, crisis simulator, risk history, live read-only Raydium quote, council, and report generation. Recorded locally on 2026-12-06; no public demo URL is available before deployment.

| Landing & Live BTC/SOL Risk Pulse | Market Terminal (OHLC Candlesticks & Rankings) |
|---|---|
| ![BLACKSWAN Landing Page](public/screenshots/landing.png) | ![BLACKSWAN Market Terminal](public/screenshots/terminal.png) |

| Black Swan Crisis Simulator (Contagion Cascade) | Solana DEX Liquidity Observatory & Liquidity Cliff |
|---|---|
| ![BLACKSWAN Crisis Simulator](public/screenshots/simulator.png) | ![BLACKSWAN Liquidity Observatory](public/screenshots/liquidity.png) |

---

## Complete 15-Section Product Architecture

1. **Landing Page (`/`)** — Geometric candlestick swan emblem, live 90-day CoinGecko BTC/SOL drawdown curve, direct read-only wallet inspection, and immediate terminal entry (no registration required).
2. **Market Terminal (`/terminal`)** — CoinGecko global search, Solana ecosystem, stablecoins, long-tail (rank 80+), trending Solana DEX pools, watchlists, asset comparison, ECharts OHLC candlesticks & volume, realized volatility, max drawdown, and data freshness badges.
3. **Portfolio Command Center (`/portfolio`)** — Manual, hypothetical, wallet-imported, and treasury portfolios; quantity or weight allocation modes; fixed/constant-weight/monthly rebalancing; CSV/JSON import & export; read-only Solana wallet aggregation separating priced vs. unpriced tokens.
4. **Quantitative Risk Laboratory (`/risk`)** — Aligned UTC return matrices, sample & stabilized covariance, correlation heatmaps, Euler component risk contributions, drawdown curves, Sharpe/Sortino/Calmar/Beta/Tracking Error, and 90%/95%/99% Historical & Parametric VaR / Expected Shortfall across 1d, 7d, 30d, and 90d horizons.
5. **Portfolio Optimizer (`/optimizer`)** — Eight formulations solved via **HiGHS WebAssembly LP/QP** and **Rust WebAssembly** (`min_cvar` Rockafellar-Uryasev LP, `min_variance`, `target_return_min_variance`, `mean_variance`, Charnes-Cooper `max_sharpe`, Spinu `risk_parity`, `equal_weight`, `liquidity_constrained`) with turnover, concentration, stablecoin floor, long-tail cap, liquidity bounds, 16-point efficient frontier, and independent feasibility/residual verification.
6. **Monte Carlo Future Explorer (`/monte-carlo`)** — Off-main-thread Web Worker + Rust WASM kernel (`Xoshiro256++`) executing 100 to 50,000 paths across 7–365 days using Multivariate Student-t, Correlated Gaussian, Block Bootstrap, and Historical Bootstrap with deterministic seeds, cancellation, fan charts (`P1`–`P99`), and terminal wealth distributions.
7. **Black Swan Crisis Simulator (`/simulator`)** — Ten configurable scenarios (`Bitcoin Collapse`, `Solana Winter`, `Stablecoin Depeg`, `Liquidity Apocalypse`, `Correlation Collapse`, `Long Tail Extinction`, `Treasury Run`, `Leverage Liquidation Cascade`, `Tokenized Asset Dislocation`, and `BLACKSWAN PROTOCOL`) with per-asset overrides, leverage/margin breach calculation, liquidity-adjusted recoverable value, and contagion cascade stages.
8. **Historical Crisis Replay (`/replay`)** — Retrospective replay over March 2020, May 2021, May 2022 Terra, June 2022 Liquidity, November 2022 FTX, August 2024 Carry Unwind, and custom ranges with pre-launch asset detection and survivorship bias disclosure.
9. **Strategy Backtester (`/backtester`)** — Strict no-lookahead bar-close signal evaluation across 8 strategies (`buy_and_hold`, `equal_weight_rebalance`, `ma_crossover`, `momentum`, `mean_reversion`, `volatility_targeting`, `risk_budget`, `drawdown_defensive`) with fee/slippage bps, execution delays, cash accounting, trade ledger, and separate in-sample/out-of-sample walk-forward folds. Observed 24-hour pool volume and shared-pool participation cap historical trades, with snapshot-data limitations disclosed.
10. **Liquidity Observatory & LP Intelligence (`/liquidity`)** — Solana Raydium, Orca, and Meteora pool discovery, constant-product (`x * y = k`) impact & fee modeling, explicit CLMM/DLMM bounded-depth disclosures, signature **Liquidity Cliff** visualization, recent DEX trades, full-range LP Impermanent Loss vs. HODL simulation, and read-only Jupiter direct venue quotes with route attribution.
11. **Token Security Scanner (`/security`)** — Read-only SPL & Token-2022 mint inspection via Solana RPC (`mintAuthority`, `freezeAuthority`, Token-2022 extensions, `getTokenLargestAccounts`) merged with CoinGecko pool/security endpoints, indicator weights, coverage percentage, and fraud-non-guarantee disclosure.
12. **Treasury Management (`/treasury`)** — Multi-asset DAO liability modeling, monthly burn rate, stablecoin buffer monitoring, and solvency runway in months under Base, Stablecoin-Only, Bear, and BLACKSWAN PROTOCOL shocks.
13. **Intelligence Council (`/council`)** — Six deterministic risk specialists (`SENTINEL`, `ABYSS`, `ORACLE`, `ATLAS`, `WARDEN`, `BLACKSWAN`) synthesizing shared calculations and an observed Solana asset/pool dependency graph into evidence-backed diagnostics (plus optional server-side model summary if authorized credentials exist).
14. **Risk Vault & Risk Proof (`/vault`)** — Canonical JSON serialization, SHA-256 fingerprinting, formula-safe CSV, JSON, and multi-page institutional PDF exports, plus optional **Solana Devnet SPL Memo** attestation and independent on-chain transaction verification.
15. **Settings & Methodology (`/methodology`)** — Configurable risk-free rate, annualization convention (`365` / `252`), Solana RPC cluster, live CoinGecko API health telemetry, workspace export/import/reset, and full mathematical documentation.

---

## CoinGecko & Solana Integration

### CoinGecko Server-Side Service (`lib/coingecko/`)
- **Server-Only Credentials**: `COINGECKO_API_KEY` is read strictly on the server and never bundled into client chunks (`scripts/check-bundle-secrets.mjs` scans `.next/static`).
- **Plan-Aware Routing**:
  - `analyst` / `pro` tiers route to `https://pro-api.coingecko.com/api/v3` with `x-cg-pro-api-key`.
  - `demo` tier routes to `https://api.coingecko.com/api/v3` with `x-cg-demo-api-key`.
  - `public` keyless mode routes to `https://api.coingecko.com/api/v3` (and optionally official GeckoTerminal Public API `https://api.geckoterminal.com/api/v2` for DEX pool discovery/OHLCV/trades when `COINGECKO_ALLOW_GECKOTERMINAL_FALLBACK=true`), while Analyst-exclusive endpoints (`/top_holders`, `>365d` historical ranges) honestly report entitlement requirements rather than inventing data.
- **Resilience**: Zod response schema validation, upstream host allowlisting, in-flight request deduplication, sliding-window rate-limit enforcement, bounded concurrency, LRU TTL caching with explicit `live`/`cached`/`stale`/`historical` attribution, bounded retries with `Retry-After` backoff, and `AbortSignal` timeouts.

### Solana Integration (`lib/solana/` & `components/wallet/`)
- **Wallet Standard Discovery**: Discovers compatible Wallet Standard extensions via `@wallet-standard/app` (`StandardConnect`, `StandardEvents`, `SolanaSignAndSendTransaction`), handling account changes and explicit signing without requesting private keys or triggering automatic transactions on connect.
- **Exact Mint & Decimal Pipeline**: Queries native SOL (`getBalance`) plus both SPL Token (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) via `getTokenAccountsByOwner`, aggregates duplicate token accounts by mint using `BigInt`, maps mints to CoinGecko assets strictly by verified base58 mint address, and separates unpriced holdings from total portfolio value.
- **Solana Devnet Risk Proof**: Uses `@solana/kit` + `@solana-program/memo` to write ONLY `{ p: "BLACKSWAN_RISK_PROOF", v: 1, sha256, mv, ts }` on Solana Devnet (never exposing holdings on-chain). `/api/solana/verify-proof` requires the expected SHA-256 and checks a successful transaction containing the exact Memo program and schema. A live signed attestation has not yet been completed.
- **Read-only DEX Quotes**: Jupiter Swap V2 supplies a best-route quote; the deprecated Metis V1 quote endpoint supplies direct Raydium, Orca, or Meteora venue-filtered routes. Responses retain actual route labels, pool keys, source, retrieval time and cache freshness. A venue filter does not guarantee the specific CoinGecko pool selected in the UI. No swap is signed or submitted.

---

## Technical Architecture

```text
blackswan/
├── app/                     # Next.js 16 App Router pages (15 views) & Route Handlers (/api/*)
├── components/              # Shared TerminalShell, ECharts wrapper, WalletProvider, UI cards
├── lib/
│   ├── coingecko/           # Server-only CoinGecko client, Zod schemas, rate limiter & cache
│   ├── solana/              # SSRF-guarded RPC client, BigInt decimals, mint registry, Devnet memo
│   ├── portfolio/           # Reconciled valuation & sanitized CSV/JSON import
│   ├── quantitative/        # Aligned returns, covariance, Jacobi eigen PSD stabilization, VaR/ES
│   ├── optimization/        # HiGHS WASM LP/QP & Rust WASM Risk Parity + constraint verifier
│   ├── monte-carlo/         # WASM stochastic simulation coordinator (up to 50,000 paths)
│   ├── scenarios/           # 10 Black Swan crisis engines & Historical Crisis Replay
│   ├── backtesting/         # No-lookahead 8-strategy paper backtester & walk-forward folds
│   ├── liquidity/           # Constant-product AMM swap cost, Liquidity Cliff, LP Impermanent Loss
│   ├── security/            # Transparent weighted Token Security indicator scorer
│   ├── treasury/            # Multi-asset DAO burn & stress runway engine
│   ├── council/             # 6 deterministic quantitative diagnostic specialists
│   ├── reports/             # Canonical JSON, SHA-256, CSV escaping, jsPDF generator
│   ├── storage/             # IndexedDB workspace persistence (idb)
│   ├── store/               # Unified Zustand application state
│   ├── wasm/                # Typed Rust WASM linear-memory bridge
│   └── workers/             # Web Worker promise/cancellation manager
├── wasm/                    # Rust crate compiled to public/wasm/blackswan_quant.wasm
├── workers/                 # Dedicated Web Worker running WASM solvers off the UI thread
├── public/                  # Static WASM binaries (blackswan_quant.wasm, highs.wasm) & screenshots
├── tests/                   # Mathematical benchmarks, fast-check property tests, integration & E2E
├── scripts/                 # WASM build, asset copy, cross-platform live runner & bundle secret check
├── Dockerfile               # Production multi-stage container build
└── .github/workflows/ci.yml # Automated CI pipeline
```

---

## Installation & Commands

### Prerequisites
- Node.js `>= 22`
- pnpm `>= 10`
- *(Optional)* Rust toolchain with `wasm32-unknown-unknown` target if recompiling `wasm/src/lib.rs` (prebuilt `public/wasm/blackswan_quant.wasm` is already included).

### Setup

```bash
pnpm install
cp .env.example .env.local
# Optional: Add COINGECKO_API_KEY and set COINGECKO_API_TIER=analyst in .env.local
```

### Scripts

| Command | Purpose |
|---|---|
| `pnpm dev` | Start Next.js development server (`http://localhost:3000`) |
| `pnpm build` | Copy HiGHS WASM assets and build optimized production app |
| `pnpm start` | Start production Next.js server |
| `pnpm typecheck` | Run TypeScript strict compiler (`tsc --noEmit`) |
| `pnpm lint` | Run ESLint across codebase |
| `pnpm test` | Run unit, mathematical verification, property-based & mocked integration tests |
| `pnpm test:live` | Run live CoinGecko & Solana Mainnet RPC verification tests |
| `pnpm test:e2e` | Run Playwright Chromium end-to-end suite against production build |
| `pnpm demo:record` | Record a real browser walkthrough from a running app at `BLACKSWAN_DEMO_URL` (default `http://127.0.0.1:3000`) |
| `pnpm security:check` | Scan `.next/static` production chunks for secret leaks |
| `pnpm wasm:build` | Recompile `wasm/src/lib.rs` to `public/wasm/blackswan_quant.wasm` |

---

## Mathematical Methodology & Verification Results

### Verified Analytical Benchmarks (`tests/unit/math-verification.test.ts` & `tests/unit/property-invariants.test.ts`)

| Verification Test Case | Expected Result | Observed Result | Status |
|---|---|---|---|
| 2-Asset Portfolio Variance (`w=[0.6,0.4], σ=[0.2,0.3], ρ=0.5`) | `0.0432` (`σ = 20.7846%`) | Exact match (`toBeCloseTo(..., 12)`) | Passed |
| Euler Component Risk Decomposition (`Σ CRC_i`) | `== σ_p` (`Σ PRC_i == 1`) | Exact match (`toBeCloseTo(..., 10)`) | Passed |
| Constant-Product AMM Swap (`TVL=$1M, dx=$10k, fee=25bps`) | Output `$9,779.891171` | Exact match (`toBeCloseTo(..., 8)`) | Passed |
| Full-Range Impermanent Loss (`r = 4.0`) | `-20.0%` (`-0.20`) | Exact match (`toBeCloseTo(..., 12)`) | Passed |
| 3x Leverage Liquidation (`-40%` spot, `-10%` stable, `15%` maint) | Debt `$200k`, Equity `$0`, Breach `true` | Exact match | Passed |
| HiGHS Min Empirical CVaR LP & Infeasible Constraint Detection | `Optimal` feasible; `Infeasible` when `Σ lb > 1` | Verified | Passed |
| No-Lookahead Strategy Backtest (perturbing final bar `t=29`) | Prior equity & trades bit-identical | Verified | Passed |
| Canonical SHA-256 Tamper Detection & CSV Formula Escaping | Hash mismatch on edit; `=,+,-,@` prefixed `'` | Verified | Passed |
| `fast-check` Property Invariants (reconciliation, PSD variance ≥ 0, monotonic VaR 90 ≤ 95 ≤ 99, ordered MC quantiles, Risk Parity bounds, BigInt token decimals) | All invariants hold across generated inputs | 6/6 property suites passed | Passed |

---

## Measured Performance Benchmarks

Measured locally on Node v24.16.0 / Windows (`tests/unit/benchmarks.test.ts`) across a 5-asset portfolio (`365` daily observations, Student-t `90`-day horizon, HiGHS WASM + Rust WASM `blackswan_quant.wasm`):

| Workload | Measured Runtime | Engine |
|---|---|---|
| Portfolio Valuation (5 positions + cash) | `0.288 ms` | TypeScript |
| Quantitative Risk Lab (alignment, covariance, VaR/ES matrix) | `8.14 ms` | TypeScript |
| Backtest (365 days, Volatility Targeting + Walk-Forward) | `8.20 ms` | TypeScript |
| Minimum Empirical CVaR Optimization (180 rows LP + 16-pt Frontier) | `131.08 ms` | HiGHS WASM |
| Monte Carlo — 1,000 Paths (Student-t, 90d) | `61.35 ms` | Rust WASM |
| Monte Carlo — 10,000 Paths (Student-t, 90d) | `332.96 ms` | Rust WASM |
| Monte Carlo — 50,000 Paths (Student-t, 90d) | `1,434.02 ms` | Rust WASM |

- Production build, type checking and lint: passed on 2026-12-06. Browser suite: 8/8 passed across all 15 routes, with portfolio persistence and validated import/export, simulation, report export, optimization error handling, liquidity quotes, backtesting, token security, risk-history refresh and rate-limit disclosure, dated treasury persistence and mobile checks.
- Automated calculations and integration suite: 63/63 passed, including independent feasibility checks for all eight optimization methods, all four Monte Carlo methodologies, all ten crisis scenarios, eight backtesting strategies, import validation, shared-pool capacity and observed pool-network coverage. Authenticated live CoinGecko Analyst, Solana RPC and read-only Jupiter tests: 5/5 passed, including mint pricing, pool candles, token information, holder entitlements and a Raydium direct route quote.
- Secret scan (`pnpm security:check`): `51` static bundle files scanned, `0` violations.
- Dependency audit (`pnpm audit --prod`): `0` known vulnerabilities.

---

## Security Boundaries & Known Limitations

- **Deployment URL**: Not available. A public hosting account and deployment authorization are required. **Demonstration**: The local recording is [public/demo.webm](public/demo.webm); no hosted demonstration URL is available before deployment.
- **Verification scope**: The browser suite exercises representative workflows but does not test every control, solver method, Monte Carlo method, crisis preset, or backtest strategy end to end. The live API tests validate representative CoinGecko Analyst, Solana RPC and Jupiter endpoints, not every supported mint or pool. No real devnet wallet signature or transaction has been submitted.
- **Execution models**: Pool-level liquidity estimates and constant-product impact are approximations for concentrated or bin-based pools; exact tick/bin state replay and simultaneous cross-pool liquidation are not implemented. The council's pool graph records observed structural dependencies, not causal price contagion or additive losses. Read-only quotes are observed Jupiter routes and may not use the selected CoinGecko pool. Jupiter's venue-filtered Metis V1 endpoint is deprecated and can change availability. Mark-to-market value can exceed immediately recoverable proceeds.
- **Financial model limits**: Risk statistics describe only the historical assets and dates with coverage. Assets without usable history are excluded from analytical estimates and shown as uncovered exposure. Backtests and stress tests are research scenarios, not observed execution or an assurance of future solvency.
- **Public API limits**: In-process request limits protect a single server instance. A multi-instance public deployment needs an external shared rate limiter or gateway policy before exposing model-backed routes at scale. The keyless Jupiter quote path has a two-second per-instance budget.
- **Zero Credential Leakage**: `COINGECKO_API_KEY` and optional `COUNCIL_LLM_API_KEY` remain server-only.
- **SSRF & Input Validation**: All route parameters are validated with Zod; Solana addresses are verified as valid base58 public keys; upstream CoinGecko & Solana RPC hostnames are strictly allowlisted (`pro-api.coingecko.com`, `api.coingecko.com`, `api.geckoterminal.com`, and configured `ALLOWED_SOLANA_RPC_HOSTS`).
- **CSV Formula Injection Mitigation**: Leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters are prefixed with `'` during CSV export and stripped on CSV import.
- **CoinGecko Plan Entitlements**: Without an Analyst/Pro `COINGECKO_API_KEY`, historical range lookups older than 365 days and CoinGecko `/top_holders` report an explicit entitlement requirement, while Solana RPC `getTokenLargestAccounts` and GeckoTerminal public DEX pool endpoints provide live fallback data with transparent source attribution.
- **CLMM/DLMM Liquidity Approximation**: Concentrated-liquidity pools (Orca Whirlpools, Raydium CLMM, Meteora DLMM) use pool-level reserve depth proxies and disclose that exact tick-array distributions are required for exact multi-tick quote math.
- **No Custody or Advice**: BLACKSWAN performs read-only financial analysis and does not execute swaps, manage private keys, or certify investment safety or token fraud absence.

---

## License & Data Attribution

- **License**: [MIT License](LICENSE)
- **Market Data**: Powered by [CoinGecko API](https://www.coingecko.com/en/api)
- **Blockchain Data**: Solana JSON-RPC & Wallet Standard
