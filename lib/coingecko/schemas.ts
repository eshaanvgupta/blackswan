import { z } from "zod";

export const CoinMarketItemSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  image: z.string().optional().nullable(),
  current_price: z.number().nullable(),
  market_cap: z.number().nullable(),
  market_cap_rank: z.number().nullable().optional(),
  fully_diluted_valuation: z.number().nullable().optional(),
  total_volume: z.number().nullable(),
  high_24h: z.number().nullable().optional(),
  low_24h: z.number().nullable().optional(),
  price_change_percentage_24h: z.number().nullable().optional(),
  price_change_percentage_7d_in_currency: z.number().nullable().optional(),
  price_change_percentage_30d_in_currency: z.number().nullable().optional(),
  circulating_supply: z.number().nullable().optional(),
  total_supply: z.number().nullable().optional(),
  last_updated: z.string().optional().nullable(),
});

export const MarketChartSchema = z.object({
  prices: z.array(z.tuple([z.number(), z.number()])),
  market_caps: z.array(z.tuple([z.number(), z.number().nullable()])).optional(),
  total_volumes: z.array(z.tuple([z.number(), z.number().nullable()])).optional(),
});

export const OhlcSchema = z.array(
  z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()])
);

export const SearchResponseSchema = z.object({
  coins: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        symbol: z.string(),
        market_cap_rank: z.number().nullable().optional(),
        thumb: z.string().optional(),
        large: z.string().optional(),
      })
    )
    .default([]),
});

export const SimplePriceResponseSchema = z.record(
  z.string(),
  z.record(z.string(), z.number().nullable().optional())
);

export const OnchainTokenPriceSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string(),
    attributes: z.object({
      token_prices: z.record(z.string(), z.string().nullable()),
      market_cap_usd: z.record(z.string(), z.string().nullable()).optional(),
      h24_volume_usd: z.record(z.string(), z.string().nullable()).optional(),
    }),
  }),
});

export const OnchainPoolResourceSchema = z.object({
  id: z.string(),
  type: z.string(),
  attributes: z.object({
    address: z.string(),
    name: z.string().optional().default("Unknown Pool"),
    base_token_price_usd: z.string().nullable().optional(),
    quote_token_price_usd: z.string().nullable().optional(),
    reserve_in_usd: z.string().nullable().optional(),
    pool_created_at: z.string().nullable().optional(),
    fdv_usd: z.string().nullable().optional(),
    market_cap_usd: z.string().nullable().optional(),
    price_change_percentage: z
      .object({
        h1: z.string().optional(),
        h24: z.string().optional(),
      })
      .optional(),
    volume_usd: z
      .object({
        h1: z.string().optional(),
        h24: z.string().optional(),
      })
      .optional(),
    transactions: z
      .object({
        h24: z
          .object({
            buys: z.number(),
            sells: z.number(),
            buyers: z.number().optional(),
            sellers: z.number().optional(),
          })
          .optional(),
      })
      .optional(),
  }),
  relationships: z
    .object({
      dex: z.object({ data: z.object({ id: z.string() }) }).optional(),
      base_token: z.object({ data: z.object({ id: z.string() }) }).optional(),
      quote_token: z.object({ data: z.object({ id: z.string() }) }).optional(),
    })
    .optional(),
});

export const OnchainPoolsListSchema = z.object({
  data: z.array(OnchainPoolResourceSchema),
});

export const OnchainSinglePoolSchema = z.object({
  data: OnchainPoolResourceSchema,
});

export const OnchainOhlcvSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string(),
    attributes: z.object({
      ohlcv_list: z.array(
        z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])
      ),
    }),
  }),
});

export const OnchainTradesSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      attributes: z.object({
        tx_hash: z.string(),
        block_timestamp: z.string(),
        kind: z.string(),
        volume_in_usd: z.string().nullable().optional(),
        from_token_amount: z.string().nullable().optional(),
        to_token_amount: z.string().nullable().optional(),
        price_from_in_usd: z.string().nullable().optional(),
        price_to_in_usd: z.string().nullable().optional(),
        tx_from_address: z.string().optional(),
      }),
    })
  ),
});

export const OnchainTokenInfoSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      address: z.string(),
      name: z.string().optional(),
      symbol: z.string().optional(),
      decimals: z.number().nullable().optional(),
      gt_score: z.number().nullable().optional(),
      gt_score_details: z.record(z.string(), z.unknown()).optional(),
      holders: z
        .object({
          count: z.number().nullable().optional(),
          distribution_percentage: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
        })
        .optional(),
    }),
  }),
});

export const OnchainTopHoldersSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      holders: z
        .array(
          z.object({
            address: z.string(),
            amount: z.string().optional(),
            percentage: z.union([z.number(), z.string()]).optional(),
          })
        )
        .default([]),
    }),
  }),
});

export const CategoriesSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    market_cap: z.number().nullable().optional(),
    market_cap_change_24h: z.number().nullable().optional(),
    volume_24h: z.number().nullable().optional(),
  })
);

export const DerivativesSchema = z.array(
  z.object({
    market: z.string(),
    symbol: z.string(),
    index_id: z.string().nullable().optional(),
    price: z.string().nullable().optional(),
    price_percentage_change_24h: z.number().nullable().optional(),
    contract_type: z.string().optional(),
    index: z.number().nullable().optional(),
    basis: z.number().nullable().optional(),
    spread: z.number().nullable().optional(),
    funding_rate: z.number().nullable().optional(),
    open_interest: z.number().nullable().optional(),
    volume_24h: z.number().nullable().optional(),
  })
);
