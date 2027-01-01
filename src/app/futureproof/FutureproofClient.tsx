"use client";

import React, { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/app/contexts/AuthContext";
import TierSelectionModal from "@/app/components/TierSelectionModal";
import SaveToMyResumeModal from "@/app/components/SaveToMyResumeModal";
import AuthModal from "@/app/components/AuthModal";
import { extractTextFromPDF, isPDFFile } from "@/app/utils/pdfExtractor";
import type { DefaultResumePayload } from "@/app/utils/myResumeSanitizer";
import {
  DEFAULT_FUTUREPROOF_VARIANT,
  SHARED_HONESTY_STATEMENT,
  getFutureproofVariant,
  type FutureproofHeroVariant,
} from "@/app/config/futureproofVariants";
import type { ComfortLevel } from "@/app/config/aiToolRegistry";
import { FUTUREPROOF_GUEST_COPY } from "@/app/config/futureproofLimits";
import { DOMAIN_TAXONOMIES, type IndustryCategory } from "@/app/config/domainTaxonomy";
import type {
  AttestedToolInput,
  FutureproofAnalyzeResponse,
  FutureproofGenerateResponse,
} from "@/app/utils/futureproofSanitizer";
import {
  clearResumeData,
  loadSharedResumeDraft,
  saveSharedResumeDraft,
} from "@/app/utils/dataPersistence";
import { downloadFutureproofAsPdf } from "@/app/utils/futureproofDownload";

type Step = 1 | 2 | 3;
type ResultTab = "changes" | "interview" | "export";

/**
 * Highlights the exact newly added AI phrase inside an upgraded bullet so a non-technical
 * reader can see what changed in under 1 second without mentally comparing two paragraphs.
 */
function HighlightedBullet({
  text,
  highlight,
  fallbackToolName,
}: {
  text: string;
  highlight?: string;
  fallbackToolName: string;
}) {
  const phrase =
    highlight && text.toLowerCase().includes(highlight.toLowerCase())
      ? highlight
      : text.toLowerCase().includes(fallbackToolName.toLowerCase())
        ? fallbackToolName
        : null;

  if (!phrase) {
    return <span>{text}</span>;
  }

  const idx = text.toLowerCase().indexOf(phrase.toLowerCase());
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + phrase.length);
  const after = text.slice(idx + phrase.length);

  return (
    <span>
      {before}
      <mark className="bg-[#D1FAE5] text-[#065F46] font-semibold px-1 py-0.5 rounded border border-[#10B981]/50">
        {match}
      </mark>
      {after}
    </span>
  );
}

