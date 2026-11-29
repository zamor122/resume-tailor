"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/contexts/AuthContext";
import { useTheme } from "@/app/components/ThemeProvider";
import AuthModal from "@/app/components/AuthModal";
import TierSelectionModal from "@/app/components/TierSelectionModal";
import { extractTextFromPDF, isPDFFile } from "@/app/utils/pdfExtractor";
import VersionHistoryTab from "./components/VersionHistoryTab";
import LinkedInSyncTab from "./components/LinkedInSyncTab";
import type {
  LinkedInProfileView,
  MasterResumeView,
  MyResumeWorkspaceResponse,
} from "@/app/utils/myResumeSanitizer";

export default function MyResumeClient() {
  const { user, session, loading: authLoading } = useAuth();
  const { design } = useTheme();
  const isPom = design === "pomegranate";

  const [workspace, setWorkspace] = useState<MyResumeWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedMasterId, setSelectedMasterId] = useState<string | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"versions" | "linkedin">("versions");

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showTierModal, setShowTierModal] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);

  // Create New Main Resume form state
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newSetDefault, setNewSetDefault] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  const [settingDefault, setSettingDefault] = useState(false);

  const accessToken = session?.access_token;

  const loadWorkspace = useCallback(async () => {
    if (!user || !accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/my-resume", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not load My Resume.");
        return;
      }
      const typed = data as MyResumeWorkspaceResponse;
      setWorkspace(typed);

      const defaultOrFirst =
        typed.masterResumes.find((m) => m.id === selectedMasterId) ||
        typed.masterResumes.find((m) => m.isDefault) ||
        typed.masterResumes[0] ||
        null;

      if (defaultOrFirst) {
        setSelectedMasterId(defaultOrFirst.id);
        const matchingVer =
          defaultOrFirst.versions.find((v) => v.id === selectedVersionId) ||
          defaultOrFirst.versions.find(
            (v) => v.id === defaultOrFirst.activeVersionId
          ) ||
          defaultOrFirst.versions[defaultOrFirst.versions.length - 1] ||
          null;
        setSelectedVersionId(matchingVer?.id || null);
      } else {
        setSelectedMasterId(null);
        setSelectedVersionId(null);
      }
    } catch {
      setError("Network error while loading My Resume.");
    } finally {
      setLoading(false);
    }
  }, [user, accessToken, selectedMasterId, selectedVersionId]);

  useEffect(() => {
    if (!authLoading && user && accessToken) {
      loadWorkspace();
    }
  }, [authLoading, user, accessToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeMaster: MasterResumeView | null = useMemo(() => {
    if (!workspace || workspace.masterResumes.length === 0) return null;
    return (
      workspace.masterResumes.find((m) => m.id === selectedMasterId) ||
      workspace.masterResumes.find((m) => m.isDefault) ||
      workspace.masterResumes[0]
    );
  }, [workspace, selectedMasterId]);

  const activeVersion = useMemo(() => {
    if (!activeMaster || activeMaster.versions.length === 0) return null;
    return (
      activeMaster.versions.find((v) => v.id === selectedVersionId) ||
      activeMaster.versions.find((v) => v.id === activeMaster.activeVersionId) ||
      activeMaster.versions[activeMaster.versions.length - 1]
    );
  }, [activeMaster, selectedVersionId]);

  const handleFileUpload = async (file: File) => {
    setCreateErr(null);
    try {
      if (isPDFFile(file)) {
        const extracted = await extractTextFromPDF(file);
        if (!extracted.success || !extracted.text.trim()) {
          setCreateErr(
            extracted.error || "Could not extract text from PDF. Please paste instead."
          );
          return;
        }
        setNewContent(extracted.text);
      } else {
        const text = await file.text();
        setNewContent(text);
      }
      setUploadedFileName(file.name);
      if (!newTitle.trim()) {
        setNewTitle(file.name.replace(/\.(pdf|txt|md)$/i, "").slice(0, 60));
      }
    } catch {
      setCreateErr("Could not read that file. Please paste your resume text.");
    }
  };

  const handleCreateMainResume = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    if (newContent.trim().length < 80) {
      setCreateErr("Please paste or upload your resume (at least 80 characters).");
      return;
    }
    setCreating(true);
    setCreateErr(null);
    try {
      const res = await fetch("/api/my-resume", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          title: newTitle.trim() || "My Main Resume",
          content: newContent.trim(),
          sourceType: "upload",
          label: uploadedFileName ? `Uploaded (${uploadedFileName})` : "Base Master",
          setAsDefault: newSetDefault,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateErr(data?.error || "Failed to save resume.");
        return;
      }
      const created = data.masterResume as MasterResumeView;
      setSelectedMasterId(created.id);
      setSelectedVersionId(created.activeVersionId);
      setNewTitle("");
      setNewContent("");
      setUploadedFileName(null);
      setShowNewModal(false);
      await loadWorkspace();
    } catch {
      setCreateErr("Network error while creating main resume.");
    } finally {
      setCreating(false);
    }
  };

  const handleSetAsDefault = async (masterId: string, versionId?: string) => {
    if (!accessToken) return;
    setSettingDefault(true);
    setError(null);
    try {
      const res = await fetch(`/api/my-resume/${encodeURIComponent(masterId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          isDefault: true,
          ...(versionId ? { activeVersionId: versionId } : {}),
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setError(d?.error || "Could not update default resume.");
        return;
      }
      await loadWorkspace();
    } finally {
      setSettingDefault(false);
    }
  };

  const handleDeleteMaster = async (masterId: string) => {
    if (!accessToken) return;
    if (!window.confirm("Delete this Main Resume and all of its saved iterations?")) {
      return;
    }
    const res = await fetch(`/api/my-resume/${encodeURIComponent(masterId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      setSelectedMasterId(null);
      setSelectedVersionId(null);
      await loadWorkspace();
    }
  };

  const handleSaveNewVersion = async (params: {
    content: string;
    label: string;
    setAsDefault: boolean;
    sourceType?: "manual_edit" | "linkedin_sync";
  }) => {
    if (!accessToken || !activeMaster) return;
    const res = await fetch(
      `/api/my-resume/${encodeURIComponent(activeMaster.id)}/versions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          content: params.content,
          sourceType: params.sourceType || "manual_edit",
          label: params.label,
          setAsDefault: params.setAsDefault,
        }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || "Failed to save new version.");
    }
    setSelectedVersionId(data.version.id);
    await loadWorkspace();
  };

  const handleReverseSyncWin = async (winBullet: string) => {
    if (!activeVersion) return;
    const updatedContent = `${activeVersion.content.trim()}\n\nADDITIONAL HIGHLIGHTS (SYNCED FROM LINKEDIN)\n- ${winBullet}`;
    await handleSaveNewVersion({
      content: updatedContent,
      label: "Synced win from LinkedIn",
      setAsDefault: activeMaster?.isDefault ?? true,
      sourceType: "linkedin_sync",
    });
    setActiveTab("versions");
  };

  const handleLinkedInProfileUpdated = (
    profile: LinkedInProfileView,
    isUnlocked: boolean
  ) => {
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            linkedinProfile: profile,
            isUnlocked,
          }
        : prev
    );
  };

  // Signed-out landing state
  if (!authLoading && !user) {
    return (
      <main className="min-h-[calc(100vh-4rem)] pb-24 md:pb-16">
        <div className="max-w-4xl mx-auto px-4 pt-10 sm:pt-14 space-y-8">
          <div className="neo-box bg-[var(--design-surface)] p-6 sm:p-10 text-center space-y-5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide bg-[var(--design-surface-tint)] text-[var(--design-ink)]">
              Service #3 · Default Vault & LinkedIn Sync
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--design-ink)]">
              My Resume — One Default Source of Truth
            </h1>
            <p className="text-sm sm:text-base text-[var(--design-ink-muted)] max-w-2xl mx-auto leading-relaxed">
              Keep your main resume versions and previous iterations in one clean hub. Pin your Default Resume so Tailor and Futureproof load it automatically, see which job each version belongs to, and score &amp; sync your LinkedIn About and Experience.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-2">
              {[
                {
                  title: "Default Resume Auto-Load",
                  desc: "Pin any main version once — Tailor and Futureproof load it automatically.",
                },
                {
                  title: "Clear Version & Job Lineage",
                  desc: "See v1 → v2 → v3 diffs and the exact tailoring job attached to every iteration.",
                },
                {
                  title: "LinkedIn Score & Sync",
                  desc: "Score Resume vs. LinkedIn (0–100) and keep your Headline, About & roles in sync.",
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="rounded-2xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/45 p-4 space-y-1"
                >
                  <p className="text-xs font-extrabold text-[var(--design-ink)]">
                    {card.title}
                  </p>
                  <p className="text-xs text-[var(--design-ink-muted)] leading-relaxed">
                    {card.desc}
                  </p>
                </div>
              ))}
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className={`neo-btn px-6 py-3 rounded-full text-sm font-extrabold ${
                  isPom
                    ? "bg-[#EA375D] text-white hover:bg-[#C9224A]"
                    : "bg-[#2B6B5A] text-white hover:bg-[#225648]"
                }`}
              >
                Sign In Free to Set Up My Resume
              </button>
              <Link
                href="/"
                className="px-5 py-3 rounded-full text-sm font-bold border border-[var(--design-border-soft)] text-[var(--design-ink)] hover:bg-[var(--design-surface-tint)]"
              >
                Try Resume Tailor First
              </Link>
            </div>
          </div>
        </div>

        <AuthModal
          isOpen={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onSuccess={() => setShowAuthModal(false)}
        />
      </main>
    );
  }

  const syncChip = (() => {
    const st = workspace?.linkedinProfile?.syncStatus || "not_connected";
    if (st === "synced" && workspace?.linkedinProfile?.lastSyncedVersionId === activeVersion?.id) {
      return {
        label: `LinkedIn Synced (v${activeVersion?.versionNumber})`,
        cls: "bg-[#E6F7EF] text-[#125D44]",
      };
    }
    if (st === "out_of_sync") {
      return {
        label: "LinkedIn Out of Sync",
        cls: "bg-[#FEF3C7] text-[#92400E]",
      };
    }
    return {
      label: "Connect LinkedIn to Score",
      cls: "bg-[var(--design-surface-tint)] text-[var(--design-ink-muted)]",
    };
  })();

  const isSelectedVersionTheGlobalDefault = Boolean(
    activeMaster?.isDefault && activeMaster.activeVersionId === activeVersion?.id
  );

  return (
    <main className="min-h-[calc(100vh-4rem)] pb-24 md:pb-16">
      <div className="max-w-5xl mx-auto px-4 pt-6 sm:pt-8 space-y-5">
        {/* Page Heading + Create Button */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--design-ink)]">
              My Resume
            </h1>
            <p className="text-xs sm:text-sm text-[var(--design-ink-muted)] mt-0.5">
              Your main resume versions, default selection, attached tailoring jobs, and LinkedIn alignment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className={`neo-btn px-4 py-2 rounded-full text-xs sm:text-sm font-extrabold ${
              isPom
                ? "bg-[#EA375D] text-white hover:bg-[#C9224A]"
                : "bg-[#2B6B5A] text-white hover:bg-[#225648]"
            }`}
          >
            + New Main Resume
          </button>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {loading && !workspace ? (
          <div className="neo-box bg-[var(--design-surface)] p-10 text-center text-sm font-semibold text-[var(--design-ink-muted)]">
            Loading your resume vault...
          </div>
        ) : !activeMaster || !activeVersion ? (
          /* Empty State: Onboarding Create Form */
          <div className="neo-box bg-[var(--design-surface)] p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--design-ink)]">
                Set Up Your First Default Resume
              </h2>
              <p className="text-xs sm:text-sm text-[var(--design-ink-muted)] mt-1">
                Upload a PDF or paste your current resume below. Once saved, Tailor and Futureproof will load it automatically.
              </p>
            </div>
            <form onSubmit={handleCreateMainResume} className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                    Main Resume Name
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Senior Product Manager"
                    className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] px-3 py-2 text-sm text-[var(--design-ink)]"
                  />
                </div>
                <label className="cursor-pointer px-4 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)] text-[var(--design-ink)] hover:opacity-90">
                  {uploadedFileName ? `Loaded: ${uploadedFileName}` : "Upload PDF / TXT"}
                  <input
                    type="file"
                    accept="application/pdf,.pdf,.txt,.md"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                    }}
                  />
                </label>
              </div>

              <textarea
                rows={12}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Paste your resume text here..."
                className="w-full rounded-2xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] p-4 text-sm leading-relaxed text-[var(--design-ink)]"
              />

              {createErr && (
                <p className="text-xs font-semibold text-red-600">{createErr}</p>
              )}

              <button
                type="submit"
                disabled={creating}
                className={`neo-btn px-6 py-2.5 rounded-full text-sm font-extrabold ${
                  isPom
                    ? "bg-[#EA375D] text-white"
                    : "bg-[#2B6B5A] text-white"
                } disabled:opacity-50`}
              >
                {creating ? "Saving..." : "Save & Set as Default Resume"}
              </button>
            </form>
          </div>
        ) : (
          <>
            {/* Always-Visible Active Context Header */}
            <div className="neo-box bg-[var(--design-surface)] p-4 sm:p-5 space-y-4">
              {/* Main Resume Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {workspace!.masterResumes.map((m) => {
                    const isActive = m.id === activeMaster.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedMasterId(m.id);
                          setSelectedVersionId(
                            m.activeVersionId ||
                              m.versions[m.versions.length - 1]?.id ||
                              null
                          );
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-colors ${
                          isActive
                            ? isPom
                              ? "bg-[#3A0C22] text-white"
                              : "bg-[#2B6B5A] text-white"
                            : "bg-[var(--design-surface-tint)] text-[var(--design-ink)] hover:opacity-85"
                        }`}
                      >
                        {m.isDefault ? "★ " : ""}
                        {m.title}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteMaster(activeMaster.id)}
                  className="text-xs font-semibold text-[var(--design-ink-muted)] hover:text-red-600"
                >
                  Delete
                </button>
              </div>

              {/* Active Version Identity Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--design-border-soft)]">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-full font-extrabold bg-[var(--design-ink)] text-white">
                    Viewing v{activeVersion.versionNumber}
                  </span>

                  {isSelectedVersionTheGlobalDefault ? (
                    <span className="px-2.5 py-1 rounded-full font-extrabold bg-[#E6F7EF] text-[#125D44]">
                      ★ Default Resume
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={settingDefault}
                      onClick={() =>
                        handleSetAsDefault(activeMaster.id, activeVersion.id)
                      }
                      className="px-2.5 py-1 rounded-full font-extrabold border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)] text-[var(--design-ink)] hover:opacity-85 disabled:opacity-50"
                    >
                      {settingDefault
                        ? "Pinning..."
                        : `Set v${activeVersion.versionNumber} as Default`}
                    </button>
                  )}

                  <span className="px-2.5 py-1 rounded-full font-semibold bg-[var(--design-surface-tint)] text-[var(--design-ink)]">
                    {activeVersion.attachedJobTitle
                      ? `Job: ${activeVersion.attachedJobTitle}${
                          activeVersion.attachedCompany
                            ? ` · ${activeVersion.attachedCompany}`
                            : ""
                        }`
                      : "Base Master"}
                  </span>

                  <button
                    type="button"
                    onClick={() => setActiveTab("linkedin")}
                    className={`px-2.5 py-1 rounded-full font-bold ${syncChip.cls}`}
                  >
                    {syncChip.label}
                  </button>
                </div>

                {/* 2 Primary Workspace Tabs */}
                <div className="inline-flex rounded-full p-1 bg-[var(--design-surface-tint)] border border-[var(--design-border-soft)]">
                  <button
                    type="button"
                    onClick={() => setActiveTab("versions")}
                    className={`px-3.5 py-1 rounded-full text-xs font-extrabold transition-colors ${
                      activeTab === "versions"
                        ? "bg-[var(--design-surface)] text-[var(--design-ink)] shadow-sm"
                        : "text-[var(--design-ink-muted)]"
                    }`}
                  >
                    Versions &amp; Viewer
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("linkedin")}
                    className={`px-3.5 py-1 rounded-full text-xs font-extrabold transition-colors ${
                      activeTab === "linkedin"
                        ? "bg-[var(--design-surface)] text-[var(--design-ink)] shadow-sm"
                        : "text-[var(--design-ink-muted)]"
                    }`}
                  >
                    LinkedIn Sync &amp; Score
                  </button>
                </div>
              </div>
            </div>

            {activeTab === "versions" ? (
              <VersionHistoryTab
                master={activeMaster}
                activeVersion={activeVersion}
                isUnlocked={Boolean(workspace?.isUnlocked)}
                onSelectVersion={(vid) => setSelectedVersionId(vid)}
                onSaveNewVersion={(p) =>
                  handleSaveNewVersion({ ...p, sourceType: "manual_edit" })
                }
                onOpenUpgrade={() => setShowTierModal(true)}
              />
            ) : (
              <LinkedInSyncTab
                master={activeMaster}
                activeVersion={activeVersion}
                linkedinProfile={workspace?.linkedinProfile || null}
                isUnlocked={Boolean(workspace?.isUnlocked)}
                accessToken={accessToken}
                onProfileUpdated={handleLinkedInProfileUpdated}
                onReverseSyncWin={handleReverseSyncWin}
                onOpenUpgrade={() => setShowTierModal(true)}
              />
            )}
          </>
        )}
      </div>

      {/* Create New Main Resume Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create New Main Resume"
        >
          <div className="neo-box bg-[var(--design-surface)] w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[var(--design-ink)]">
                New Main Resume
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="text-xs font-bold text-[var(--design-ink-muted)] hover:text-[var(--design-ink)]"
              >
                Close ✕
              </button>
            </div>

            <form onSubmit={handleCreateMainResume} className="space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-bold text-[var(--design-ink)] mb-1">
                    Resume Name
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Staff Engineer Track"
                    className="w-full rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] px-3 py-2 text-sm text-[var(--design-ink)]"
                  />
                </div>
                <label className="cursor-pointer px-3.5 py-2 rounded-full text-xs font-bold border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)] text-[var(--design-ink)]">
                  {uploadedFileName ? `Loaded: ${uploadedFileName}` : "Upload PDF / TXT"}
                  <input
                    type="file"
                    accept="application/pdf,.pdf,.txt,.md"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                    }}
                  />
                </label>
              </div>

              <textarea
                rows={10}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Paste resume content..."
                className="w-full rounded-2xl border border-[var(--design-border-soft)] bg-[var(--design-surface)] p-3.5 text-sm text-[var(--design-ink)]"
              />

              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--design-ink)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newSetDefault}
                  onChange={(e) => setNewSetDefault(e.target.checked)}
                />
                Set as my Default Resume across Tailor &amp; Futureproof
              </label>

              {createErr && (
                <p className="text-xs font-semibold text-red-600">{createErr}</p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={creating}
                  className={`neo-btn px-5 py-2 rounded-full text-xs font-extrabold ${
                    isPom
                      ? "bg-[#EA375D] text-white"
                      : "bg-[#2B6B5A] text-white"
                  } disabled:opacity-50`}
                >
                  {creating ? "Saving..." : "Save Main Resume"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 rounded-full text-xs font-bold text-[var(--design-ink-muted)]"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TierSelectionModal
        isOpen={showTierModal}
        onClose={() => setShowTierModal(false)}
      />
    </main>
  );
}
