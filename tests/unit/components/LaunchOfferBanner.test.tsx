import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import LaunchOfferBanner from "@/app/components/LaunchOfferBanner";
import React from "react";

describe("LaunchOfferBanner (ART-009 / ART-047 removal of $6 countdown mismatch)", () => {
  it("renders nothing so no hardcoded $6 countdown contradicts canonical $9+ pricing", () => {
    const recent = new Date().toISOString();
    const { container } = render(
      <LaunchOfferBanner userCreatedAt={recent} hasActiveAccess={false} />
    );
    expect(container.firstChild).toBeNull();
  });

  it("also renders nothing for active pass holders", () => {
    const recent = new Date().toISOString();
    const { container } = render(
      <LaunchOfferBanner userCreatedAt={recent} hasActiveAccess={true} />
    );
    expect(container.firstChild).toBeNull();
  });
});
