"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import {
  SolanaSignAndSendTransaction,
  type SolanaSignAndSendTransactionFeature,
} from "@solana/wallet-standard-features";
import {
  StandardConnect,
  StandardDisconnect,
  StandardEvents,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  type StandardEventsFeature,
} from "@wallet-standard/core";
import {
  buildDevnetRiskProofTxBytes,
  createAttestationRecord,
  decodeSignatureBytesToBase58,
} from "@/lib/solana/attestation";
import type { RiskProofAttestation } from "@/lib/types";

export interface DetectedSolanaWallet {
  name: string;
  icon: string;
  wallet: Wallet;
}

interface WalletContextValue {
  wallets: DetectedSolanaWallet[];
  connectedWalletName: string | null;
  connectedAddress: string | null;
  isConnecting: boolean;
  error: string | null;
  connectWallet: (walletName?: string) => Promise<string | null>;
  disconnectWallet: () => Promise<void>;
  signAndAttestDevnetProof: (options: {
    reportId: string;
    sha256: string;
    methodologyVersion: string;
  }) => Promise<RiskProofAttestation>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function isSolanaWallet(wallet: Wallet): boolean {
  const hasSolanaChain = wallet.chains.some((c) => c.startsWith("solana:"));
  const hasConnect = StandardConnect in wallet.features;
  return hasSolanaChain && hasConnect;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [wallets, setWallets] = useState<DetectedSolanaWallet[]>([]);
  const [activeWallet, setActiveWallet] = useState<Wallet | null>(null);
  const [activeAccount, setActiveAccount] = useState<WalletAccount | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const registry = getWallets();
    const syncWallets = () => {
      const list = registry
        .get()
        .filter(isSolanaWallet)
        .map((w) => ({ name: w.name, icon: w.icon, wallet: w }));
      setWallets(list);
    };
    syncWallets();
    const unsubReg = registry.on("register", syncWallets);
    const unsubUnreg = registry.on("unregister", syncWallets);
    return () => {
      unsubReg();
      unsubUnreg();
    };
  }, []);

  // Listen to Wallet Standard account changes on the connected wallet
  useEffect(() => {
    if (!activeWallet || !(StandardEvents in activeWallet.features)) return;
    const eventsFeature = activeWallet.features[StandardEvents] as StandardEventsFeature[typeof StandardEvents];
    const unsub = eventsFeature.on("change", ({ accounts }) => {
      if (!accounts) return;
      const next = accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0] ?? null;
      setActiveAccount(next);
      if (!next) {
        setActiveWallet(null);
      }
    });
    return () => {
      unsub();
    };
  }, [activeWallet]);

  const connectWallet = useCallback(
    async (walletName?: string): Promise<string | null> => {
      setError(null);
      const target = walletName
        ? wallets.find((w) => w.name.toLowerCase() === walletName.toLowerCase())
        : wallets.find((w) => /phantom|solflare|backpack/i.test(w.name)) ?? wallets[0];

      if (!target) {
        setError(
          "No Wallet Standard Solana extension detected (Phantom, Solflare, Backpack). You can still analyze any public wallet address without connecting."
        );
        return null;
      }

      setIsConnecting(true);
      try {
        const connectFeature = target.wallet.features[
          StandardConnect
        ] as StandardConnectFeature[typeof StandardConnect];
        const result = await connectFeature.connect();
        const account =
          result.accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ??
          result.accounts[0] ??
          null;
        if (!account) {
          throw new Error("Wallet connected without returning a Solana public account.");
        }
        setActiveWallet(target.wallet);
        setActiveAccount(account);
        return account.address;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Wallet connection cancelled or failed";
        setError(msg);
        return null;
      } finally {
        setIsConnecting(false);
      }
    },
    [wallets]
  );

  const disconnectWallet = useCallback(async () => {
    setError(null);
    if (activeWallet && StandardDisconnect in activeWallet.features) {
      try {
        const disconnectFeature = activeWallet.features[
          StandardDisconnect
        ] as StandardDisconnectFeature[typeof StandardDisconnect];
        await disconnectFeature.disconnect();
      } catch {
        // Clear local state regardless
      }
    }
    setActiveWallet(null);
    setActiveAccount(null);
  }, [activeWallet]);

  const signAndAttestDevnetProof = useCallback(
    async (options: {
      reportId: string;
      sha256: string;
      methodologyVersion: string;
    }): Promise<RiskProofAttestation> => {
      if (!activeWallet || !activeAccount) {
        throw new Error("Connect a Solana wallet (Phantom/Solflare) to sign a Devnet Risk Proof.");
      }
      if (!(SolanaSignAndSendTransaction in activeWallet.features)) {
        throw new Error("Connected wallet does not implement solana:signAndSendTransaction.");
      }

      const { txBytes, memoPayload } = await buildDevnetRiskProofTxBytes({
        signerAddress: activeAccount.address,
        sha256: options.sha256,
        methodologyVersion: options.methodologyVersion,
      });

      const feature = activeWallet.features[
        SolanaSignAndSendTransaction
      ] as SolanaSignAndSendTransactionFeature[typeof SolanaSignAndSendTransaction];

      const outputs = await feature.signAndSendTransaction({
        account: activeAccount,
        chain: "solana:devnet",
        transaction: txBytes,
      });

      const sigBytes = outputs[0]?.signature;
      if (!sigBytes) {
        throw new Error("Wallet did not return a transaction signature.");
      }
      const signature = decodeSignatureBytesToBase58(sigBytes);
      return createAttestationRecord({
        reportId: options.reportId,
        sha256: options.sha256,
        signature,
        signerAddress: activeAccount.address,
        memoPayload,
      });
    },
    [activeWallet, activeAccount]
  );

  return (
    <WalletContext.Provider
      value={{
        wallets,
        connectedWalletName: activeWallet?.name ?? null,
        connectedAddress: activeAccount?.address ?? null,
        isConnecting,
        error,
        connectWallet,
        disconnectWallet,
        signAndAttestDevnetProof,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useSolanaWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useSolanaWallet must be used inside WalletProvider");
  }
  return ctx;
}
