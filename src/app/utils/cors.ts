import { NextRequest, NextResponse } from "next/server";

const DEFAULT_PROD_ORIGINS = [
  "https://airesumetailor.com",
  "https://www.airesumetailor.com",
  "https://futureproof.airesumetailor.com",
];

export function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_PROD_ORIGINS);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      allowed.add(new URL(siteUrl).origin);
    } catch {
      // ignore invalid URL
    }
  }
  if (process.env.NODE_ENV !== "production") {
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }
  const extra = process.env.ALLOWED_CORS_ORIGINS;
  if (extra) {
    for (const o of extra.split(",").map((s) => s.trim()).filter(Boolean)) {
      allowed.add(o);
    }
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    allowed.add(`https://${vercelUrl}`);
  }
  return allowed;
}

export function applyCorsHeaders(
  req: NextRequest,
  res: NextResponse,
  options?: { allowPublicRead?: boolean; allowCredentials?: boolean }
): NextResponse {
  const origin = req.headers.get("origin");
  if (!origin) return res;

  const allowed = getAllowedOrigins();
  if (allowed.has(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Vary", "Origin");
    if (options?.allowCredentials !== false) {
      res.headers.set("Access-Control-Allow-Credentials", "true");
    }
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
  } else if (options?.allowPublicRead) {
    res.headers.set("Access-Control-Allow-Origin", "*");
  }
  return res;
}