export default function FutureproofClient({
  initialRole,
}: {
  initialRole?: string;
} = {}) {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formTopRef = useRef<HTMLElement | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const [heroVariant, setHeroVariant] = useState<FutureproofHeroVariant>(() =>
    getFutureproofVariant(initialRole)
  );
  const [step, setStep] = useState<Step>(1);
  const [resumeText, setResumeText] = useState("");
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [comfortLevel, setComfortLevel] = useState<ComfortLevel>("everyday");

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamStageMsg, setStreamStageMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<FutureproofAnalyzeResponse | null>(null);
  const [attestations, setAttestations] = useState<Record<string, AttestedToolInput>>({});
  const [customTools, setCustomTools] = useState<Array<{ id: string; name: string }>>([]);
  const [customToolInput, setCustomToolInput] = useState("");
  const [calibrationNote, setCalibrationNote] = useState("");
  const [isEditingIndustry, setIsEditingIndustry] = useState(false);
  const [expandedToolDetails, setExpandedToolDetails] = useState<Record<string, boolean>>({});
  const [sharedDraftCandidate, setSharedDraftCandidate] = useState<{ resumeText: string } | null>(null);
  const [remainingGenerations, setRemainingGenerations] = useState<number | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);

  const [result, setResult] = useState<FutureproofGenerateResponse | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>("changes");
  const [expandedOriginals, setExpandedOriginals] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openTalkingPointId, setOpenTalkingPointId] = useState<string | null>(null);
  const [showPaywall, setShowPaywall] = useState(false);
  const [showSaveMyResume, setShowSaveMyResume] = useState(false);
  const [loadedDefaultMeta, setLoadedDefaultMeta] = useState<DefaultResumePayload | null>(null);
  const defaultAutoLoadedRef = useRef(false);

  // Lightweight email lead capture (triggers confirmation / welcome email without exposing tokens)
  const [leadEmail, setLeadEmail] = useState("");
  const [leadStatus, setLeadStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  // Scroll restoration cleanly to the form top and step heading when moving backward/editing (ART-020)
  const navigateToStep = (nextStep: Step) => {
    setStep(nextStep);
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => {
        formTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        stepHeadingRef.current?.focus({ preventScroll: true });
      });
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const roleParam = params.get("role") || params.get("v");
    if (roleParam) {
      setHeroVariant(getFutureproofVariant(roleParam));
    }
    if (!resumeText.trim()) {
      const draft = loadSharedResumeDraft(user?.id ?? null);
      if (draft?.resumeText?.trim()) {
        setSharedDraftCandidate({ resumeText: draft.resumeText });
      }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-load user's pinned Default Resume (or explicit ?versionId= from My Resume)
  useEffect(() => {
    if (!user) return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const useDefault = params.get("useDefault") === "1";
    const versionId = params.get("versionId");
    if (!useDefault && (defaultAutoLoadedRef.current || resumeText.trim().length > 0)) return;

    let cancelled = false;
    const url = versionId
      ? `/api/my-resume/default?versionId=${encodeURIComponent(versionId)}`
      : "/api/my-resume/default";

    fetch(url, {
      credentials: "same-origin",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.defaultResume?.content) return;
        const def = data.defaultResume as DefaultResumePayload;
        defaultAutoLoadedRef.current = true;
        setResumeText(def.content);
        setLoadedDefaultMeta(def);
      })
      .catch(() => {
        // Non-blocking
      });

    return () => {
      cancelled = true;
    };
  }, [user, resumeText]);

  const handleLeadCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = leadEmail.trim();
    if (!cleaned || !cleaned.includes("@")) return;
    setLeadStatus("sending");
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleaned,
          redirectTo:
            typeof window !== "undefined"
              ? `${window.location.origin}/auth/callback?next=/futureproof`
              : undefined,
        }),
      });
      if (!res.ok) {
        setLeadStatus("error");
      } else {
        setLeadStatus("sent");
      }
    } catch {
      setLeadStatus("error");
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    try {
      if (isPDFFile(file)) {
        const extracted = await extractTextFromPDF(file);
        if (!extracted.success || !extracted.text.trim()) {
          setError(
            extracted.error ||
              "Could not read that PDF. Please paste your resume text instead."
          );
          return;
        }
        setResumeText(extracted.text);
        setUploadedFileName(file.name);
      } else {
        const text = await file.text();
        if (!text.trim()) {
          setError("That file looks empty. Please paste your resume text.");
          return;
        }
        setResumeText(text);
        setUploadedFileName(file.name);
      }
    } catch {
      setError("Could not read that file. Try uploading a PDF/TXT or pasting your text.");
    }
  };

  const handleAnalyze = async (industryOverride?: IndustryCategory) => {
    if (resumeText.trim().length < 80) {
      setError("Please paste or upload your resume first (at least a few lines).");
      return;
    }

    setError(null);
    setIsAnalyzing(true);
    saveSharedResumeDraft(resumeText.trim(), undefined, user?.id ?? null);
    try {
      const res = await fetch("/api/futureproof/analyze", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeText: resumeText.trim(),
          comfortLevel,
          ...(industryOverride ? { industryOverride } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Unable to analyze your resume right now.");
        return;
      }

      const typed = data as FutureproofAnalyzeResponse;
      setAnalysis(typed);
      // ART-014: niche tools the user actually named in their resume (not in
      // the registry) become attestable custom tools under their exact name —
      // never silently swapped for a library tool. Still NOT pre-attested.
      if (typed.customToolMentions && typed.customToolMentions.length > 0) {
        setCustomTools((prev) => {
          const merged = [...prev];
          for (const cm of typed.customToolMentions!) {
            if (!merged.some((c) => c.id === cm.id)) {
              merged.push({ id: cm.id, name: cm.name });
            }
          }
          return merged;
        });
      }
      // ART-013: Start with ZERO pre-selected / attested tools at every comfort level
      setAttestations({});
      setIsEditingIndustry(false);
      setExpandedToolDetails({});
      navigateToStep(2);
    } catch {
      setError("Network error while analyzing your resume. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const setToolAttestation = (
    toolId: string,
    status: "used" | "want_to_learn" | null,
    meta?: { name?: string; customTool?: boolean }
  ) => {
    setAttestations((prev) => {
      const next = { ...prev };
      if (!status) {
        delete next[toolId];
        return next;
      }
      const existing = next[toolId];
      next[toolId] = {
        id: toolId,
        name: meta?.name ?? existing?.name,
        customTool: meta?.customTool ?? existing?.customTool,
        status,
        evidenceNote: existing?.evidenceNote,
        sinceYear: existing?.sinceYear,
      };
      return next;
    });
  };

  const updateToolEvidence = (toolId: string, patch: Partial<AttestedToolInput>) => {
    setAttestations((prev) => {
      const existing = prev[toolId];
      if (!existing) return prev;
      return { ...prev, [toolId]: { ...existing, ...patch } };
    });
  };

  const handleAddCustomTool = () => {
    const cleaned = customToolInput.trim();
    if (!cleaned) return;
    const customId = `custom-${cleaned.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`;
    if (!customTools.some((c) => c.id === customId)) {
      setCustomTools((prev) => [...prev, { id: customId, name: cleaned }]);
    }
    setToolAttestation(customId, "used", { name: cleaned, customTool: true });
    setCustomToolInput("");
  };

  const attestedList = Object.values(attestations);

  const handleGenerate = async () => {
    if (!analysis || attestedList.length === 0) return;
    setError(null);
    setIsGenerating(true);
    setStreamStageMsg("Checking tool attestations and resume timeline...");

    try {
      const res = await fetch("/api/futureproof/generate", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          resumeText: resumeText.trim(),
          industry: analysis.industry,
          hasRecentRoles: analysis.hasRecentRoles,
          detectedRoles: analysis.detectedRoles,
          attestations: attestedList,
          selectedToolIds: attestedList.filter((a) => !a.customTool).map((a) => a.id),
          useIndustryStandards: false,
          comfortLevel,
          calibrationNote: calibrationNote.trim() || undefined,
          stream: true,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 401 && errData?.requireAuth) {
          setShowAuthModal(true);
        } else if (res.status === 402 && errData?.requireUpgrade) {
          setShowPaywall(true);
        }
        setError(errData?.error || "Unable to generate AI upgrades right now.");
        return;
      }

      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";
        let finalPayload: FutureproofGenerateResponse | null = null;
        let streamErrorMsg: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() || "";

          for (const frame of frames) {
            const eventLine = frame.split("\n").find((l) => l.startsWith("event:"));
            const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const eventName = eventLine ? eventLine.slice(6).trim() : "message";
            try {
              const payload = JSON.parse(dataLine.slice(5).trim());
              if (eventName === "progress" && payload?.message) {
                setStreamStageMsg(payload.message);
              } else if (eventName === "complete") {
                finalPayload = payload as FutureproofGenerateResponse;
              } else if (eventName === "error") {
                streamErrorMsg = payload?.error || "Failed to generate upgrades.";
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        if (streamErrorMsg) {
          setError(streamErrorMsg);
          return;
        }
        if (finalPayload) {
          setResult(finalPayload);
          if (typeof finalPayload.remainingGenerations === "number" || finalPayload.remainingGenerations === null) {
            setRemainingGenerations(finalPayload.remainingGenerations ?? null);
          }
          setActiveTab("changes");
          setExpandedOriginals({});
          setOpenTalkingPointId(finalPayload.interviewTalkingPoints[0]?.toolId ?? null);
          navigateToStep(3);
          return;
        }
      }

      const data = await res.json();
      const typed = data as FutureproofGenerateResponse;
      setResult(typed);
      setActiveTab("changes");
      setExpandedOriginals({});
      setOpenTalkingPointId(typed.interviewTalkingPoints[0]?.toolId ?? null);
      navigateToStep(3);
    } catch {
      setError("Network error while generating upgrades. Please try again.");
    } finally {
      setIsGenerating(false);
      setStreamStageMsg(null);
    }
  };

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Ignore clipboard failures in restricted browsers
    }
  };

  const downloadMergedResume = () => {
    if (!result?.mergedResume) return;
    const blob = new Blob([result.mergedResume], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "futureproof-resume-with-ai.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-8 sm:py-10 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Compact, Clear Header (dynamically adapts to ?role=doctor, ?role=admin, etc.) */}
        <section className="neo-box bg-[#F4F1EA] p-6 sm:p-8 border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-block neo-tag bg-[#FF5722] text-white text-xs font-mono font-bold uppercase tracking-wider px-2.5 py-0.5">
              {heroVariant.badge}
            </span>
            <span className="text-xs font-mono font-semibold text-[#4B5563]">
              {heroVariant.proofPill}
            </span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-extrabold font-mono tracking-tight leading-tight">
            {heroVariant.headline}
          </h1>

          <p className="text-base text-[#374151] font-sans leading-relaxed">
            {heroVariant.subheadline}
          </p>

          <p className="inline-block px-3 py-1.5 rounded-lg bg-[#ECFDF5] border border-[#10B981]/50 text-xs font-mono font-bold text-[#065F46]">
            ✓ {SHARED_HONESTY_STATEMENT}
          </p>

          {/* Simple 3-Step Progress Bar */}
          <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-xs">
            {[
              { num: 1 as Step, label: "1. Your Resume" },
              { num: 2 as Step, label: "2. Confirm Tools" },
              { num: 3 as Step, label: "3. See Results" },
            ].map((s) => (
              <div
                key={s.num}
                className={`px-3 py-2 rounded-lg border-2 border-[#1C2028] font-bold text-center ${
                  step === s.num
                    ? "bg-[#1C2028] text-white"
                    : step > s.num
                      ? "bg-[#ECFDF5] text-[#065F46]"
                      : "bg-white text-[#4B5563]"
                }`}
              >
                {step > s.num ? `✓ ${s.label.slice(3)}` : s.label}
              </div>
            ))}
          </div>
        </section>

        {/* Error Alert */}
        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-[#FEF2F2] border-2 border-[#DC2626] text-[#991B1B] font-sans text-sm font-semibold flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* STEP 1: Upload / Paste Resume */}
        {step === 1 && (
          <section
            ref={formTopRef}
            className="neo-box bg-white p-6 sm:p-8 border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl space-y-5"
          >
            {sharedDraftCandidate && !resumeText.trim() && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[#1C2028] bg-[#FFF4EF] px-4 py-3 text-xs">
                <div>
                  <p className="font-mono font-bold text-[#1C2028]">
                    Use the resume you entered in Tailor?
                  </p>
                  <p className="font-sans text-gray-600 line-clamp-1">
                    {sharedDraftCandidate.resumeText.slice(0, 120)}...
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setResumeText(sharedDraftCandidate.resumeText);
                      setSharedDraftCandidate(null);
                    }}
                    className="px-3 py-1.5 rounded bg-[#1C2028] text-white font-mono font-bold text-xs"
                  >
                    Use Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearResumeData();
                      setSharedDraftCandidate(null);
                    }}
                    className="px-3 py-2 min-h-[44px] font-mono text-xs underline text-gray-700"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label
                htmlFor="futureproof-resume-input"
                className="text-lg font-mono font-extrabold text-[#1C2028]"
              >
                <span ref={stepHeadingRef} tabIndex={-1} className="focus:outline-none">
                  Paste or upload your current resume
                </span>
              </label>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md"
                  onChange={handleFileUpload}
                  className="hidden"
                  aria-label="Upload resume file"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="neo-btn bg-[#F4F1EA] hover:bg-[#EDE8DE] text-[#1C2028] border-2 border-[#1C2028] px-4 py-2 text-sm font-mono font-bold"
                >
                  {uploadedFileName ? `✓ ${uploadedFileName}` : "Upload PDF / TXT"}
                </button>
              </div>
            </div>

            {loadedDefaultMeta && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/70 px-3.5 py-2 text-xs">
                <span className="font-semibold text-[var(--design-ink)]">
                  ★ Using {loadedDefaultMeta.isDefault ? "Default" : "My Resume"}:{" "}
                  <strong>
                    {loadedDefaultMeta.title} · v{loadedDefaultMeta.versionNumber}
                  </strong>
                </span>
                <div className="flex items-center gap-2">
                  <Link href="/resume" className="font-bold underline text-[var(--design-accent)]">
                    Change
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      clearResumeData();
                      setLoadedDefaultMeta(null);
                      setResumeText("");
                    }}
                    className="min-h-[44px] px-2 font-semibold text-[var(--design-ink-muted)] hover:text-[var(--design-ink)]"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            <textarea
              id="futureproof-resume-input"
              value={resumeText}
              onChange={(e) => setResumeText(e.target.value)}
              rows={9}
              placeholder="Paste your resume here..."
              className="w-full rounded-xl border-2 border-[#1C2028] bg-[#FAF7F0] p-4 font-sans text-sm sm:text-base leading-relaxed focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1C2028] focus-visible:ring-2 focus-visible:ring-[#1C2028]"
            />

            {/* Simple 2-Choice Tone Toggle */}
            <div className="space-y-2.5">
              <p className="text-sm font-sans font-semibold text-[#374151]">
                Choose your comfort level:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setComfortLevel("everyday")}
                  aria-pressed={comfortLevel === "everyday"}
                  className={`p-4 rounded-xl border-2 border-[#1C2028] text-left transition-all ${
                    comfortLevel === "everyday"
                      ? "bg-[#FFF4EF] shadow-[3px_3px_0px_#FF5722]"
                      : "bg-white hover:bg-[#FAF7F0]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-mono font-bold text-base">Everyday User</span>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#1C2028] text-white">
                      BEST FOR MOST
                    </span>
                  </div>
                  <p className="text-sm text-[#374151] font-sans leading-relaxed">
                    Simple daily help: notes, emails, summaries, and research.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setComfortLevel("automator")}
                  aria-pressed={comfortLevel === "automator"}
                  className={`p-4 rounded-xl border-2 border-[#1C2028] text-left transition-all ${
                    comfortLevel === "automator"
                      ? "bg-[#FFF4EF] shadow-[3px_3px_0px_#FF5722]"
                      : "bg-white hover:bg-[#FAF7F0]"
                  }`}
                >
                  <div className="font-mono font-bold text-base mb-1">Workflow Automator</div>
                  <p className="text-sm text-[#374151] font-sans leading-relaxed">
                    Stronger impact: automating schedules, trackers, and team workflows.
                  </p>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-sm font-sans text-[#4B5563]">
                {remainingGenerations !== null
                  ? `${remainingGenerations} free preview generation${remainingGenerations === 1 ? "" : "s"} remaining`
                  : FUTUREPROOF_GUEST_COPY}
              </span>
              <button
                type="button"
                onClick={() => handleAnalyze()}
                disabled={isAnalyzing}
                className="neo-btn bg-[#FF5722] hover:bg-[#E64A19] disabled:opacity-60 text-white border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] px-6 py-3 text-sm font-mono font-bold uppercase tracking-wider"
              >
                {isAnalyzing ? "Matching Real Tools..." : "Find My AI Tools →"}
              </button>
            </div>
          </section>
        )}

        {/* STEP 2: Per-Tool Honest Attestation Picker */}
        {step === 2 && analysis && (
          <section
            ref={formTopRef}
            className="neo-box bg-white p-5 sm:p-7 border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl space-y-5"
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded bg-[#1C2028] text-white font-mono text-[10px] font-bold uppercase">
                  {analysis.subRoleLabel}
                </span>
                {!isEditingIndustry ? (
                  <button
                    type="button"
                    onClick={() => setIsEditingIndustry(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#1C2028]/30 bg-[#FAF7F0] text-xs font-mono text-[#1C2028] hover:border-[#1C2028]"
                    title="Click to change detected industry classification"
                  >
                    <span>{analysis.industryDisplayName}</span>
                    <span className="underline text-[#FF5722]">Edit</span>
                  </button>
                ) : (
                  <select
                    aria-label="Edit detected industry classification"
                    value={analysis.industry}
                    onChange={(e) => {
                      const nextInd = e.target.value as IndustryCategory;
                      handleAnalyze(nextInd);
                    }}
                    className="rounded border-2 border-[#1C2028] bg-white px-2 py-0.5 text-xs font-mono font-bold"
                  >
                    {Object.entries(DOMAIN_TAXONOMIES).map(([key, tax]) => (
                      <option key={key} value={key}>
                        {tax.displayName}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <h2
                ref={stepHeadingRef}
                tabIndex={-1}
                className="text-lg font-mono font-extrabold focus:outline-none"
              >
                Confirm which tools you actually use vs. want to learn
              </h2>
              <p className="text-xs font-sans text-gray-600">
                Nothing is pre-selected. Confirmed tools weave into work bullets; tools marked &ldquo;Want to learn&rdquo; appear strictly as Learning Goals.
              </p>
            </div>

            {analysis.mentionedTools && analysis.mentionedTools.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#10B981] space-y-1.5">
                <p className="font-mono text-xs font-bold text-[#065F46]">
                  Tools you mentioned in your resume (confirm below to keep verbatim):
                </p>
                <div className="flex flex-wrap gap-2">
                  {analysis.mentionedTools.map((mt) => (
                    <span
                      key={mt.id}
                      className="px-2 py-0.5 rounded bg-white border border-[#10B981] font-mono text-xs font-bold text-[#1C2028]"
                    >
                      {mt.matchedText} ({mt.tier})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {analysis.timelineWarnings && analysis.timelineWarnings.length > 0 && (
              <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626] text-xs font-sans text-[#991B1B] space-y-1">
                {analysis.timelineWarnings.map((tw) => (
                  <p key={tw.toolId}>
                    <strong>Timeline check ({tw.toolName}):</strong> {tw.message}
                  </p>
                ))}
              </div>
            )}

            {analysis.languageNotice && (
              <div className="p-3 rounded-lg bg-[#F4F1EA] border border-[#1C2028]/30 text-xs font-sans text-[#374151]">
                {analysis.languageNotice}
              </div>
            )}

            {analysis.aspirationalTools && analysis.aspirationalTools.length > 0 && (
              <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#D97706] text-xs font-sans text-[#92400E]">
                <strong>Detected learning goals (not counted as past work):</strong>{" "}
                {analysis.aspirationalTools.map((t) => t.name).join(", ")} — select &ldquo;Want to learn&rdquo; below to include them transparently as Learning Goals.
              </div>
            )}

            {!analysis.hasRecentRoles && (
              <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#D97706] text-xs font-sans text-[#92400E]">
                <strong>Timeline guard:</strong> Your listed roles ended before 2023. For any tool you mark as used, confirm you learned/used it in 2023 or later — otherwise it will be listed cleanly under Current Learning Goals.
              </div>
            )}

            {/* Explicit Per-Tool Attestation Grid */}
            <div className="space-y-3">
              <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-gray-500">
                Select status per tool ({attestedList.length} confirmed or queued as goal):
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ...analysis.recommendedTools,
                  ...customTools.map((ct) => ({
                    id: ct.id,
                    name: ct.name,
                    vendor: "Custom Tool",
                    isIndustryStandard: false,
                    comfortTier: comfortLevel,
                    tier: "consumer" as const,
                    preselected: false,
                    mentionedInResume: false,
                    complianceBadges: ["Added by You"],
                    fitReason: "Custom AI tool confirmed by you.",
                    shortDescription: `User-specified tool (${ct.name}).`,
                  })),
                ].map((tool) => {
                  const att = attestations[tool.id];
                  const showDetails = Boolean(expandedToolDetails[tool.id]);
                  return (
                    <div
                      key={tool.id}
                      className={`p-3.5 rounded-xl border-2 border-[#1C2028] transition-all flex flex-col justify-between gap-2.5 ${
                        att?.status === "used"
                          ? "bg-[#ECFDF5] shadow-[2px_2px_0px_#1C2028]"
                          : att?.status === "want_to_learn"
                            ? "bg-[#FFFBEB] shadow-[2px_2px_0px_#1C2028]"
                            : "bg-[#FAF7F0]"
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-extrabold text-sm text-[#1C2028]">
                              {tool.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white border border-[#1C2028]/30 font-mono text-[9px] font-bold uppercase">
                              {tool.tier}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-gray-800 font-sans leading-snug">
                          {tool.fitReason}
                        </p>
                      </div>

                      {/* Two-choice explicit attestation pills (ART-013) */}
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setToolAttestation(
                              tool.id,
                              att?.status === "used" ? null : "used",
                              { name: tool.name, customTool: tool.vendor === "Custom Tool" }
                            )
                          }
                          aria-pressed={att?.status === "used"}
                          className={`px-2.5 py-1.5 rounded border text-xs font-mono font-bold transition-colors ${
                            att?.status === "used"
                              ? "bg-[#065F46] text-white border-[#065F46]"
                              : "bg-white text-[#1C2028] border-[#1C2028]/40 hover:border-[#1C2028]"
                          }`}
                        >
                          ✓ I&apos;ve used this
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setToolAttestation(
                              tool.id,
                              att?.status === "want_to_learn" ? null : "want_to_learn",
                              { name: tool.name, customTool: tool.vendor === "Custom Tool" }
                            )
                          }
                          aria-pressed={att?.status === "want_to_learn"}
                          className={`px-2.5 py-1.5 rounded border text-xs font-mono font-bold transition-colors ${
                            att?.status === "want_to_learn"
                              ? "bg-[#92400E] text-white border-[#92400E]"
                              : "bg-white text-[#1C2028] border-[#1C2028]/40 hover:border-[#1C2028]"
                          }`}
                        >
                          Want to learn
                        </button>
                      </div>

                      {att?.status === "used" && (
                        <div className="space-y-1.5 pt-1 border-t border-[#1C2028]/10">
                          {!analysis.hasRecentRoles && (
                            <label className="flex items-center gap-2 text-[11px] font-mono text-[#1C2028]">
                              <span>Used since year:</span>
                              <input
                                type="number"
                                min={2023}
                                max={2027}
                                placeholder="2024"
                                value={att.sinceYear ?? ""}
                                onChange={(e) =>
                                  updateToolEvidence(tool.id, {
                                    sinceYear: e.target.value ? Number(e.target.value) : undefined,
                                  })
                                }
                                className="w-20 px-2 py-0.5 rounded border border-[#1C2028] bg-white text-xs"
                              />
                            </label>
                          )}
                          <input
                            type="text"
                            placeholder="Optional: where/how used (e.g. weekly summaries)"
                            value={att.evidenceNote ?? ""}
                            onChange={(e) =>
                              updateToolEvidence(tool.id, { evidenceNote: e.target.value })
                            }
                            className="w-full px-2.5 py-1 rounded border border-[#1C2028]/30 bg-white text-xs font-sans"
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-0.5">
                        <span className="text-[10px] font-mono text-gray-500">
                          {tool.complianceBadges[0] || tool.vendor}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedToolDetails((prev) => ({
                              ...prev,
                              [tool.id]: !prev[tool.id],
                            }))
                          }
                          className="text-[11px] font-mono font-bold underline text-gray-600 hover:text-[#1C2028]"
                        >
                          {showDetails ? "Hide" : "What is this?"}
                        </button>
                      </div>

                      {showDetails && (
                        <p className="text-[11px] text-gray-600 font-sans pt-1.5 border-t border-[#1C2028]/15">
                          {tool.shortDescription}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add real custom tool verbatim (ART-014) */}
              <div className="flex flex-wrap gap-2 pt-2">
                <input
                  type="text"
                  aria-label="Add another AI tool you have used"
                  placeholder="Already use another tool (e.g. ChatGPT, NotebookLM)?"
                  value={customToolInput}
                  onChange={(e) => setCustomToolInput(e.target.value)}
                  className="flex-1 min-w-[220px] rounded-lg border-2 border-[#1C2028] bg-white px-3 py-2 text-xs font-sans"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTool}
                  className="px-3.5 py-2 rounded-lg border-2 border-[#1C2028] bg-[#F4F1EA] hover:bg-[#EDE8DE] font-mono text-xs font-bold"
                >
                  + Add Tool
                </button>
              </div>
            </div>

            {streamStageMsg && isGenerating && (
              <div className="p-3 rounded-lg bg-[#FAF7F0] border-2 border-[#1C2028] font-mono text-xs font-bold text-[#1C2028] flex items-center gap-2">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#1C2028] border-t-[#FF5722] animate-spin" />
                <span>{streamStageMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigateToStep(1)}
                className="px-4 py-2 rounded-lg border-2 border-[#1C2028] bg-white hover:bg-[#F4F1EA] font-mono text-xs font-bold min-h-[44px]"
              >
                ← Back
              </button>

              <button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating || attestedList.length === 0}
                className="neo-btn bg-[#1C2028] hover:bg-black disabled:opacity-60 text-white border-2 border-[#1C2028] px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider min-h-[44px]"
              >
                {isGenerating
                  ? "Generating Grounded Output..."
                  : attestedList.length === 0
                    ? "Confirm at least 1 tool"
                    : `Generate from Confirmed (${attestedList.length}) →`}
              </button>
            </div>
          </section>
        )}

        {/* STEP 3: Visual Diff + 3 Clean Tabs */}
        {step === 3 && result && (
          <div className="space-y-5">
            {/* At-a-Glance Impact Strip (Zero Reading Required) */}
            <section className="grid grid-cols-3 gap-3">
              <div className="neo-box bg-white p-3.5 border-2 border-[#1C2028] rounded-xl text-center">
                <div className="text-xl font-mono font-extrabold text-[#FF5722]">
                  {result.selectedTools.length}
                </div>
                <div className="text-[11px] font-mono font-bold text-gray-600">
                  Real AI Tools Added
                </div>
              </div>
              <div className="neo-box bg-white p-3.5 border-2 border-[#1C2028] rounded-xl text-center">
                <div className="text-xl font-mono font-extrabold text-[#10B981]">
                  {result.totalUpgrades}
                </div>
                <div className="text-[11px] font-mono font-bold text-gray-600">
                  Bullets Upgraded
                </div>
              </div>
              <div className="neo-box bg-white p-3.5 border-2 border-[#1C2028] rounded-xl text-center">
                <div className="text-xl font-mono font-extrabold text-[#1C2028]">✓</div>
                <div className="text-[11px] font-mono font-bold text-gray-600">
                  {result.placementMode === "inline_roles"
                    ? "Recent Roles Only"
                    : "Modern AI Section"}
                </div>
              </div>
            </section>

            {/* 3 Clean Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#1C2028] pb-2">
              <div className="flex flex-wrap gap-2" role="tablist">
                {[
                  { id: "changes" as ResultTab, label: `What Changed (${result.totalUpgrades})` },
                  { id: "interview" as ResultTab, label: "How to Explain It" },
                  { id: "export" as ResultTab, label: "Copy Full Resume" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3.5 py-2 rounded-lg border-2 border-[#1C2028] font-mono text-xs font-bold transition-colors ${
                      activeTab === tab.id
                        ? "bg-[#1C2028] text-white"
                        : "bg-white hover:bg-[#F4F1EA] text-[#1C2028]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => navigateToStep(2)}
                className="font-mono text-xs font-bold underline text-gray-600 hover:text-[#1C2028]"
              >
                Change Tools / Goals
              </button>
            </div>

            {result.learningGoals && result.learningGoals.length > 0 && (
              <div className="p-4 rounded-xl bg-[#FFFBEB] border-2 border-[#D97706] space-y-2">
                <p className="font-mono text-xs font-bold text-[#92400E] uppercase">
                  Currently Learning / Career Goals (Not Prior Work Experience)
                </p>
                <ul className="space-y-1 text-xs font-sans text-[#1C2028]">
                  {result.learningGoals.map((goal) => (
                    <li key={goal.toolId}>
                      <strong>{goal.toolName}:</strong> {goal.goalNote}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* TAB 1: What Changed (Highlighted Inline Diff) */}
            {activeTab === "changes" && (
              <section className="space-y-3.5">
                <p className="text-xs font-sans text-gray-600">
                  <span className="inline-block bg-[#D1FAE5] text-[#065F46] font-semibold px-1.5 py-0.5 rounded border border-[#10B981]/50 mr-1">
                    Highlighted text
                  </span>{" "}
                  shows the exact AI skill added to your real experience.
                </p>

                {result.bulletUpgrades.map((item) => {
                  const showOriginal = Boolean(expandedOriginals[item.id]);
                  return (
                    <article
                      key={item.id}
                      className={`neo-box p-4 sm:p-5 border-2 border-[#1C2028] rounded-xl space-y-2.5 ${
                        item.isLocked
                          ? "bg-[#F4F1EA] opacity-90"
                          : "bg-white shadow-[3px_3px_0px_#1C2028]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-gray-600">
                          {item.roleTitle}
                          {item.company ? ` · ${item.company}` : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-[#FFF4EF] border border-[#FF5722] text-[#FF5722] font-mono text-[10px] font-bold">
                            + {item.toolName}
                          </span>
                          {!item.isLocked && (
                            <button
                              type="button"
                              onClick={() => copyToClipboard(item.upgradedBullet, item.id)}
                              className="font-mono text-[11px] font-bold underline text-[#1C2028]"
                            >
                              {copiedId === item.id ? "Copied ✓" : "Copy"}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Main Upgraded Bullet with Instant Green Highlight */}
                      <p
                        className={`text-sm font-sans leading-relaxed ${
                          item.isLocked ? "text-gray-500 italic" : "text-[#1C2028]"
                        }`}
                      >
                        {item.isLocked ? (
                          item.upgradedBullet
                        ) : (
                          <HighlightedBullet
                            text={item.upgradedBullet}
                            highlight={item.addedHighlight}
                            fallbackToolName={item.toolName}
                          />
                        )}
                      </p>

                      {/* 1-Line Plain-English Impact + Optional Original Toggle */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#1C2028]/10 text-xs">
                        <span className="font-sans text-gray-700">
                          <strong className="font-mono text-[11px] text-[#065F46]">
                            Why it helps:{" "}
                          </strong>
                          {item.rationale}
                        </span>

                        {!item.isLocked && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedOriginals((prev) => ({
                                ...prev,
                                [item.id]: !prev[item.id],
                              }))
                            }
                            className="font-mono text-[11px] font-bold underline text-gray-500 hover:text-[#1C2028] shrink-0"
                          >
                            {showOriginal ? "Hide original" : "Compare original"}
                          </button>
                        )}
                      </div>

                      {showOriginal && !item.isLocked && (
                        <div className="p-2.5 rounded-lg bg-[#FAF7F0] border border-[#1C2028]/15 text-xs text-gray-600 font-sans">
                          <span className="font-mono text-[10px] font-bold uppercase mr-1.5">
                            Before:
                          </span>
                          {item.originalBullet}
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            {/* TAB 2: Plain-English Interview Cheat Sheet */}
            {activeTab === "interview" && (
              <section className="neo-box bg-white p-5 border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] rounded-xl space-y-3">
                <p className="text-xs font-sans text-gray-600">
                  If an interviewer asks about a tool on your resume, here&apos;s a simple,
                  honest 30-second way to explain it.
                </p>

                <div className="space-y-2">
                  {result.interviewTalkingPoints.map((tp) => {
                    const isOpen = openTalkingPointId === tp.toolId;
                    return (
                      <div
                        key={tp.toolId}
                        className="rounded-xl border-2 border-[#1C2028] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => setOpenTalkingPointId(isOpen ? null : tp.toolId)}
                          className="w-full px-4 py-3 bg-[#F4F1EA] flex items-center justify-between text-left font-mono text-xs font-bold"
                        >
                          <span>
                            {tp.toolName} {tp.isLocked ? "🔒" : ""}
                          </span>
                          <span>{isOpen ? "−" : "+"}</span>
                        </button>
                        {isOpen && (
                          <div className="p-4 bg-white space-y-2.5 text-xs font-sans">
                            <p className="text-gray-600">{tp.plainEnglishSummary}</p>
                            <div className="p-3 rounded-lg bg-[#FAF7F0] border border-[#1C2028]/20 text-[#1C2028] leading-relaxed">
                              <span className="font-mono text-[10px] font-bold uppercase block mb-1 text-[#FF5722]">
                                What to say in an interview:
                              </span>
                              {tp.thirtySecondAnswer}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* TAB 3: Skills Block, PDF Export & Full Merged Resume */}
            {activeTab === "export" && (
              <section className="space-y-4">
                <div className="neo-box bg-white p-5 border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] rounded-xl flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-mono font-extrabold">
                      Export Futureproof PDF
                    </h2>
                    <p className="text-xs font-sans text-gray-600">
                      {result.isUnlocked
                        ? "Exports your full verified Futureproof resume and labeled Learning Goals."
                        : "Exports only your unlocked, attested preview items and labeled Learning Goals."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadFutureproofAsPdf(result)}
                    className="px-4 py-2 rounded-lg bg-[#1C2028] text-white font-mono text-xs font-bold min-h-[44px]"
                  >
                    Download PDF
                  </button>
                </div>

                {result.skillsBlock.length > 0 && (
                  <div className="neo-box bg-white p-5 border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-mono font-extrabold">
                        Ready-to-Paste AI Skills (Attested Only)
                      </h2>
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(result.skillsBlock.join(" • "), "skills-block")
                        }
                        className="font-mono text-xs font-bold underline"
                      >
                        {copiedId === "skills-block" ? "Copied ✓" : "Copy Skills"}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {result.skillsBlock.map((skill) => (
                        <span
                          key={skill}
                          className="px-2.5 py-1 rounded-lg bg-[#FAF7F0] border border-[#1C2028] font-mono text-xs font-bold"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {result.isUnlocked && result.mergedResume ? (
                  <div className="neo-box bg-white p-5 border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-mono font-extrabold">
                        Complete Updated Resume
                      </h2>
                      <div className="flex flex-wrap items-center gap-3">
                        {user && (
                          <button
                            type="button"
                            onClick={() => setShowSaveMyResume(true)}
                            className="px-3 py-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white font-sans text-xs font-extrabold"
                          >
                            ★ Save to My Resume
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => copyToClipboard(result.mergedResume!, "merged-resume")}
                          className="font-mono text-xs font-bold underline"
                        >
                          {copiedId === "merged-resume" ? "Copied ✓" : "Copy All"}
                        </button>
                        <button
                          type="button"
                          onClick={downloadMergedResume}
                          className="px-3 py-1.5 rounded-lg bg-[#1C2028] text-white font-mono text-xs font-bold"
                        >
                          Download .txt
                        </button>
                      </div>
                    </div>
                    <pre className="whitespace-pre-wrap rounded-xl bg-[#FAF7F0] border border-[#1C2028]/20 p-4 font-mono text-xs leading-relaxed max-h-[420px] overflow-y-auto">
                      {result.mergedResume}
                    </pre>
                  </div>
                ) : (
                  <div className="neo-box bg-[#F4F1EA] p-5 border-2 border-dashed border-[#1C2028] rounded-xl text-center space-y-2">
                    <p className="font-mono text-sm font-bold">
                      🔒 Full Merged Resume Export
                    </p>
                    <p className="text-xs font-sans text-gray-600">
                      Unlock with a one-time All-Access Pass to copy or download your complete updated
                      resume — plus unlimited Resume Tailor &amp; PDF/DOCX exports.
                    </p>
                  </div>
                )}
              </section>
            )}

            {/* Optional Email Lead Capture for Unauthenticated Visitors (feeds daily drip sequence) */}
            {!user && !result.isUnlocked && (
              <section className="neo-box bg-[#FFF4EF] p-5 border-2 border-[#1C2028] rounded-xl space-y-2.5">
                <div className="space-y-0.5">
                  <h3 className="text-base font-mono font-extrabold text-[#1C2028]">
                    Not ready to unlock yet? Save your free preview by email
                  </h3>
                  <p className="text-sm font-sans text-[#374151]">
                    We&apos;ll send you a 1-click sign-in link so you can come back to your
                    Futureproof upgrades anytime (no spam).
                  </p>
                </div>
                {leadStatus === "sent" ? (
                  <p className="text-sm font-sans font-semibold text-[#065F46]">
                    ✓ Check your inbox — we sent your 1-click sign-in link to{" "}
                    <strong>{leadEmail}</strong>.
                  </p>
                ) : (
                  <form
                    onSubmit={handleLeadCapture}
                    className="flex flex-col sm:flex-row gap-2.5 pt-1"
                  >
                    <label htmlFor="futureproof-lead-email" className="visually-hidden">
                      Email address
                    </label>
                    <input
                      id="futureproof-lead-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={leadEmail}
                      onChange={(e) => setLeadEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="flex-1 rounded-lg border-2 border-[#1C2028] bg-white px-3.5 py-2.5 text-sm font-sans"
                    />
                    <button
                      type="submit"
                      disabled={leadStatus === "sending"}
                      className="neo-btn bg-[#1C2028] hover:bg-black disabled:opacity-60 text-white border-2 border-[#1C2028] px-5 py-2.5 font-mono text-xs font-bold uppercase tracking-wider shrink-0"
                    >
                      {leadStatus === "sending" ? "Sending..." : "Email My Link →"}
                    </button>
                  </form>
                )}
                {leadStatus === "error" && (
                  <p className="text-xs font-sans text-[#991B1B]">
                    Could not send link right now — please double-check your email or try signing
                    in below.
                  </p>
                )}
              </section>
            )}

            {/* Compact Upgrade Banner for Free Users — opens inline paywall modal */}
            {!result.isUnlocked && (
              <section className="neo-box bg-[#1C2028] text-white p-6 border-2 border-[#1C2028] shadow-[4px_4px_0px_#FF5722] rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <h3 className="text-lg font-mono font-extrabold">
                    Unlock all {result.totalUpgrades} upgrades + unlimited Resume Tailor
                  </h3>
                  <p className="text-sm text-gray-200 font-sans leading-relaxed">
                    One All-Access Pass (strictly one-time, zero subscriptions) unlocks Futureproof AI, 30-sec interview scripts, and unlimited Resume Tailor for your entire access period.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPaywall(true)}
                  className="shrink-0 neo-btn bg-[#FF5722] hover:bg-[#E64A19] text-white border-2 border-white px-5 py-3 font-mono text-sm font-bold uppercase tracking-wider"
                >
                  Unlock Full Access →
                </button>
              </section>
            )}
          </div>
        )}
      </div>

      <TierSelectionModal
        isOpen={showPaywall}
        onClose={() => setShowPaywall(false)}
        onAlreadyHasAccess={() => {
          setShowPaywall(false);
          handleGenerate();
        }}
      />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        mode="signup"
        onSuccess={() => {
          setShowAuthModal(false);
        }}
      />

      {result?.mergedResume && (
        <SaveToMyResumeModal
          isOpen={showSaveMyResume}
          onClose={() => setShowSaveMyResume(false)}
          content={result.mergedResume}
          sourceType="futureproof"
          defaultLabel={`Futureproof AI (${result.industryDisplayName})`}
        />
      )}
    </div>
  );
}
