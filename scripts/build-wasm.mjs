import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const wasmDir = path.join(root, "wasm");
const outDir = path.join(root, "public", "wasm");
fs.mkdirSync(outDir, { recursive: true });

console.log("Building blackswan_quant.wasm via cargo (wasm32-unknown-unknown)...");
execFileSync(
  "cargo",
  ["build", "--release", "--target", "wasm32-unknown-unknown"],
  { cwd: wasmDir, stdio: "inherit" }
);

const src = path.join(
  wasmDir,
  "target",
  "wasm32-unknown-unknown",
  "release",
  "blackswan_quant.wasm"
);
const dest = path.join(outDir, "blackswan_quant.wasm");
fs.copyFileSync(src, dest);
const sizeKb = (fs.statSync(dest).size / 1024).toFixed(1);
console.log(`Built ${dest} (${sizeKb} KB)`);
