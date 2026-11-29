"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useTheme } from "@/app/components/ThemeProvider";
import { computeLineDiff } from "@/app/utils/textDiff";
import {
  downloadResumeAsMarkdown,
  downloadResumeAsPdf,
} from "@/app/utils/resumeDownload";
import type {
  MasterResumeVersionView,
  MasterResumeView,
  ResumeSourceType,
} from "@/app/utils/myResumeSanitizer";

interface VersionHistoryTabProps {
  master: MasterResumeView;
  activeVersion: MasterResumeVersionView;
  isUnlocked: boolean;
  onSelectVersion: (versionId: string) => void;
  onSaveNewVersion: (params: {
    content: string;
    label: string;
    setAsDefault: boolean;
  }) => Promise<void>;
  onOpenUpgrade: () => void;
}

const SOURCE_LABELS: Record<ResumeSourceType, { label: string; colorClass: string }> = {
  upload: {
    label: "Uploaded",
    colorClass: "bg-[var(--design-surface-tint)] text-[var(--design-ink)]",
  },
  manual_edit: {
    label: "Edited",
    colorClass: "bg-[#EEF2FF] text-[#3730A3]",
  },
  tailor: {
    label: "Tailored",
    colorClass: "bg-[#E6F7EF] text-[#125D44]",
  },
  futureproof: {
    label: "Futureproof AI",
    colorClass: "bg-[#FEF3C7] text-[#92400E]",
  },
  linkedin_sync: {
    label: "LinkedIn Sync",
    colorClass: "bg-[#E0F2FE] text-[#075985]",
  },
};

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

