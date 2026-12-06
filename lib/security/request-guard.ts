import { NextRequest, NextResponse } from "next/server";

const windows = new Map<string, { startedAt: number; count: number }>();
export function guardRequest(request: NextRequest): NextResponse | null {
  const now = Date.now();
  const path = request.nextUrl.pathname;
  // Without an explicitly trusted reverse proxy, a global bucket avoids spoofed IP headers.
  const client = process.env.TRUST_PROXY_HEADERS === "true"
    ? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "shared"
    : "shared";
  const key = client + (path.includes("/council/") ? ":model" : ":api");
  if (windows.size > 10000) {
    for (const [id, window] of windows) if (now - window.startedAt >= 60000) windows.delete(id);
    if (windows.size > 10000) return NextResponse.json({ error: "Service capacity reached." }, { status: 503 });
  }
  let window = windows.get(key);
  if (!window || now - window.startedAt >= 60000) {
    window = { startedAt: now, count: 0 };
    windows.set(key, window);
  }
  const limit = path.includes("/council/") ? 5 : 240;
  if (++window.count > limit) {
    return NextResponse.json({ error: "Request limit reached. Retry after the indicated interval." },
      { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((window.startedAt + 60000 - now) / 1000))) } });
  }
  if (request.nextUrl.search.length > 8192 || Number(request.headers.get("content-length") ?? 0) > 65536) {
    return NextResponse.json({ error: "Request exceeds the size limit." }, { status: 413 });
  }
  return null;
}

export async function readBoundedJson(request: Request): Promise<unknown> {
  if (!request.body) throw new Error("Request body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 65536) { await reader.cancel(); throw new Error("Request exceeds 64 KB."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
