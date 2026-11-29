"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/contexts/AuthContext";
import { useTheme } from "@/app/components/ThemeProvider";
import type {
  MasterResumeView,
  ResumeSourceType,
} from "@/app/utils/myResumeSanitizer";

interface SaveToMyResumeModalProps {
  isOpen: boolean;
  onClose: () => void;
  content: string;
  sourceType: ResumeSourceType;
  defaultLabel?: string;
  attachedResumeId?: string | null;
  attachedJobTitle?: string | null;
  attachedCompany?: string | null;
  attachedMatchScore?: number | null;
}

export default function SaveToMyResumeModal({
  isOpen,
  onClose,
  content,
  sourceType,
  defaultLabel,
  attachedResumeId,
  attachedJobTitle,
  attachedCompany,
  attachedMatchScore,
}: SaveToMyResumeModalProps) {
  const { user, session } = useAuth();
  const { design } = useTheme();
  const isPom = design === "pomegranate";

  const [masters, setMasters] = useState<MasterResumeView[]>([]);
  const [loadingMasters, setLoadingMasters] = useState(false);
  const [mode, setMode] = useState<"append" | "create">("create");
  const [selectedMasterId, setSelectedMasterId] = useState<string>("");
  const [newTitle, setNewTitle] = useState(
    attachedJobTitle ? `${attachedJobTitle} Resume` : "My Main Resume"
  );
  const [label, setLabel] = useState(
    defaultLabel ||
      (attachedJobTitle
        ? `${attachedJobTitle}${attachedCompany ? ` (${attachedCompany})` : ""}`
        : sourceType === "futureproof"
          ? "Futureproof AI Upgrade"
          : "Tailored Iteration")
  );
  const [setAsDefault, setSetAsDefault] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState<{
    title: string;
    versionNumber: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !user || !session?.access_token) return;
    setSavedSuccess(null);
    setError(null);
    setLoadingMasters(true);
    fetch("/api/my-resume", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((r) => r.json())
      .then((data) => {
        const list = (data?.masterResumes || []) as MasterResumeView[];
        setMasters(list);
        if (list.length > 0) {
          setMode("append");
          const def = list.find((m) => m.isDefault) || list[0];
          setSelectedMasterId(def.id);
        } else {
          setMode("create");
        }
      })
      .catch(() => {
        setMasters([]);
        setMode("create");
      })
      .finally(() => setLoadingMasters(false));
  }, [isOpen, user, session?.access_token]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) {
      setError("Please sign in to save to My Resume.");
      return;
    }
    if (content.trim().length < 80) {
      setError("Resume content is too short to save.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (mode === "append" && selectedMasterId) {
        const res = await fetch(
          `/api/my-resume/${encodeURIComponent(selectedMasterId)}/versions`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({
              content,
              sourceType,
              label: label.trim() || undefined,
              setAsDefault,
              attachedResumeId: attachedResumeId || null,
              attachedJobTitle: attachedJobTitle || null,
              attachedCompany: attachedCompany || null,
              attachedMatchScore: attachedMatchScore ?? null,
            }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data?.error || "Failed to append version.");
          return;
        }
        const target = masters.find((m) => m.id === selectedMasterId);
        setSavedSuccess({
          title: target?.title || "My Resume",
          versionNumber: data.version.versionNumber,
        });
      } else {
        const res = await fetch("/api/my-resume", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            title: newTitle.trim() || "My Main Resume",
            content,
            sourceType,
            label: label.trim() || undefined,
            setAsDefault,
            attachedResumeId: attachedResumeId || null,
            attachedJobTitle: attachedJobTitle || null,
            attachedCompany: attachedCompany || null,
            attachedMatchScore: attachedMatchScore ?? null,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data?.error || "Failed to create main resume.");
          return;
        }
        setSavedSuccess({
          title: data.masterResume.title,
          versionNumber: 1,
        });
      }
    } catch {
      setError("Network error while saving to My Resume.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Save to My Resume"
    >
      <div className="neo-box bg-[var(--design-surface)] w-full max-w-lg p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-[var(--design-ink)]">
            Save to My Resume
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-bold text-[var(--design-ink-muted)] hover:text-[var(--design-ink)]"
          >
            Close ✕
          </button>
        </div>

        {savedSuccess ? (
          <div className="space-y-4 py-2">
            <div className="rounded-2xl bg-[#E6F7EF] border border-[#128C66]/30 p-4 text-xs text-[#125D44] space-y-1">
              <p className="font-extrabold">
                Saved as {savedSuccess.title} — v{savedSuccess.versionNumber}!
              </p>
              <p>
                {setAsDefault
                  ? "Pinned as your Default Resume across Tailor & Futureproof."
                  : "Saved cleanly in your My Resume version history."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/resume"
                className={`neo-btn px-4 py-2 rounded-full text-xs font-extrabold ${
                  isPom
                    ? "bg-[#EA375D] text-white"
                    : "bg-[#2B6B5A] text-white"
                }`}
              >
                Open My Resume →
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full text-xs font-bold text-[var(--design-ink-muted)]"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {attachedJobTitle && (
              <div className="rounded-xl bg-[var(--design-surface-tint)]/60 border border-[var(--design-border-soft)] px-3.5 py-2 text-xs text-[var(--design-ink)]">
                Attached tailoring job:{" "}
                <strong>
                  {attachedJobTitle}
                  {attachedCompany ? ` · ${attachedCompany}` : ""}
                </strong>
                {typeof attachedMatchScore === "number"
                  ? ` (${attachedMatchScore}% match)`
                  : ""}
              </div>
            )}

            {loadingMasters ? (
              <p className="text-xs text-[var(--design-ink-muted)]">
                Loading your Main Resumes...
              </p>
            ) : (
              <>
                {masters.length > 0 && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMode("append")}
                      className={`flex-1 py-2 rounded-xl text-xs font-bold border ${
                        mode === "append"
                          ? "bg-[var(--design-ink)] text-white border-[var(--design-ink)]"
                          : "bg-[var(--design-surface-tint)] text-[var(--design-ink)] border-[var(--design-border-soft)]"
                      }`}
                    >
                      Add Version to Existing
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("create")}
                      className={`flex-1 py-2 rounded-xl text-xs font-bold border ${
                        mode === "create"
                          ? "bg-[var(--design-ink)] text-white border-[var(--design-ink)]"
                          : "bg-[var(--design-surface-tint)] text-[var(--design-ink)] border-[var(--design-border-soft)]"
                      }`}
                    >
                      Create New Main Resume
                    </button>
                  </div>
                )}

                {mode === "append" && masters.length > 0 ? (
                  <div>
                    <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                      Target Main Resume
                    </label>
                    <select
                      value={selectedMasterId}
                      onChange={(e) => setSelectedMasterId(e.target.value)}
                      className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] px-3 py-2 text-sm text-[var(--design-ink)]"
                    >
                      {masters.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.isDefault ? "★ " : ""}
                          {m.title} ({m.versions.length}{" "}
                          {m.versions.length === 1 ? "version" : "versions"})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                      New Main Resume Name
                    </label>
                    <input
                      type="text"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="e.g. Senior PM Resume"
                      className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] px-3 py-2 text-sm text-[var(--design-ink)]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                    Iteration Label
                  </label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Stripe Senior PM Tailor"
                    className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] px-3 py-2 text-sm text-[var(--design-ink)]"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--design-ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setAsDefault}
                    onChange={(e) => setSetAsDefault(e.target.checked)}
                  />
                  Pin as my Default Resume for Tailor &amp; Futureproof
                </label>
              </>
            )}

            {error && (
              <p className="text-xs font-semibold text-red-600">{error}</p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving || loadingMasters}
                className={`neo-btn px-5 py-2 rounded-full text-xs font-extrabold ${
                  isPom
                    ? "bg-[#EA375D] text-white"
                    : "bg-[#2B6B5A] text-white"
                } disabled:opacity-50`}
              >
                {saving ? "Saving..." : "Save to My Resume"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full text-xs font-bold text-[var(--design-ink-muted)]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
