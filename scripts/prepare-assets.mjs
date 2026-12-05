import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "public", "wasm");
fs.mkdirSync(outDir, { recursive: true });

const highsBuild = path.join(root, "node_modules", "highs", "build");
if (fs.existsSync(highsBuild)) {
  for (const file of fs.readdirSync(highsBuild)) {
    if (file.endsWith(".wasm") || file.endsWith(".js")) {
      fs.copyFileSync(path.join(highsBuild, file), path.join(outDir, file));
    }
  }
  console.log("Copied HiGHS WASM runtime assets to public/wasm/");
} else {
  console.warn("Warning: node_modules/highs/build not found; run pnpm install first.");
}
