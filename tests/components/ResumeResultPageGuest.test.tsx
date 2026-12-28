import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * ART-001 / ART-002 / ART-008 regression coverage for /resume/[id]:
 * - a guest who completed a run sees the result plus the save banner
 *   (previously isGuestRun was dropped in mapping, so no claim path);
 * - "Sign Up to Save" completes the claim after signup, disclosing that it
 *   does not use a free audit;
 * - the mobile Match & Keywords tab actually shows the stats panel.
 */

const { mockAuth, mockMutate, guestPayload } = vi.hoisted(() => ({
  mockAuth: { user: null as { id: string } | null, session: null, loading: false },
  mockMutate: vi.fn(),
  guestPayload: {
  success: true,
  originalResume: "Original resume text",
  tailoredResume: "Tailored resume text",
  obfuscatedResume: "Obfuscated resume text",
  resumeId: "resume-1",
  isUnlocked: false,
  isGuestRun: true,
  guestExpiresAt: "2026-12-28T00:00:00.000Z",
  matchScore: 82,
  beforeScore: 61,
  keywordGap: { foundInResume: ["TypeScript"], missingKeywords: ["Go"] },
    suggestions: [],
    improvementMetrics: {},
  },
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "resume-1" }),
}));

vi.mock("@/app/contexts/AuthContext", () => ({
  useAuth: () => mockAuth,
}));

vi.mock("swr", () => ({
  default: (key: unknown) => {
    if (Array.isArray(key) && key[0] === "resume") {
      return {
        data: guestPayload,
        error: undefined,
        isLoading: false,
        isValidating: false,
        mutate: mockMutate,
      };
    }
    return { data: undefined, error: undefined, isLoading: false, isValidating: false, mutate: mockMutate };
  },
}));

vi.mock("@/app/services/analytics", () => ({
  analytics: {
    trackEvent: vi.fn(),
    events: new Proxy({}, { get: (_t, k) => String(k) }),
    getTrackingContext: () => ({}),
  },
}));

const { stub } = vi.hoisted(() => ({
  stub: (label: string) =>
    function Stub() {
      return <div>{label}</div>;
    },
}));

vi.mock("@/app/components/TailoredResumeOutput", () => ({ default: stub("tailored output") }));
vi.mock("@/app/components/ImprovementHighlights", () => ({ default: stub("highlights") }));
vi.mock("@/app/components/AtsMatchGauge", () => ({ default: stub("gauge") }));
vi.mock("@/app/components/PaymentGate", () => ({ default: stub("payment gate") }));
vi.mock("@/app/components/FreeReveal", () => ({ default: stub("free reveal") }));
vi.mock("@/app/components/TierSelectionModal", () => ({ default: () => null }));
vi.mock("@/app/components/SaveToMyResumeModal", () => ({ default: () => null }));
vi.mock("@/app/components/ShareResumeCard", () => ({ default: stub("share") }));
vi.mock("@/app/components/ResumeFeedbackCard", () => ({ default: stub("feedback") }));
vi.mock("@/app/components/ResumeDiffView", () => ({ default: stub("diff") }));
vi.mock("@/app/components/ChangedAndWhy", () => ({ default: stub("changed and why") }));
vi.mock("@/app/components/AddVersionInfoPopover", () => ({ default: () => null }));
vi.mock("@/app/components/AuthModal", () => ({
  default: ({
    isOpen,
    onSuccess,
  }: {
    isOpen: boolean;
    onSuccess?: () => void;
  }) =>
    isOpen ? (
      <div role="dialog" aria-label="auth">
        <button type="button" onClick={() => onSuccess?.()}>
          Complete signup
        </button>
      </div>
    ) : null,
}));

import ResumeDetailPage from "@/app/resume/[id]/page";

describe("/resume/[id] guest flow + Match & Keywords tab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.user = null;
    mockAuth.loading = false;
  });

  it("guest sees result, save banner with no-audit disclosure, and keyword panel via tab", async () => {
    const user = userEvent.setup();
    render(<ResumeDetailPage />);

    expect(screen.getByText(/24-hour anonymous guest preview/i)).toBeInTheDocument();
    expect(screen.getByText(/does not use your 2 free audits/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign up to save/i })).toBeInTheDocument();

    const stats = screen.getByTestId("result-stats-panel");
    const main = screen.getByTestId("result-main-panel");
    // Default mobile tab = resume: stats hidden on mobile, main shown.
    expect(stats.className.split(/\s+/)).toContain("hidden");
    expect(main.className.split(/\s+/)).toContain("block");

    await user.click(screen.getByRole("button", { name: /match & keywords/i }));

    // ART-008: active tab panel must show (block, not hidden+block conflict).
    expect(stats.className.split(/\s+/)).toContain("block");
    expect(stats.className.split(/\s+/)).not.toContain("hidden");
    expect(main.className.split(/\s+/)).toContain("hidden");
    expect(main.className).toContain("md:block");
    expect(screen.getByText(/target keyword match/i)).toBeInTheDocument();
    expect(screen.getByText(/typescript/i)).toBeInTheDocument();
  });

  it("Sign Up to Save claims the guest run after signup and confirms no audit used", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, linked: 1, resumeIds: ["resume-1"] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(<ResumeDetailPage />);

    await user.click(screen.getByRole("button", { name: /sign up to save/i }));
    expect(screen.getByRole("dialog", { name: /auth/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /complete signup/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/resume/link",
        expect.objectContaining({ method: "POST", credentials: "same-origin" })
      );
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.resumeId).toBe("resume-1");

    expect(
      await screen.findByText(/without counting against your free audits/i)
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("locked Diff view shows a mobile unlock card (stats column is behind a tab on mobile)", async () => {
    const user = userEvent.setup();
    render(<ResumeDetailPage />);

    await user.click(screen.getByRole("button", { name: /diff changes/i }));

    const card = screen.getByTestId("diff-unlock-card");
    expect(card).toBeInTheDocument();
    // Mobile-only: desktop already shows the unlock card in the stats column.
    expect(card.className.split(/\s+/)).toContain("md:hidden");
    expect(
      screen.getAllByRole("button", { name: /choose access plan/i }).length
    ).toBeGreaterThanOrEqual(2);
  });

  it("locked guest result shows $9/7-day pricing strip in default view (ART-144)", () => {
    render(<ResumeDetailPage />);
    const strip = screen.getByTestId("funnel-pricing-strip");
    expect(strip).toHaveTextContent(/\$9(\.00)?\s*(for|\/)\s*7 days/i);
  });

  it("claim failure is surfaced with the preview still viewable, not silent", async () => {
    mockAuth.user = { id: "user-1" };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: "No active guest resumes matched your token", linked: 0 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(<ResumeDetailPage />);

    await user.click(screen.getByRole("button", { name: /save to my account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't save this result/i);
    expect(screen.getByText(/24-hour anonymous guest preview/i)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
