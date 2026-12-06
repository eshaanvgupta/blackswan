import { guardRequest, readBoundedJson } from "@/lib/security/request-guard";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const InterpretBodySchema = z.object({
  portfolioName: z.string().max(120),
  totalValueUsd: z.number().finite().nonnegative(),
  annualizedVol: z.number().finite().nullable(),
  var95_1dUsd: z.number().finite().nullable(),
  cvar95_1dUsd: z.number().finite().nullable(),
  findingsSummary: z
    .array(
      z.object({
        specialist: z.string().max(30),
        title: z.string().max(140),
        evidence: z.string().max(400),
      })
    )
    .max(10),
});

export async function POST(req: NextRequest) {
  const rejection = guardRequest(req);
  if (rejection) return rejection;
  const apiUrl = process.env.COUNCIL_LLM_API_URL?.trim();
  const apiKey = process.env.COUNCIL_LLM_API_KEY?.trim();
  const model = process.env.COUNCIL_LLM_MODEL?.trim();

  if (!apiUrl || !apiKey || !model) {
    return NextResponse.json({
      available: false,
      mode: "deterministic_only",
      message:
        "No external LLM credentials configured. Intelligence Council operates 100% deterministically on verified portfolio and market data.",
    });
  }

  const ownerToken = process.env.COUNCIL_ACCESS_TOKEN;
  if (!ownerToken || req.headers.get("authorization") !== `Bearer ${ownerToken}`) {
    return NextResponse.json({ error: "Owner authentication is required for model-backed requests." }, { status: 401 });
  }
  let bodyJson: unknown;
  try {
    bodyJson = await readBoundedJson(req);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = InterpretBodySchema.safeParse(bodyJson);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid structured risk summary" }, { status: 400 });
  }

  try {
    const parsedUrl = new URL(apiUrl);
    if (parsedUrl.protocol !== "https:") {
      return NextResponse.json({ error: "LLM API URL must use HTTPS" }, { status: 400 });
    }

    const res = await fetch(parsedUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 450,
        messages: [
          {
            role: "system",
            content:
              "You are a quantitative risk officer summarizing strictly provided numerical inputs. Do not invent prices, holdings, or returns. State limitations clearly.",
          },
          {
            role: "user",
            content: JSON.stringify(parsed.data),
          },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { available: false, error: `Model endpoint returned HTTP ${res.status}` },
        { status: 502 }
      );
    }

    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const narrative = json.choices?.[0]?.message?.content ?? null;
    return NextResponse.json({
      available: Boolean(narrative),
      mode: "model_assisted_summary",
      narrative,
    });
  } catch (err) {
    return NextResponse.json(
      { available: false, error: err instanceof Error ? err.message : "Model request failed" },
      { status: 502 }
    );
  }
}
