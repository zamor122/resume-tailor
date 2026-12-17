export interface FutureproofHeroVariant {
  key: string;
  badge: string;
  headline: string;
  subheadline: string;
  proofPill: string;
}

export const SHARED_HONESTY_STATEMENT =
  "We never invent experience; every claim is grounded in what you confirm.";

export const DEFAULT_FUTUREPROOF_VARIANT: FutureproofHeroVariant = {
  key: "default",
  badge: "FUTUREPROOF · GROUNDED AI POSITIONING",
  headline: "Describe the AI Work You Already Do — Honestly",
  subheadline:
    "Turn real experience into clear resume language — or map tools you're actively learning into an honest Learning Goals section.",
  proofPill: "Per-tool attestation · Preserves named tools & titles · Timeline safe",
};

export const FUTUREPROOF_VARIANTS: Record<string, FutureproofHeroVariant> = {
  doctor: {
    key: "doctor",
    badge: "FUTUREPROOF FOR PHYSICIANS & CLINICIANS",
    headline: "Highlight Your Verified HIPAA-Compliant Clinical AI Workflows",
    subheadline:
      "Turn real experience with ambient AI scribes (Nuance DAX Copilot, Abridge, Epic In-Basket AI) into clear, auditable resume bullets — or track tools you're learning honestly.",
    proofPill: "Verified clinical workflows · Preserves your real patient volume",
  },
  nurse: {
    key: "nurse",
    badge: "FUTUREPROOF FOR NURSES & CARE TEAMS",
    headline: "Highlight Real Clinical AI Workflows on Your Nursing Resume",
    subheadline:
      "Describe the HIPAA-safe chart summarization and Epic In-Basket AI work you actually perform — tied strictly to your confirmed bedside experience.",
    proofPill: "HIPAA-safe EHR workflows · Honest interview talking points",
  },
  admin: {
    key: "admin",
    badge: "FUTUREPROOF FOR ADMIN & EXECUTIVE ASSISTANTS",
    headline: "Highlight Claude Enterprise & Copilot Workflows Honestly",
    subheadline:
      "Turn the real tools you confirm using (ChatGPT, Claude, Microsoft 365 Copilot, Zapier AI) into clear calendar, inbox, and executive-prep resume bullets.",
    proofPill: "Preserves tools you already use · Zero inflated claims",
  },
  finance: {
    key: "finance",
    badge: "FUTUREPROOF FOR FINANCE & ACCOUNTING",
    headline: "Describe Verified Finance AI Workflows on Your Resume",
    subheadline:
      "Translate confirmed work with Microsoft Copilot for Finance, AlphaSense, and spreadsheet automation into audit-ready variance and close bullets.",
    proofPill: "Audit-ready phrasing · Preserves your real metrics",
  },
  legal: {
    key: "legal",
    badge: "FUTUREPROOF FOR ATTORNEYS & PARALEGALS",
    headline: "Present Verified Legal AI Workflows Clearly & Honestly",
    subheadline:
      "Turn real experience with confidentiality-first platforms (Harvey AI, CoCounsel, Spellbook) or general research tools you confirm into precise resume bullets.",
    proofPill: "Verified tools only · Preserves bar & privilege accuracy",
  },
  teacher: {
    key: "teacher",
    badge: "FUTUREPROOF FOR EDUCATORS & TEACHERS",
    headline: "Describe Your Real Classroom AI Workflows — Honestly",
    subheadline:
      "Show districts how you actually use confirmed educator tools (MagicSchool AI, Gemini for Education, ChatGPT) for differentiation and rubrics — or list tools you're learning.",
    proofPill: "FERPA-aligned · Built around real classroom work",
  },
  sales: {
    key: "sales",
    badge: "FUTUREPROOF FOR SALES & MARKETING",
    headline: "Turn Verified GTM & Revenue AI Workflows Into Clear Bullets",
    subheadline:
      "Connect tools you confirm using (Gong AI, HubSpot Breeze, Clay, ChatGPT) to your actual pipeline, discovery, and campaign outcomes.",
    proofPill: "Real GTM workflows · Keeps your real quota & metrics",
  },
  trades: {
    key: "trades",
    badge: "FUTUREPROOF FOR TRADES & FIELD OPERATIONS",
    headline: "Highlight Modern Field-Service Tech & AI Tools You Use",
    subheadline:
      "Turn confirmed use of dispatch, estimating, and safety platforms (ServiceTitan AI, Procore Copilot, SafetyCulture AI) into clear, grounded resume language.",
    proofPill: "Confirmed tools only · Timeline safe for career breaks",
  },
};

export function getFutureproofVariant(roleParam?: string | null): FutureproofHeroVariant {
  if (!roleParam) return DEFAULT_FUTUREPROOF_VARIANT;
  const key = roleParam.trim().toLowerCase();
  return FUTUREPROOF_VARIANTS[key] ?? DEFAULT_FUTUREPROOF_VARIANT;
}
