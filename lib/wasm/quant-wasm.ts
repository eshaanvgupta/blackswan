interface BlackswanWasmExports {
  memory: WebAssembly.Memory;
  alloc_f64: (len: number) => number;
  free_f64: (ptr: number, len: number) => void;
  cholesky_decompose: (n: number, covPtr: number, outPtr: number) => number;
  mc_simulate_paths: (
    nAssets: number,
    numPaths: number,
    horizonDays: number,
    mode: number,
    seedLo: number,
    seedHi: number,
    initialCapital: number,
    dailyFeeDrag: number,
    dailyCashFlow: number,
    df: number,
    blockLen: number,
    rebalanceEvery: number,
    weightsPtr: number,
    muPtr: number,
    cholPtr: number,
    histPtr: number,
    histLen: number,
    nCheckpoints: number,
    checkpointDaysPtr: number,
    outTerminalPtr: number,
    outMaxDdPtr: number,
    outCheckpointsPtr: number
  ) => number;
  solve_qp_projected: (
    n: number,
    covPtr: number,
    muPtr: number,
    muCoeff: number,
    lbPtr: number,
    ubPtr: number,
    maxIter: number,
    outWPtr: number
  ) => number;
  solve_risk_parity: (
    n: number,
    covPtr: number,
    lbPtr: number,
    ubPtr: number,
    maxIter: number,
    tol: number,
    outWPtr: number
  ) => number;
}

let wasmPromise: Promise<BlackswanWasmExports> | null = null;

