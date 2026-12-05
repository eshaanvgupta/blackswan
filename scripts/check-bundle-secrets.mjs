import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const staticChunksDir = path.join(root, ".next", "static");

if (!fs.existsSync(staticChunksDir)) {
  console.error("ERROR: .next/static does not exist. Run pnpm build first.");
  process.exit(1);
}

const forbiddenPatterns = [
  /x-cg-pro-api-key\s*:\s*['"][A-Za-z0-9_-]{12,}['"]/i,
  /x-cg-demo-api-key\s*:\s*['"][A-Za-z0-9_-]{12,}['"]/i,
  /CG-[A-Za-z0-9]{18,}/,
  /COINGECKO_API_KEY\s*=\s*['"][^'"]+['"]/,
  /COUNCIL_LLM_API_KEY\s*=\s*['"][^'"]+['"]/,
];

const envSecretValues = [
  process.env.COINGECKO_API_KEY,
  process.env.COUNCIL_LLM_API_KEY,
].filter((v) => v && v.trim().length >= 8);

let filesScanned = 0;
let violations = 0;

function scanDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(full);
    } else if (entry.isFile() && /\.(js|mjs|css|json)$/i.test(entry.name)) {
      filesScanned += 1;
      const content = fs.readFileSync(full, "utf8");
      for (const re of forbiddenPatterns) {
        if (re.test(content)) {
          console.error(`SECRET LEAK MATCH (${re.source}) in ${full}`);
          violations += 1;
        }
      }
      for (const secret of envSecretValues) {
        if (secret && content.includes(secret)) {
          console.error(`ENV SECRET LITERAL FOUND in client bundle ${full}`);
          violations += 1;
        }
      }
    }
  }
}

scanDir(staticChunksDir);
console.log(`Scanned ${filesScanned} static bundle files. Violations: ${violations}`);
if (violations > 0) {
  process.exit(1);
}
