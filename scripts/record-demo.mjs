import { chromium } from "@playwright/test";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";

const baseUrl = process.env.BLACKSWAN_DEMO_URL || "http://127.0.0.1:3000";
const outputDir = path.join(process.cwd(), "public");
const tempDir = path.join(process.cwd(), "test-results", "demo-recording");
await mkdir(tempDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  recordVideo: { dir: tempDir, size: { width: 1280, height: 720 } },
});
const page = await context.newPage();
const pause = (ms) => page.waitForTimeout(ms);
try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "EVERY PORTFOLIO LOOKS SAFE UNTIL IT ISN'T." }).waitFor();
  await pause(1800);

  await page.goto(`${baseUrl}/terminal`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Market Terminal" }).waitFor();
  await pause(2000);

  await page.goto(`${baseUrl}/portfolio`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Portfolio Command Center" }).waitFor();
  await pause(2000);

  await page.goto(`${baseUrl}/simulator`, { waitUntil: "domcontentloaded" });
  await page.getByText("Cause-and-Effect Contagion Cascade").waitFor();
  await pause(2000);

  await page.goto(`${baseUrl}/risk`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Quantitative Risk Laboratory" }).waitFor();
  await page.getByText(/BTC: coingecko_/).waitFor({ timeout: 30_000 });
  await pause(1800);

  await page.goto(`${baseUrl}/liquidity`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Observed Read-Only Swap Quote" }).waitFor({ timeout: 30_000 });
  await page.getByLabel("Quote output mint override").fill("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  await page.getByLabel("Quote route venue").selectOption("raydium");
  await page.getByRole("button", { name: "Get read-only quote" }).click();
  await page.getByText(/jupiter_metis_v1_quote/).waitFor({ timeout: 30_000 });
  await pause(2200);

  await page.goto(`${baseUrl}/council`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Intelligence Council" }).waitFor();
  await pause(2200);

  await page.goto(`${baseUrl}/vault`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Risk Vault & BLACKSWAN Risk Proof" }).waitFor();
  await page.getByRole("button", { name: /Generate & Save Report/i }).click();
  await page.getByText(/SHA-256:/).waitFor({ timeout: 10_000 });
  await pause(2500);
} finally {
  const video = page.video();
  await context.close();
  await browser.close();
  if (video) {
    const target = path.join(outputDir, "demo.webm");
    await copyFile(await video.path(), target);
    console.log(`Recorded genuine browser walkthrough: ${target} (${(await stat(target)).size} bytes)`);
  }
  await rm(tempDir, { recursive: true, force: true });
}
