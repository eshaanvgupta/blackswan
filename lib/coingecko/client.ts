import "server-only";
import { z } from "zod";
import type { DataSourceKind, FreshnessState } from "@/lib/types";

export type CoinGeckoTier = "analyst" | "pro" | "demo" | "public";

export type CoinGeckoErrorKind =
  | "entitlement_required"
  | "rate_limited"
  | "timeout"
  | "validation_error"
  | "upstream_error"
  | "invalid_host";

export class CoinGeckoApiError extends Error {
  readonly kind: CoinGeckoErrorKind;
  readonly statusCode: number;
  readonly endpoint: string;

  constructor(
    message: string,
    kind: CoinGeckoErrorKind,
    statusCode: number,
    endpoint: string
  ) {
    super(message);
    this.name = "CoinGeckoApiError";
    this.kind = kind;
    this.statusCode = statusCode;
    this.endpoint = endpoint;
  }
}

const ALLOWED_UPSTREAM_HOSTS = new Set([
  "pro-api.coingecko.com",
  "api.coingecko.com",
  "api.geckoterminal.com",
]);

interface CacheEntry<T> {
  data: T;
  retrievedAt: number;
  observationAt: number | null;
  expiresAt: number;
  source: DataSourceKind;
}

export interface CoinGeckoClientConfig {
  apiKey?: string;
  tier: CoinGeckoTier;
  rpmLimit: number;
  allowGeckoTerminalFallback: boolean;
}

export interface CoinGeckoHealthSnapshot {
  tier: CoinGeckoTier;
  apiKeyConfigured: boolean;
  geckoTerminalFallbackEnabled: boolean;
  rpmBudget: number;
  activeRequests: number;
  queuedRequests: number;
  cacheEntries: number;
  metrics: {
    totalCalls: number;
    cacheHits: number;
    staleFallbacks: number;
    rateLimitHits: number;
    entitlementErrors: number;
    upstreamErrors: number;
    lastSuccessAt: number | null;
    lastErrorMessage: string | null;
  };
}

export interface FetchResult<T> {
  data: T;
  source: DataSourceKind;
  freshness: FreshnessState;
  retrievedAt: number;
  observationAt: number | null;
  warning?: string;
}

export function resolveCoinGeckoConfig(
  env: Record<string, string | undefined> = process.env
): CoinGeckoClientConfig {
  const apiKey = env.COINGECKO_API_KEY?.trim() || undefined;
  const rawTier = (env.COINGECKO_API_TIER || "").trim().toLowerCase();
  let tier: CoinGeckoTier;
  if (rawTier === "analyst" || rawTier === "pro" || rawTier === "demo" || rawTier === "public") {
    tier = apiKey ? rawTier : "public";
  } else if (apiKey) {
    tier = "analyst";
  } else {
    tier = "public";
  }

  const parsedRpm = Number(env.COINGECKO_RPM);
  const defaultRpm =
    tier === "analyst" || tier === "pro" ? 450 : tier === "demo" ? 30 : 25;
  const rpmLimit = Number.isFinite(parsedRpm) && parsedRpm > 0 ? Math.min(parsedRpm, 1000) : defaultRpm;

  const allowFallbackRaw = (env.COINGECKO_ALLOW_GECKOTERMINAL_FALLBACK ?? "true").toLowerCase();
  const allowGeckoTerminalFallback = allowFallbackRaw !== "false";

  return { apiKey, tier, rpmLimit, allowGeckoTerminalFallback };
}

class CoinGeckoServiceClient {
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<FetchResult<unknown>>>();
  private readonly maxCacheEntries = 600;
  private readonly maxConcurrent = 4;
  private activeCount = 0;
  private readonly waitQueue: (() => void)[] = [];
  private requestTimestamps: number[] = [];

  private stats = {
    totalCalls: 0,
    cacheHits: 0,
    staleFallbacks: 0,
    rateLimitHits: 0,
    entitlementErrors: 0,
    upstreamErrors: 0,
    lastSuccessAt: null as number | null,
    lastErrorMessage: null as string | null,
  };

  getHealth(): CoinGeckoHealthSnapshot {
    const cfg = resolveCoinGeckoConfig();
    return {
      tier: cfg.tier,
      apiKeyConfigured: Boolean(cfg.apiKey),
      geckoTerminalFallbackEnabled: cfg.allowGeckoTerminalFallback,
      rpmBudget: cfg.rpmLimit,
      activeRequests: this.activeCount,
      queuedRequests: this.waitQueue.length,
      cacheEntries: this.cache.size,
      metrics: { ...this.stats },
    };
  }

  clearCache(): void {
    this.cache.clear();
  }

