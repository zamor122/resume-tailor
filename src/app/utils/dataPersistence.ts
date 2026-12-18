import { HumanizeResponse } from "@/app/types/humanize";

const STORAGE_KEY = "resume-tailor-data";
const SHARED_DRAFT_KEY = "airesumetailor_shared_resume_draft";
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface StoredData {
  resumeText: string;
  jobDescription: string;
  results: HumanizeResponse | null;
  sessionId: string | null;
  uploadMode: "file" | "paste";
  timestamp: number;
  expiresAt?: number;
  ownerUserId?: string | null;
}

/**
 * Save resume draft data to localStorage with explicit expiration and optional owner binding (ART-048 / ART-032).
 */
export function saveResumeData(data: Partial<StoredData>): void {
  try {
    const existing = loadResumeData();
    const now = Date.now();
    const updated: StoredData = {
      resumeText: data.resumeText ?? existing?.resumeText ?? "",
      jobDescription: data.jobDescription ?? existing?.jobDescription ?? "",
      results: data.results ?? existing?.results ?? null,
      sessionId: data.sessionId ?? existing?.sessionId ?? null,
      uploadMode: data.uploadMode ?? existing?.uploadMode ?? "file",
      timestamp: now,
      expiresAt: data.expiresAt ?? now + DRAFT_TTL_MS,
      ownerUserId: data.ownerUserId !== undefined ? data.ownerUserId : (existing?.ownerUserId ?? null),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    if (updated.resumeText.trim().length > 0) {
      localStorage.setItem(
        SHARED_DRAFT_KEY,
        JSON.stringify({
          resumeText: updated.resumeText,
          jobDescription: updated.jobDescription,
          timestamp: now,
          expiresAt: updated.expiresAt,
          ownerUserId: updated.ownerUserId ?? null,
        })
      );
    }
  } catch (error) {
    console.error("Error saving resume data:", error);
  }
}

/**
 * Load resume draft data from localStorage, dropping expired drafts automatically (ART-048).
 */
export function loadResumeData(currentUserId?: string | null): StoredData | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;

    const data = JSON.parse(stored) as StoredData;
    if (typeof data !== "object" || !data) {
      return null;
    }

    const now = Date.now();
    if (
      (typeof data.expiresAt === "number" && data.expiresAt < now) ||
      (typeof data.timestamp === "number" &&
        data.timestamp > 1_600_000_000_000 &&
        now - data.timestamp > DRAFT_TTL_MS)
    ) {
      clearResumeData();
      return null;
    }

    if (
      currentUserId &&
      data.ownerUserId &&
      data.ownerUserId !== currentUserId
    ) {
      clearResumeData();
      return null;
    }

    return data;
  } catch (error) {
    console.error("Error loading resume data:", error);
    return null;
  }
}

export function loadSharedResumeDraft(
  currentUserId?: string | null
): { resumeText: string; jobDescription?: string; timestamp: number; ownerUserId?: string | null } | null {
  try {
    const raw = localStorage.getItem(SHARED_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      resumeText?: string;
      jobDescription?: string;
      timestamp?: number;
      expiresAt?: number;
      ownerUserId?: string | null;
    };
    if (!parsed?.resumeText || typeof parsed.resumeText !== "string") return null;
    if (typeof parsed.expiresAt === "number" && parsed.expiresAt < Date.now()) {
      localStorage.removeItem(SHARED_DRAFT_KEY);
      return null;
    }
    if (
      currentUserId &&
      parsed.ownerUserId &&
      parsed.ownerUserId !== currentUserId
    ) {
      localStorage.removeItem(SHARED_DRAFT_KEY);
      return null;
    }
    return {
      resumeText: parsed.resumeText,
      jobDescription: parsed.jobDescription,
      timestamp: parsed.timestamp ?? Date.now(),
      ownerUserId: parsed.ownerUserId ?? null,
    };
  } catch {
    return null;
  }
}

export function saveSharedResumeDraft(
  resumeText: string,
  jobDescription?: string,
  ownerUserId?: string | null
): void {
  try {
    if (!resumeText.trim()) return;
    const now = Date.now();
    localStorage.setItem(
      SHARED_DRAFT_KEY,
      JSON.stringify({
        resumeText,
        jobDescription,
        timestamp: now,
        expiresAt: now + DRAFT_TTL_MS,
        ownerUserId: ownerUserId ?? null,
      })
    );
  } catch {
    // Non-fatal
  }
}

export function clearSharedResumeDraft(): void {
  try {
    localStorage.removeItem(SHARED_DRAFT_KEY);
  } catch {
    // Non-fatal
  }
}

/**
 * Clear resume draft data from localStorage (purges both main and shared drafts — ART-098)
 */
export function clearResumeData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(SHARED_DRAFT_KEY);
  } catch (error) {
    console.error("Error clearing resume data:", error);
  }
}

/**
 * Purge all local draft and legacy auth storage on sign-out or account switch (ART-024 / ART-032).
 */
export function clearAllUserDraftStorage(): void {
  if (typeof window === "undefined") return;
  const keysToRemove = [
    STORAGE_KEY,
    SHARED_DRAFT_KEY,
    "airesumetailor_last_result",
    "resume-tailor-session-id",
    "resume-tailor-elicitation-answers",
    "airesumetailor_pending_checkout",
  ];
  try {
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && (k.startsWith("sb-") || k.startsWith("resume-tailor-"))) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function hasStoredData(): boolean {
  return loadResumeData() !== null;
}

