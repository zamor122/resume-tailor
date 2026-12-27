import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const inserted: Record<string, unknown>[] = [];
const updates: Record<string, unknown>[] = [];
let activeGrant: Record<string, unknown> | null = null;

vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: {
    auth: { admin: {
      getUserById: vi.fn(async (id: string) => ({ data: { user: id === "user-1" ? { id } : null } })),
      listUsers: vi.fn(async () => ({ data: { users: [{ id: "user-1", email: "owner@example.com" }] } })),
    } },
    from: vi.fn(() => ({
      insert: vi.fn(async (row: Record<string, unknown>) => { inserted.push(row); activeGrant = row; return { error: null }; }),
      update: vi.fn((patch: Record<string, unknown>) => { updates.push(patch); return {
        eq: () => ({ eq: () => ({ like: () => ({ select: async () => ({ data: activeGrant ? [{ stripe_session_id: activeGrant.stripe_session_id }] : [], error: null }) }),
          select: () => ({ maybeSingle: async () => ({ data: activeGrant ? { user_id: "user-1", expires_at: activeGrant.expires_at } : null, error: null }) }) }) }),
      }; }),
    })),
  },
}));
vi.mock("@/app/utils/accessManagerServer", () => ({
  getAccessInfoServer: vi.fn(async () => activeGrant && activeGrant.is_active !== false && new Date(String(activeGrant.expires_at)) > new Date()
    ? { hasAccess: true, isExpired: false, tier: activeGrant.tier_purchased, tierLabel: "7-Day Pass", expiresAt: new Date(String(activeGrant.expires_at)) }
    : { hasAccess: false, isExpired: true, tier: null, tierLabel: null, expiresAt: null }),
}));

import { POST } from "@/app/api/admin/owner-pass/route";
import { parseOwnerGrantRequest, buildOwnerGrantRow } from "@/app/utils/ownerPassGrant";
import { affiliatePayoutsActive } from "@/app/config/affiliate";

const req = (body: unknown, auth?: string) => new NextRequest("http://localhost/api/admin/owner-pass", {
  method: "POST", body: JSON.stringify(body), headers: auth ? { authorization: auth } : {},
});

describe("owner pass grant", () => {
  beforeEach(() => { inserted.length = 0; updates.length = 0; activeGrant = null; process.env.OWNER_PASS_GRANT_SECRET = "test-secret"; });
  it("fail-closed when secret unset or wrong", async () => {
    delete process.env.OWNER_PASS_GRANT_SECRET;
    expect((await POST(req({ action: "grant", userId: "user-1" }, "Bearer test-secret"))).status).toBe(401);
    process.env.OWNER_PASS_GRANT_SECRET = "test-secret";
    expect((await POST(req({ action: "grant", userId: "user-1" }, "Bearer wrong"))).status).toBe(401);
    expect(inserted).toHaveLength(0);
  });
  it("grants everything-included 7-day pass and paid tier unlocks", async () => {
    const res = await POST(req({ action: "grant", email: "owner@example.com" }, "Bearer test-secret"));
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.hasAccess).toBe(true); expect(data.tier).toBe("7D");
    expect(data.grantId).toMatch(/^owner_grant_/);
    expect(inserted[0]).toMatchObject({ user_id: "user-1", tier_purchased: "7D", is_active: true,
      includes_cover_letter: true, includes_linkedin_review: true, includes_interview_pack: true });
    const days = (new Date(String(inserted[0].expires_at)).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(6.9); expect(days).toBeLessThan(7.1);
  });
  it("status + revoke by grantId", async () => {
    const g = await (await POST(req({ action: "grant", userId: "user-1", durationDays: 2 }, "Bearer test-secret"))).json();
    const st = await (await POST(req({ action: "status", userId: "user-1" }, "Bearer test-secret"))).json();
    expect(st.hasAccess).toBe(true);
    const rv = await POST(req({ action: "revoke", grantId: g.grantId }, "Bearer test-secret"));
    expect(rv.status).toBe(200);
    expect(updates[0]).toMatchObject({ is_active: false, revoked_reason: "owner_revoked" });
    expect((await POST(req({ action: "revoke", grantId: "cs_live_123" }, "Bearer test-secret"))).status).toBe(400);
  });
  it("validates input and expiry math", () => {
    expect(parseOwnerGrantRequest({ action: "grant" }).ok).toBe(false);
    expect(parseOwnerGrantRequest({ action: "grant", userId: "u", durationDays: 91 }).ok).toBe(false);
    expect(parseOwnerGrantRequest({ action: "grant", userId: "u", tier: "FREE" }).ok).toBe(false);
    const row = buildOwnerGrantRow("u", "7D", 7, new Date("2026-12-26T00:00:00Z"), "abc");
    expect(row.expires_at).toBe("2027-01-02T00:00:00.000Z");
    // expired grant does not unlock (accessManagerServer filters expires_at > now)
    expect(new Date(row.expires_at) < new Date("2027-01-03T00:00:00Z")).toBe(true);
  });
  it("affiliate payouts inactive by default", () => {
    expect(affiliatePayoutsActive({} as NodeJS.ProcessEnv)).toBe(false);
    expect(affiliatePayoutsActive({ AFFILIATE_PAYOUTS_ACTIVE: "true" } as NodeJS.ProcessEnv)).toBe(true);
  });
});
