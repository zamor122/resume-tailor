import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("@/app/utils/auth", () => ({ requireAuth: vi.fn(async () => ({ userId: "user-1" })) }));
vi.mock("@/app/lib/supabase/server", () => ({ supabaseAdmin: { from: vi.fn((table: string) => ({
  select: () => ({ eq: () => ({ order: () => ({ limit: async () => table === "payments"
    ? { data: [{ id: "pay12345-x", created_at: "2026-12-20T00:00:00Z", amount_cents: 900, currency: "usd", status: "completed", tier_purchased: "7D", stripe_session_id: "cs_1", metadata: {} }] }
    : { data: [
        { id: "grant123-x", stripe_session_id: "cs_1", payment_timestamp: "2026-12-20T00:00:00Z", expires_at: "2026-12-27T00:00:00Z", tier_purchased: "7D", is_active: true },
        { id: "own12345-x", stripe_session_id: "owner_grant_abc", payment_timestamp: "2026-12-26T00:00:00Z", expires_at: "2027-01-02T00:00:00Z", tier_purchased: "7D", is_active: true },
      ] } }) }) }),
})) } }));
import { GET } from "@/app/api/stripe/receipts/route";
describe("receipts contract (profile fields)", () => {
  it("returns createdAt/paymentMethod/isCouponZeroDollar and owner-grant receipt", async () => {
    const res = await GET(new NextRequest("http://localhost/api/stripe/receipts"));
    const { receipts } = await res.json();
    expect(receipts).toHaveLength(2);
    expect(receipts[0]).toMatchObject({ paymentMethod: "owner_grant", amountCents: 0, createdAt: "2026-12-26T00:00:00Z", expiresAt: "2027-01-02T00:00:00Z" });
    expect(receipts[1]).toMatchObject({ amountCents: 900, createdAt: "2026-12-20T00:00:00Z", isCouponZeroDollar: false });
    for (const r of receipts) { expect(r.receiptNumber).toMatch(/^ART-/); expect(r.tierLabel).toBeTruthy(); }
  });
});