  private async acquireSlot(rpmLimit: number): Promise<void> {
    if (this.activeCount >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.waitQueue.push(resolve));
    }
    // Enforce the full sliding window. A short sleep followed by an unconditional
    // request can exceed the contracted upstream budget under portfolio batching.
    const now = Date.now();
    this.requestTimestamps = this.requestTimestamps.filter((t) => now - t < 60_000);
    if (this.requestTimestamps.length >= rpmLimit) {
      this.stats.rateLimitHits += 1;
      const next = this.waitQueue.shift();
      if (next) next();
      throw new CoinGeckoApiError("CoinGecko request budget reached. Retry after the current 60-second window.",
        "rate_limited", 429, "client-budget");
    }
    this.activeCount += 1;
    this.requestTimestamps.push(Date.now());
  }

  private releaseSlot(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  private buildUrlAndHeaders(
    endpointPath: string,
    params: Record<string, string | number | boolean | undefined>,
    useGeckoTerminal = false
  ): { url: string; headers: Record<string, string>; source: DataSourceKind } {
    const cfg = resolveCoinGeckoConfig();
    const cleanPath = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
    let base: string;
    let source: DataSourceKind;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "BLACKSWAN-Quantitative-Terminal/1.0",
    };

    if (useGeckoTerminal) {
      base = "https://api.geckoterminal.com/api/v2";
      source = "geckoterminal_public_v2";
    } else if (cfg.apiKey && (cfg.tier === "analyst" || cfg.tier === "pro")) {
      base = "https://pro-api.coingecko.com/api/v3";
      headers["x-cg-pro-api-key"] = cfg.apiKey;
      source = "coingecko_pro";
    } else if (cfg.apiKey && cfg.tier === "demo") {
      base = "https://api.coingecko.com/api/v3";
      headers["x-cg-demo-api-key"] = cfg.apiKey;
      source = "coingecko_demo";
    } else {
      base = "https://api.coingecko.com/api/v3";
      source = "coingecko_public";
    }

    const urlObj = new URL(`${base}${cleanPath}`);
    if (!ALLOWED_UPSTREAM_HOSTS.has(urlObj.hostname)) {
      throw new CoinGeckoApiError(
        `Blocked non-allowlisted upstream host: ${urlObj.hostname}`,
        "invalid_host",
        403,
        cleanPath
      );
    }

    const keys = Object.keys(params).sort();
    for (const k of keys) {
      const val = params[k];
      if (val !== undefined && val !== "") {
        urlObj.searchParams.set(k, String(val));
      }
    }

    return { url: urlObj.toString(), headers, source };
  }

  private setCache<T>(key: string, entry: CacheEntry<T>): void {
    if (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(key, entry);
  }

  async request<T>(options: {
    path: string;
    params?: Record<string, string | number | boolean | undefined>;
    schema: z.ZodType<T>;
    ttlMs: number;
    useGeckoTerminal?: boolean;
    signal?: AbortSignal;
    observationAtExtractor?: (parsed: T) => number | null;
    forceRefresh?: boolean;
  }): Promise<FetchResult<T>> {
    const cfg = resolveCoinGeckoConfig();
    const { url, headers, source } = this.buildUrlAndHeaders(
      options.path,
      options.params ?? {},
      Boolean(options.useGeckoTerminal)
    );
    const cacheKey = `${source}:${url}`;
    const now = Date.now();

    const cached = this.cache.get(cacheKey) as CacheEntry<T> | undefined;
    if (cached && cached.expiresAt > now && !options.forceRefresh) {
      this.stats.cacheHits += 1;
      return {
        data: cached.data,
        source: cached.source,
        freshness: "cached",
        retrievedAt: cached.retrievedAt,
        observationAt: cached.observationAt,
      };
    }

    const existingFlight = this.inFlight.get(cacheKey) as Promise<FetchResult<T>> | undefined;
    if (existingFlight) {
      return existingFlight;
    }

    const flightPromise = (async (): Promise<FetchResult<T>> => {
      this.stats.totalCalls += 1;
      let lastErr: unknown = null;
      const maxRetries = 2;

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (options.signal?.aborted) {
          throw new CoinGeckoApiError("Request cancelled", "timeout", 499, options.path);
        }

        try {
          await this.acquireSlot(cfg.rpmLimit);
        } catch (error) {
          if (cached) {
            this.stats.staleFallbacks += 1;
            return {
              data: cached.data, source: cached.source, freshness: "stale",
              retrievedAt: cached.retrievedAt, observationAt: cached.observationAt,
              warning: "Serving a stale observation while the CoinGecko request budget resets.",
            };
          }
          throw error;
        }
        try {
          const timeoutSignal = AbortSignal.timeout(12_000);
          const signal = options.signal
            ? AbortSignal.any([options.signal, timeoutSignal])
            : timeoutSignal;

          const res = await fetch(url, {
            method: "GET",
            headers,
            signal,
            cache: "no-store",
          });

          if (res.status === 401 || res.status === 403) {
            this.stats.entitlementErrors += 1;
            const body = await res.text().catch(() => "");
            const msg = body.includes("API key")
              ? "CoinGecko endpoint requires an authorized Analyst/Pro API key."
              : `CoinGecko access denied (HTTP ${res.status}).`;
            this.stats.lastErrorMessage = msg;
            throw new CoinGeckoApiError(msg, "entitlement_required", res.status, options.path);
          }

          if (res.status === 429) {
            this.stats.rateLimitHits += 1;
            const retryAfterSec = Number(res.headers.get("retry-after") || "0");
            const canRetryFast = cfg.tier !== "public" && attempt < maxRetries && retryAfterSec <= 5;
            if (canRetryFast) {
              const backoffMs =
                retryAfterSec > 0
                  ? Math.min(retryAfterSec * 1000, 5_000)
                  : 800 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
              await new Promise((r) => setTimeout(r, backoffMs));
              continue;
            }
            const msg = "CoinGecko API rate limit exceeded (HTTP 429).";
            this.stats.lastErrorMessage = msg;
            throw new CoinGeckoApiError(msg, "rate_limited", 429, options.path);
          }

          if (res.status >= 500) {
            if (attempt < maxRetries) {
              await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt)));
              continue;
            }
            const msg = `CoinGecko upstream error (HTTP ${res.status}).`;
            this.stats.upstreamErrors += 1;
            this.stats.lastErrorMessage = msg;
            throw new CoinGeckoApiError(msg, "upstream_error", res.status, options.path);
          }

          if (!res.ok) {
            const msg = `CoinGecko request failed with HTTP ${res.status}`;
            this.stats.upstreamErrors += 1;
            this.stats.lastErrorMessage = msg;
            throw new CoinGeckoApiError(msg, "upstream_error", res.status, options.path);
          }

          const rawJson: unknown = await res.json();
          const parsedResult = options.schema.safeParse(rawJson);
          if (!parsedResult.success) {
            this.stats.upstreamErrors += 1;
            const msg = `Schema validation failed for ${options.path}: ${parsedResult.error.issues[0]?.message ?? "invalid payload"}`;
            this.stats.lastErrorMessage = msg;
            throw new CoinGeckoApiError(msg, "validation_error", 502, options.path);
          }

          const retrievedAt = Date.now();
          const observationAt = options.observationAtExtractor
            ? options.observationAtExtractor(parsedResult.data)
            : retrievedAt;
          this.setCache(cacheKey, {
            data: parsedResult.data,
            retrievedAt,
            observationAt,
            expiresAt: retrievedAt + options.ttlMs,
            source,
          });
          this.stats.lastSuccessAt = retrievedAt;

          return {
            data: parsedResult.data,
            source,
            freshness: "live",
            retrievedAt,
            observationAt,
          };
        } catch (err) {
          lastErr = err;
          if (err instanceof CoinGeckoApiError && (err.kind === "entitlement_required" || err.kind === "validation_error" || err.kind === "rate_limited")) {
            break;
          }
          if (err instanceof Error && err.name === "TimeoutError" && attempt < maxRetries) {
            await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
            continue;
          }
          if (attempt >= maxRetries) break;
        } finally {
          this.releaseSlot();
        }
      }

      // Stale fallback ONLY if we have a genuine prior observation and it wasn't an explicit entitlement block
      if (
        cached &&
        !(lastErr instanceof CoinGeckoApiError && lastErr.kind === "entitlement_required")
      ) {
        this.stats.staleFallbacks += 1;
        return {
          data: cached.data,
          source: cached.source,
          freshness: "stale",
          retrievedAt: cached.retrievedAt,
          observationAt: cached.observationAt,
          warning:
            lastErr instanceof Error
              ? `Serving stale cached observation from ${new Date(cached.retrievedAt).toISOString()} (${lastErr.message})`
              : "Serving stale cached observation due to upstream unavailability.",
        };
      }

      if (lastErr instanceof CoinGeckoApiError) {
        throw lastErr;
      }
      const message = lastErr instanceof Error ? lastErr.message : "Unknown CoinGecko failure";
      this.stats.upstreamErrors += 1;
      this.stats.lastErrorMessage = message;
      throw new CoinGeckoApiError(message, "upstream_error", 503, options.path);
    })();

    this.inFlight.set(cacheKey, flightPromise);
    try {
      return await flightPromise;
    } finally {
      this.inFlight.delete(cacheKey);
    }
  }
}

export const coinGeckoClient = new CoinGeckoServiceClient();
