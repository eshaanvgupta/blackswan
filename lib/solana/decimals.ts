import { isAddress } from "@solana/kit";

export function isValidSolanaAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length < 32 || trimmed.length > 44) return false;
  return isAddress(trimmed);
}

/**
 * Converts an integer raw token amount (in base units) and decimals into a JS number
 * using exact BigInt arithmetic before scaling the fractional remainder.
 */
export function rawTokenAmountToUiNumber(rawAmount: string | bigint, decimals: number): number {
  const safeDecimals = Math.max(0, Math.min(18, Math.trunc(decimals)));
  const amount = typeof rawAmount === "bigint" ? rawAmount : BigInt(rawAmount || "0");
  if (amount === 0n) return 0;
  if (safeDecimals === 0) return Number(amount);

  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const factor = 10n ** BigInt(safeDecimals);
  const whole = abs / factor;
  const frac = abs % factor;
  const result = Number(whole) + Number(frac) / Number(factor);
  return negative ? -result : result;
}

export interface RawTokenAccountRecord {
  mint: string;
  tokenProgram: "spl-token" | "token-2022";
  rawAmount: string;
  decimals: number;
}

export interface AggregatedMintBalance {
  mint: string;
  tokenProgram: "spl-token" | "token-2022";
  rawAmount: string;
  decimals: number;
  uiAmount: number;
  accountCount: number;
}

export function aggregateTokenAccountsByMint(
  accounts: RawTokenAccountRecord[]
): AggregatedMintBalance[] {
  const grouped = new Map<
    string,
    {
      mint: string;
      tokenProgram: "spl-token" | "token-2022";
      rawTotal: bigint;
      decimals: number;
      accountCount: number;
    }
  >();

  for (const acc of accounts) {
    const raw = BigInt(acc.rawAmount || "0");
    if (raw <= 0n) continue;
    const existing = grouped.get(acc.mint);
    if (existing) {
      existing.rawTotal += raw;
      existing.accountCount += 1;
    } else {
      grouped.set(acc.mint, {
        mint: acc.mint,
        tokenProgram: acc.tokenProgram,
        rawTotal: raw,
        decimals: acc.decimals,
        accountCount: 1,
      });
    }
  }

  return Array.from(grouped.values()).map((entry) => ({
    mint: entry.mint,
    tokenProgram: entry.tokenProgram,
    rawAmount: entry.rawTotal.toString(),
    decimals: entry.decimals,
    uiAmount: rawTokenAmountToUiNumber(entry.rawTotal, entry.decimals),
    accountCount: entry.accountCount,
  }));
}
