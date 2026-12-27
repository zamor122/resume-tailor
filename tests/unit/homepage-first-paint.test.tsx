import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import Loading from "@/app/loading";
import { ModalShell, PanelShell } from "@/app/components/LazyShells";

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

/**
 * Blank-homepage regression: every `ssr: false` lazy child must declare a
 * loading shell, otherwise it renders nothing until its chunk arrives and
 * first paint is blank white. Pure presentational children must be static
 * imports so they server-render with the hero/nav.
 */
describe("homepage first paint (no blank white)", () => {
  const lazyFiles = [
    "src/app/components/SplitScreenTailorView.tsx",
    "src/app/components/ExitSurveyProvider.tsx",
  ];

  it.each(lazyFiles)("%s: every ssr:false dynamic import has a loading shell", (rel) => {
    const source = readSrc(rel);
    const dynamicCalls = source.match(/dynamic\(\(\) => import\([^)]*\), \{[\s\S]*?\}\);/g) ?? [];
    expect(dynamicCalls.length).toBeGreaterThan(0);
    for (const call of dynamicCalls) {
      if (call.includes("ssr: false")) {
        expect(call, call).toContain("loading:");
      }
    }
  });

  it("ParallaxBackground and DesignSwitcher are static (SSR) imports, not lazy", () => {
    const split = readSrc("src/app/components/SplitScreenTailorView.tsx");
    expect(split).toContain('import ParallaxBackground from "./ParallaxBackground";');
    expect(split).not.toContain('import("./ParallaxBackground")');
    // Dead lazy import that was never rendered.
    expect(split).not.toContain("TailoringControlsPanel");

    const nav = readSrc("src/app/components/Navigation.tsx");
    expect(nav).toContain('import DesignSwitcher from "./DesignSwitcher";');
    expect(nav).not.toContain("ssr: false");
  });

  it("route loading shell renders a branded skeleton, not blank", () => {
    render(<Loading />);
    const shell = screen.getByRole("status", { name: /loading page/i });
    expect(shell).toHaveAttribute("aria-busy", "true");
    expect(shell.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });

  it("modal and panel shells announce busy state with visible structure", () => {
    render(
      <>
        <ModalShell label="Loading sign-in dialog" />
        <PanelShell label="Loading tailored resume" />
      </>
    );
    expect(screen.getByRole("status", { name: /loading sign-in dialog/i })).toHaveAttribute(
      "aria-busy",
      "true"
    );
    expect(screen.getByRole("status", { name: /loading tailored resume/i })).toHaveAttribute(
      "aria-busy",
      "true"
    );
  });
});
