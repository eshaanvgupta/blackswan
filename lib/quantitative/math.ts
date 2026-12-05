/**
 * Core linear algebra, distribution, and matrix stabilization primitives.
 */

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i]!;
  return sum / values.length;
}

export function sampleVariance(values: readonly number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const m = mean(values);
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const d = values[i]! - m;
    sse += d * d;
  }
  return sse / (n - 1);
}

export function sampleStdDev(values: readonly number[]): number {
  return Math.sqrt(Math.max(0, sampleVariance(values)));
}

/**
 * Linear interpolation quantile matching Hyndman & Fan type 7 (NumPy/R default).
 * p in [0, 1].
 */
export function quantileSorted(sortedAsc: readonly number[], p: number): number {
  const n = sortedAsc.length;
  if (n === 0) return 0;
  if (n === 1) return sortedAsc[0]!;
  const clampedP = Math.max(0, Math.min(1, p));
  const idx = clampedP * (n - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo]!;
  const frac = idx - lo;
  return sortedAsc[lo]! * (1 - frac) + sortedAsc[hi]! * frac;
}

export function quantile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return quantileSorted(sorted, p);
}

/** Standard normal PDF phi(z) */
export function normalPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/**
 * Acklam's rational approximation for inverse standard normal CDF Phi^-1(p).
 * Relative error < 1.15e-9 across (0, 1).
 */
export function normalInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p === 0.5) return 0;

  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
      (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(
    (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
    ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
  );
}

/**
 * Sample covariance matrix for T x N return matrix (rows = periods, cols = assets).
 */
export function computeCovarianceMatrix(returnsByDay: readonly (readonly number[])[]): number[][] {
  const T = returnsByDay.length;
  const N = returnsByDay[0]?.length ?? 0;
  if (N === 0) return [];
  if (T < 2) {
    return Array.from({ length: N }, () => Array(N).fill(0));
  }

  const means = new Array<number>(N).fill(0);
  for (let t = 0; t < T; t++) {
    const row = returnsByDay[t]!;
    for (let i = 0; i < N; i++) means[i]! += row[i]!;
  }
  for (let i = 0; i < N; i++) means[i]! /= T;

  const cov = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  for (let t = 0; t < T; t++) {
    const row = returnsByDay[t]!;
    for (let i = 0; i < N; i++) {
      const di = row[i]! - means[i]!;
      for (let j = i; j < N; j++) {
        cov[i]![j]! += di * (row[j]! - means[j]!);
      }
    }
  }
  const denom = T - 1;
  for (let i = 0; i < N; i++) {
    for (let j = i; j < N; j++) {
      const v = cov[i]![j]! / denom;
      cov[i]![j] = v;
      cov[j]![i] = v;
    }
  }
  return cov;
}

export function covarianceToCorrelation(cov: readonly (readonly number[])[]): number[][] {
  const N = cov.length;
  const corr = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  const stds = cov.map((row, i) => Math.sqrt(Math.max(0, row[i] ?? 0)));

  for (let i = 0; i < N; i++) {
    for (let j = i; j < N; j++) {
      if (i === j) {
        corr[i]![j] = stds[i]! > 0 ? 1 : 0;
      } else {
        const denom = stds[i]! * stds[j]!;
        const c = denom > 1e-16 ? Math.max(-1, Math.min(1, cov[i]![j]! / denom)) : 0;
        corr[i]![j] = c;
        corr[j]![i] = c;
      }
    }
  }
  return corr;
}

export function portfolioVariance(
  weights: readonly number[],
  cov: readonly (readonly number[])[]
): number {
  const n = weights.length;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const row = cov[i]!;
    const wi = weights[i]!;
    for (let j = 0; j < n; j++) {
      variance += wi * row[j]! * weights[j]!;
    }
  }
  return Math.max(0, variance);
}

/**
 * Symmetric Jacobi eigendecomposition: A = V * diag(eigenvalues) * V^T
 */
export function symmetricEigen(matrix: readonly (readonly number[])[]): {
  eigenvalues: number[];
  vectors: number[][];
} {
  const n = matrix.length;
  const A = matrix.map((r) => [...r]);
  const V = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j): number => (i === j ? 1 : 0))
  );
  if (n <= 1) {
    return { eigenvalues: n === 1 ? [A[0]![0]!] : [], vectors: V };
  }

  for (let iter = 0; iter < 60 * n * n; iter++) {
    let maxVal = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(A[i]![j]!);
        if (val > maxVal) {
          maxVal = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxVal < 1e-13) break;

    const app = A[p]![p]!;
    const aqq = A[q]![q]!;
    const apq = A[p]![q]!;
    const tau = (aqq - app) / (2 * apq);
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p]![p] = app - t * apq;
    A[q]![q] = aqq + t * apq;
    A[p]![q] = 0;
    A[q]![p] = 0;

    for (let r = 0; r < n; r++) {
      if (r === p || r === q) continue;
      const arp = A[r]![p]!;
      const arq = A[r]![q]!;
      A[r]![p] = c * arp - s * arq;
      A[p]![r] = A[r]![p]!;
      A[r]![q] = s * arp + c * arq;
      A[q]![r] = A[r]![q]!;
    }
    for (let r = 0; r < n; r++) {
      const vrp = V[r]![p]!;
      const vrq = V[r]![q]!;
      V[r]![p] = c * vrp - s * vrq;
      V[r]![q] = s * vrp + c * vrq;
    }
  }

  return {
    eigenvalues: A.map((row, i) => row[i]!),
    vectors: V,
  };
}

/**
 * Eigenvalue-clipping positive-semidefinite covariance stabilization.
 */
export function stabilizeCovarianceMatrix(
  cov: readonly (readonly number[])[],
  minEigenvalue = 1e-10
): {
  matrix: number[][];
  wasStabilized: boolean;
  minEigenvalueBefore: number;
  minEigenvalueAfter: number;
} {
  const n = cov.length;
  if (n === 0) {
    return {
      matrix: [],
      wasStabilized: false,
      minEigenvalueBefore: 0,
      minEigenvalueAfter: 0,
    };
  }

  const sym = cov.map((r, i) =>
    r.map((_, j) => 0.5 * ((cov[i]![j] ?? 0) + (cov[j]![i] ?? 0)))
  );
  const { eigenvalues, vectors } = symmetricEigen(sym);
  const minBefore = Math.min(...eigenvalues);
  if (minBefore >= minEigenvalue) {
    return {
      matrix: sym,
      wasStabilized: false,
      minEigenvalueBefore: minBefore,
      minEigenvalueAfter: minBefore,
    };
  }

  const clipped = eigenvalues.map((ev) => Math.max(ev, minEigenvalue));
  const stabilized = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let val = 0;
      for (let k = 0; k < n; k++) {
        val += vectors[i]![k]! * clipped[k]! * vectors[j]![k]!;
      }
      stabilized[i]![j] = val;
      stabilized[j]![i] = val;
    }
  }

  return {
    matrix: stabilized,
    wasStabilized: true,
    minEigenvalueBefore: minBefore,
    minEigenvalueAfter: Math.min(...clipped),
  };
}

export function choleskyTs(cov: readonly (readonly number[])[]): number[][] | null {
  const n = cov.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = cov[i]![j]!;
      for (let k = 0; k < j; k++) {
        sum -= L[i]![k]! * L[j]![k]!;
      }
      if (i === j) {
        if (!Number.isFinite(sum) || sum <= 1e-15) return null;
        L[i]![j] = Math.sqrt(sum);
      } else {
        L[i]![j] = sum / L[j]![j]!;
      }
    }
  }
  return L;
}
