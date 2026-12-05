import type { MonteCarloEngineInput } from "@/lib/monte-carlo/engine";
import { runMonteCarloSimulation } from "@/lib/monte-carlo/engine";
import type { OptimizationProblemInput } from "@/lib/optimization/optimizer";
import { runPortfolioOptimization } from "@/lib/optimization/optimizer";

export type WorkerRequest =
  | { id: string; type: "monte_carlo"; payload: MonteCarloEngineInput }
  | { id: string; type: "optimize"; payload: OptimizationProblemInput };

export type WorkerResponse =
  | { id: string; type: "progress"; pct: number }
  | { id: string; type: "result"; data: unknown }
  | { id: string; type: "error"; message: string };

self.addEventListener("message", async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === "monte_carlo") {
      const result = await runMonteCarloSimulation(msg.payload, (pct) => {
        self.postMessage({ id: msg.id, type: "progress", pct } satisfies WorkerResponse);
      });
      self.postMessage({ id: msg.id, type: "result", data: result } satisfies WorkerResponse);
    } else if (msg.type === "optimize") {
      const result = await runPortfolioOptimization(msg.payload);
      self.postMessage({ id: msg.id, type: "result", data: result } satisfies WorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      type: "error",
      message: err instanceof Error ? err.message : "Worker execution failed",
    } satisfies WorkerResponse);
  }
});
