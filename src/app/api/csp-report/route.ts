import { NextRequest, NextResponse } from "next/server";
import { enforceDistributedRateLimit } from "@/app/utils/apiSecurity";

export const runtime = "nodejs";
export const maxDuration = 10;

/**
 * Rate-limited CSP violation report collector (ART-023).
 * Logs only directive/blocked-URI metadata (never resume PII or user text).
 */
export async function POST(req: NextRequest) {
  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "csp-report",
    maxPerMinute: 30,
    maxPerHour: 300,
    consumeGlobalBudget: false,
  });
  if (!rate.allowed) return rate.response;

  try {
    const raw = await req.text();
    if (raw.length <= 16_384) {
      const json = JSON.parse(raw) as Record<string, unknown>;
      const report = (json["csp-report"] as Record<string, unknown> | undefined) || json;
      console.warn("[CSP Violation]", {
        violatedDirective: report["violated-directive"] || report["effectiveDirective"],
        blockedUri: report["blocked-uri"] || report["blockedURL"],
        documentUri: report["document-uri"] || report["documentURL"],
      });
    }
  } catch {
    // Ignore malformed report payloads
  }

  return new NextResponse(null, { status: 204 });
}
