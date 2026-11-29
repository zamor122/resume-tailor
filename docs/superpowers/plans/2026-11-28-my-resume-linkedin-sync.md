# "My Resume" Service (Default Resume Vault, Version Lineage & LinkedIn Sync) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and ship **My Resume** (`/resume`) as the 3rd core service alongside **Tailor** and **Futureproof** — providing Main Resume & iteration version management, global Default Resume auto-loading across Tailor & Futureproof, explicit attached tailoring job metadata, and a freemium Resume ↔ LinkedIn Alignment Score & Sync workflow.

**Architecture:** Dedicated owner-scoped Supabase tables (`master_resumes`, `master_resume_versions`, `linkedin_sync_profiles`) linked via optional FK to `public.resumes`, backed by a focused store layer (`myResumeStore.ts`), a resilient multi-provider LinkedIn Sync Agent (`linkedinSyncAgent.ts`), a strict server-side freemium sanitizer (`myResumeSanitizer.ts`), REST routes under `/api/my-resume/*`, a dual-design `/resume` workspace (`Modern` + `Classic`), and a shared `SaveToMyResumeModal` closing the loop with Tailor and Futureproof.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript 5.9, Tailwind CSS, Supabase (PostgreSQL + RLS + service-role `supabaseAdmin`), `diff-match-patch`, `pdfjs-dist` (`extractPdfText`), `resolveStepModel` + `generateContentWithFallback`, Vitest, Playwright.

