import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const ALL_ROUTES = [
  { path: "/", heading: "EVERY PORTFOLIO LOOKS SAFE UNTIL IT ISN'T." },
  { path: "/terminal", heading: "Market Terminal" },
  { path: "/portfolio", heading: "Portfolio Command Center" },
  { path: "/risk", heading: "Quantitative Risk Laboratory" },
  { path: "/optimizer", heading: "Portfolio Optimizer" },
  { path: "/monte-carlo", heading: "Monte Carlo Future Explorer" },
  { path: "/simulator", heading: "Black Swan Crisis Simulator" },
  { path: "/replay", heading: "Historical Crisis Replay" },
  { path: "/backtester", heading: "Strategy Backtester" },
  { path: "/liquidity", heading: "Liquidity Observatory & LP Intelligence" },
  { path: "/security", heading: "Token Security Scanner" },
  { path: "/treasury", heading: "Treasury Management" },
  { path: "/council", heading: "Intelligence Council" },
  { path: "/vault", heading: "Risk Vault & BLACKSWAN Risk Proof" },
  { path: "/methodology", heading: "Settings & Quantitative Methodology" },
];

test.describe("BLACKSWAN Full Application End-to-End Suite", () => {
  test("visits all 15 routes with zero page errors and captures desktop views", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    const shotDir = path.join(process.cwd(), "public", "screenshots");
    fs.mkdirSync(shotDir, { recursive: true });

    for (const r of ALL_ROUTES) {
      await page.goto(r.path, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: r.heading })).toBeVisible({ timeout: 15_000 });
      if (r.path === "/") {
        await page.waitForTimeout(2500);
        await page.screenshot({ path: path.join(shotDir, "landing.png"), fullPage: false });
      }
      if (r.path === "/terminal") {
        await page.waitForTimeout(2500);
        await page.screenshot({ path: path.join(shotDir, "terminal.png"), fullPage: false });
      }
      if (r.path === "/simulator") {
        await page.waitForTimeout(2000);
        await page.screenshot({ path: path.join(shotDir, "simulator.png"), fullPage: false });
      }
      if (r.path === "/liquidity") {
        await page.waitForTimeout(2500);
        await page.screenshot({ path: path.join(shotDir, "liquidity.png"), fullPage: false });
      }
    }
    expect(pageErrors).toEqual([]);
  });

  test("verifies portfolio creation, persistence across reload, crisis simulation, and risk vault export", async ({
    page,
  }) => {
    await page.goto("/portfolio");
    await expect(page.getByRole("heading", { name: "Portfolio Command Center" })).toBeVisible();

    await page.getByPlaceholder("Portfolio name...").fill("E2E Institutional Desk");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("heading", { name: "E2E Institutional Desk" })).toBeVisible();

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "E2E Institutional Desk" })).toBeVisible({ timeout: 10_000 });

    await page.goto("/simulator");
    await expect(page.getByText("Cause-and-Effect Contagion Cascade")).toBeVisible();
    await page.getByRole("button", { name: /Store Run/i }).click();
    await expect(page.getByText(/Saved BLACKSWAN PROTOCOL run to Risk Vault/i)).toBeVisible();

    await page.goto("/vault");
    await page.getByRole("button", { name: /Generate & Save Report/i }).click();
    await expect(page.getByText(/SHA-256:/)).toBeVisible();

    const csvDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "CSV" }).first().click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/);
  });

  test("verifies infeasible optimization detection, liquidity LP tab, and backtester", async ({
    page,
  }) => {
    await page.goto("/optimizer");
    // Wait until live spot price valuation populates (> $0) and historical alignment finishes
    await expect(page.locator("header").getByText(/\$[1-9]/)).toBeVisible({ timeout: 25_000 });
    const solveBtn = page.getByRole("button", { name: "Solve Constrained Optimization" });
    await expect(solveBtn).toBeEnabled({ timeout: 25_000 });
    // Set impossible minWeight=0.8 with 4 assets -> must surface Infeasible status cleanly
    const minWtInput = page.locator("label:has-text('Min Asset Wt') + input");
    await minWtInput.fill("0.8");
    await solveBtn.click();
    await expect(page.getByText("Infeasible").first()).toBeVisible({ timeout: 15_000 });

    // Check Liquidity LP tab
    await page.goto("/liquidity");
    await page.getByRole("button", { name: "LP Position Intelligence" }).click();
    await expect(page.getByText("Impermanent Loss", { exact: true })).toBeVisible({
      timeout: 20_000,
    });

    // Check Backtester & Monte Carlo 1,000-path execution
    await page.goto("/backtester");
    await page.getByRole("button", { name: /Run Paper Backtest/i }).click();
    await expect(page.getByText(/Equity Curve vs Benchmark/i)).toBeVisible({ timeout: 10_000 });

    await page.goto("/monte-carlo");
    await page.getByLabel("Simulation Paths").selectOption("1000");
    await page.getByRole("button", { name: /Execute Simulation/i }).click();
    await expect(page.getByText(/rust_wasm/i)).toBeVisible({ timeout: 15_000 });
  });

  test("verifies Solana wallet read-only error handling, live mint security scan, and responsive mobile layout", async ({
    page,
  }) => {
    await page.goto("/portfolio");
    await page.getByPlaceholder(/Enter Solana public wallet address/i).fill("invalid-address-123");
    await page.getByRole("button", { name: /Retrieve On-Chain Holdings/i }).click();
    await expect(page.getByText(/Invalid Solana base58 public address/i)).toBeVisible();

    await page.goto("/security");
    await page.getByRole("button", { name: /Scan Mint Evidence/i }).click();
    await expect(page.getByText("Mint Authority Status")).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText(/Observed indicator index only/i)).toBeVisible();

    // Responsive mobile viewport check (no horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/terminal");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.getByRole("link", { name: "Black Swan Simulator" })).toBeVisible();
  });

  test("round trips a validated portfolio export and rejects malformed portfolio and workspace imports", async ({ page }) => {
    await page.goto("/portfolio");
    await expect(page.getByRole("heading", { name: "Portfolio Command Center" })).toBeVisible();
    const before = await page.locator('button[title="Duplicate portfolio"]').count();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export JSON" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.json$/);
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const portfolioUpload = page.locator('input[type="file"][accept=".csv,.json"]');
    await portfolioUpload.setInputFiles({
      name: download.suggestedFilename(), mimeType: "application/json", buffer: fs.readFileSync(filePath!),
    });
    await expect(page.locator('button[title="Duplicate portfolio"]')).toHaveCount(before + 1);
    await portfolioUpload.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from('{"positions":[]}') });
    await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
    await expect(page.locator('button[title="Duplicate portfolio"]')).toHaveCount(before + 1);

    await page.goto("/methodology");
    const workspaceDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Workspace" }).click();
    const workspaceDownload = await workspaceDownloadPromise;
    expect(workspaceDownload.suggestedFilename()).toMatch(/\.json$/);
    await page.locator('input[type="file"][accept=".json"]').setInputFiles({
      name: "invalid-workspace.json", mimeType: "application/json", buffer: Buffer.from('{"version":1,"portfolios":[]}'),
    });
    await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
  });

  test("shows history provenance, refreshes risk data, and persists a dated treasury event", async ({ page }) => {
    await page.goto("/risk");
    await expect(page.getByRole("heading", { name: "Quantitative Risk Laboratory" })).toBeVisible();
    await expect(page.getByText(/BTC: coingecko_/)).toBeVisible({ timeout: 25_000 });
    await page.getByRole("button", { name: "180D Window" }).click();
    await expect(page.getByText(/BTC: coingecko_/)).toBeVisible({ timeout: 25_000 });
    await page.getByRole("button", { name: "Refresh data" }).click();
    await expect(page.getByText(/last observation/i).first()).toBeVisible({ timeout: 25_000 });

    await page.goto("/treasury");
    await page.getByLabel("First due date").fill("2030-01-15");
    await page.getByLabel("Cash flow recurrence").selectOption("once");
    await page.getByLabel("Cash flow direction").selectOption("funding");
    await page.getByPlaceholder("Liability description...").fill("E2E grant funding");
    await page.getByPlaceholder("Monthly USD").fill("5000");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByText("E2E grant funding")).toBeVisible();
    await page.reload();
    await expect(page.getByText("E2E grant funding")).toBeVisible({ timeout: 10_000 });
  });

  test("retrieves a read-only venue quote with actual route attribution", async ({ page }) => {
    await page.goto("/liquidity");
    await expect(page.getByRole("heading", { name: "Observed Read-Only Swap Quote" })).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Quote output mint override").fill("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    await page.getByLabel("Quote route venue").selectOption("raydium");
    await page.getByRole("button", { name: "Get read-only quote" }).click();
    await expect(page.getByText(/jupiter_metis_v1_quote/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Route: Raydium/)).toBeVisible();
  });

  test("discloses history rate-limit failures instead of reporting whole-portfolio risk", async ({ page }) => {
    await page.route("**/api/cg/history?**", async (route) => {
      await route.fulfill({ status: 429, contentType: "application/json",
        body: JSON.stringify({ error: "CoinGecko request budget reached" }) });
    });
    await page.goto("/risk");
    await expect(page.getByRole("alert").filter({ hasText: "Historical coverage failed" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Affected exposure is excluded from risk estimates/)).toBeVisible();
    await expect(page.getByText("—", { exact: true }).first()).toBeVisible();
  });
});
