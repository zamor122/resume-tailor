import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ChangedAndWhy from "@/app/components/ChangedAndWhy";
import FunnelPricingStrip from "@/app/components/FunnelPricingStrip";

vi.mock("@/app/services/funnelAnalytics", () => ({
  FUNNEL_EVENTS: { PRICING_VIEWED: "pricing_viewed" },
  trackFunnel: vi.fn(),
}));

/** Dec 28 live probe: thin guest resume scored 80→80, no diffs, no pricing. */
describe("guest result funnel (no-diffs state + pricing)", () => {
  it("empty diffs shows honest evidence + score explanation, never a dead end", () => {
    render(
      <ChangedAndWhy
        suggestions={[]}
        originalResume="Alex Sample Warehouse Associate forklift inventory accuracy"
        beforeScore={80}
        matchScore={80}
        matchedKeywords={["forklift", "inventory accuracy"]}
        missingKeywords={["cycle counts"]}
      />
    );
    expect(screen.queryByText(/no bullet-level diffs were attached/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("no-diffs-evidence")).toBeInTheDocument();
    expect(screen.getByText(/80%/)).toBeInTheDocument();
    expect(screen.getByText(/forklift/i)).toBeInTheDocument();
    expect(screen.getByText(/cycle counts/i)).toBeInTheDocument();
    expect(screen.getByText(/won't invent|will not invent|never invent/i)).toBeInTheDocument();
  });

  it("pricing strip states $9 for 7 days explicitly", () => {
    render(<FunnelPricingStrip source="guest_result" />);
    expect(screen.getByTestId("funnel-pricing-strip")).toHaveTextContent(/\$9(\.00)?\s*(for|\/)\s*7 days/i);
    expect(screen.getByTestId("funnel-pricing-cta")).toBeInTheDocument();
  });
});
