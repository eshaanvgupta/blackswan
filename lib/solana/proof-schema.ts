import { z } from "zod";

export const RiskProofMemoSchema = z.object({
  p: z.literal("BLACKSWAN_RISK_PROOF"),
  v: z.literal(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  mv: z.string().min(1).max(100),
  ts: z.number().int().positive().max(253402300799),
}).strict();

export function matchesRiskProofMemo(memo: string, expectedHash: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(expectedHash) || memo.length > 1024) return false;
  try {
    const parsed = RiskProofMemoSchema.safeParse(JSON.parse(memo));
    return parsed.success && parsed.data.sha256 === expectedHash.toLowerCase();
  } catch {
    return false;
  }
}