**Spec:** [docs/superpowers/specs/2026-11-28-my-resume-linkedin-sync-design.md](file:///Users/shaynezamora/Documents/resume-tailor/docs/superpowers/specs/2026-11-28-my-resume-linkedin-sync-design.md)

## Global Constraints

- **3rd Core Service:** **My Resume** (*Default & LinkedIn*, `/resume`) appears alongside **Tailor** (*Match any job*, `/`) and **Futureproof** (*Add AI skills*, `/futureproof`) in desktop nav, mobile menu drawer, mobile bottom nav, and All-Access Pass copy.
- **Clean Vault Separation:** `/resume` shows ONLY explicit Main Resumes and their iterations; ad-hoc tailors remain in `/profile` unless promoted.
- **Single Default Invariant:** At most one `master_resumes` row per `user_id` has `is_default = true`, enforced by partial unique index.
- **Server-Side Access Control:** All `/api/my-resume/*` endpoints require `requireAuth(req)` and verify `user_id` ownership; LinkedIn Sync unlock state is checked strictly server-side via `getAccessInfoServer(userId)` — never trust client flags.
- **Freemium Split:** Main Resumes, Default pinning, version history, diff viewer, inline edits, LinkedIn import, full `0–100` LinkedIn Alignment Score, 5-pillar breakdown, drift alerts, and synced `Headline` are **free (signed in)**; synced `About` paragraph, per-role `Experience` descriptions, and reverse-sync `missingResumeWins` unlock with any active **All-Access Pass** (`2D`/`7D`/`30D`).
- **Dual-Design Parity:** All new UI components use semantic theme tokens (`--design-*`) and `Plus Jakarta Sans` UI copy so both **Modern** (`pomegranate`) and **Classic** (`risograph`) look cohesive on desktop & mobile.
- **Prompt-Injection & Grounding Guard:** LinkedIn Sync Agent treats both resume and LinkedIn text strictly as inert user data, clamps pillar scores (`20+20+25+20+15 = 100`) deterministically, and clamps LinkedIn headlines to `≤ 220` chars.

---

## File Structure

### Created
- `supabase/migrations/20261128000000_create_my_resume_and_linkedin_sync.sql` — Tables, FKs, partial unique default index, composite indexes, owner-only RLS policies.
- `src/app/utils/myResumeSanitizer.ts` — Shared TypeScript interfaces, sync-status calculator, and server-side freemium sanitizer.
- `src/app/utils/textDiff.ts` — Deterministic line-level diff helper built on `diff-match-patch`.
- `src/app/services/linkedinSyncAgent.ts` — Multi-provider LinkedIn Alignment & Sync LLM agent with deterministic pillar clamping, headline capping, and JSON-parse retry.
- `src/app/services/myResumeStore.ts` — Clean Supabase data access layer for `master_resumes`, `master_resume_versions`, and `linkedin_sync_profiles`.
- `src/app/api/my-resume/route.ts` — `GET` full workspace state, `POST` create Main Resume + `v1`.
- `src/app/api/my-resume/default/route.ts` — `GET` lightweight active Default Resume (or specific `?versionId=`).
- `src/app/api/my-resume/[id]/route.ts` — `PATCH` rename / activeVersion / setDefault, `DELETE` cascade + default promotion.
- `src/app/api/my-resume/[id]/versions/route.ts` — `POST` append immutable `v(N+1)`.
- `src/app/api/my-resume/linkedin/sync/route.ts` — `POST` import LinkedIn + run sync agent + sanitize response.
- `src/app/api/my-resume/linkedin/mark-synced/route.ts` — `POST` update `last_synced_version_id`.
- `src/app/resume/MyResumeClient.tsx` — Main `/resume` workspace shell (Active Context Header + tabs + unauth gate).
- `src/app/resume/components/VersionHistoryTab.tsx` — Version strip, viewer, diff toggle, inline editor, copy/export, launchers.
- `src/app/resume/components/LinkedInSyncTab.tsx` — LinkedIn PDF/paste import, dual score card, drift audit, synced drafts, reverse-sync.
- `src/app/components/SaveToMyResumeModal.tsx` — Shared modal for Tailor & Futureproof to promote outputs into My Resume.
- `tests/unit/my-resume/myResumeSanitizer.test.ts`
- `tests/unit/my-resume/linkedinSyncAgent.test.ts`
- `tests/api/my-resume/my-resume.test.ts`
- `tests/api/my-resume/linkedin-sync.test.ts`
- `evals/linkedin-sync-dataset.json`
- `evals/run-linkedin-sync-eval.ts`

### Modified
- `src/app/resume/page.tsx` — Replace `/profile` redirect with server page + metadata rendering `MyResumeClient`.
- `src/app/components/Navigation.tsx` — Add **My Resume** (*Default & LinkedIn*) as 3rd core service in desktop nav and mobile menu drawer.
- `src/app/components/MobileBottomNav.tsx` — Include **My Resume** in mobile quick navigation.
- `src/app/config/pricing.ts` — Include **My Resume + LinkedIn Sync** in `ALL_ACCESS_SERVICES_SUMMARY` and `TIME_BASED_VALUE_BULLETS`.
- `src/app/sitemap.ts` — Add `/resume` (and `/futureproof/[role]` pages).
- `src/app/components/SplitScreenTailorView.tsx` — Auto-load Default Resume + add **"Save to My Resume"** promotion button.
- `src/app/futureproof/FutureproofClient.tsx` — Auto-load Default Resume + add **"Save to My Resume"** promotion button.
- `package.json` — Add `"eval:linkedin-sync": "npx tsx evals/run-linkedin-sync-eval.ts"`.

---

### Task 1: Database Migration, Shared Types, Freemium Sanitizer & Line Diff Utility

**Files:**
- Create: `supabase/migrations/20261128000000_create_my_resume_and_linkedin_sync.sql`
- Create: `src/app/utils/myResumeSanitizer.ts`
- Create: `src/app/utils/textDiff.ts`
- Test: `tests/unit/my-resume/myResumeSanitizer.test.ts`

**Interfaces:**
- Consumes: `diff-match-patch`
- Produces:
  - Types in `src/app/utils/myResumeSanitizer.ts`: `ResumeSourceType`, `MasterResumeVersionView`, `MasterResumeView`, `LinkedInScoreBreakdown`, `LinkedInDriftItem`, `LinkedInExperienceDraft`, `LinkedInSyncedDraft`, `LinkedInSyncStatus`, `LinkedInProfileView`, `MyResumeWorkspaceResponse`, `DefaultResumePayload`
  - Functions: `computeLinkedInSyncStatus(params)`, `sanitizeLinkedInProfileForLocked(profile, isUnlocked)`, `clampLinkedInBreakdown(raw)`
  - Function in `src/app/utils/textDiff.ts`: `computeLineDiff(beforeText: string, afterText: string): LineDiffEntry[]`

- [ ] **Step 1: Write failing unit tests in `tests/unit/my-resume/myResumeSanitizer.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import {
  clampLinkedInBreakdown,
  computeLinkedInSyncStatus,
  sanitizeLinkedInProfileForLocked,
  type LinkedInProfileView,
} from "@/app/utils/myResumeSanitizer";
import { computeLineDiff } from "@/app/utils/textDiff";

const FULL_PROFILE: LinkedInProfileView = {
  importSource: "paste",
  headline: "Senior Product Manager",
  about: "Original LinkedIn about paragraph",
  experienceText: "PM at Acme",
  lastScoredVersionId: "ver-2",
  lastSyncedVersionId: "ver-1",
  alignmentScore: 76,
  resumeScoreSnapshot: 88,
  scoreBreakdown: {
    headlineFit: 16,
    aboutSummaryAlignment: 14,
    experienceDescriptions: 18,
    titleDateParity: 17,
    skillsAndAiOverlap: 11,
  },
  driftItems: [
    {
      severity: "high",
      section: "about",
      issue: "LinkedIn About misses your recent payments launch.",
    },
  ],
  syncedDraft: {
    headline: "Senior Product Manager | Payments & Platform Growth",
    aboutParagraph: "SECRET_LOCKED_ABOUT_PARAGRAPH_CONTENT",
    experienceDescriptions: [
      {
        roleTitle: "Senior Product Manager",
        company: "Acme Corp",
        dateRange: "2023 - Present",
        linkedinDescription: "SECRET_LOCKED_EXPERIENCE_DESCRIPTION",
      },
    ],
    missingResumeWins: ["SECRET_LOCKED_MISSING_WIN_FROM_LINKEDIN"],
    missingResumeWinsCount: 1,
    isLocked: false,
  },
  scoredAt: "2026-11-28T10:00:00.000Z",
  syncedAt: "2026-11-27T10:00:00.000Z",
  syncStatus: "out_of_sync",
};

describe("myResumeSanitizer & textDiff", () => {
  it("strips paid About, Experience descriptions, and missingResumeWins when locked", () => {
    const locked = sanitizeLinkedInProfileForLocked(FULL_PROFILE, false);
    const serialized = JSON.stringify(locked);

    expect(locked.alignmentScore).toBe(76);
    expect(locked.driftItems).toHaveLength(1);
    expect(locked.syncedDraft?.headline).toBe(
      "Senior Product Manager | Payments & Platform Growth"
    );
    expect(locked.syncedDraft?.isLocked).toBe(true);
    expect(locked.syncedDraft?.experienceDescriptions[0].roleTitle).toBe(
      "Senior Product Manager"
    );
    expect(locked.syncedDraft?.missingResumeWins).toEqual([]);
    expect(locked.syncedDraft?.missingResumeWinsCount).toBe(1);

    expect(serialized).not.toContain("SECRET_LOCKED_ABOUT_PARAGRAPH_CONTENT");
    expect(serialized).not.toContain("SECRET_LOCKED_EXPERIENCE_DESCRIPTION");
    expect(serialized).not.toContain("SECRET_LOCKED_MISSING_WIN_FROM_LINKEDIN");
  });

  it("preserves full synced draft when unlocked", () => {
    const unlocked = sanitizeLinkedInProfileForLocked(FULL_PROFILE, true);
    expect(unlocked.syncedDraft?.isLocked).toBe(false);
    expect(unlocked.syncedDraft?.aboutParagraph).toBe(
      "SECRET_LOCKED_ABOUT_PARAGRAPH_CONTENT"
    );
    expect(unlocked.syncedDraft?.missingResumeWins).toHaveLength(1);
  });

  it("clamps 5-pillar LinkedIn scores and computes exact weighted total", () => {
    const res = clampLinkedInBreakdown({
      headlineFit: 99,
      aboutSummaryAlignment: -5,
      experienceDescriptions: 25,
      titleDateParity: 18,
      skillsAndAiOverlap: 14,
    });
    expect(res.breakdown).toEqual({
      headlineFit: 20,
      aboutSummaryAlignment: 0,
      experienceDescriptions: 25,
      titleDateParity: 18,
      skillsAndAiOverlap: 14,
    });
    expect(res.total).toBe(77);
  });

  it("computes syncStatus transitions accurately", () => {
    expect(
      computeLinkedInSyncStatus({
        hasLinkedInData: false,
        activeVersionId: "v2",
        lastScoredVersionId: null,
        lastSyncedVersionId: null,
      })
    ).toBe("not_connected");

    expect(
      computeLinkedInSyncStatus({
        hasLinkedInData: true,
        activeVersionId: "v2",
        lastScoredVersionId: "v2",
        lastSyncedVersionId: "v2",
      })
    ).toBe("synced");

    expect(
      computeLinkedInSyncStatus({
        hasLinkedInData: true,
        activeVersionId: "v3",
        lastScoredVersionId: "v2",
        lastSyncedVersionId: "v2",
      })
    ).toBe("out_of_sync");
  });

  it("computes line-level diffs between two resume iterations", () => {
    const diff = computeLineDiff(
      "Line 1\nOld bullet\nLine 3",
      "Line 1\nNew upgraded bullet\nLine 3"
    );
    expect(diff.some((d) => d.type === "removed" && d.text.includes("Old bullet"))).toBe(true);
    expect(diff.some((d) => d.type === "added" && d.text.includes("New upgraded bullet"))).toBe(true);
    expect(diff.some((d) => d.type === "unchanged" && d.text.includes("Line 1"))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/my-resume/myResumeSanitizer.test.ts`
  Expected: FAIL (module not found).

- [ ] **Step 3: Create SQL migration `supabase/migrations/20261128000000_create_my_resume_and_linkedin_sync.sql`, `src/app/utils/myResumeSanitizer.ts`, and `src/app/utils/textDiff.ts`**
  Implement exact schema from Spec §4, sanitizer functions, and `diff-match-patch` line diff helper.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/unit/my-resume/myResumeSanitizer.test.ts`
  Expected: PASS (5/5).

- [ ] **Step 5: Commit**
  `git add supabase/migrations/20261128000000_create_my_resume_and_linkedin_sync.sql src/app/utils/myResumeSanitizer.ts src/app/utils/textDiff.ts tests/unit/my-resume/myResumeSanitizer.test.ts`
  `git commit -m "feat(my-resume): add schema migration, types, freemium sanitizer, and line diff utility"`

---

### Task 2: LinkedIn Alignment & Sync Agent (`linkedinSyncAgent.ts`)

**Files:**
- Create: `src/app/services/linkedinSyncAgent.ts`
- Test: `tests/unit/my-resume/linkedinSyncAgent.test.ts`

**Interfaces:**
- Consumes: `generateContentWithFallback`, `resolveStepModel`, `extractJSONFromText`, `clampLinkedInBreakdown`
- Produces: `analyzeAndSyncLinkedIn(input: LinkedInSyncInput): Promise<LinkedInSyncAgentResult>`

- [ ] **Step 1: Write failing unit tests in `tests/unit/my-resume/linkedinSyncAgent.test.ts`**
  Tests mock `@/app/services/ai-provider` and verify:
  1. Rejects inputs under 80 chars for either resume or LinkedIn text.
  2. Clamps out-of-range pillar scores, recomputes `alignmentScore` deterministically, and clamps headline to `≤ 220` chars.
  3. Retries once on malformed JSON from the first model call and succeeds on the second call.
  4. Prompt explicitly includes inert-data anti-injection boundary and requests first-person LinkedIn About + role-matched Experience descriptions.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/my-resume/linkedinSyncAgent.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/app/services/linkedinSyncAgent.ts`**
  Use `resolveStepModel("tailor")` primary + `["gemini:gemini-2.5-flash", "groq:openai/gpt-oss-120b", "gemini:gemini-2.5-flash-lite"]` fallback chain, 1 retry on malformed JSON via `resolveStepModel("extractKeywords")`, deterministic pillar clamping, and headline clamping (`≤ 220` chars).

- [ ] **Step 4: Run test to verify pass**
  Run: `npx vitest run tests/unit/my-resume/linkedinSyncAgent.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/app/services/linkedinSyncAgent.ts tests/unit/my-resume/linkedinSyncAgent.test.ts`
  `git commit -m "feat(my-resume): add LinkedIn alignment scoring and sync agent with guardrails"`

---

### Task 3: My Resume Store & Core Vault REST API Routes

**Files:**
- Create: `src/app/services/myResumeStore.ts`
- Create: `src/app/api/my-resume/route.ts`
- Create: `src/app/api/my-resume/default/route.ts`
- Create: `src/app/api/my-resume/[id]/route.ts`
- Create: `src/app/api/my-resume/[id]/versions/route.ts`
- Test: `tests/api/my-resume/my-resume.test.ts`

**Interfaces:**
- Consumes: `supabaseAdmin`, `requireAuth`, `getAccessInfoServer`, `myResumeSanitizer`
- Produces: Store functions (`getMyResumeWorkspace`, `getDefaultResumeForUser`, `createMasterResume`, `updateMasterResume`, `deleteMasterResume`, `appendMasterResumeVersion`, `getVersionForUser`, `upsertLinkedInSyncProfile`, `markLinkedInSynced`) + REST routes.

- [ ] **Step 1: Write failing API tests in `tests/api/my-resume/my-resume.test.ts`**
  Mock `@/app/utils/auth`, `@/app/utils/accessManager`, and `@/app/services/myResumeStore` to verify:
  1. `GET /api/my-resume` returns 401 when unauthenticated, returns workspace + sanitized LinkedIn profile when authenticated.
  2. `POST /api/my-resume` rejects `< 80` char content with 400 and creates Main Resume + `v1` with attached job metadata.
  3. `GET /api/my-resume/default` returns active Default Resume payload (or null).
  4. `PATCH /api/my-resume/[id]` supports renaming, switching `activeVersionId`, and `isDefault: true`.
  5. `POST /api/my-resume/[id]/versions` appends `v(N+1)` with `sourceType` and attached job fields.
  6. `DELETE /api/my-resume/[id]` deletes cleanly and triggers fallback default reassignment.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/api/my-resume/my-resume.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/app/services/myResumeStore.ts` and the 4 REST API route files**

- [ ] **Step 4: Run test to verify pass**
  Run: `npx vitest run tests/api/my-resume/my-resume.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/app/services/myResumeStore.ts src/app/api/my-resume/ tests/api/my-resume/my-resume.test.ts`
  `git commit -m "feat(my-resume): add vault store and REST API routes for main resumes and versions"`

---

### Task 4: LinkedIn Sync & Mark-Synced API Routes

**Files:**
- Create: `src/app/api/my-resume/linkedin/sync/route.ts`
- Create: `src/app/api/my-resume/linkedin/mark-synced/route.ts`
- Test: `tests/api/my-resume/linkedin-sync.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `getAccessInfoServer`, `myResumeStore`, `analyzeAndSyncLinkedIn`, `sanitizeLinkedInProfileForLocked`
- Produces: `POST /api/my-resume/linkedin/sync`, `POST /api/my-resume/linkedin/mark-synced`

- [ ] **Step 1: Write failing API tests in `tests/api/my-resume/linkedin-sync.test.ts`**
  Verify:
  1. `POST /api/my-resume/linkedin/sync` rejects unauthenticated calls (401) and `< 80` char LinkedIn input (400).
  2. Unpaid signed-in users get full `alignmentScore`, `scoreBreakdown`, `driftItems`, and `headline`, with ZERO leakage of locked `aboutParagraph`, `experienceDescriptions[].linkedinDescription`, or `missingResumeWins`.
  3. Active All-Access Pass users receive full unlocked `aboutParagraph`, `experienceDescriptions`, and `missingResumeWins`.
  4. `POST /api/my-resume/linkedin/mark-synced` updates `last_synced_version_id` and returns `syncStatus: "synced"`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/api/my-resume/linkedin-sync.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement both LinkedIn API routes**

- [ ] **Step 4: Run test to verify pass**
  Run: `npx vitest run tests/api/my-resume/linkedin-sync.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/app/api/my-resume/linkedin/ tests/api/my-resume/linkedin-sync.test.ts`
  `git commit -m "feat(my-resume): add LinkedIn sync and mark-synced API routes with paywall redaction"`

---

### Task 5: Elevate "My Resume" as Service #3 in Navigation, Pricing Copy & Sitemap

**Files:**
- Modify: `src/app/components/Navigation.tsx`
- Modify: `src/app/components/MobileBottomNav.tsx`
- Modify: `src/app/config/pricing.ts`
- Modify: `src/app/sitemap.ts`
- Modify: `tests/components/Navigation.test.tsx`

- [ ] **Step 1: Update `tests/components/Navigation.test.tsx` to assert **My Resume** appears as a primary Service link (`/resume`) alongside Tailor and Futureproof**

- [ ] **Step 2: Run `npx vitest run tests/components/Navigation.test.tsx`**
  Expected: FAIL until nav is updated.

- [ ] **Step 3: Update `Navigation.tsx` (desktop Core Services trio + mobile Services drawer with `My Resume` / `Default & LinkedIn`), `MobileBottomNav.tsx` (replace or include `My Resume` cleanly), `pricing.ts` (mention **My Resume + LinkedIn Sync** in All-Access Pass copy), and `sitemap.ts` (include `/resume` + `/futureproof/[role]` pages)**

- [ ] **Step 4: Run `npx vitest run tests/components/Navigation.test.tsx tests/components/DualDesignTheme.test.tsx`**
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/app/components/Navigation.tsx src/app/components/MobileBottomNav.tsx src/app/config/pricing.ts src/app/sitemap.ts tests/components/Navigation.test.tsx`
  `git commit -m "feat(nav): elevate My Resume as 3rd core service alongside Tailor and Futureproof"`

---

### Task 6: Build `/resume` Workspace UI (Dual-Design Parity)

**Files:**
- Modify: `src/app/resume/page.tsx`
- Create: `src/app/resume/MyResumeClient.tsx`
- Create: `src/app/resume/components/VersionHistoryTab.tsx`
- Create: `src/app/resume/components/LinkedInSyncTab.tsx`

- [ ] **Step 1: Replace `src/app/resume/page.tsx` redirect with server page exporting SEO metadata + JSON-LD rendering `MyResumeClient`**
- [ ] **Step 2: Build `VersionHistoryTab.tsx`**
  - Version timeline strip (`v1 → v2 → v3…`) with source badge & attached job chip
  - Clean viewer + optional inline edit mode (`Save as v(N+1)` with label)
  - Optional **Compare Diff** toggle (`computeLineDiff`)
  - 1-click **Tailor this version** (`/?useDefault=1&versionId=...`), **Futureproof this version** (`/futureproof?useDefault=1&versionId=...`), **Copy**, **Download PDF / MD**
- [ ] **Step 3: Build `LinkedInSyncTab.tsx`**
  - LinkedIn PDF upload (`extractPdfText`) or structured paste (`Headline`, `About`, `Experience`)
  - Side-by-side **Resume Score vs. LinkedIn Alignment Score (0–100)** + 5-pillar bars + drift alerts
  - Synced Headline (free), About paragraph (All-Access Pass), per-role Experience descriptions (All-Access Pass), Reverse Sync ("Pull missing LinkedIn wins into My Resume as v(N+1)"), and **Mark LinkedIn as Synced**
  - Upsell button opens existing `TierSelectionModal` when locked
- [ ] **Step 4: Build `MyResumeClient.tsx`**
  - Signed-out landing state with `AuthModal`
  - First-time empty state (Create your first Main Resume via PDF upload or paste)
  - Always-visible Active Context Header (Main Resume switcher, `vN` badge, Default badge / **Set as Default**, Attached Job pill, LinkedIn sync chip) + 2 clean tabs
  - Full **Modern** (`pomegranate`) & **Classic** (`risograph`) theme parity
- [ ] **Step 5: Run `npx tsc --noEmit` and commit**
  `git add src/app/resume/`
  `git commit -m "feat(my-resume): build /resume workspace with version viewer, diffs, and LinkedIn Sync"`

---

### Task 7: Cross-Service Auto-Load & "Save to My Resume" Promotion Loop

**Files:**
- Create: `src/app/components/SaveToMyResumeModal.tsx`
- Modify: `src/app/components/SplitScreenTailorView.tsx`
- Modify: `src/app/futureproof/FutureproofClient.tsx`

- [ ] **Step 1: Create `src/app/components/SaveToMyResumeModal.tsx`**
  Allows signed-in users to save a Tailor or Futureproof result either as a new iteration `v(N+1)` on an existing Main Resume OR as a new Main Resume, preserving `attachedResumeId`, `attachedJobTitle`, `attachedCompany`, `attachedMatchScore`, and an optional **"Set as Default"** toggle.
- [ ] **Step 2: Wire Default Resume auto-load + "Save to My Resume" CTA into `SplitScreenTailorView.tsx`**
  - On signed-in mount (when resume text is empty or `?useDefault=1` / `?versionId=` is set), fetch `GET /api/my-resume/default` and show compact `Using Default: <Title> · vN` banner.
  - Add **"Save to My Resume"** button alongside tailored output actions.
- [ ] **Step 3: Wire Default Resume auto-load + "Save to My Resume" CTA into `FutureproofClient.tsx`**
  - Auto-load Default Resume (or `?versionId=`) with active badge.
  - Add **"Save to My Resume"** button in Step 3 unlocked results bar (passes `mergedResume`, `sourceType: "futureproof"`).
- [ ] **Step 4: Run `npx tsc --noEmit` and commit**
  `git add src/app/components/SaveToMyResumeModal.tsx src/app/components/SplitScreenTailorView.tsx src/app/futureproof/FutureproofClient.tsx`
  `git commit -m "feat(my-resume): auto-load default resume and add Save to My Resume across Tailor and Futureproof"`

---

### Task 8: Live LinkedIn Sync Agent Eval, E2E Check & Final Verification

**Files:**
- Create: `evals/linkedin-sync-dataset.json`
- Create: `evals/run-linkedin-sync-eval.ts`
- Modify: `package.json`
- Modify: `tests/e2e/dual-design-e2e.spec.ts`

- [ ] **Step 1: Create `evals/linkedin-sync-dataset.json` (6 cases: real resumes paired with well-aligned LinkedIn, outdated LinkedIn, date/title mismatch, missing About, sparse LinkedIn, and adversarial prompt injection)**
- [ ] **Step 2: Create `evals/run-linkedin-sync-eval.ts` and add `"eval:linkedin-sync"` script to `package.json`**
- [ ] **Step 3: Run live eval `npm run eval:linkedin-sync` and inspect results (fix any agent flaws discovered)**
- [ ] **Step 4: Extend `tests/e2e/dual-design-e2e.spec.ts` to verify `/resume` renders cleanly in both Modern and Classic themes with zero console/hydration errors**
- [ ] **Step 5: Run full verification suite:**
  - `npx tsc --noEmit`
  - `npm test`
  - `rm -rf .next && npm run build`
- [ ] **Step 6: Commit & open PR**
