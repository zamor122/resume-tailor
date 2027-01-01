import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  getRecommendedToolsForResume,
  analyzeToolMentionsWithContext,
} from "@/app/config/aiToolRegistry";
import { generateFutureproofUpgrades } from "@/app/services/futureproofAgent";
import { POST as POST_ANALYZE } from "@/app/api/futureproof/analyze/route";

const mockGenerateContent = vi.fn();
vi.mock("@/app/services/ai-provider", () => ({
  generateContentWithFallback: (...args: unknown[]) => mockGenerateContent(...args),
}));

const ADMIN_RESUME = `Office Administrator, Bright Legal, 2022 - Present
- Occasionally use ChatGPT to draft emails.
- Coordinate schedules, file documents, and answer phones for the office team.`;

const PRE2023_WAREHOUSE = `Warehouse Manager, Midwest Freight Depot, 2016 - 2021
- Directed 18 forklift operators across shipping, receiving, pallet staging, and cycle counts.
- Tracked inventory and coordinated vendors for regional distribution.`;

describe("ART-015: Everyday suggestions for pre-2023 / warehouse resumes", () => {
  it("pre-2023 fixture: no enterprise-tier tools and no preselection at Everyday", () => {
    const recs = getRecommendedToolsForResume({
      resumeText: PRE2023_WAREHOUSE,
      comfortLevel: "everyday",
      limit: 6,
      hasRecentRoles: false,
    } as any);
    expect(recs.tools.length).toBeGreaterThan(0);
    expect(recs.tools.every((t) => t.tier !== "enterprise")).toBe(true);
    expect(recs.tools.map((t) => t.id)).not.toContain("supply-chain-visibility-ai");
    expect(recs.tools.map((t) => t.id)).not.toContain("power-automate-copilot");
    expect(recs.tools.every((t) => t.preselected === false)).toBe(true);
  });

  it("warehouse Everyday without enterprise signals drops heavyweight enterprise suites", () => {
    const recs = getRecommendedToolsForResume({
      resumeText: PRE2023_WAREHOUSE,
      comfortLevel: "everyday",
      limit: 6,
    });
    expect(recs.tools.map((t) => t.id)).not.toContain("supply-chain-visibility-ai");
    expect(recs.tools.map((t) => t.id)).not.toContain("power-automate-copilot");
  });

  it("Project44 / SAP Joule is classified enterprise tier, not consumer", () => {
    const recs = getRecommendedToolsForResume({
      resumeText:
        "VP Supply Chain, Global Corp, 2022 - Present\n- Lead global supply chain with SAP ERP, TMS and Project44 across Fortune 500 enterprise logistics network.",
      comfortLevel: "automator",
      limit: 6,
    });
    const sc = recs.tools.find((t) => t.id === "supply-chain-visibility-ai");
    if (sc) expect(sc.tier).toBe("enterprise");
  });
});

describe("ART-014: named-tool preservation", () => {
  it("surfaces a niche tool the user actually names (DraftSmith9000) as a custom mention", () => {
    const analysis = analyzeToolMentionsWithContext(
      `Office Administrator, Bright Legal, 2022 - Present\n- Use DraftSmith9000 daily to draft emails and coordinate schedules for the office team.`
    ) as any;
    const customs = analysis.customToolMentions || [];
    expect(customs.map((c: any) => c.name)).toContain("DraftSmith9000");
    expect(analysis.mentionedTools.map((m) => m.name)).not.toContain("DraftSmith9000");
  });

  it("negated niche tool is NOT surfaced as a mention", () => {
    const analysis = analyzeToolMentionsWithContext(
      `Office Administrator, Bright Legal, 2022 - Present\n- I have no experience with DraftSmith9000. Coordinate schedules, file documents, and answer phones for the office team.`
    ) as any;
    expect((analysis.customToolMentions || []).map((c: any) => c.name)).not.toContain(
      "DraftSmith9000"
    );
  });

  it("negated registry tool is not a mention; the honestly named tool still is", () => {
    const analysis = analyzeToolMentionsWithContext(
      `Office Administrator, Bright Legal, 2022 - Present\n- I have no experience with Salesforce. Occasionally use ChatGPT to draft emails and coordinate schedules.`
    );
    expect(analysis.mentionedTools.map((m) => m.id)).not.toContain("salesforce-einstein");
    expect(analysis.mentionedTools.map((m) => m.id)).toContain("chatgpt");
  });
});

