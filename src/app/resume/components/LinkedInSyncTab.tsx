"use client";

import React, { useState } from "react";
import { useTheme } from "@/app/components/ThemeProvider";
import { extractTextFromPDF, isPDFFile } from "@/app/utils/pdfExtractor";
import type {
  LinkedInProfileView,
  MasterResumeVersionView,
  MasterResumeView,
} from "@/app/utils/myResumeSanitizer";

interface LinkedInSyncTabProps {
  master: MasterResumeView;
  activeVersion: MasterResumeVersionView;
  linkedinProfile: LinkedInProfileView | null;
  isUnlocked: boolean;
  accessToken: string | undefined;
  onProfileUpdated: (profile: LinkedInProfileView, isUnlocked: boolean) => void;
  onReverseSyncWin: (winBullet: string) => Promise<void>;
  onOpenUpgrade: () => void;
}

const PILLAR_META: Array<{
  key: keyof NonNullable<LinkedInProfileView["scoreBreakdown"]>;
  label: string;
  max: number;
}> = [
  { key: "headlineFit", label: "Headline Fit", max: 20 },
  { key: "aboutSummaryAlignment", label: "About ↔ Summary", max: 20 },
  { key: "experienceDescriptions", label: "Experience & Impact", max: 25 },
  { key: "titleDateParity", label: "Title & Date Parity", max: 20 },
  { key: "skillsAndAiOverlap", label: "Skills & AI Overlap", max: 15 },
];

