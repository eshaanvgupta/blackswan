import {
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import { getAddMemoInstruction } from "@solana-program/memo";
import { RiskProofMemoSchema } from "@/lib/solana/proof-schema";
import type { RiskProofAttestation } from "@/lib/types";

export const DEFAULT_DEVNET_RPC =
  process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com";

export function buildAttestationMemoPayload(sha256: string, methodologyVersion: string): string {
  // Strictly minimal metadata only — never upload portfolio holdings or balances on-chain.
  return JSON.stringify(RiskProofMemoSchema.parse({
    p: "BLACKSWAN_RISK_PROOF",
    v: 1,
    sha256,
    mv: methodologyVersion,
    ts: Math.floor(Date.now() / 1000),
  }));
}

export async function buildDevnetRiskProofTxBytes(options: {
  signerAddress: string;
  sha256: string;
  methodologyVersion: string;
  rpcUrl?: string;
}): Promise<{ txBytes: Uint8Array; memoPayload: string }> {
  const rpc = createSolanaRpc(options.rpcUrl || DEFAULT_DEVNET_RPC);
  const { value: latestBlockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const memoPayload = buildAttestationMemoPayload(options.sha256, options.methodologyVersion);

  const memoIx = getAddMemoInstruction({
    memo: memoPayload,
  });

  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (tx) => setTransactionMessageFeePayer(address(options.signerAddress), tx),
    (tx) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, tx),
    (tx) => appendTransactionMessageInstruction(memoIx, tx)
  );

  const compiled = compileTransaction(message);
  const encoded = getTransactionEncoder().encode(compiled);
  return { txBytes: new Uint8Array(encoded), memoPayload };
}

export function decodeSignatureBytesToBase58(signatureBytes: Uint8Array): string {
  return getBase58Decoder().decode(signatureBytes);
}

export function createAttestationRecord(options: {
  reportId: string;
  sha256: string;
  signature: string;
  signerAddress: string;
  memoPayload: string;
}): RiskProofAttestation {
  return {
    reportId: options.reportId,
    sha256: options.sha256,
    signature: options.signature,
    network: "devnet",
    signerAddress: options.signerAddress,
    attestedAt: Date.now(),
    explorerUrl: `https://explorer.solana.com/tx/${options.signature}?cluster=devnet`,
    verifiedOnChain: undefined,
    onChainMemoFound: options.memoPayload,
  };
}
