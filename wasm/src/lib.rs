use std::slice;

#[no_mangle]
pub extern "C" fn alloc_f64(len: usize) -> *mut f64 {
    let mut buf = Vec::<f64>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn free_f64(ptr: *mut f64, len: usize) {
    if !ptr.is_null() && len > 0 {
        let _ = Vec::from_raw_parts(ptr, 0, len);
    }
}

#[derive(Clone)]
struct Xoshiro256PlusPlus {
    s: [u64; 4],
}

impl Xoshiro256PlusPlus {
    fn from_seed(seed: u64) -> Self {
        let mut z = seed ^ 0x9E3779B97F4A7C15;
        let mut next_splitmix = || -> u64 {
            z = z.wrapping_add(0x9E3779B97F4A7C15);
            let mut r = z;
            r = (r ^ (r >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
            r = (r ^ (r >> 27)).wrapping_mul(0x94D049BB133111EB);
            r ^ (r >> 31)
        };
        Self {
            s: [
                next_splitmix(),
                next_splitmix(),
                next_splitmix(),
                next_splitmix(),
            ],
        }
    }

    #[inline]
    fn next_u64(&mut self) -> u64 {
        let result = (self.s[0].wrapping_add(self.s[3]))
            .rotate_left(23)
            .wrapping_add(self.s[0]);
        let t = self.s[1] << 17;
        self.s[2] ^= self.s[0];
        self.s[3] ^= self.s[1];
        self.s[1] ^= self.s[2];
        self.s[0] ^= self.s[3];
        self.s[2] ^= t;
        self.s[3] = self.s[3].rotate_left(45);
        result
    }

    #[inline]
    fn next_f64_open01(&mut self) -> f64 {
        // Strictly in (0, 1) to avoid ln(0)
        let v = (self.next_u64() >> 11) as f64 + 0.5;
        v * (1.0 / 9007199254740992.0)
    }

    #[inline]
    fn next_normal(&mut self) -> f64 {
        let u1 = self.next_f64_open01();
        let u2 = self.next_f64_open01();
        (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
    }

    #[inline]
    fn next_gamma(&mut self, alpha: f64) -> f64 {
        // Marsaglia-Tsang method for alpha > 0
        if alpha < 1.0 {
            let g = self.next_gamma(alpha + 1.0);
            let u = self.next_f64_open01();
            return g * u.powf(1.0 / alpha);
        }
        let d = alpha - 1.0 / 3.0;
        let c = 1.0 / (9.0 * d).sqrt();
        loop {
            let x = self.next_normal();
            let v = 1.0 + c * x;
            if v <= 0.0 {
                continue;
            }
            let v3 = v * v * v;
            let u = self.next_f64_open01();
            if u < 1.0 - 0.0331 * x * x * x * x {
                return d * v3;
            }
            if u.ln() < 0.5 * x * x + d * (1.0 - v3 + v3.ln()) {
                return d * v3;
            }
        }
    }

    #[inline]
    fn next_chi_square(&mut self, df: f64) -> f64 {
        2.0 * self.next_gamma(0.5 * df)
    }
}

/// Cholesky decomposition L * L^T = cov (row-major n x n).
/// Returns 0 on success, -1 if non-positive-definite.
#[no_mangle]
pub unsafe extern "C" fn cholesky_decompose(
    n: usize,
    cov_ptr: *const f64,
    out_ptr: *mut f64,
) -> i32 {
    if n == 0 || cov_ptr.is_null() || out_ptr.is_null() {
        return -1;
    }
    let cov = slice::from_raw_parts(cov_ptr, n * n);
    let out = slice::from_raw_parts_mut(out_ptr, n * n);
    for v in out.iter_mut() {
        *v = 0.0;
    }

    for i in 0..n {
        for j in 0..=i {
            let mut sum = cov[i * n + j];
            for k in 0..j {
                sum -= out[i * n + k] * out[j * n + k];
            }
            if i == j {
                if !sum.is_finite() || sum <= 1e-15 {
                    return -1;
                }
                out[i * n + j] = sum.sqrt();
            } else {
                out[i * n + j] = sum / out[j * n + j];
            }
        }
    }
    0
}

/// Monte Carlo multivariate simulation kernel.
/// mode:
///   0 = Correlated Parametric Gaussian (log-return step: exp(mu_i + (L z)_i) - 1)
///   1 = Correlated Student-t (df > 2, variance-preserving scaling)
///   2 = Historical Multivariate Bootstrap
///   3 = Circular Block Bootstrap
/// rebalance_every: 0 = buy-and-hold (no rebalance), >0 = rebalance to weights every k days
/// checkpoint_days: array of 1-based day indices (ascending) to snapshot portfolio values
#[no_mangle]
pub unsafe extern "C" fn mc_simulate_paths(
    n_assets: usize,
    num_paths: usize,
    horizon_days: usize,
    mode: u32,
    seed_lo: u32,
    seed_hi: u32,
    initial_capital: f64,
    daily_fee_drag: f64,
    daily_cash_flow: f64,
    df: f64,
    block_len: usize,
    rebalance_every: usize,
    weights_ptr: *const f64,
    mu_ptr: *const f64,
    chol_ptr: *const f64,
    hist_ptr: *const f64,
    hist_len: usize,
    n_checkpoints: usize,
    checkpoint_days_ptr: *const u32,
    out_terminal_ptr: *mut f64,
    out_max_dd_ptr: *mut f64,
    out_checkpoints_ptr: *mut f64,
) -> i32 {
    if n_assets == 0 || num_paths == 0 || horizon_days == 0 {
        return -1;
    }
    let weights = slice::from_raw_parts(weights_ptr, n_assets);
    let mu = slice::from_raw_parts(mu_ptr, n_assets);
    let chol = slice::from_raw_parts(chol_ptr, n_assets * n_assets);
    let hist = if hist_len > 0 && !hist_ptr.is_null() {
        slice::from_raw_parts(hist_ptr, hist_len * n_assets)
    } else {
        &[]
    };
    let checkpoints = if n_checkpoints > 0 && !checkpoint_days_ptr.is_null() {
        slice::from_raw_parts(checkpoint_days_ptr, n_checkpoints)
    } else {
        &[]
    };
    let out_terminal = slice::from_raw_parts_mut(out_terminal_ptr, num_paths);
    let out_max_dd = slice::from_raw_parts_mut(out_max_dd_ptr, num_paths);
    let out_checkpoints = if n_checkpoints > 0 && !out_checkpoints_ptr.is_null() {
        slice::from_raw_parts_mut(out_checkpoints_ptr, n_checkpoints * num_paths)
    } else {
        &mut []
    };

    if (mode == 2 || mode == 3) && hist_len == 0 {
        return -2;
    }

    let seed = ((seed_hi as u64) << 32) | (seed_lo as u64);
    let mut rng = Xoshiro256PlusPlus::from_seed(seed);

    let mut z = vec![0.0_f64; n_assets];
    let mut holdings = vec![0.0_f64; n_assets];
    let effective_df = if df > 2.05 { df } else { 5.0 };
    let t_var_scale = ((effective_df - 2.0) / effective_df).sqrt();
    let eff_block = if block_len > 0 { block_len } else { 5 };

    for p in 0..num_paths {
        let mut total_val = initial_capital;
        for i in 0..n_assets {
            holdings[i] = initial_capital * weights[i];
        }
        let mut peak = initial_capital;
        let mut max_dd = 0.0_f64;
        let mut cp_idx = 0usize;
        let mut block_pos = 0usize;
        let mut block_rem = 0usize;

        for day in 1..=horizon_days {
            if mode == 0 || mode == 1 {
                for j in 0..n_assets {
                    z[j] = rng.next_normal();
                }
                let t_scale = if mode == 1 {
                    let chi2 = rng.next_chi_square(effective_df);
                    t_var_scale * (effective_df / chi2.max(1e-8)).sqrt()
                } else {
                    1.0
                };
                for i in 0..n_assets {
                    let mut shock = 0.0_f64;
                    let row = i * n_assets;
                    for k in 0..=i {
                        shock += chol[row + k] * z[k];
                    }
                    let log_ret = mu[i] + shock * t_scale;
                    let simple_ret = (log_ret.clamp(-4.0, 2.0)).exp() - 1.0;
                    holdings[i] = (holdings[i] * (1.0 + simple_ret)).max(0.0);
                }
            } else {
                let row_idx = if mode == 2 {
                    (rng.next_u64() as usize) % hist_len
                } else {
                    if block_rem == 0 {
                        block_pos = (rng.next_u64() as usize) % hist_len;
                        block_rem = eff_block;
                    }
                    let cur = block_pos % hist_len;
                    block_pos = (block_pos + 1) % hist_len;
                    block_rem -= 1;
                    cur
                };
                let base = row_idx * n_assets;
                for i in 0..n_assets {
                    let r = hist[base + i].clamp(-0.9999, 5.0);
                    holdings[i] = (holdings[i] * (1.0 + r)).max(0.0);
                }
            }

            let mut sum_val = 0.0_f64;
            for i in 0..n_assets {
                sum_val += holdings[i];
            }
            // Apply daily fee drag & cash flow proportionally
            sum_val = (sum_val * (1.0 - daily_fee_drag) + daily_cash_flow).max(0.0);

            if rebalance_every > 0 && day % rebalance_every == 0 {
                for i in 0..n_assets {
                    holdings[i] = sum_val * weights[i];
                }
            } else if sum_val > 0.0 {
                let old_sum: f64 = holdings.iter().sum();
                if old_sum > 0.0 {
                    let scale = sum_val / old_sum;
                    for i in 0..n_assets {
                        holdings[i] *= scale;
                    }
                }
            } else {
                for i in 0..n_assets {
                    holdings[i] = 0.0;
                }
            }

            total_val = sum_val;
            if total_val > peak {
                peak = total_val;
            }
            if peak > 0.0 {
                let dd = (total_val - peak) / peak;
                if dd < max_dd {
                    max_dd = dd;
                }
            }

            while cp_idx < n_checkpoints && checkpoints[cp_idx] as usize == day {
                out_checkpoints[cp_idx * num_paths + p] = total_val;
                cp_idx += 1;
            }
        }

        out_terminal[p] = total_val;
        out_max_dd[p] = max_dd;
    }

    0
}

/// Project vector v onto bounded simplex { w : lb <= w <= ub, sum(w) = 1 }
fn project_bounded_simplex(v: &[f64], lb: &[f64], ub: &[f64], out: &mut [f64]) -> i32 {
    let n = v.len();
    let lb_sum: f64 = lb.iter().sum();
    let ub_sum: f64 = ub.iter().sum();
    if lb_sum > 1.0 + 1e-9 || ub_sum < 1.0 - 1e-9 {
        return -1;
    }
    let mut lo = f64::INFINITY;
    let mut hi = f64::NEG_INFINITY;
    for i in 0..n {
        lo = lo.min(v[i] - ub[i]);
        hi = hi.max(v[i] - lb[i]);
    }
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        let mut s = 0.0_f64;
        for i in 0..n {
            s += (v[i] - mid).clamp(lb[i], ub[i]);
        }
        if s > 1.0 {
            lo = mid;
        } else {
            hi = mid;
        }
        if (hi - lo).abs() < 1e-13 {
            break;
        }
    }
    let theta = 0.5 * (lo + hi);
    let mut s = 0.0_f64;
    for i in 0..n {
        out[i] = (v[i] - theta).clamp(lb[i], ub[i]);
        s += out[i];
    }
    // Exact final mass cleanup if tiny residual
    let diff = 1.0 - s;
    if diff.abs() > 1e-12 {
        for i in 0..n {
            if diff > 0.0 && out[i] < ub[i] {
                let add = diff.min(ub[i] - out[i]);
                out[i] += add;
                break;
            } else if diff < 0.0 && out[i] > lb[i] {
                let sub = (-diff).min(out[i] - lb[i]);
                out[i] -= sub;
                break;
            }
        }
    }
    0
}

/// FISTA Projected Gradient solver for:
/// min (1/2) w^T Cov w - inv_lambda * mu^T w  s.t.  sum(w)=1, lb <= w <= ub
#[no_mangle]
pub unsafe extern "C" fn solve_qp_projected(
    n: usize,
    cov_ptr: *const f64,
    mu_ptr: *const f64,
    mu_coeff: f64,
    lb_ptr: *const f64,
    ub_ptr: *const f64,
    max_iter: usize,
    out_w_ptr: *mut f64,
) -> i32 {
    if n == 0 {
        return -1;
    }
    let cov = slice::from_raw_parts(cov_ptr, n * n);
    let mu = slice::from_raw_parts(mu_ptr, n);
    let lb = slice::from_raw_parts(lb_ptr, n);
    let ub = slice::from_raw_parts(ub_ptr, n);
    let out_w = slice::from_raw_parts_mut(out_w_ptr, n);

    let mut w = vec![1.0 / (n as f64); n];
    if project_bounded_simplex(&w.clone(), lb, ub, &mut w) != 0 {
        return -1;
    }

    // Power iteration / Frobenius bound for Lipschitz constant L of Cov
    let mut l_bound = 0.0_f64;
    for i in 0..n {
        let mut row_abs = 0.0_f64;
        for j in 0..n {
            row_abs += cov[i * n + j].abs();
        }
        l_bound = l_bound.max(row_abs);
    }
    let step = 1.0 / l_bound.max(1e-9);

    let mut y = w.clone();
    let mut w_next = vec![0.0_f64; n];
    let mut grad = vec![0.0_f64; n];
    let mut cand = vec![0.0_f64; n];
    let mut t = 1.0_f64;

    for _iter in 0..max_iter {
        for i in 0..n {
            let mut g = -mu_coeff * mu[i];
            for j in 0..n {
                g += cov[i * n + j] * y[j];
            }
            grad[i] = g;
            cand[i] = y[i] - step * g;
        }
        if project_bounded_simplex(&cand, lb, ub, &mut w_next) != 0 {
            return -1;
        }
        let mut max_diff = 0.0_f64;
        for i in 0..n {
            max_diff = max_diff.max((w_next[i] - w[i]).abs());
        }
        let t_next = 0.5 * (1.0 + (1.0 + 4.0 * t * t).sqrt());
        let beta = (t - 1.0) / t_next;
        for i in 0..n {
            y[i] = w_next[i] + beta * (w_next[i] - w[i]);
            w[i] = w_next[i];
        }
        t = t_next;
        if max_diff < 1e-11 {
            break;
        }
    }

    out_w.copy_from_slice(&w);
    0
}

/// Cyclical Risk Parity (Equal Risk Contribution) solver:
/// Minimizes risk-contribution dispersion via Spinu's convex objective
/// f(x) = 0.5 x^T Cov x - (1/n) sum ln(x_i) followed by w = x / sum(x),
/// or projected barrier steps when bounds lb/ub are tight.
#[no_mangle]
pub unsafe extern "C" fn solve_risk_parity(
    n: usize,
    cov_ptr: *const f64,
    lb_ptr: *const f64,
    ub_ptr: *const f64,
    max_iter: usize,
    tol: f64,
    out_w_ptr: *mut f64,
) -> i32 {
    if n == 0 {
        return -1;
    }
    let cov = slice::from_raw_parts(cov_ptr, n * n);
    let lb = slice::from_raw_parts(lb_ptr, n);
    let ub = slice::from_raw_parts(ub_ptr, n);
    let out_w = slice::from_raw_parts_mut(out_w_ptr, n);

    // Check feasibility of bounds
    let lb_sum: f64 = lb.iter().sum();
    let ub_sum: f64 = ub.iter().sum();
    if lb_sum > 1.0 + 1e-9 || ub_sum < 1.0 - 1e-9 {
        return -1;
    }

    // Initialize inverse-volatility weights
    let mut x = vec![0.0_f64; n];
    let mut inv_vol_sum = 0.0_f64;
    for i in 0..n {
        let vol = cov[i * n + i].max(1e-12).sqrt();
        x[i] = 1.0 / vol;
        inv_vol_sum += x[i];
    }
    for i in 0..n {
        x[i] /= inv_vol_sum;
    }

    // Exact Spinu coordinate descent on positive orthant when lb==0 & ub>=1,
    // plus projected multiplicative update if tight bounds are active.
    let target_budget = 1.0 / (n as f64);
    for _iter in 0..max_iter {
        let mut max_delta = 0.0_f64;
        for i in 0..n {
            let mut off = 0.0_f64;
            for j in 0..n {
                if j != i {
                    off += cov[i * n + j] * x[j];
                }
            }
            let a = cov[i * n + i].max(1e-12);
            let disc = off * off + 4.0 * a * target_budget;
            let x_new = (-off + disc.sqrt()) / (2.0 * a);
            let old = x[i];
            x[i] = x_new.max(1e-12);
            max_delta = max_delta.max((x[i] - old).abs());
        }
        if max_delta < tol {
            break;
        }
    }

    let sum_x: f64 = x.iter().sum();
    if sum_x <= 0.0 || !sum_x.is_finite() {
        return -1;
    }
    let mut w: Vec<f64> = x.iter().map(|v| v / sum_x).collect();

    // If any weight violates box bounds, refine via projected gradient on ERC dispersion sum_i (RC_i - avg)^2
    let violates = (0..n).any(|i| w[i] < lb[i] - 1e-9 || w[i] > ub[i] + 1e-9);
    if violates {
        if project_bounded_simplex(&w.clone(), lb, ub, &mut w) != 0 {
            return -1;
        }
        let mut grad = vec![0.0_f64; n];
        let mut cand = vec![0.0_f64; n];
        let mut w_next = vec![0.0_f64; n];
        for _ in 0..400 {
            let mut sigma_w = vec![0.0_f64; n];
            let mut port_var = 0.0_f64;
            for i in 0..n {
                let mut s = 0.0;
                for j in 0..n {
                    s += cov[i * n + j] * w[j];
                }
                sigma_w[i] = s;
                port_var += w[i] * s;
            }
            if port_var <= 1e-15 {
                break;
            }
            let target = port_var / (n as f64);
            let mut err = vec![0.0_f64; n];
            for i in 0..n {
                err[i] = w[i] * sigma_w[i] - target;
            }
            // Approximate gradient of 0.5 * sum err_i^2
            for k in 0..n {
                let mut g = err[k] * sigma_w[k];
                for i in 0..n {
                    g += err[i] * w[i] * cov[i * n + k];
                }
                grad[k] = g;
            }
            let norm_g: f64 = grad.iter().map(|v| v * v).sum::<f64>().sqrt();
            if norm_g < 1e-12 {
                break;
            }
            let step = 0.05 / norm_g.max(1.0);
            for k in 0..n {
                cand[k] = w[k] - step * grad[k];
            }
            if project_bounded_simplex(&cand, lb, ub, &mut w_next) != 0 {
                return -1;
            }
            let diff: f64 = (0..n).map(|i| (w_next[i] - w[i]).abs()).fold(0.0, f64::max);
            w.copy_from_slice(&w_next);
            if diff < tol {
                break;
            }
        }
    }

    out_w.copy_from_slice(&w);
    0
}
