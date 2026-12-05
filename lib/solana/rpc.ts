import "server-only";
import { isValidSolanaAddress, rawTokenAmountToUiNumber } from "@/lib/solana/decimals";

const DEFAULT_MAINNET_RPC = "https://api.mainnet-beta.solana.com";
const DEFAULT_DEVNET_RPC = "https://api.devnet.solana.com";

export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

function getAllowedHosts(): Set<string> {
  const hosts = new Set([
    "api.mainnet-beta.solana.com",
    "api.devnet.solana.com",
    "api.testnet.solana.com",
  ]);
  const extra = (process.env.ALLOWED_SOLANA_RPC_HOSTS || "").split(",");
  for (const h of extra) {
    const trimmed = h.trim().toLowerCase();
    if (trimmed) hosts.add(trimmed);
  }
  return hosts;
}

export function resolveSolanaRpcUrl(network: "mainnet-beta" | "devnet"): string {
  const raw =
    network === "devnet"
      ? process.env.SOLANA_DEVNET_RPC_URL || DEFAULT_DEVNET_RPC
      : process.env.SOLANA_RPC_URL || DEFAULT_MAINNET_RPC;

  const parsed = new URL(raw);
  if (parsed.protocol !== "https:") {
    throw new Error(`Insecure Solana RPC protocol rejected: ${parsed.protocol}`);
  }
  const allowed = getAllowedHosts();
  if (!allowed.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Non-allowlisted Solana RPC host rejected: ${parsed.hostname}`);
  }
  return parsed.toString();
}

async function rpcCall<T>(
  network: "mainnet-beta" | "devnet",
  method: string,
  params: unknown[],
  signal?: AbortSignal
): Promise<T> {
  const url = resolveSolanaRpcUrl(network);
  const timeoutSignal = AbortSignal.timeout(14_000);
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }),
    signal: combined,
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Solana RPC HTTP ${res.status} calling ${method}`);
  }
  const json = (await res.json()) as {
    result?: T;
    error?: { code?: number; message?: string };
  };
  if (json.error) {
    throw new Error(`Solana RPC error (${json.error.code}): ${json.error.message}`);
  }
  if (json.result === undefined) {
    throw new Error(`Solana RPC empty result for ${method}`);
  }
  return json.result;
}

interface ParsedTokenAccountsResult {
  value: {
    pubkey: string;
    account: {
      data: {
        parsed?: {
          info?: {
            mint?: string;
            tokenAmount?: {
              amount: string;
              decimals: number;
              uiAmountString?: string;
            };
          };
        };
      };
    };
  }[];
}

export async function fetchWalletOnChainBalances(
  address: string,
  network: "mainnet-beta" | "devnet" = "mainnet-beta",
  signal?: AbortSignal
) {
  if (!isValidSolanaAddress(address)) {
    throw new Error("Invalid Solana public wallet address");
  }

  const [balRes, splRes, token2022Res] = await Promise.all([
    rpcCall<{ value: number }>(network, "getBalance", [address, { commitment: "confirmed" }], signal),
    rpcCall<ParsedTokenAccountsResult>(
      network,
      "getTokenAccountsByOwner",
      [address, { programId: SPL_TOKEN_PROGRAM_ID }, { encoding: "jsonParsed", commitment: "confirmed" }],
      signal
    ),
    rpcCall<ParsedTokenAccountsResult>(
      network,
      "getTokenAccountsByOwner",
      [address, { programId: TOKEN_2022_PROGRAM_ID }, { encoding: "jsonParsed", commitment: "confirmed" }],
      signal
    ),
  ]);

  const rawAccounts: {
    mint: string;
    tokenProgram: "spl-token" | "token-2022";
    rawAmount: string;
    decimals: number;
  }[] = [];

  for (const item of splRes.value) {
    const info = item.account.data.parsed?.info;
    if (info?.mint && info.tokenAmount) {
      rawAccounts.push({
        mint: info.mint,
        tokenProgram: "spl-token",
        rawAmount: info.tokenAmount.amount,
        decimals: info.tokenAmount.decimals,
      });
    }
  }
  for (const item of token2022Res.value) {
    const info = item.account.data.parsed?.info;
    if (info?.mint && info.tokenAmount) {
      rawAccounts.push({
        mint: info.mint,
        tokenProgram: "token-2022",
        rawAmount: info.tokenAmount.amount,
        decimals: info.tokenAmount.decimals,
      });
    }
  }

  return {
    lamports: BigInt(balRes.value).toString(),
    solBalance: rawTokenAmountToUiNumber(BigInt(balRes.value), 9),
    rawAccounts,
    retrievedAt: Date.now(),
  };
}

