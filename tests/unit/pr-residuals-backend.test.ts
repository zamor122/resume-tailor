import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { buildTailorForwardHeaders } from "@/app/api/tailor/route";
import { extractIPAddress } from "@/app/utils/clientIp";
import {
  GUEST_FREE_FUTUREPROOF_LIMIT,
  ACCOUNT_FREE_FUTUREPROOF_LIMIT,
  TOTAL_FREE_FUTUREPROOF_LIMIT,
  FUTUREPROOF_GUEST_COPY,
} from "@/app/config/futureproofLimits";
import { remainingAuditsAfterCachedRun } from "@/app/utils/remainingAudits";
import { classifyTailorError } from "@/app/utils/tailorLimitError";

const reqWith = (headers: Record<string, string>) => ({
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
});
const src = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

describe("ART-062 — /api/tailor must not forward spoofable IP headers", () => {
  it("drops client-supplied x-forwarded-for and x-real-ip", () => {
    const fwd = buildTailorForwardHeaders(
      reqWith({
        cookie: "a=1",
        authorization: "Bearer t",
        "x-forwarded-for": "203.0.113.77",
        "x-real-ip": "203.0.113.77",
        "x-vercel-forwarded-for": "198.51.100.5",
      }) as never
    );
    expect(fwd).not.toHaveProperty("x-forwarded-for");
    expect(fwd).not.toHaveProperty("x-real-ip");
    expect(fwd.cookie).toBe("a=1");
    expect(fwd.authorization).toBe("Bearer t");
    expect(fwd["x-vercel-forwarded-for"]).toBe("198.51.100.5");
  });

  it("spoofed XFF through every layer still yields no IP identity", () => {
    // Even if a spoofed header reached the downstream helper, it is ignored.
    expect(extractIPAddress(reqWith({ "x-forwarded-for": "203.0.113.77" }))).toBe("unknown");
    expect(
      extractIPAddress(reqWith({ "x-forwarded-for": "203.0.113.77, 10.0.0.1" }))
    ).toBe("unknown");
  });
});

describe("ART-097 — Futureproof limits single source of truth", () => {
  it("constants agree with each other and with the copy", () => {
    expect(GUEST_FREE_FUTUREPROOF_LIMIT).toBe(1);
    expect(ACCOUNT_FREE_FUTUREPROOF_LIMIT).toBe(2);
    expect(TOTAL_FREE_FUTUREPROOF_LIMIT).toBe(
      GUEST_FREE_FUTUREPROOF_LIMIT + ACCOUNT_FREE_FUTUREPROOF_LIMIT
    );
    expect(FUTUREPROOF_GUEST_COPY).toContain(`${ACCOUNT_FREE_FUTUREPROOF_LIMIT} more`);
    expect(FUTUREPROOF_GUEST_COPY).toContain(`(${TOTAL_FREE_FUTUREPROOF_LIMIT} total)`);
    expect(FUTUREPROOF_GUEST_COPY).not.toContain("2 total");
  });

  it("server route and client both derive from the shared module", () => {
    const route = src("src/app/api/futureproof/generate/route.ts");
    expect(route).toContain("@/app/config/futureproofLimits");
    // Gate error copy is built from the constants, not a hard-coded "+1"
    expect(route).toContain("${ACCOUNT_FREE_FUTUREPROOF_LIMIT} more generations");
    expect(route).not.toContain("get 1 more generation");
    const client = src("src/app/futureproof/FutureproofClient.tsx");
    expect(client).toContain("FUTUREPROOF_GUEST_COPY");
    expect(client).not.toContain("2 total free previews");
  });
});

describe("ART-131 — cached tailor response remainingAudits contract", () => {
  it("identical rerun of an owned run does not decrement", () => {
    expect(
      remainingAuditsAfterCachedRun(1, {
        isExistingOwnerRerun: true,
        newCountedRowPersisted: false,
      })
    ).toBe(1);
  });

  it("new persisted cache-hit row decrements exactly once", () => {
    expect(
      remainingAuditsAfterCachedRun(2, {
        isExistingOwnerRerun: false,
        newCountedRowPersisted: true,
      })
    ).toBe(1);
    expect(
      remainingAuditsAfterCachedRun(0, {
        isExistingOwnerRerun: false,
        newCountedRowPersisted: true,
      })
    ).toBe(0);
  });

  it("failed persistence reports the pre-run count (nothing was consumed)", () => {
    expect(
      remainingAuditsAfterCachedRun(1, {
        isExistingOwnerRerun: false,
        newCountedRowPersisted: false,
      })
    ).toBe(1);
  });

  it("null (paid/unlimited) passes through, matching the session endpoint", () => {
    expect(
      remainingAuditsAfterCachedRun(null, {
        isExistingOwnerRerun: false,
        newCountedRowPersisted: true,
      })
    ).toBeNull();
  });

  it("stream route uses the contract helper on the cache path", () => {
    const route = src("src/app/api/humanize/stream/route.ts");
    expect(route).toContain("remainingAuditsAfterCachedRun");
    expect(route).toContain("accessInfo.isExpired");
  });
});

describe("ART-086 — canRetry contract reaches the client classifier", () => {
  it("server canRetry:true on a timeout error is honored", () => {
    const err = new Error(
      "Tailoring took longer than expected. Please try again with targeted intensity."
    ) as Error & { canRetry?: boolean };
    err.canRetry = true;
    expect(classifyTailorError(err).canRetry).toBe(true);
  });

  it("abort/timeout is retryable", () => {
    const err = new Error("aborted");
    err.name = "AbortError";
    expect(classifyTailorError(err).canRetry).toBe(true);
    expect(classifyTailorError(err).errorType).toBe("timeout");
  });

  it("limits are NOT retryable (retry would just fail again)", () => {
    const upgrade = new Error("used your free audits") as Error & { statusCode?: number };
    upgrade.statusCode = 402;
    expect(classifyTailorError(upgrade).canRetry).toBe(false);
    const anon = new Error("guest limit") as Error & {
      statusCode?: number;
      anonymousLimitExceeded?: boolean;
    };
    anon.statusCode = 401;
    anon.anonymousLimitExceeded = true;
    expect(classifyTailorError(anon).canRetry).toBe(false);
  });

  it("unknown errors without a server flag default to non-retryable", () => {
    expect(classifyTailorError(new Error("boom")).canRetry).toBe(false);
  });

  it("client stream reader preserves canRetry from SSE error events", () => {
    const client = src("src/app/components/SplitScreenTailorView.tsx");
    expect(client).toContain("parsed.canRetry");
    expect(client).toContain("streamError.canRetry");
  });

  it("elicitation fallback emits a countable analytics event", () => {
    const route = src("src/app/api/elicitation/questions/route.ts");
    expect(route).toContain('trackEventServer("elicitation_fallback"');
    expect(route).toContain('reason: "model_error"');
  });
});

describe("ART-002 / ART-149 — accounting & cost-control wiring (source evidence)", () => {
  it("guest claim never counts against quota (link route)", () => {
    const link = src("src/app/api/resume/link/route.ts");
    expect(link).toContain("counted_against_quota: false");
  });

  it("tailor cache key is input hash incl. rubric + model version (ART-149 cache)", () => {
    const route = src("src/app/api/humanize/stream/route.ts");
    expect(route).toContain("computeTailorInputHash");
    expect(route).toContain("rubricVersion: RUBRIC_VERSION");
    // Server-side input caps enforced before inference
    expect(route).toContain("validateTextFieldCaps");
  });
});
