import { describe, it, expect, vi } from "vitest";
import { fetchCheckoutWithRefreshRetry } from "@/app/utils/checkoutFetch";
import { generateFutureproofUpgrades } from "@/app/services/futureproofAgent";

const RESUME = `Jane Doe\nOperations Manager, Acme Logistics, 2022 - Present\n- Led warehouse team and improved shipping workflows for regional distribution centers.\n- Coordinated vendors and tracked inventory across three sites.`;

describe("ART-039 checkout refresh retry", () => {
  it("retries once after session refresh on signed-in 401", async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(Response.json({ authenticated: true }))
      .mockResolvedValueOnce(Response.json({ url: "https://checkout.stripe.com/x" }));
    const res = await fetchCheckoutWithRefreshRetry({ tier: "7D" }, true, fetchFn as any);
    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(fetchFn.mock.calls[1][0]).toBe("/api/auth/session");
  });
  it("never retries guest checkout", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response("{}", { status: 401 }));
    const res = await fetchCheckoutWithRefreshRetry({ tier: "7D" }, false, fetchFn as any);
    expect(res.status).toBe(401);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("ART-013 futureproof attestation mandatory", () => {
  it("legacy selectedToolIds/useIndustryStandards without attestation invents nothing", async () => {
    const out: any = await generateFutureproofUpgrades({
      resumeText: RESUME,
      selectedToolIds: ["chatgpt"],
      useIndustryStandards: true,
      isUnlocked: true,
    } as any);
    expect(out.bulletUpgrades).toEqual([]);
    expect(out.selectedTools).toEqual([]);
    expect(out.placementMode).toBe("learning_goals_only");
  });
});