interface ParsedMintAccountResult {
  value: {
    owner: string;
    data: {
      program?: string;
      parsed?: {
        type?: string;
        info?: {
          decimals?: number;
          supply?: string;
          mintAuthority?: string | null;
          freezeAuthority?: string | null;
          isInitialized?: boolean;
          extensions?: {
            extension: string;
            state?: unknown;
          }[];
        };
      };
    };
  } | null;
}

interface LargestAccountsResult {
  value: {
    address: string;
    amount: string;
    decimals: number;
    uiAmount: number | null;
    uiAmountString?: string;
  }[];
}

export async function fetchOnChainMintSecurity(
  mint: string,
  network: "mainnet-beta" | "devnet" = "mainnet-beta",
  signal?: AbortSignal
) {
  if (!isValidSolanaAddress(mint)) {
    throw new Error("Invalid Solana mint address");
  }

  const largestTimeout = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(5_000)])
    : AbortSignal.timeout(5_000);

  const [mintAcc, largest] = await Promise.all([
    rpcCall<ParsedMintAccountResult>(
      network,
      "getAccountInfo",
      [mint, { encoding: "jsonParsed", commitment: "confirmed" }],
      signal
    ),
    rpcCall<LargestAccountsResult>(
      network,
      "getTokenLargestAccounts",
      [mint, { commitment: "confirmed" }],
      largestTimeout
    ).catch(() => ({ value: [] })),
  ]);

  if (!mintAcc.value) {
    throw new Error("Mint account does not exist on selected Solana network");
  }

  const ownerProgram = mintAcc.value.owner;
  const tokenProgram: "spl-token" | "token-2022" | "unknown" =
    ownerProgram === SPL_TOKEN_PROGRAM_ID
      ? "spl-token"
      : ownerProgram === TOKEN_2022_PROGRAM_ID
        ? "token-2022"
        : "unknown";

  const info = mintAcc.value.data?.parsed?.info;
  const decimals = info?.decimals ?? null;
  const supplyRaw = info?.supply ?? null;
  const supplyUi =
    supplyRaw !== null && decimals !== null
      ? rawTokenAmountToUiNumber(supplyRaw, decimals)
      : null;

  const extensions = Array.isArray(info?.extensions)
    ? info.extensions.map((ext) => ext.extension)
    : [];

  const holders = largest.value.map((h) => {
    const uiAmt =
      h.uiAmount ??
      (decimals !== null ? rawTokenAmountToUiNumber(h.amount, decimals) : Number(h.amount));
    const pct = supplyUi && supplyUi > 0 ? (uiAmt / supplyUi) * 100 : null;
    return {
      address: h.address,
      amountUi: uiAmt,
      percentageOfSupply: pct,
    };
  });

  return {
    mint,
    tokenProgram,
    decimals,
    supplyRaw,
    supplyUi,
    mintAuthority: info?.mintAuthority ?? null,
    freezeAuthority: info?.freezeAuthority ?? null,
    extensions,
    largestTokenAccounts: holders,
    retrievedAt: Date.now(),
  };
}

interface ParsedTxResult {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown;
    logMessages?: string[];
  } | null;
  transaction: {
    message: {
      instructions: {
        program?: string;
        programId: string;
        parsed?: unknown;
        data?: string;
      }[];
    };
  };
}

export async function fetchSolanaTransactionMemo(
  signature: string,
  network: "devnet" | "mainnet-beta" = "devnet",
  signal?: AbortSignal
) {
  const cleanSig = signature.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(cleanSig)) {
    throw new Error("Invalid Solana transaction signature format");
  }

  const tx = await rpcCall<ParsedTxResult | null>(
    network,
    "getTransaction",
    [cleanSig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }],
    signal
  );

  if (!tx) {
    return null;
  }

  const MEMO_PROGRAM_IDS = new Set([
    "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
    "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
  ]);

  const memoStrings: string[] = [];
  for (const ix of tx.transaction.message.instructions) {
    if (MEMO_PROGRAM_IDS.has(ix.programId) || ix.program === "spl-memo") {
      if (typeof ix.parsed === "string") {
        memoStrings.push(ix.parsed);
      }
    }
  }
  if (memoStrings.length === 0 && tx.meta?.logMessages) {
    for (const log of tx.meta.logMessages) {
      const m = log.match(/Memo \(len \d+\): "(.+)"$/);
      if (m?.[1]) memoStrings.push(m[1]);
    }
  }

  return {
    signature: cleanSig,
    slot: tx.slot,
    blockTime: tx.blockTime,
    succeeded: tx.meta?.err === null,
    memos: memoStrings,
  };
}