export default function LinkedInSyncTab({
  master,
  activeVersion,
  linkedinProfile,
  isUnlocked,
  accessToken,
  onProfileUpdated,
  onReverseSyncWin,
  onOpenUpgrade,
}: LinkedInSyncTabProps) {
  const { design } = useTheme();
  const isPom = design === "pomegranate";

  const hasScored = Boolean(linkedinProfile && linkedinProfile.alignmentScore !== null);
  const [showImportForm, setShowImportForm] = useState(!hasScored);
  const [importSource, setImportSource] = useState<"pdf" | "paste">(
    linkedinProfile?.importSource || "paste"
  );
  const [headline, setHeadline] = useState(linkedinProfile?.headline || "");
  const [about, setAbout] = useState(linkedinProfile?.about || "");
  const [experienceText, setExperienceText] = useState(
    linkedinProfile?.experienceText || ""
  );
  const [pdfRawText, setPdfRawText] = useState("");
  const [uploadedPdfName, setUploadedPdfName] = useState<string | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [markingSynced, setMarkingSynced] = useState(false);
  const [pullingWin, setPullingWin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleLinkedInPdf = async (file: File) => {
    setError(null);
    if (!isPDFFile(file)) {
      setError("Please upload your LinkedIn Save-to-PDF (.pdf) file.");
      return;
    }
    const extracted = await extractTextFromPDF(file);
    if (!extracted.success || !extracted.text.trim()) {
      setError(
        extracted.error ||
          "Could not read that LinkedIn PDF. Try pasting your Headline, About, and Experience below."
      );
      return;
    }
    setPdfRawText(extracted.text);
    setImportSource("pdf");
    setUploadedPdfName(file.name);
  };

  const handleRunSync = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setIsSyncing(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch("/api/my-resume/linkedin/sync", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({
          versionId: activeVersion.id,
          importSource,
          headline: headline.trim() || undefined,
          about: about.trim() || undefined,
          experienceText: experienceText.trim() || undefined,
          rawText:
            importSource === "pdf" && pdfRawText.trim()
              ? pdfRawText.trim()
              : undefined,
          accessToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not score LinkedIn alignment.");
        return;
      }

      onProfileUpdated(data.linkedinProfile, Boolean(data.isUnlocked));
      setShowImportForm(false);
    } catch {
      setError("Network error while scoring LinkedIn alignment. Please try again.");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleMarkSynced = async () => {
    setMarkingSynced(true);
    setError(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch("/api/my-resume/linkedin/mark-synced", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({
          versionId: activeVersion.id,
          accessToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not update LinkedIn sync status.");
        return;
      }
      onProfileUpdated(data.linkedinProfile, isUnlocked);
    } catch {
      setError("Network error while marking LinkedIn synced.");
    } finally {
      setMarkingSynced(false);
    }
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const resumeBenchmarkScore =
    activeVersion.attachedMatchScore ??
    activeVersion.resumeStrengthScore ??
    linkedinProfile?.resumeScoreSnapshot ??
    null;

  const isOutOfSync =
    Boolean(linkedinProfile) && linkedinProfile?.syncStatus === "out_of_sync";
  const isSyncedWithActive =
    linkedinProfile?.lastSyncedVersionId === activeVersion.id;

  return (
    <div className="space-y-5">
      {/* Out-of-Sync Banner */}
      {isOutOfSync && (
        <div className="rounded-2xl border border-[#D97706]/40 bg-[#FEF3C7]/70 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-extrabold text-[#92400E]">
              LinkedIn is out of sync with {master.title} v{activeVersion.versionNumber}
            </p>
            <p className="text-xs text-[#92400E]/90">
              Re-score against v{activeVersion.versionNumber} or mark synced after copying your updated About & role descriptions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleRunSync()}
            disabled={isSyncing}
            className="px-3.5 py-1.5 rounded-full text-xs font-extrabold bg-[#92400E] text-white hover:opacity-90 disabled:opacity-50"
          >
            {isSyncing ? "Re-scoring..." : `Re-score vs. v${activeVersion.versionNumber}`}
          </button>
        </div>
      )}

      {/* Import / Update LinkedIn Card */}
      <div className="neo-box bg-[var(--design-surface)] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-[var(--design-ink)]">
              LinkedIn Profile Input
            </h2>
            <p className="text-xs text-[var(--design-ink-muted)] mt-0.5">
              Upload LinkedIn&apos;s official <strong>More → Save to PDF</strong> export or paste your Headline, About, and Experience.
            </p>
          </div>
          {hasScored && (
            <button
              type="button"
              onClick={() => setShowImportForm((v) => !v)}
              className="px-3 py-1.5 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)] text-[var(--design-ink)]"
            >
              {showImportForm ? "Hide Input" : "Update LinkedIn Input"}
            </button>
          )}
        </div>

        {showImportForm && (
          <form onSubmit={handleRunSync} className="space-y-4">
            {/* LinkedIn PDF Upload */}
            <div className="rounded-2xl border border-dashed border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/40 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[var(--design-ink)]">
                  Fastest: Upload LinkedIn &ldquo;Save to PDF&rdquo;
                </p>
                <p className="text-[11px] text-[var(--design-ink-muted)]">
                  {uploadedPdfName
                    ? `Loaded: ${uploadedPdfName} (${pdfRawText.length.toLocaleString()} chars)`
                    : "On your LinkedIn profile, click More → Save to PDF, then upload it here."}
                </p>
              </div>
              <label className="cursor-pointer px-3.5 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface)] text-[var(--design-ink)] hover:bg-[var(--design-surface-tint)]">
                Upload PDF
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleLinkedInPdf(f);
                  }}
                />
              </label>
            </div>

            {/* Or Structured Paste */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                  LinkedIn Headline
                </label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => {
                    setImportSource("paste");
                    setHeadline(e.target.value);
                  }}
                  placeholder="e.g. Senior Product Manager | Payments & Growth"
                  className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] px-3 py-2 text-sm text-[var(--design-ink)]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                  LinkedIn About Paragraph
                </label>
                <textarea
                  rows={3}
                  value={about}
                  onChange={(e) => {
                    setImportSource("paste");
                    setAbout(e.target.value);
                  }}
                  placeholder="Paste your current LinkedIn About section..."
                  className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] p-3 text-sm text-[var(--design-ink)]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                  LinkedIn Experience Section
                </label>
                <textarea
                  rows={5}
                  value={experienceText}
                  onChange={(e) => {
                    setImportSource("paste");
                    setExperienceText(e.target.value);
                  }}
                  placeholder="Paste your LinkedIn job titles, companies, dates, and role descriptions..."
                  className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] p-3 text-sm text-[var(--design-ink)]"
                />
              </div>
            </div>

            {error && (
              <p className="text-xs font-semibold text-red-600">{error}</p>
            )}

            <button
              type="submit"
              disabled={isSyncing}
              className={`neo-btn px-5 py-2.5 rounded-full text-xs sm:text-sm font-extrabold ${
                isPom
                  ? "bg-[#EA375D] text-white hover:bg-[#C9224A]"
                  : "bg-[#2B6B5A] text-white hover:bg-[#225648]"
              } disabled:opacity-50`}
            >
              {isSyncing
                ? "Scoring & Building Synced Drafts..."
                : `Score & Sync Against ${master.title} v${activeVersion.versionNumber}`}
            </button>
          </form>
        )}
      </div>

      {/* Results: Dual Score Comparison + 5-Pillar Audit + Synced Copy */}
      {hasScored && linkedinProfile && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Active Resume Score */}
            <div className="neo-box bg-[var(--design-surface)] p-5 flex items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--design-ink-muted)]">
                  Active Resume ({master.title} v{activeVersion.versionNumber})
                </span>
                <p className="text-3xl font-extrabold text-[var(--design-ink)] mt-1">
                  {resumeBenchmarkScore !== null ? `${resumeBenchmarkScore}/100` : "—"}
                </p>
                <p className="text-xs text-[var(--design-ink-muted)] mt-1">
                  {activeVersion.attachedMatchScore !== null
                    ? `ATS score from ${activeVersion.attachedJobTitle || "attached tailor"}`
                    : "Standalone resume clarity & impact score"}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-[var(--design-surface-tint)] text-[var(--design-ink)]">
                Source of Truth
              </span>
            </div>

            {/* LinkedIn Alignment Score */}
            <div className="neo-box bg-[var(--design-surface)] p-5 flex items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--design-ink-muted)]">
                  LinkedIn Alignment Score
                </span>
                <p className="text-3xl font-extrabold text-[var(--design-ink)] mt-1">
                  {linkedinProfile.alignmentScore}/100
                </p>
                <p className="text-xs text-[var(--design-ink-muted)] mt-1">
                  {isSyncedWithActive
                    ? `Synced with v${activeVersion.versionNumber}`
                    : "Compared against your active resume version"}
                </p>
              </div>
              <button
                type="button"
                onClick={handleMarkSynced}
                disabled={markingSynced || isSyncedWithActive}
                className={`px-3.5 py-2 rounded-full text-xs font-extrabold transition-colors ${
                  isSyncedWithActive
                    ? "bg-[#E6F7EF] text-[#125D44] cursor-default"
                    : "bg-[var(--design-surface-tint)] text-[var(--design-ink)] border border-[var(--design-border-soft)] hover:opacity-85"
                }`}
              >
                {isSyncedWithActive
                  ? "Synced ✓"
                  : markingSynced
                    ? "Saving..."
                    : `Mark Synced to v${activeVersion.versionNumber}`}
              </button>
            </div>
          </div>

          {/* 5-Pillar Breakdown & Drift Audit */}
          {linkedinProfile.scoreBreakdown && (
            <div className="neo-box bg-[var(--design-surface)] p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-[var(--design-ink)]">
                5-Pillar Alignment Breakdown
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                {PILLAR_META.map(({ key, label, max }) => {
                  const val = linkedinProfile.scoreBreakdown?.[key] ?? 0;
                  const pct = Math.round((val / max) * 100);
                  return (
                    <div
                      key={key}
                      className="rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/40 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-[var(--design-ink)]">
                        <span className="truncate">{label}</span>
                        <span>
                          {val}/{max}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-black/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 75
                              ? "bg-[#128C66]"
                              : pct >= 50
                                ? "bg-[#D97706]"
                                : "bg-[#DC2626]"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {linkedinProfile.driftItems.length > 0 && (
                <div className="pt-2 border-t border-[var(--design-border-soft)] space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--design-ink-muted)]">
                    Detected Drift ({linkedinProfile.driftItems.length})
                  </h4>
                  <ul className="space-y-1.5">
                    {linkedinProfile.driftItems.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs text-[var(--design-ink)]"
                      >
                        <span
                          className={`shrink-0 mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            item.severity === "high"
                              ? "bg-[#FEE2E2] text-[#991B1B]"
                              : item.severity === "medium"
                                ? "bg-[#FEF3C7] text-[#92400E]"
                                : "bg-[var(--design-surface-tint)] text-[var(--design-ink-muted)]"
                          }`}
                        >
                          {item.severity}
                        </span>
                        <span>{item.issue}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Synced LinkedIn Copy (Headline Free + About/Experience/Reverse-Sync Pass-Gated) */}
          {linkedinProfile.syncedDraft && (
            <div className="space-y-4">
              {/* Headline (Free) */}
              <div className="neo-box bg-[var(--design-surface)] p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold text-[var(--design-ink)]">
                      Synced LinkedIn Headline
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E6F7EF] text-[#125D44]">
                      Free Preview
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(linkedinProfile.syncedDraft!.headline, "headline")
                    }
                    className="px-3 py-1 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)] text-[var(--design-ink)]"
                  >
                    {copiedKey === "headline" ? "Copied ✓" : "Copy Headline"}
                  </button>
                </div>
                <p className="text-sm font-semibold text-[var(--design-ink)]">
                  {linkedinProfile.syncedDraft.headline}
                </p>
              </div>

              {/* About Paragraph */}
              <div className="neo-box bg-[var(--design-surface)] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[var(--design-ink)]">
                    Synced LinkedIn About Paragraph
                  </h3>
                  {linkedinProfile.syncedDraft.isLocked ? (
                    <button
                      type="button"
                      onClick={onOpenUpgrade}
                      className={`neo-btn px-3.5 py-1.5 rounded-full text-xs font-extrabold ${
                        isPom
                          ? "bg-[#EA375D] text-white"
                          : "bg-[#2B6B5A] text-white"
                      }`}
                    >
                      Unlock with All-Access Pass
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          linkedinProfile.syncedDraft!.aboutParagraph,
                          "about"
                        )
                      }
                      className="px-3 py-1 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)] text-[var(--design-ink)]"
                    >
                      {copiedKey === "about" ? "Copied ✓" : "Copy About"}
                    </button>
                  )}
                </div>
                <p
                  className={`text-sm whitespace-pre-wrap leading-relaxed ${
                    linkedinProfile.syncedDraft.isLocked
                      ? "text-[var(--design-ink-muted)] italic"
                      : "text-[var(--design-ink)]"
                  }`}
                >
                  {linkedinProfile.syncedDraft.aboutParagraph}
                </p>
              </div>

              {/* Role Experience Descriptions */}
              {linkedinProfile.syncedDraft.experienceDescriptions.length > 0 && (
                <div className="neo-box bg-[var(--design-surface)] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[var(--design-ink)]">
                      Synced LinkedIn Experience Descriptions (
                      {linkedinProfile.syncedDraft.experienceDescriptions.length} roles)
                    </h3>
                    {linkedinProfile.syncedDraft.isLocked && (
                      <button
                        type="button"
                        onClick={onOpenUpgrade}
                        className={`neo-btn px-3.5 py-1.5 rounded-full text-xs font-extrabold ${
                          isPom
                            ? "bg-[#EA375D] text-white"
                            : "bg-[#2B6B5A] text-white"
                        }`}
                      >
                        Unlock All Descriptions
                      </button>
                    )}
                  </div>

                  <div className="space-y-3">
                    {linkedinProfile.syncedDraft.experienceDescriptions.map(
                      (exp, idx) => (
                        <div
                          key={`${exp.roleTitle}-${idx}`}
                          className="rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/35 p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-extrabold text-[var(--design-ink)]">
                                {exp.roleTitle}
                                {exp.company ? ` · ${exp.company}` : ""}
                              </p>
                              {exp.dateRange && (
                                <p className="text-[11px] text-[var(--design-ink-muted)]">
                                  {exp.dateRange}
                                </p>
                              )}
                            </div>
                            {!exp.isLocked && (
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(exp.linkedinDescription, `exp-${idx}`)
                                }
                                className="px-2.5 py-1 rounded-full text-[11px] font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface)] text-[var(--design-ink)]"
                              >
                                {copiedKey === `exp-${idx}` ? "Copied ✓" : "Copy"}
                              </button>
                            )}
                          </div>
                          <p
                            className={`text-xs sm:text-sm whitespace-pre-wrap leading-relaxed ${
                              exp.isLocked
                                ? "text-[var(--design-ink-muted)] italic"
                                : "text-[var(--design-ink)]"
                            }`}
                          >
                            {exp.linkedinDescription}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Reverse Sync: Wins on LinkedIn missing from Resume */}
              {(linkedinProfile.syncedDraft.missingResumeWinsCount > 0 ||
                linkedinProfile.syncedDraft.missingResumeWins.length > 0) && (
                <div className="neo-box bg-[var(--design-surface)] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-extrabold text-[var(--design-ink)]">
                        LinkedIn Wins Missing From Your Resume (
                        {linkedinProfile.syncedDraft.missingResumeWinsCount})
                      </h3>
                      <p className="text-xs text-[var(--design-ink-muted)]">
                        Pull verified accomplishments from LinkedIn back into My Resume as v
                        {master.versions.length + 1}.
                      </p>
                    </div>
                    {linkedinProfile.syncedDraft.isLocked && (
                      <button
                        type="button"
                        onClick={onOpenUpgrade}
                        className="px-3.5 py-1.5 rounded-full text-xs font-extrabold bg-[var(--design-surface-tint)] text-[var(--design-ink)] border border-[var(--design-border-soft)]"
                      >
                        Unlock Reverse Sync 🔒
                      </button>
                    )}
                  </div>

                  {!linkedinProfile.syncedDraft.isLocked && (
                    <ul className="space-y-2">
                      {linkedinProfile.syncedDraft.missingResumeWins.map(
                        (win, idx) => (
                          <li
                            key={idx}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/35 px-3.5 py-2.5"
                          >
                            <span className="text-xs text-[var(--design-ink)] flex-1">
                              {win}
                            </span>
                            <button
                              type="button"
                              disabled={pullingWin === win}
                              onClick={async () => {
                                setPullingWin(win);
                                try {
                                  await onReverseSyncWin(win);
                                } finally {
                                  setPullingWin(null);
                                }
                              }}
                              className="px-3 py-1 rounded-full text-[11px] font-extrabold bg-[var(--design-ink)] text-white hover:opacity-90 disabled:opacity-50"
                            >
                              {pullingWin === win
                                ? "Adding..."
                                : `Add to v${master.versions.length + 1}`}
                            </button>
                          </li>
                        )
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
