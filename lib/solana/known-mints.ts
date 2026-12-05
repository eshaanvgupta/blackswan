import type { AssetClass } from "@/lib/types";

export interface KnownSolanaMintMeta {
  mint: string;
  coingeckoId: string;
  symbol: string;
  name: string;
  decimals: number;
  assetClass: AssetClass;
  isStablecoin: boolean;
}

/**
 * Verified canonical Solana mint registry.
 * Lookup is ALWAYS keyed by exact base58 mint address — never by ticker symbol.
 */
export const KNOWN_SOLANA_MINTS: Record<string, KnownSolanaMintMeta> = {
  So11111111111111111111111111111111111111112: {
    mint: "So11111111111111111111111111111111111111112",
    coingeckoId: "solana",
    symbol: "SOL",
    name: "Solana",
    decimals: 9,
    assetClass: "solana",
    isStablecoin: false,
  },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    coingeckoId: "usd-coin",
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    assetClass: "stablecoin",
    isStablecoin: true,
  },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: {
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    coingeckoId: "tether",
    symbol: "USDT",
    name: "Tether USD",
    decimals: 6,
    assetClass: "stablecoin",
    isStablecoin: true,
  },
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": {
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    coingeckoId: "paypal-usd",
    symbol: "PYUSD",
    name: "PayPal USD",
    decimals: 6,
    assetClass: "stablecoin",
    isStablecoin: true,
  },
  USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA: {
    mint: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
    coingeckoId: "usds",
    symbol: "USDS",
    name: "USDS",
    decimals: 6,
    assetClass: "stablecoin",
    isStablecoin: true,
  },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    coingeckoId: "jupiter-exchange-solana",
    symbol: "JUP",
    name: "Jupiter",
    decimals: 6,
    assetClass: "solana",
    isStablecoin: false,
  },
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R": {
    mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    coingeckoId: "raydium",
    symbol: "RAY",
    name: "Raydium",
    decimals: 6,
    assetClass: "solana",
    isStablecoin: false,
  },
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: {
    mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE",
    coingeckoId: "orca",
    symbol: "ORCA",
    name: "Orca",
    decimals: 6,
    assetClass: "long_tail",
    isStablecoin: false,
  },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: {
    mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
    coingeckoId: "msol",
    symbol: "mSOL",
    name: "Marinade staked SOL",
    decimals: 9,
    assetClass: "solana",
    isStablecoin: false,
  },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: {
    mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    coingeckoId: "jito-staked-sol",
    symbol: "JitoSOL",
    name: "Jito Staked SOL",
    decimals: 9,
    assetClass: "solana",
    isStablecoin: false,
  },
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: {
    mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
    coingeckoId: "jito-governance-token",
    symbol: "JTO",
    name: "Jito",
    decimals: 9,
    assetClass: "solana",
    isStablecoin: false,
  },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: {
    mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
    coingeckoId: "pyth-network",
    symbol: "PYTH",
    name: "Pyth Network",
    decimals: 6,
    assetClass: "solana",
    isStablecoin: false,
  },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    coingeckoId: "bonk",
    symbol: "BONK",
    name: "Bonk",
    decimals: 5,
    assetClass: "long_tail",
    isStablecoin: false,
  },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: {
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    coingeckoId: "dogwifcoin",
    symbol: "WIF",
    name: "dogwifhat",
    decimals: 6,
    assetClass: "long_tail",
    isStablecoin: false,
  },
  rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof: {
    mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof",
    coingeckoId: "render-token",
    symbol: "RENDER",
    name: "Render",
    decimals: 8,
    assetClass: "solana",
    isStablecoin: false,
  },
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": {
    mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
    coingeckoId: "wrapped-bitcoin",
    symbol: "WBTC",
    name: "Wrapped BTC (Portal)",
    decimals: 8,
    assetClass: "major",
    isStablecoin: false,
  },
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": {
    mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
    coingeckoId: "ethereum",
    symbol: "WETH",
    name: "Wrapped Ether (Portal)",
    decimals: 8,
    assetClass: "major",
    isStablecoin: false,
  },
  cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij: {
    mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
    coingeckoId: "coinbase-wrapped-btc",
    symbol: "cbBTC",
    name: "Coinbase Wrapped BTC",
    decimals: 8,
    assetClass: "major",
    isStablecoin: false,
  },
  "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4": {
    mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4",
    coingeckoId: "jupiter-perpetuals-liquidity-provider-token",
    symbol: "JLP",
    name: "Jupiter Perps LP",
    decimals: 6,
    assetClass: "solana",
    isStablecoin: false,
  },
};

export const KNOWN_COINGECKO_TO_SOLANA_MINT: Record<string, string> = Object.fromEntries(
  Object.values(KNOWN_SOLANA_MINTS).map((m) => [m.coingeckoId, m.mint])
);

export const STABLECOIN_COINGECKO_IDS = new Set([
  "usd-coin",
  "tether",
  "dai",
  "ethena-usde",
  "first-digital-usd",
  "paypal-usd",
  "usds",
  "true-usd",
  "frax",
]);

export const MAJOR_COINGECKO_IDS = new Set([
  "bitcoin",
  "ethereum",
  "wrapped-bitcoin",
  "coinbase-wrapped-btc",
  "binancecoin",
  "ripple",
]);

export const TOKENIZED_COINGECKO_IDS = new Set([
  "ondo-us-dollar-yield",
  "blackrock-usd-institutional-digital-liquidity-fund",
  "tether-gold",
  "pax-gold",
  "ondo-finance",
]);

export function classifyAsset(
  coingeckoId: string,
  marketCapRank: number | null,
  hasSolanaMint: boolean
): AssetClass {
  if (STABLECOIN_COINGECKO_IDS.has(coingeckoId)) return "stablecoin";
  if (TOKENIZED_COINGECKO_IDS.has(coingeckoId)) return "tokenized";
  if (MAJOR_COINGECKO_IDS.has(coingeckoId)) return "major";
  if (hasSolanaMint && (marketCapRank === null || marketCapRank > 80)) return "long_tail";
  if (hasSolanaMint || coingeckoId === "solana") return "solana";
  if (marketCapRank !== null && marketCapRank <= 25) return "major";
  return "long_tail";
}
