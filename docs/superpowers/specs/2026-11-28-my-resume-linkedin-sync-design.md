# Design Spec: "My Resume" Service (Default Resume Vault, Version Lineage & LinkedIn Sync)

**Date:** 2026-11-28  
**Branch:** `feat/my-resume-linkedin-sync`  
**Status:** Draft for user review

---

## 1. Goal & Product Positioning

Introduce **My Resume** (`/resume`) as the **third core service** offered by AI Resume Tailor alongside **Tailor** (`/`) and **Futureproof** (`/futureproof`):

| Service | Route | Short Subtitle | Purpose |
| --- | --- | --- | --- |
| **Tailor** | `/` | *Match any job* | Tailor a resume to a specific job description with ATS scoring |
| **Futureproof** | `/futureproof` | *Add AI skills* | Integrate real, industry-standard AI tools & interview scripts |
| **My Resume** | `/resume` | *Default & LinkedIn* | Store Main Resumes & iterations, set Default, track attached jobs, and score/sync with LinkedIn |

### Core User Promises
1. **Default Resume Everywhere:** Pin any Main Resume version as **Default** so **Tailor** and **Futureproof** auto-load it without re-uploading or re-pasting.
2. **Unambiguous Version & Job Context:** Always know *which* Main Resume and *which* iteration (`v1`, `v2`, `v3`…) you are viewing, whether it is your Default, and *which tailoring job* (or Futureproof run) it is attached to.
3. **Clean Vault Separation:** `/resume` stores **only** explicit Main Resumes and their iterations — throwaway ad-hoc tailor runs stay in `/profile` history unless the user explicitly promotes them into **My Resume**.
4. **Resume ↔ LinkedIn Score & Sync:** Import a LinkedIn profile (PDF export or text paste), compare your active resume against LinkedIn for a **0–100 Alignment Score** with section-by-section drift alerts, generate synced LinkedIn **Headline**, **About**, and **Experience descriptions**, and automatically detect when LinkedIn drifts out of sync after a newer resume iteration is saved.

---

## 2. Access & Monetization Model (Freemium + All-Access Pass)

Server-side access is checked strictly via `getAccessInfoServer(user.id)` (never client-supplied flags).

- **Free (Signed In):**
  - Create, rename, and delete Main Resumes (PDF/TXT upload or paste).
  - View all iterations, toggle line-by-line diffs between iterations, inline edit and save new iterations (`v(N+1)`), and promote Tailor/Futureproof outputs into **My Resume**.
  - Pin any Main Resume version as **Default** (auto-loads in **Tailor** and **Futureproof**).
  - Import/update LinkedIn profile, run the **LinkedIn Alignment & Sync Agent**, view side-by-side **Resume Score vs. LinkedIn Alignment Score (0–100)**, full 5-pillar breakdown, all drift alerts, and the synced **Headline** rewrite.
- **Unlocked with any Active All-Access Pass (`2D` / `7D` / `30D`):**
  - Full synced LinkedIn **About paragraph** (first-person LinkedIn voice, 100% consistent with active resume).
  - Full per-role synced LinkedIn **Experience descriptions** matching exact titles, dates, and metrics.
  - **Reverse Sync:** 1-click **"Pull missing LinkedIn wins into My Resume (new version)"** creating `v(N+1)`.
  - One-click copy per LinkedIn section, **Mark as Synced**, and PDF/Markdown exports.
- **Signed-Out Visitors on `/resume`:**
  - See a clean, concise service landing state explaining **My Resume** (Default Resume + Version Lineage + LinkedIn Sync Score) with a single **Sign in free to set up My Resume** CTA opening `AuthModal`.

---

## 3. Navigation, Dual-Design Parity & UX Architecture