export default function VersionHistoryTab({
  master,
  activeVersion,
  isUnlocked,
  onSelectVersion,
  onSaveNewVersion,
  onOpenUpgrade,
}: VersionHistoryTabProps) {
  const { design } = useTheme();
  const isPom = design === "pomegranate";

  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(activeVersion.content);
  const [editLabel, setEditLabel] = useState("");
  const [editSetDefault, setEditSetDefault] = useState(master.isDefault);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [showDiff, setShowDiff] = useState(false);
  const [compareVersionId, setCompareVersionId] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const sortedDesc = useMemo(
    () => [...master.versions].sort((a, b) => b.versionNumber - a.versionNumber),
    [master.versions]
  );

  const otherVersions = useMemo(
    () => sortedDesc.filter((v) => v.id !== activeVersion.id),
    [sortedDesc, activeVersion.id]
  );

  const compareVersion = useMemo(() => {
    if (compareVersionId) {
      const found = otherVersions.find((v) => v.id === compareVersionId);
      if (found) return found;
    }
    // Default compare target: immediate previous version
    const previous = otherVersions.find(
      (v) => v.versionNumber < activeVersion.versionNumber
    );
    return previous || otherVersions[0] || null;
  }, [compareVersionId, otherVersions, activeVersion.versionNumber]);

  const diffEntries = useMemo(() => {
    if (!showDiff || !compareVersion) return [];
    return computeLineDiff(compareVersion.content, activeVersion.content);
  }, [showDiff, compareVersion, activeVersion.content]);

  const startEditing = () => {
    setEditContent(activeVersion.content);
    setEditLabel(`Edit from v${activeVersion.versionNumber}`);
    setEditSetDefault(master.isDefault);
    setEditError(null);
    setShowDiff(false);
    setIsEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editContent.trim().length < 80) {
      setEditError("Resume content must be at least 80 characters.");
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await onSaveNewVersion({
        content: editContent.trim(),
        label: editLabel.trim() || `Version ${master.versions.length + 1}`,
        setAsDefault: editSetDefault,
      });
      setIsEditing(false);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Failed to save new version."
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeVersion.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handlePdfDownload = async () => {
    if (!isUnlocked) {
      onOpenUpgrade();
      return;
    }
    setDownloadingPdf(true);
    try {
      const safeName = `${master.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-v${activeVersion.versionNumber}.pdf`;
      await downloadResumeAsPdf(activeVersion.content, safeName);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleMdDownload = () => {
    const safeName = `${master.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-v${activeVersion.versionNumber}.md`;
    downloadResumeAsMarkdown(activeVersion.content, safeName);
  };

  const sourceMeta = SOURCE_LABELS[activeVersion.sourceType] || SOURCE_LABELS.upload;

  return (
    <div className="space-y-5">
      {/* Version Timeline Strip */}
      <div className="neo-box bg-[var(--design-surface)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[var(--design-ink)]">
              Version History ({master.versions.length}{" "}
              {master.versions.length === 1 ? "iteration" : "iterations"})
            </h2>
            <p className="text-xs text-[var(--design-ink-muted)] mt-0.5">
              Click any previous iteration to inspect it, compare changes, or launch Tailor & Futureproof.
            </p>
          </div>
          {otherVersions.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setShowDiff((prev) => !prev);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                showDiff
                  ? isPom
                    ? "bg-[#3A0C22] text-white border-[#3A0C22]"
                    : "bg-[#2B6B5A] text-white border-[#2B6B5A]"
                  : "bg-[var(--design-surface-tint)] text-[var(--design-ink)] border-[var(--design-border-soft)] hover:opacity-90"
              }`}
            >
              {showDiff ? "Hide Diff" : "Compare Diff"}
            </button>
          )}
        </div>

        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {sortedDesc.map((v) => {
            const isSelected = v.id === activeVersion.id;
            const isLatest = v.versionNumber === sortedDesc[0].versionNumber;
            const src = SOURCE_LABELS[v.sourceType] || SOURCE_LABELS.upload;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  onSelectVersion(v.id);
                }}
                className={`shrink-0 text-left rounded-2xl px-3.5 py-2.5 border transition-all min-w-[190px] max-w-[240px] ${
                  isSelected
                    ? isPom
                      ? "bg-[#FFF4F6] border-[2px] border-[#EA375D] shadow-[0_3px_0_#3A0C22]"
                      : "bg-[#E5EFEA] border-[1.5px] border-[#2B6B5A]"
                    : "bg-[var(--design-surface)] border-[var(--design-border-soft)] hover:bg-[var(--design-surface-tint)]/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[var(--design-ink)]">
                    v{v.versionNumber}
                    {isLatest ? " · Latest" : ""}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${src.colorClass}`}
                  >
                    {src.label}
                  </span>
                </div>
                <p className="text-xs font-semibold text-[var(--design-ink)] truncate mt-1">
                  {v.attachedJobTitle
                    ? `${v.attachedJobTitle}${v.attachedCompany ? ` · ${v.attachedCompany}` : ""}`
                    : v.label || `Version ${v.versionNumber}`}
                </p>
                <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-[var(--design-ink-muted)]">
                  <span>{formatShortDate(v.createdAt)}</span>
                  {typeof v.attachedMatchScore === "number" && (
                    <span className="font-bold text-[var(--design-success)]">
                      {v.attachedMatchScore}% match
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Version Action Bar + Viewer / Editor / Diff */}
      <div className="neo-box bg-[var(--design-surface)] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--design-border-soft)]">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-extrabold text-[var(--design-ink)]">
                {master.title} — v{activeVersion.versionNumber}
              </span>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${sourceMeta.colorClass}`}
              >
                {sourceMeta.label}
              </span>
              {activeVersion.label && (
                <span className="text-xs text-[var(--design-ink-muted)]">
                  · {activeVersion.label}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--design-ink-muted)]">
              {activeVersion.attachedJobTitle ? (
                <span>
                  Attached tailoring job:{" "}
                  <strong className="text-[var(--design-ink)]">
                    {activeVersion.attachedJobTitle}
                    {activeVersion.attachedCompany
                      ? ` at ${activeVersion.attachedCompany}`
                      : ""}
                  </strong>
                  {typeof activeVersion.attachedMatchScore === "number"
                    ? ` (${activeVersion.attachedMatchScore}% ATS match)`
                    : ""}
                  {activeVersion.attachedResumeId && (
                    <>
                      {" · "}
                      <Link
                        href={`/resume/${activeVersion.attachedResumeId}`}
                        className="underline font-semibold text-[var(--design-accent)] hover:opacity-80"
                      >
                        View tailor run
                      </Link>
                    </>
                  )}
                </span>
              ) : (
                <span>Base master version · Not attached to a single job</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/?useDefault=1&versionId=${encodeURIComponent(activeVersion.id)}`}
              className={`neo-btn px-3.5 py-2 rounded-full text-xs font-extrabold ${
                isPom
                  ? "bg-[#EA375D] text-white hover:bg-[#C9224A]"
                  : "bg-[#2B6B5A] text-white hover:bg-[#225648]"
              }`}
            >
              Tailor this version
            </Link>
            <Link
              href={`/futureproof?useDefault=1&versionId=${encodeURIComponent(activeVersion.id)}`}
              className="neo-btn px-3.5 py-2 rounded-full text-xs font-bold bg-[var(--design-surface-tint)] text-[var(--design-ink)]"
            >
              Futureproof AI
            </Link>
            {!isEditing && (
              <button
                type="button"
                onClick={startEditing}
                className="px-3 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface)] text-[var(--design-ink)] hover:bg-[var(--design-surface-tint)]"
              >
                Edit as v{master.versions.length + 1}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface)] text-[var(--design-ink)] hover:bg-[var(--design-surface-tint)]"
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
            <button
              type="button"
              onClick={handlePdfDownload}
              disabled={downloadingPdf}
              className="px-3 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface)] text-[var(--design-ink)] hover:bg-[var(--design-surface-tint)] disabled:opacity-50"
            >
              {downloadingPdf
                ? "Exporting..."
                : isUnlocked
                  ? "PDF"
                  : "PDF 🔒"}
            </button>
            <button
              type="button"
              onClick={handleMdDownload}
              className="px-3 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface)] text-[var(--design-ink)] hover:bg-[var(--design-surface-tint)]"
            >
              .MD
            </button>
          </div>
        </div>

        {/* Optional Diff Viewer */}
        {showDiff && compareVersion && !isEditing && (
          <div className="rounded-2xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[var(--design-ink)]">
                Comparing <span className="underline">v{compareVersion.versionNumber}</span> →{" "}
                <span className="underline">v{activeVersion.versionNumber}</span>
              </div>
              <select
                aria-label="Compare against version"
                value={compareVersion.id}
                onChange={(e) => setCompareVersionId(e.target.value)}
                className="text-xs font-semibold rounded-lg border border-[var(--design-border-soft)] bg-[var(--design-surface)] text-[var(--design-ink)] px-2.5 py-1"
              >
                {otherVersions.map((v) => (
                  <option key={v.id} value={v.id}>
                    Compare against v{v.versionNumber}
                    {v.label ? ` (${v.label})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="max-h-[420px] overflow-y-auto rounded-xl bg-[var(--design-surface)] border border-[var(--design-border-soft)] p-3 text-xs leading-relaxed space-y-0.5">
              {diffEntries.map((entry, idx) => (
                <div
                  key={idx}
                  className={`px-2 py-0.5 rounded whitespace-pre-wrap break-words ${
                    entry.type === "added"
                      ? "bg-[#E6F7EF] text-[#0F5132]"
                      : entry.type === "removed"
                        ? "bg-[#FEE2E2] text-[#991B1B] line-through"
                        : "text-[var(--design-ink-muted)]"
                  }`}
                >
                  <span className="inline-block w-4 select-none font-bold">
                    {entry.type === "added"
                      ? "+"
                      : entry.type === "removed"
                        ? "-"
                        : " "}
                  </span>
                  {entry.text || " "}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Inline Editor OR Clean Viewer */}
        {isEditing ? (
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                  Iteration Label (optional)
                </label>
                <input
                  type="text"
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  placeholder="e.g. Sharpened Q4 metrics"
                  className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] px-3 py-2 text-sm text-[var(--design-ink)]"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--design-ink)] sm:pt-6 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editSetDefault}
                  onChange={(e) => setEditSetDefault(e.target.checked)}
                  className="rounded"
                />
                Pin this new version as my Default Resume
              </label>
            </div>

            <textarea
              rows={16}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="w-full rounded-2xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] p-4 text-sm leading-relaxed text-[var(--design-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--design-accent)]"
            />

            {editError && (
              <p className="text-xs font-semibold text-red-600">{editError}</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingEdit}
                className={`neo-btn px-4 py-2 rounded-full text-xs font-extrabold ${
                  isPom
                    ? "bg-[#EA375D] text-white"
                    : "bg-[#2B6B5A] text-white"
                } disabled:opacity-50`}
              >
                {savingEdit
                  ? "Saving..."
                  : `Save as v${master.versions.length + 1}`}
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-4 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] text-[var(--design-ink-muted)] hover:text-[var(--design-ink)]"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-2xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/30 p-4 sm:p-6">
            <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-[var(--design-ink)]">
              {activeVersion.content}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