async function loadWasmBytes(): Promise<ArrayBuffer> {
  if (typeof window === "undefined" && typeof process !== "undefined" && process.versions?.node) {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const wasmPath = path.join(process.cwd(), "public", "wasm", "blackswan_quant.wasm");
    const buf = fs.readFileSync(wasmPath);
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  const url =
    typeof self !== "undefined" && self.location?.origin
      ? `${self.location.origin}/wasm/blackswan_quant.wasm`
      : "/wasm/blackswan_quant.wasm";
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch blackswan_quant.wasm: HTTP ${res.status}`);
  }
  return res.arrayBuffer();
}

export async function getQuantWasm(): Promise<BlackswanWasmExports> {
  if (!wasmPromise) {
    wasmPromise = (async () => {
      const bytes = await loadWasmBytes();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      return instance.exports as unknown as BlackswanWasmExports;
    })();
  }
  return wasmPromise;
}

function writeF64(wasm: BlackswanWasmExports, data: ArrayLike<number>): { ptr: number; len: number } {
  const len = data.length;
  if (len === 0) return { ptr: 0, len: 0 };
  const ptr = wasm.alloc_f64(len);
  const view = new Float64Array(wasm.memory.buffer, ptr, len);
  view.set(data);
  return { ptr, len };
}

function writeU32(wasm: BlackswanWasmExports, data: ArrayLike<number>): { ptr: number; len: number } {
  const len = data.length;
  if (len === 0) return { ptr: 0, len: 0 };
  const f64Len = Math.ceil(len / 2);
  const ptr = wasm.alloc_f64(f64Len);
  const view = new Uint32Array(wasm.memory.buffer, ptr, len);
  view.set(data);
  return { ptr, len: f64Len };
}

function freeBuf(wasm: BlackswanWasmExports, buf: { ptr: number; len: number }): void {
  if (buf.ptr !== 0 && buf.len > 0) {
    wasm.free_f64(buf.ptr, buf.len);
  }
}

export async function wasmCholesky(covMatrix: number[][]): Promise<number[][] | null> {
  const n = covMatrix.length;
  if (n === 0) return [];
  const wasm = await getQuantWasm();
  const flat = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const row = covMatrix[i]!;
    for (let j = 0; j < n; j++) {
      flat[i * n + j] = row[j] ?? 0;
    }
  }
  const covBuf = writeF64(wasm, flat);
  const outBuf = { ptr: wasm.alloc_f64(n * n), len: n * n };
  try {
    const code = wasm.cholesky_decompose(n, covBuf.ptr, outBuf.ptr);
    if (code !== 0) return null;
    const outView = new Float64Array(wasm.memory.buffer, outBuf.ptr, n * n);
    const L: number[][] = [];
    for (let i = 0; i < n; i++) {
      const row: number[] = [];
      for (let j = 0; j < n; j++) {
        row.push(outView[i * n + j] ?? 0);
      }
      L.push(row);
    }
    return L;
  } finally {
    freeBuf(wasm, covBuf);
    freeBuf(wasm, outBuf);
  }
}

export interface WasmMcInput {
  nAssets: number;
  numPaths: number;
  horizonDays: number;
  mode: 0 | 1 | 2 | 3;
  seed: number;
  initialCapital: number;
  dailyFeeDrag: number;
  dailyCashFlow: number;
  df: number;
  blockLength: number;
  rebalanceEveryDays: number;
  weights: Float64Array;
  muDaily: Float64Array;
  cholFlat: Float64Array;
  histFlat: Float64Array;
  histLen: number;
  checkpointDays: Uint32Array;
}

export interface WasmMcOutput {
  terminalValues: Float64Array;
  maxDrawdowns: Float64Array;
  checkpointValues: Float64Array;
}

export async function wasmMonteCarloSimulate(input: WasmMcInput): Promise<WasmMcOutput> {
  const wasm = await getQuantWasm();
  const seedU32 = input.seed >>> 0;
  const seedHi = ((input.seed ^ 0x9e3779b9) >>> 0);

  const wBuf = writeF64(wasm, input.weights);
  const muBuf = writeF64(wasm, input.muDaily);
  const cholBuf = writeF64(wasm, input.cholFlat);
  const histBuf = writeF64(wasm, input.histFlat);
  const cpDaysBuf = writeU32(wasm, input.checkpointDays);

  const outTermLen = input.numPaths;
  const outDdLen = input.numPaths;
  const outCpLen = input.checkpointDays.length * input.numPaths;

  const outTermBuf = { ptr: wasm.alloc_f64(outTermLen), len: outTermLen };
  const outDdBuf = { ptr: wasm.alloc_f64(outDdLen), len: outDdLen };
  const outCpBuf = {
    ptr: outCpLen > 0 ? wasm.alloc_f64(outCpLen) : 0,
    len: outCpLen,
  };

  try {
    const code = wasm.mc_simulate_paths(
      input.nAssets,
      input.numPaths,
      input.horizonDays,
      input.mode,
      seedU32,
      seedHi,
      input.initialCapital,
      input.dailyFeeDrag,
      input.dailyCashFlow,
      input.df,
      input.blockLength,
      input.rebalanceEveryDays,
      wBuf.ptr,
      muBuf.ptr,
      cholBuf.ptr,
      histBuf.ptr,
      input.histLen,
      input.checkpointDays.length,
      cpDaysBuf.ptr,
      outTermBuf.ptr,
      outDdBuf.ptr,
      outCpBuf.ptr
    );
    if (code !== 0) {
      throw new Error(`WASM mc_simulate_paths failed with code ${code}`);
    }
    const terminalValues = new Float64Array(wasm.memory.buffer, outTermBuf.ptr, outTermLen).slice();
    const maxDrawdowns = new Float64Array(wasm.memory.buffer, outDdBuf.ptr, outDdLen).slice();
    const checkpointValues =
      outCpLen > 0
        ? new Float64Array(wasm.memory.buffer, outCpBuf.ptr, outCpLen).slice()
        : new Float64Array(0);
    return { terminalValues, maxDrawdowns, checkpointValues };
  } finally {
    freeBuf(wasm, wBuf);
    freeBuf(wasm, muBuf);
    freeBuf(wasm, cholBuf);
    freeBuf(wasm, histBuf);
    freeBuf(wasm, cpDaysBuf);
    freeBuf(wasm, outTermBuf);
    freeBuf(wasm, outDdBuf);
    freeBuf(wasm, outCpBuf);
  }
}

export async function wasmSolveQpProjected(
  covFlat: Float64Array,
  mu: Float64Array,
  muCoeff: number,
  lb: Float64Array,
  ub: Float64Array,
  maxIter = 4000
): Promise<number[] | null> {
  const n = mu.length;
  const wasm = await getQuantWasm();
  const covBuf = writeF64(wasm, covFlat);
  const muBuf = writeF64(wasm, mu);
  const lbBuf = writeF64(wasm, lb);
  const ubBuf = writeF64(wasm, ub);
  const outBuf = { ptr: wasm.alloc_f64(n), len: n };
  try {
    const code = wasm.solve_qp_projected(
      n,
      covBuf.ptr,
      muBuf.ptr,
      muCoeff,
      lbBuf.ptr,
      ubBuf.ptr,
      maxIter,
      outBuf.ptr
    );
    if (code !== 0) return null;
    return Array.from(new Float64Array(wasm.memory.buffer, outBuf.ptr, n));
  } finally {
    freeBuf(wasm, covBuf);
    freeBuf(wasm, muBuf);
    freeBuf(wasm, lbBuf);
    freeBuf(wasm, ubBuf);
    freeBuf(wasm, outBuf);
  }
}

export async function wasmSolveRiskParity(
  covFlat: Float64Array,
  lb: Float64Array,
  ub: Float64Array,
  maxIter = 1500,
  tol = 1e-10
): Promise<number[] | null> {
  const n = lb.length;
  const wasm = await getQuantWasm();
  const covBuf = writeF64(wasm, covFlat);
  const lbBuf = writeF64(wasm, lb);
  const ubBuf = writeF64(wasm, ub);
  const outBuf = { ptr: wasm.alloc_f64(n), len: n };
  try {
    const code = wasm.solve_risk_parity(n, covBuf.ptr, lbBuf.ptr, ubBuf.ptr, maxIter, tol, outBuf.ptr);
    if (code !== 0) return null;
    return Array.from(new Float64Array(wasm.memory.buffer, outBuf.ptr, n));
  } finally {
    freeBuf(wasm, covBuf);
    freeBuf(wasm, lbBuf);
    freeBuf(wasm, ubBuf);
    freeBuf(wasm, outBuf);
  }
}