describe("ART-014: generate-time title lock + calibration ceiling", () => {
  beforeEach(() => vi.clearAllMocks());

  it("drops bullets inventing duties beyond the calibration note and never upgrades the title", async () => {
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({
        placementMode: "inline_roles",
        bulletUpgrades: [
          {
            roleTitle: "Executive Admin Assistant",
            company: "Bright Legal LLC",
            dateRange: "2022 - Present",
            placementType: "role_experience",
            toolId: "chatgpt",
            toolName: "ChatGPT",
            originalBullet: "Occasionally use ChatGPT to draft emails",
            upgradedBullet:
              "Used ChatGPT occasionally to draft routine internal emails for the office team.",
            rationale: "Matches the drafting help actually described.",
          },
          {
            roleTitle: "Executive Admin Assistant",
            company: "Bright Legal LLC",
            dateRange: "2022 - Present",
            placementType: "role_experience",
            toolId: "chatgpt",
            toolName: "ChatGPT",
            originalBullet: "Occasionally use ChatGPT to draft emails",
            upgradedBullet:
              "Leveraged ChatGPT to summarize lengthy case notes and deliver enterprise-grade executive briefings on budget variances.",
            rationale: "Sounds impressive but was never claimed.",
          },
        ],
        skillsBlock: ["ChatGPT"],
        mergedResume:
          "Office Administrator, Bright Legal, 2022 - Present\n- Used ChatGPT occasionally to draft routine internal emails for the office team and coordinate schedules.",
      }),
    });
    const out: any = await generateFutureproofUpgrades({
      resumeText: ADMIN_RESUME,
      isUnlocked: true,
      calibrationNote: "Occasionally, for drafting emails only",
      detectedRoles: [
        {
          id: "role-0",
          title: "Office Administrator",
          company: "Bright Legal",
          dateRange: "2022 - Present",
          isRecentForAi: true,
        },
      ],
      hasRecentRoles: true,
      attestations: [
        { id: "chatgpt", status: "used", evidenceNote: "Occasionally, for drafting emails only" },
      ],
    } as any);
    const texts = out.bulletUpgrades.map((b: any) => b.upgradedBullet).join("\n");
    expect(texts).toContain("draft routine internal emails");
    expect(texts).not.toMatch(/case notes|enterprise-grade|budget variance/i);
    expect(out.bulletUpgrades.every((b: any) => b.roleTitle === "Office Administrator")).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/Claude Enterprise|Microsoft 365 Copilot/i);
  });
});

const SPANISH_RESUME = `María González
Gerente de Operaciones, Logística del Sur, 2022 - Actualidad
- Dirigí un equipo de almacén y coordiné envíos e inventario con precisión.
- Experiencia en gestión de operaciones, coordinación de proveedores y atención al cliente durante años.`;

describe("ART-067: Futureproof language wiring", () => {
  beforeEach(() => vi.clearAllMocks());

  it("analyze: Spanish resume is detected as Spanish and the notice promises Spanish generation", async () => {
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({
        industry: "operations_logistics",
        subRoleLabel: "Gerente de Operaciones",
        roles: [
          { title: "Gerente de Operaciones", company: "Logística del Sur", dateRange: "2022 - Actualidad" },
        ],
        fitReasons: {},
      }),
    });
    const req = new NextRequest("http://localhost:3000/api/futureproof/analyze", {
      method: "POST",
      body: JSON.stringify({ resumeText: SPANISH_RESUME }),
    });
    const res = await POST_ANALYZE(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("charset=utf-8");
    const data: any = await res.json();
    expect(data.detectedLanguage).toBe("es");
    expect(data.languageNotice || "").not.toMatch(/generated in English/i);
    expect(data.languageNotice || "").toMatch(/Spanish|Español/i);
  });

  it("generate: Spanish resume gets a Spanish-language prompt directive and placeholder skills never ship", async () => {
    let capturedPrompt = "";
    mockGenerateContent.mockImplementation(async (prompt: string) => {
      if (!capturedPrompt) capturedPrompt = prompt;
      return {
        text: JSON.stringify({
          placementMode: "inline_roles",
          bulletUpgrades: [
            {
              roleTitle: "Gerente de Operaciones",
              company: "Logística del Sur",
              dateRange: "2022 - Actualidad",
              placementType: "role_experience",
              toolId: "chatgpt",
              toolName: "ChatGPT",
              originalBullet: "Dirigí un equipo de almacén y coordiné envíos",
              upgradedBullet:
                "Dirigí un equipo de almacén usando ChatGPT para redactar comunicaciones internas y coordinar envíos con precisión.",
              rationale: "Refleja el trabajo real descrito en el currículum.",
            },
          ],
          skillsBlock: ["ChatGPT", "Mejora de procesos [X%]"],
          mergedResume:
            "María González\nGerente de Operaciones, Logística del Sur, 2022 - Actualidad\n- Dirigí un equipo de almacén usando ChatGPT para redactar comunicaciones internas y coordinar envíos con precisión.",
        }),
      };
    });
    const out: any = await generateFutureproofUpgrades({
      resumeText: SPANISH_RESUME,
      isUnlocked: true,
      attestations: [{ id: "chatgpt", status: "used", evidenceNote: "Redactar correos" }],
    } as any);
    expect(capturedPrompt).toMatch(/SPANISH|Spanish|español/i);
    expect(JSON.stringify(out.skillsBlock)).not.toContain("[X%]");
    expect(JSON.stringify(out)).not.toContain("[X%]");
    const texts = out.bulletUpgrades.map((b: any) => b.upgradedBullet).join(" ");
    expect(texts).toContain("María".length ? "almacén" : "");
  });
});
