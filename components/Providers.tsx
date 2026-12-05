"use client";

import React, { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WalletProvider } from "@/components/wallet/WalletProvider";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

function WorkspaceHydrator({ children }: { children: React.ReactNode }) {
  const hydrateFromVault = useWorkspaceStore((s) => s.hydrateFromVault);
  useEffect(() => {
    void hydrateFromVault();
  }, [hydrateFromVault]);
  return <>{children}</>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <WalletProvider>
        <WorkspaceHydrator>{children}</WorkspaceHydrator>
      </WalletProvider>
    </QueryClientProvider>
  );
}