### 3.1 Navigation Updates
Update [Navigation.tsx](file:///Users/shaynezamora/Documents/resume-tailor/src/app/components/Navigation.tsx), [MobileBottomNav.tsx](file:///Users/shaynezamora/Documents/resume-tailor/src/app/components/MobileBottomNav.tsx), [pricing.ts](file:///Users/shaynezamora/Documents/resume-tailor/src/app/config/pricing.ts), and marketing copy so **My Resume** is presented as Service #3 alongside **Tailor** and **Futureproof**:
- Desktop nav & mobile menu drawer top **Services** group: **Tailor** (*Match any job*), **Futureproof** (*Add AI skills*), **My Resume** (*Default & LinkedIn*).
- Both **Modern** (`pomegranate`) and **Classic** (`risograph`) visual themes styled using existing semantic design tokens (`--surface-*`, `--ink-*`, `--accent-*`) with `Plus Jakarta Sans` UI copy (no cramped typewriter prose).
- `/resume` replaces its legacy redirect to `/profile` ([resume/page.tsx](file:///Users/shaynezamora/Documents/resume-tailor/src/app/resume/page.tsx)). `/profile` continues handling account info, All-Access Pass status, Stripe receipts, and full past tailor history.

### 3.2 `/resume` Workspace Layout (Progressive Disclosure)
1. **Top Service & Context Header (Always Visible):**
   - **Main Resume Switcher:** Pill selector / dropdown of the user's Main Resumes (marking the global Default with a ★ badge) + **+ New Main Resume** button.
   - **Active Version Identity Strip:**
     - `Main Resume Title` · `v3 (Latest)` · `Default` badge (or **Set as Default** button)
     - Origin badge: `Uploaded` | `Edited` | `Tailored` | `Futureproof AI` | `LinkedIn Sync`
     - **Attached Job Pill:** e.g. `Attached to: Stripe — Senior PM (92% match)` (links to `/resume/[attachedResumeId]` when present) or `Base Master · No job attached`
     - **LinkedIn Sync Status Chip:** `LinkedIn Synced (v3)` (green), `LinkedIn Out of Sync (synced to v2)` (amber), or `Connect LinkedIn` (neutral).
2. **Two Primary Workspace Tabs:**
   - **Tab 1 — Versions & Viewer:**
     - Horizontal **Version Timeline** (`v1` → `v2` → `v3`…) showing version number, optional label, source badge, date, and attached job/match score.
     - Action strip: **Tailor this version** (`/?useDefault=1&versionId=...`), **Futureproof this version** (`/futureproof?useDefault=1&versionId=...`), **Edit & Save New Version**, **Compare Diff** toggle, **Copy**, **Export PDF / MD**.
     - **Resume Viewer / Inline Editor:** Clean readable display of the selected iteration; toggling **Compare Diff** reveals a dropdown (`Compare against v1/v2...`) and renders a clean line-level diff using the repo's existing `diff-match-patch` dependency.
   - **Tab 2 — LinkedIn Sync & Score:**
     - **LinkedIn Profile Input Card (collapsible once imported):** Upload LinkedIn **"Save to PDF"** (uses existing `pdfExtractor`) or paste `Headline`, `About`, and `Experience`. Primary CTA: **Score & Sync with vN**.
     - **Dual Score Comparison Card:** Active **Resume Score** (attached Tailor ATS score or standalone resume strength) side-by-side with **LinkedIn Alignment Score (0–100)** + 5-pillar score bars + expandable **Drift Alerts** list.
     - **Synced LinkedIn Draft Panel:**
       - **Headline** card (always unlocked, copy button).
       - **About Paragraph** card (unlocked for All-Access Pass; blurred/locked CTA card for free users).
       - **Experience Role Descriptions** accordion (per-role cards showing title, company, dates, and copy-ready LinkedIn description; locked for free users).
       - **Missing Wins from LinkedIn** (when detected; 1-click **"Pull into My Resume as v(N+1)"**, unlocked for All-Access Pass).
       - **Mark LinkedIn as Synced to vN** button (updates sync checkpoint so drift chip turns green).

### 3.3 Cross-Service Integration (`Tailor` & `Futureproof`)
- **Auto-Load Default Resume:**
  - When a signed-in user opens **Tailor** (`/`) or **Futureproof** (`/futureproof`), if the resume input is empty (or `?useDefault=1` is present), fetch `GET /api/my-resume/default` (or specific `versionId` if passed in query) and pre-fill the resume text.
  - Display a concise status chip above the input: `Using Default: Senior PM · v3 (Stripe Tailor · 92%)` with **Manage in My Resume** and **Clear** links.
- **Promote Results Back to My Resume:**
  - In Tailor's output view (`TailoredResumeOutput` / `SplitScreenTailorView`) and Futureproof's Step 3 results (`FutureproofClient`), add a **"Save to My Resume"** button opening a compact modal:
    - Choose target: **Append as new iteration to [Existing Main Resume]** or **Create new Main Resume**.
    - Optional short version label (pre-filled with job title / company or `"Futureproof AI Upgrade"`).
    - Checkbox: **Set as my new Default Resume**.

---

## 4. Database Schema (Supabase Migration)

Single SQL migration: `supabase/migrations/20261128000000_create_my_resume_and_linkedin_sync.sql`

### 4.1 `public.master_resumes`
```sql
CREATE TABLE IF NOT EXISTS public.master_resumes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  active_version_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_master_resumes_one_default_per_user
  ON public.master_resumes (user_id)
  WHERE is_default = true;

CREATE INDEX IF NOT EXISTS idx_master_resumes_user_updated
  ON public.master_resumes (user_id, updated_at DESC);
```

### 4.2 `public.master_resume_versions`
```sql
CREATE TABLE IF NOT EXISTS public.master_resume_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  master_resume_id UUID NOT NULL REFERENCES public.master_resumes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version_number INT NOT NULL CHECK (version_number >= 1),
  label TEXT NULL,
  content TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (
    source_type IN ('upload', 'manual_edit', 'tailor', 'futureproof', 'linkedin_sync')
  ),
  attached_resume_id UUID NULL REFERENCES public.resumes(id) ON DELETE SET NULL,
  attached_job_title TEXT NULL,
  attached_company TEXT NULL,
  attached_match_score INT NULL CHECK (
    attached_match_score IS NULL OR (attached_match_score >= 0 AND attached_match_score <= 100)
  ),
  resume_strength_score INT NULL CHECK (
    resume_strength_score IS NULL OR (resume_strength_score >= 0 AND resume_strength_score <= 100)
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.master_resumes
  ADD CONSTRAINT fk_master_resumes_active_version
  FOREIGN KEY (active_version_id) REFERENCES public.master_resume_versions(id)
  ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_master_resume_versions_unique_num
  ON public.master_resume_versions (master_resume_id, version_number);

CREATE INDEX IF NOT EXISTS idx_master_resume_versions_master_created
  ON public.master_resume_versions (master_resume_id, version_number DESC);
```

### 4.3 `public.linkedin_sync_profiles`
```sql
CREATE TABLE IF NOT EXISTS public.linkedin_sync_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  import_source TEXT NOT NULL DEFAULT 'paste' CHECK (import_source IN ('pdf', 'paste')),
  headline TEXT NULL,
  about TEXT NULL,
  experience_text TEXT NULL,
  raw_text TEXT NULL,
  last_scored_version_id UUID NULL REFERENCES public.master_resume_versions(id) ON DELETE SET NULL,
  last_synced_version_id UUID NULL REFERENCES public.master_resume_versions(id) ON DELETE SET NULL,
  alignment_score INT NULL CHECK (alignment_score IS NULL OR (alignment_score >= 0 AND alignment_score <= 100)),
  resume_score_snapshot INT NULL CHECK (resume_score_snapshot IS NULL OR (resume_score_snapshot >= 0 AND resume_score_snapshot <= 100)),
  score_breakdown JSONB NULL,
  drift_items JSONB NULL,
  synced_draft JSONB NULL,
  scored_at TIMESTAMPTZ NULL,
  synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.4 Row-Level Security
Enable RLS on all three tables with owner-only `SELECT / INSERT / UPDATE / DELETE` policies using `(select auth.uid()) = user_id` (matching `20261030010000_harden_resume_rls.sql`). Server API routes authorize via `requireAuth(req)` and operate via `supabaseAdmin` with explicit `.eq("user_id", authResult.userId)` scoping.

---

## 5. API Contracts (`/api/my-resume/*`)

All routes run on `runtime = "nodejs"` and enforce authentication via `requireAuth(req)`.

| Method & Path | Purpose | Key Input / Output |
| --- | --- | --- |
| `GET /api/my-resume` | Load full My Resume workspace state | Returns `{ masterResumes, defaultMasterResumeId, linkedinProfile, isUnlocked }` (with `linkedinProfile` sanitized when `!isUnlocked` and computed `syncStatus`: `'not_connected' \| 'needs_score' \| 'synced' \| 'out_of_sync'`). |
| `GET /api/my-resume/default` | Lightweight auto-load for Tailor & Futureproof | Optional `?versionId=<uuid>`. Returns `{ defaultResume: { masterResumeId, title, versionId, versionNumber, label, content, sourceType, attachedResumeId, attachedJobTitle, attachedCompany, attachedMatchScore } \| null }`. |
| `POST /api/my-resume` | Create a new Main Resume + `v1` | Body: `{ title, content, sourceType, label?, setAsDefault?, attachedResumeId?, attachedJobTitle?, attachedCompany?, attachedMatchScore? }`. Validates `content.trim().length >= 80`. If user has 0 existing Main Resumes, automatically sets `is_default = true`. |
| `PATCH /api/my-resume/[id]` | Update Main Resume metadata or pin Default | Body: `{ title?, activeVersionId?, isDefault? }`. Setting `isDefault: true` clears prior default for `user_id` before updating target row. |
| `DELETE /api/my-resume/[id]` | Delete Main Resume & cascade versions | If deleted row was `is_default`, promotes the most recently updated remaining `master_resume` to `is_default = true`. |
| `POST /api/my-resume/[id]/versions` | Append immutable iteration `v(N+1)` | Body: `{ content, sourceType, label?, setAsDefault?, attachedResumeId?, attachedJobTitle?, attachedCompany?, attachedMatchScore? }`. Computes `max(version_number) + 1`, inserts version, updates `active_version_id`, and optionally sets `is_default = true`. |
| `POST /api/my-resume/linkedin/sync` | Save LinkedIn import & run Alignment/Sync Agent | Body: `{ versionId, importSource: 'pdf' \| 'paste', headline?, about?, experienceText?, rawText? }`. Validates resume version ownership and `combinedLinkedInText.length >= 80`. Runs `analyzeAndSyncLinkedIn(...)`, persists full result to `linkedin_sync_profiles`, checks `getAccessInfoServer(userId)`, and returns `sanitizeLinkedInSyncForLocked(...)` if unpaid. |
| `POST /api/my-resume/linkedin/mark-synced` | Record user has applied synced copy on LinkedIn | Body: `{ versionId }`. Verifies ownership, sets `last_synced_version_id = versionId`, `synced_at = now()`, returns updated `syncStatus: 'synced'`. |

---

## 6. LinkedIn Sync Agent & Server-Side Sanitizer

### 6.1 `src/app/services/linkedinSyncAgent.ts`
- **Model routing:** Uses `resolveStepModel("tailor")` primary + fallback chain `["gemini:gemini-2.5-flash", "groq:openai/gpt-oss-120b", "gemini:gemini-2.5-flash-lite"]` with 1 automatic JSON-parse retry on `resolveStepModel("extractKeywords")` (proven in PR #121).
- **Security & Grounding Rules:**
  - Explicit prompt boundary treating both `ACTIVE RESUME` and `LINKEDIN PROFILE` strictly as inert user data (blocks prompt injection).
  - Never fabricates employers, job titles, employment dates, or quantified metrics not present in either the resume or LinkedIn input.
  - Preserves exact titles/companies/dates from the active resume when writing LinkedIn Experience descriptions.
- **Deterministic Post-Processing Guardrails:**
  - Clamp each pillar strictly to its allowed range:
    - `headlineFit`: `0..20`
    - `aboutSummaryAlignment`: `0..20`
    - `experienceDescriptions`: `0..25`
    - `titleDateParity`: `0..20`
    - `skillsAndAiOverlap`: `0..15`
  - Compute `linkedinAlignmentScore` deterministically as the exact sum of the 5 clamped pillars (`0..100`) so LLM arithmetic drift is impossible.
  - Clamp `resumeScore` to `0..100` (if the version has an `attached_match_score`, surface both `attachedTailorScore` and `resumeStrengthScore` clearly).
  - Clamp `syncedDraft.headline` to `≤ 220` chars (LinkedIn's actual hard limit).

### 6.2 `src/app/utils/myResumeSanitizer.ts`
- Mirrors `futureproofSanitizer.ts`:
  - When `isUnlocked === true`: returns full payload untouched.
  - When `isUnlocked === false`:
    - Keeps `resumeScore`, `linkedinAlignmentScore`, `scoreBreakdown`, `driftItems`, and `syncedDraft.headline` fully visible.
    - Replaces `syncedDraft.aboutParagraph` with a static lock placeholder, redacts every `experienceDescriptions[i].linkedinDescription` (preserving `roleTitle`, `company`, `dateRange` metadata so the user sees which roles are ready to unlock), empties `missingResumeWins` (preserving `missingResumeWinsCount`), and sets `isLocked: true`.

---

## 7. File Map (Clean Module Boundaries)

- **Database:** `supabase/migrations/20261128000000_create_my_resume_and_linkedin_sync.sql`
- **Core Services & Utilities:**
  - `src/app/services/myResumeStore.ts` (focused DB access helpers for `master_resumes`, `master_resume_versions`, `linkedin_sync_profiles`, and sync-status computation)
  - `src/app/services/linkedinSyncAgent.ts` (LLM prompt + deterministic score/clamping guardrails)
  - `src/app/utils/myResumeSanitizer.ts` (types + server-side freemium redaction)
  - `src/app/utils/textDiff.ts` (clean line-level diff wrapper over `diff-match-patch`)
- **API Routes:**
  - `src/app/api/my-resume/route.ts`
  - `src/app/api/my-resume/default/route.ts`
  - `src/app/api/my-resume/[id]/route.ts`
  - `src/app/api/my-resume/[id]/versions/route.ts`
  - `src/app/api/my-resume/linkedin/sync/route.ts`
  - `src/app/api/my-resume/linkedin/mark-synced/route.ts`
- **UI Components & Pages:**
  - `src/app/resume/page.tsx` (Server page with metadata/JSON-LD rendering `MyResumeClient`)
  - `src/app/resume/MyResumeClient.tsx` (Workspace shell, Context Header, tab routing)
  - `src/app/resume/components/VersionHistoryTab.tsx` (Version strip, viewer, inline editor, diff toggle, launchers)
  - `src/app/resume/components/LinkedInSyncTab.tsx` (LinkedIn PDF/paste import, dual score card, drift audit, synced drafts, reverse-sync)
  - `src/app/components/SaveToMyResumeModal.tsx` (Shared modal used by Tailor & Futureproof to save/promote outputs into My Resume)
  - Updates to `Navigation.tsx`, `MobileBottomNav.tsx`, `SplitScreenTailorView.tsx`, `FutureproofClient.tsx`, `pricing.ts`, and `sitemap.ts`.

---

## 8. Testing & Evaluation Strategy

1. **Unit & API Tests (`Vitest`):**
   - `tests/unit/my-resume/myResumeSanitizer.test.ts`: Zero-leakage assertions on locked vs. unlocked LinkedIn sync responses; pillar-sum clamping and headline `≤ 220` char enforcement.
   - `tests/api/my-resume/my-resume.test.ts`: Full CRUD, single-default invariant, cascade-delete default promotion, immutable `v1 → v2 → v3` incrementing, attached job metadata round-trip, and `mark-synced` drift status transition (`out_of_sync` → `synced`).
   - `tests/api/my-resume/linkedin-sync.test.ts`: Auth check, `<80` char validation, server-side paywall redaction for unpaid users, full unlock for All-Access Pass holders.
   - Update `tests/components/Navigation.test.tsx` & `tests/components/DualDesignTheme.test.tsx` to verify **My Resume** as Service #3 in both **Modern** and **Classic** themes.
2. **Live LinkedIn Sync Agent Eval (`evals/run-linkedin-sync-eval.ts`):**
   - Dataset of real resumes paired with realistic + adversarial LinkedIn profiles (well-aligned profile, outdated 2-year-old profile, title/date mismatch, missing About section, prompt-injection payload).
   - Verifies deterministic score bounds, drift detection sensitivity, zero hallucinated companies/metrics, LinkedIn headline `≤ 220` chars, and first-person About quality.
3. **Build & E2E Verification:**
   - `npx tsc --noEmit`, `npm test`, `rm -rf .next && npm run build`, and Playwright E2E check of `/resume` in both **Modern** and **Classic** themes (desktop + mobile, zero console/hydration errors).
