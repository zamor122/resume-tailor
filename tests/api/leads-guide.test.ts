import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { createHash, createHmac } from "crypto";

process.env.CRON_SECRET = "test-signing-secret";

const mockRpc = vi.fn(async () => ({ data: null, error: null }));
const mockSendEmail = vi.fn(async () => ({ success: true, messageId: "msg-1", provider: "resend" as const }));
const mockRateLimit = vi.fn();

vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: { rpc: (...args: unknown[]) => mockRpc(...(args as [])) },
}));

vi.mock("@/app/services/emailService", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...(args as [])),
}));

vi.mock("@/app/utils/apiSecurity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/utils/apiSecurity")>();
  return {
    ...actual,
    enforceDistributedRateLimit: (...args: unknown[]) => mockRateLimit(...(args as [])),
  };
});

import { GET, POST, signGuideConfirmationToken, LEAD_MAGNET_SOURCE } from "@/app/api/leads/guide/route";

function postRequest(body: unknown) {
  return new NextRequest("http://localhost:3000/api/leads/guide", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRpc.mockResolvedValue({ data: null, error: null });
  mockSendEmail.mockResolvedValue({ success: true, messageId: "msg-1", provider: "resend" });
  mockRateLimit.mockResolvedValue({ allowed: true });
});

describe("POST /api/leads/guide", () => {
  it("stores the subscriber in the shared leads store with source=lead-magnet and sends a confirmation email", async () => {
    const res = await POST(postRequest({ email: "Jane@Example.com", consent: true }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.doubleOptIn).toBe(true);

    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith("upsert_free_audit_lead", {
      p_email_hash: sha256("jane@example.com"),
      p_email: "jane@example.com",
      p_source: LEAD_MAGNET_SOURCE,
      p_confirmed: false,
    });
    expect(LEAD_MAGNET_SOURCE).toBe("lead-magnet");

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const emailArg = mockSendEmail.mock.calls[0][0] as { to: string; html: string; subject: string };
    expect(emailArg.to).toBe("jane@example.com");
    expect(emailArg.html).toContain("/api/leads/guide?confirm=");
    expect(emailArg.html).not.toContain("/api/leads/free-audit");
  });

  it("rejects an invalid email address", async () => {
    const res = await POST(postRequest({ email: "not-an-email", consent: true }));
    expect(res.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("rejects a submission without consent", async () => {
    const res = await POST(postRequest({ email: "jane@example.com", consent: false }));
    expect(res.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns the rate-limit response and stores nothing when the IP limit denies", async () => {
    mockRateLimit.mockResolvedValueOnce({
      allowed: false,
      response: NextResponse.json({ error: "Too many requests" }, { status: 429 }),
    });
    const res = await POST(postRequest({ email: "jane@example.com", consent: true }));
    expect(res.status).toBe(429);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("applies a per-email rate limit keyed by the email hash, never the raw email", async () => {
    await POST(postRequest({ email: "jane@example.com", consent: true }));
    const emailCall = mockRateLimit.mock.calls.find(
      (c) => (c[0] as { endpoint: string }).endpoint === "lead-magnet-email"
    );
    expect(emailCall).toBeTruthy();
    expect((emailCall![0] as { userId: string }).userId).toBe(sha256("jane@example.com"));
  });
});

describe("GET /api/leads/guide (double opt-in confirmation)", () => {
  it("confirms the subscriber in the same leads store and redirects to the download state", async () => {
    const token = signGuideConfirmationToken("jane@example.com");
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/leads/guide?confirm=${encodeURIComponent(token)}`)
    );
    expect([301, 302, 303, 307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toContain("/free-guide?confirmed=1");
    expect(mockRpc).toHaveBeenCalledWith("upsert_free_audit_lead", {
      p_email_hash: sha256("jane@example.com"),
      p_email: "jane@example.com",
      p_source: "lead-magnet",
      p_confirmed: true,
    });
  });

  it("rejects a tampered token", async () => {
    const token = signGuideConfirmationToken("jane@example.com");
    const tampered = token.slice(0, -2) + "xx";
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/leads/guide?confirm=${encodeURIComponent(tampered)}`)
    );
    expect(res.headers.get("location")).toContain("/free-guide?confirmed=invalid");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("rejects a token minted for a different purpose (free-audit style payload, no purpose claim)", async () => {
    const payload = Buffer.from(
      JSON.stringify({ email: "jane@example.com", exp: Date.now() + 60_000 })
    ).toString("base64url");
    const sig = createHmac("sha256", "test-signing-secret").update(payload).digest("base64url");
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/leads/guide?confirm=${encodeURIComponent(`${payload}.${sig}`)}`)
    );
    expect(res.headers.get("location")).toContain("/free-guide?confirmed=invalid");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("rejects a missing token", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/leads/guide"));
    expect(res.headers.get("location")).toContain("/free-guide?confirmed=invalid");
  });
});
