import type { MonteCarloEngineInput } from "@/lib/monte-carlo/engine";
import type { OptimizationProblemInput } from "@/lib/optimization/optimizer";
import type { MonteCarloResult, OptimizationResult } from "@/lib/types";
import type { WorkerRequest, WorkerResponse } from "@/workers/quant.worker";

export function runMonteCarloInWorker(
  payload: MonteCarloEngineInput,
  options?: { onProgress?: (pct: number) => void; signal?: AbortSignal }
): Promise<MonteCarloResult> {
  if (typeof Worker === "undefined") {
    return import("@/lib/monte-carlo/engine").then((m) =>
      m.runMonteCarloSimulation(payload, options?.onProgress)
    );
  }

  return new Promise<MonteCarloResult>((resolve, reject) => {
    const worker = new Worker(new URL("../../workers/quant.worker.ts", import.meta.url), {
      type: "module",
    });
    const reqId = `mc-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const cleanup = () => {
      options?.signal?.removeEventListener("abort", onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      cleanup();
      reject(new DOMException("Monte Carlo simulation cancelled by user", "AbortError"));
    };

    if (options?.signal?.aborted) {
      cleanup();
      reject(new DOMException("Monte Carlo simulation cancelled by user", "AbortError"));
      return;
    }

    options?.signal?.addEventListener("abort", onAbort);

    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.id !== reqId) return;
      if (msg.type === "progress") {
        options?.onProgress?.(msg.pct);
      } else if (msg.type === "result") {
        cleanup();
        resolve(msg.data as MonteCarloResult);
      } else if (msg.type === "error") {
        cleanup();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || "Web Worker failure"));
    };

    worker.postMessage({ id: reqId, type: "monte_carlo", payload } satisfies WorkerRequest);
  });
}

export function runOptimizationInWorker(
  payload: OptimizationProblemInput,
  signal?: AbortSignal
): Promise<OptimizationResult> {
  if (typeof Worker === "undefined") {
    return import("@/lib/optimization/optimizer").then((m) =>
      m.runPortfolioOptimization(payload)
    );
  }

  return new Promise<OptimizationResult>((resolve, reject) => {
    const worker = new Worker(new URL("../../workers/quant.worker.ts", import.meta.url), {
      type: "module",
    });
    const reqId = `opt-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      cleanup();
      reject(new DOMException("Optimization cancelled", "AbortError"));
    };

    if (signal?.aborted) {
      cleanup();
      reject(new DOMException("Optimization cancelled", "AbortError"));
      return;
    }

    signal?.addEventListener("abort", onAbort);

    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.id !== reqId) return;
      if (msg.type === "result") {
        cleanup();
        resolve(msg.data as OptimizationResult);
      } else if (msg.type === "error") {
        cleanup();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || "Web Worker optimization error"));
    };

    worker.postMessage({ id: reqId, type: "optimize", payload } satisfies WorkerRequest);
  });
}
