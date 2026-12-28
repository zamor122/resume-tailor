"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import useSWR from "swr";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useAuth } from "@/app/contexts/AuthContext";
import { fetchResumeList } from "@/app/lib/swr-fetchers";
import { getURL } from "@/app/utils/siteUrl";
import AuthModal from "@/app/components/AuthModal";
import AddVersionInfoPopover from "@/app/components/AddVersionInfoPopover";
import TierSelectionModal from "@/app/components/TierSelectionModal";
import PdfTemplateSelectModal from "@/app/components/PdfTemplateSelectModal";
import { hasActiveAccess, getAccessInfo, formatRemainingTime } from "@/app/utils/accessManager";
import { useRouter } from "next/navigation";
import { downloadResumeAsPdf, downloadResumeAsMarkdown, resumeDownloadFilename, resumeDownloadFilenamePdf } from "@/app/utils/resumeDownload";
import { downloadResumeAsDocx } from "@/app/utils/docxGenerator";
import { analytics } from "@/app/services/analytics";
import { useFeedback } from "@/app/contexts/FeedbackContext";

interface ResumeItem {
  id: string;
  createdAt: string;
  jobTitle: string;
  matchScore: number;
  improvementMetrics: Record<string, unknown>;
  isUnlocked?: boolean;
  versionCount?: number;
  bestMatchScore?: number;
}

const ITEMS_PER_PAGE = 10;

export default function ProfilePage() {
  const { user, session, loading: authLoading, signOut } = useAuth();
  const [currentPage, setCurrentPage] = useState(1);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showTierModal, setShowTierModal] = useState(false);
  const [tierModalResumeId, setTierModalResumeId] = useState<string | undefined>(undefined);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [receipts, setReceipts] = useState<Array<{
    id: string;
    tier: string;
    tierLabel: string;
    amountCents: number;
    currency: string;
    createdAt: string;
    expiresAt: string;
    paymentMethod: string;
    receiptUrl?: string | null;
    isCouponZeroDollar?: boolean;
  }>>([]);
  const [showReceipts, setShowReceipts] = useState(false);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [hasAccess, setHasAccess] = useState(false);
  const [accessInfo, setAccessInfo] = useState<any>(null);
  const [downloadDropdownId, setDownloadDropdownId] = useState<string | null>(null);
  const [pdfLoadingId, setPdfLoadingId] = useState<string | null>(null);
  const [showPdfTemplateModal, setShowPdfTemplateModal] = useState(false);
  const [pendingPdfContext, setPendingPdfContext] = useState<{
    content: string;
    baseName: string;
    resumeId: string;
    jobTitle: string;
  } | null>(null);
  const downloadTriggerRef = useRef<HTMLButtonElement | null>(null);
  const router = useRouter();
  const feedback = useFeedback();

  const listSwrKey =
    user && !authLoading
      ? (["resume-list", user.id, currentPage] as const)
      : null;
  const listFetcher = useCallback(
    ([, userId, page]: readonly [string, string, number]) =>
      fetchResumeList(userId, page, ITEMS_PER_PAGE),
    []
  );
  const { data: listData, isLoading: listLoading, mutate: mutateList } = useSWR(listSwrKey, listFetcher, {
    revalidateOnFocus: true,
  });

  const resumes = listData?.resumes ?? [];
  const totalCount = listData?.totalCount ?? 0;
  const loading = !!(user && !authLoading && !listData && listLoading);

  useEffect(() => {
    if (!authLoading && user) {
      checkAccess();
    } else if (!authLoading && !user) {
      setHasAccess(false);
    }
  }, [user, authLoading]);

  const checkAccess = async () => {
    if (!user) {
      setHasAccess(false);
      return;
    }
    try {
      const access = await hasActiveAccess(user.id);
      setHasAccess(access);
      if (access) {
        const info = await getAccessInfo(user.id);
        setAccessInfo(info);
      }
    } catch (error) {
      console.error("Error checking access:", error);
      setHasAccess(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.push("/");
  };

  const handleViewReceipts = async () => {
    setShowReceipts((prev) => !prev);
    if (receipts.length > 0 || loadingReceipts) return;
    setLoadingReceipts(true);
    try {
      const response = await fetch("/api/stripe/receipts", {
        credentials: "same-origin",
      });
      if (response.ok) {
        const data = await response.json();
        setReceipts(Array.isArray(data.receipts) ? data.receipts : []);
      }
    } catch (error) {
      console.error("Error loading receipts:", error);
    } finally {
      setLoadingReceipts(false);
    }
  };

  const handleOpenBillingPortal = async () => {
    if (!user?.email) {
      alert("Please sign in with an email to manage billing.");
      return;
    }
    setOpeningPortal(true);
    try {
      const response = await fetch("/api/stripe/create-portal-session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          returnUrl: `${getURL()}profile`,
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to create billing portal session");
      }

      const data = await response.json();
      if (data?.url) {
        window.location.href = data.url;
      } else {
        throw new Error("Portal URL missing");
      }
    } catch (error) {
      console.error("Error opening portal:", error);
      alert("Billing portal unavailable for promo/free orders—see your in-app receipts below.");
    } finally {
      setOpeningPortal(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== "DELETE") {
      setDeleteError('Type DELETE to permanently delete your account.');
      return;
    }
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmText: "DELETE" }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to delete account");
      }
      await signOut();
      router.push("/");
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete account");
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleDownload = async (resumeId: string, format: "pdf" | "markdown" | "docx") => {
    setDownloadDropdownId(null);
    try {
      const response = await fetch("/api/resume/retrieve", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeId,
          userId: user?.id,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 403) {
          alert("You need active time-based access to download resumes. Please purchase access to continue.");
          setTierModalResumeId(resumeId);
          setShowTierModal(true);
          return;
        }
        throw new Error(errorData.error || "Failed to retrieve resume");
      }

      const data = await response.json();

      if (!data.isUnlocked) {
        alert("You need active time-based access to download resumes. Please purchase access to continue.");
        setTierModalResumeId(resumeId);
        setShowTierModal(true);
        return;
      }

      const content = data.tailoredResume || data.originalResume || "";
      const resume = resumes.find((r) => r.id === resumeId);
      const jobTitle = data.jobTitle || resume?.jobTitle || "";
      const baseName = resumeDownloadFilename(jobTitle || "resume");

      if (format === "pdf") {
        setPendingPdfContext({ content, baseName, resumeId, jobTitle });
        setShowPdfTemplateModal(true);
      } else if (format === "docx") {
        setPdfLoadingId(resumeId);
        try {
          await downloadResumeAsDocx(content, `${baseName}.docx`);
          analytics.trackEvent(analytics.events.EXPORT_RESUME, {
            ...analytics.getTrackingContext({ section: "resume_table", element: "download_docx", source: "profile", resumeId, jobTitle: jobTitle || undefined }),
            format: "docx",
          });
          feedback?.showDidThisHelpPrompt("download");
        } finally {
          setPdfLoadingId(null);
        }
      } else {
        downloadResumeAsMarkdown(content, `${baseName}.md`);
        analytics.trackEvent(analytics.events.EXPORT_RESUME, {
          ...analytics.getTrackingContext({ section: "resume_table", element: "download_markdown", source: "profile", resumeId, jobTitle: jobTitle || undefined }),
          format: "markdown",
        });
        try {
          if (typeof window !== "undefined") sessionStorage.setItem("airesumetailor_converted", "1");
        } catch {
          // ignore
        }
        feedback?.showDidThisHelpPrompt("download");
      }
    } catch (error) {
      console.error("Error downloading resume:", error);
      alert("Failed to download resume. Please try again.");
    }
  };

  // API returns current page already sorted by created_at DESC
  const totalPages = Math.ceil(totalCount / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = Math.min(startIndex + resumes.length, totalCount);
  const currentResumes = resumes;

  if (authLoading || loading) {
    return (
      <div className="container mx-auto px-4 py-16">
        <div className="flex flex-col items-center justify-center gap-3 text-center">
          <h1 className="text-2xl md:text-4xl font-extrabold text-[var(--design-ink)] tracking-tight mb-2">
            My Account
          </h1>
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#1C2028]"></div>
          <p className="text-xs font-mono font-bold uppercase tracking-wider text-[#1C2028]">
            {authLoading ? "Verifying your session..." : "Loading your tailored resumes & ATS scores..."}
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container mx-auto px-4 py-12 max-w-xl">
        <div className="neo-box bg-[var(--design-surface)] p-8 text-center space-y-6">
          <div className="inline-flex items-center gap-2 neo-tag bg-[#FF5722] text-white text-xs px-3 py-1 font-bold uppercase tracking-wider">
            ACCOUNT
          </div>
          <h1 className="text-3xl md:text-4xl font-extrabold text-[var(--design-ink)] tracking-tight">
            My Account
          </h1>
          <p className="text-[var(--design-ink-muted)] text-sm md:text-base max-w-md mx-auto leading-relaxed">
            Sign in to view your tailored resume history, manage your All-Access Pass, view receipts, and export formatted resumes.
          </p>
          <div className="pt-2">
            <button
              onClick={() => setShowAuthModal(true)}
              className="neo-btn w-full sm:w-auto px-8 py-3.5 font-bold text-sm uppercase bg-[#FF5722] text-white hover:bg-[#E64A19] transition-all"
            >
              Sign In / Create Account
            </button>
          </div>
          <p className="mt-4 text-xs text-[var(--design-ink-muted)]">
            <Link
              href="/auth/forgot-password"
              className="text-[var(--design-accent)] hover:underline font-bold"
            >
              Forgot password?
            </Link>
          </p>
        </div>
        <AuthModal
          isOpen={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onSuccess={() => {
            setShowAuthModal(false);
            setCurrentPage(1);
            checkAccess();
          }}
          title="Sign in to view your profile"
          description="Access your resume history and download your tailored resumes."
        />
        
        <TierSelectionModal
          isOpen={showTierModal}
          onClose={() => setShowTierModal(false)}
          onSelectTier={(tier) => {
            // Tier selection is handled by the modal
          }}
        />
      </div>
    );
  }

  return (
    <>
    <div className="container mx-auto px-4 py-8 max-w-7xl">
      <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-4 mb-8">
        <div className="text-center md:text-left">
          <div className="inline-flex items-center gap-2 neo-tag bg-[#10B981] text-white text-[10px] px-2.5 py-0.5 font-bold uppercase tracking-wider mb-1.5">
            ● SIGNED IN
          </div>
          <h1 className="text-2xl md:text-4xl font-extrabold text-[var(--design-ink)] tracking-tight mb-2">
            My Account
          </h1>
          <p className="text-[var(--design-ink-muted)] text-xs md:text-sm break-all">
            Account email: <span className="font-bold text-[var(--design-ink)] bg-[var(--design-surface)] px-2 py-0.5 border border-[var(--design-border-soft)] rounded">{user.email}</span>
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch md:items-center gap-2 md:gap-3">
          <button
            onClick={handleViewReceipts}
            className="neo-btn px-4 py-2 text-xs font-mono font-bold uppercase text-[#1C2028] bg-white hover:bg-[#F4F1EA] border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] transition-colors"
          >
            {showReceipts ? "Hide Receipts" : "Receipts & Billing"}
          </button>
          <button
            onClick={handleSignOut}
            className="neo-btn px-4 py-2 text-xs font-mono font-bold uppercase text-white bg-[#1C2028] hover:bg-black border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] transition-colors"
          >
            Sign Out
          </button>
        </div>
      </div>

      {/* Pass Status Card */}
      <div data-testid="profile-pass-status" className={`mb-6 neo-box rounded-xl border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] p-5 ${hasAccess ? "bg-[#ECFDF5]" : "bg-white"}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`neo-tag text-[11px] px-2.5 py-0.5 font-mono font-bold uppercase ${hasAccess ? "bg-[#10B981] text-white" : "bg-[#FAF7F0] text-[#374151] border border-[#1C2028]"}`}>
                {hasAccess ? "ACTIVE PASS" : "FREE STARTER"}
              </span>
              <h2 className="text-base sm:text-lg font-mono font-bold text-[#1C2028]">
                {hasAccess ? (accessInfo?.tierLabel || "All-Access Pass") : "Free Starter Plan"}
              </h2>
            </div>
            {hasAccess && accessInfo?.expiresAt ? (
              <p className="text-xs sm:text-sm font-sans text-[#065F46]">
                <strong>Active ({formatRemainingTime(new Date(accessInfo.expiresAt))})</strong> · Expires{" "}
                <span className="font-mono font-semibold">
                  {new Date(accessInfo.expiresAt).toLocaleString("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZoneName: "short",
                  })}
                </span>
                . Never auto-renews.
              </p>
            ) : (
              <p className="text-xs sm:text-sm font-sans text-[#374151]">
                You are on Free Starter. Upgrade to unlock full PDF, DOCX, Markdown downloads, Futureproof scripts, and unlimited revisions.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {hasAccess ? (
              <>
                <Link
                  href="/#tailorResume"
                  className="neo-btn px-3.5 py-2 text-xs font-mono font-bold uppercase bg-[#10B981] text-white border border-[#1C2028]"
                >
                  Open Tailor
                </Link>
                <Link
                  href="/cover-letter"
                  className="neo-btn px-3.5 py-2 text-xs font-mono font-bold uppercase bg-white text-[#1C2028] border border-[#1C2028]"
                >
                  Cover Letter
                </Link>
              </>
            ) : (
              <button
                onClick={() => setShowTierModal(true)}
                className="neo-btn px-4 py-2 text-xs font-mono font-bold uppercase bg-[#FF5722] text-white border border-[#1C2028] shadow-[2px_2px_0px_#1C2028]"
              >
                Choose All-Access Pass
              </button>
            )}
          </div>
        </div>
      </div>

      {/* In-App Receipts Panel (covers $0 coupon orders cleanly) */}
      {showReceipts && (
        <div className="mb-6 neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-mono font-bold text-[#1C2028]">
              Receipts &amp; Pass Purchases
            </h2>
            <button
              type="button"
              onClick={handleOpenBillingPortal}
              disabled={openingPortal}
              className="text-xs font-mono font-bold text-[#FF5722] hover:underline disabled:opacity-50"
            >
              {openingPortal ? "Opening Stripe..." : "Open Stripe Billing Portal →"}
            </button>
          </div>
          {loadingReceipts ? (
            <p className="text-xs font-mono text-gray-600">Loading receipts...</p>
          ) : receipts.length === 0 ? (
            <p className="text-xs font-sans text-gray-600">
              No pass purchases recorded on this account yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {receipts.map((r) => (
                <div key={r.id} className="p-3 rounded-lg border border-[#1C2028] bg-[#FAF7F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
                  <div>
                    <p className="font-bold text-[#1C2028]">
                      {r.tierLabel} · ${(r.amountCents / 100).toFixed(2)} {r.currency}
                      {r.isCouponZeroDollar && " (Promo / $0 Order)"}
                    </p>
                    <p className="text-gray-600">
                      Purchased {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—"} · Ends {r.expiresAt ? new Date(r.expiresAt).toLocaleDateString() : "—"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-white border border-[#1C2028] uppercase">
                      {r.paymentMethod}
                    </span>
                    {r.receiptUrl && (
                      <a
                        href={r.receiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#FF5722] font-bold hover:underline"
                      >
                        Stripe Receipt ↗
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="neo-box bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 max-w-lg md:max-w-none mx-auto text-[#1C2028]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div className="flex items-center gap-2">
            <span className="neo-tag bg-[#FF5722] text-white text-[10px] px-2 py-0.5 font-mono font-bold uppercase">
              ARCHIVE
            </span>
            <h2 className="text-xl md:text-2xl font-bold font-mono text-[#1C2028] text-center sm:text-left">Resume History</h2>
          </div>
          <div className="flex justify-center sm:justify-end">
            <button
              type="button"
              onClick={() => mutateList()}
              disabled={loading}
              className="p-2 rounded-lg text-[#1C2028] bg-white border border-[#1C2028] hover:bg-[#F4F1EA] shadow-[2px_2px_0px_#1C2028] transition-colors disabled:opacity-50"
              title="Refresh list"
            >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            </button>
          </div>
        </div>
        
        {resumes.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-gray-700 font-mono text-lg">No resumes found.</p>
            <p className="text-gray-500 font-mono text-sm mt-2">Start tailoring your resume to see it here.</p>
          </div>
        ) : (
          <>
            {/* Mobile: card list */}
            <div className="md:hidden space-y-4">
              {currentResumes.map((resume) => (
                <div
                  key={resume.id}
                  className="rounded-lg border-2 border-[#1C2028] bg-white shadow-[3px_3px_0px_#1C2028] p-4 space-y-3"
                >
                  <div>
                    <p className="font-mono font-bold text-[#1C2028] truncate" title={resume.jobTitle}>
                      {resume.jobTitle}
                    </p>
                    <p className="text-xs font-mono text-gray-600 mt-0.5">
                      {new Date(resume.createdAt).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </p>
                    <p className="text-sm font-mono mt-1">
                      <span className="text-[#059669] font-bold">{resume.matchScore}%</span>
                      {(resume.versionCount != null && resume.versionCount > 1) || resume.bestMatchScore != null ? (
                        <span className="text-gray-600 ml-2">
                          {resume.versionCount != null && resume.versionCount > 1 && `${resume.versionCount} versions`}
                          {resume.versionCount != null && resume.versionCount > 1 && resume.bestMatchScore != null && " · "}
                          {resume.bestMatchScore != null && `Best ${resume.bestMatchScore}%`}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() => {
                        analytics.trackEvent(analytics.events.VIEW_RESUME_CLICK, {
                          ...analytics.getTrackingContext({ section: "resume_table", element: "view_resume", resumeId: resume.id, jobTitle: resume.jobTitle?.slice(0, 80) }),
                        });
                        router.push(`/resume/${resume.id}`);
                      }}
                      className="neo-btn flex-1 min-w-[80px] min-h-[44px] px-3 py-2 text-xs font-mono font-bold uppercase rounded text-white bg-[#1C2028] hover:bg-black border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] transition-colors inline-flex items-center justify-center"
                    >
                      View
                    </button>
                    <span className="flex-1 min-w-[80px] flex items-center justify-center gap-1">
                      <Link
                        href={`/?prefillVersion=${resume.id}`}
                        className="neo-btn w-full min-h-[44px] text-center text-xs font-mono font-bold uppercase text-[#1C2028] bg-[#FAF7F0] border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-white rounded px-3 py-2 inline-flex items-center justify-center gap-1.5 transition-colors"
                        onClick={() => {
                          analytics.trackEvent(analytics.events.TAILOR_ANOTHER_JOB_CLICK, {
                            ...analytics.getTrackingContext({ section: "resume_table", element: "link", label: "Add version", resumeId: resume.id, source: "profile" }),
                          });
                        }}
                      >
                        Add version
                      </Link>
                    </span>
                    {(hasAccess || resume.isUnlocked) ? (
                      <div className="relative w-full sm:w-auto">
                        <button
                          ref={(el) => {
                            if (downloadDropdownId === resume.id) downloadTriggerRef.current = el;
                          }}
                          onClick={(e) => {
                            if (downloadDropdownId === resume.id) {
                              setDownloadDropdownId(null);
                            } else {
                              downloadTriggerRef.current = e.currentTarget;
                              setDownloadDropdownId(resume.id);
                            }
                          }}
                          disabled={pdfLoadingId === resume.id}
                          className="neo-btn w-full min-h-[44px] sm:w-auto px-3 py-2 text-xs font-mono font-bold uppercase rounded text-white bg-[#0D7A58] hover:bg-[#065F46] border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] transition-colors disabled:opacity-50"
                        >
                          {pdfLoadingId === resume.id ? "Generating…" : "Download"}
                        </button>
                        {downloadDropdownId === resume.id &&
                          typeof document !== "undefined" &&
                          createPortal(
                            <>
                              <div
                                className="fixed inset-0 z-[100]"
                                onClick={() => setDownloadDropdownId(null)}
                                aria-hidden="true"
                              />
                              <div
                                className="fixed z-[101] py-1 w-48 rounded-lg bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] font-mono text-xs font-bold"
                                style={
                                  downloadTriggerRef.current
                                    ? (() => {
                                        const rect = downloadTriggerRef.current!.getBoundingClientRect();
                                        const w = 192;
                                        return {
                                          top: rect.bottom + 4,
                                          left: Math.max(8, Math.min(rect.right - w, window.innerWidth - w - 8)),
                                        };
                                      })()
                                    : undefined
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() => handleDownload(resume.id, "pdf")}
                                  className="w-full text-left px-4 py-2.5 text-[#1C2028] hover:bg-white rounded-t-lg transition-colors border-b border-gray-200"
                                >
                                  📄 Download as PDF
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownload(resume.id, "docx")}
                                  className="w-full text-left px-4 py-2.5 text-[#1C2028] hover:bg-white transition-colors border-b border-gray-200"
                                >
                                  📘 Download as Word (.docx)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownload(resume.id, "markdown")}
                                  className="w-full text-left px-4 py-2.5 text-[#1C2028] hover:bg-white rounded-b-lg transition-colors"
                                >
                                  📝 Download as Markdown
                                </button>
                              </div>
                            </>,
                            document.body
                          )}
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          setTierModalResumeId(resume.id);
                          setShowTierModal(true);
                        }}
                        className="neo-btn w-full min-h-[44px] sm:w-auto px-3 py-2 text-xs font-mono font-bold uppercase rounded text-white bg-[#B8320A] hover:bg-[#991B1B] border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] transition-colors"
                      >
                        Get Access
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop: table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left table-fixed">
                <thead>
                  <tr className="border-b-2 border-[#1C2028]">
                    <th className="pb-3 text-xs font-mono font-bold text-gray-700 uppercase tracking-wider w-[320px]">Job Title</th>
                    <th className="pb-3 text-xs font-mono font-bold text-gray-700 uppercase tracking-wider">
                      <span className="inline-flex items-center gap-1.5">
                        Date Created
                        <span
                          className="inline-flex flex-col text-[#FF5722]"
                          title="Sorted by date (newest first)"
                        >
                          <svg
                            className="w-3.5 h-3.5 text-[#FF5722]"
                            fill="currentColor"
                            viewBox="0 0 20 20"
                            aria-hidden
                          >
                            <path d="M5 12l5-5 5 5H5z" />
                          </svg>
                        </span>
                      </span>
                    </th>
                    <th className="pb-3 text-xs font-mono font-bold text-gray-700 uppercase tracking-wider">Match Score</th>
                    <th className="pb-3 text-xs font-mono font-bold text-gray-700 uppercase tracking-wider text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {currentResumes.map((resume) => (
                    <tr key={resume.id} className="border-b border-gray-300 hover:bg-white/60 transition-colors">
                      <td className="py-4 text-[#1C2028] font-bold font-mono text-sm w-[320px]" title={resume.jobTitle}>
                        <span className="block truncate">{resume.jobTitle}</span>
                      </td>
                      <td className="py-4 text-gray-700 font-mono text-xs">
                        {new Date(resume.createdAt).toLocaleDateString("en-US", {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="py-4">
                        <span className="neo-tag bg-[#ECFDF5] text-[#065F46] border border-[#10B981] text-xs font-mono font-bold px-2 py-0.5">
                          {resume.matchScore}%
                        </span>
                        {(resume.versionCount != null && resume.versionCount > 1) || resume.bestMatchScore != null ? (
                          <span className="block text-xs font-mono text-gray-500 mt-1">
                            {resume.versionCount != null && resume.versionCount > 1 && `${resume.versionCount} versions`}
                            {resume.versionCount != null && resume.versionCount > 1 && resume.bestMatchScore != null && " · "}
                            {resume.bestMatchScore != null && `Best match ${resume.bestMatchScore}%`}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <span className="inline-flex items-center gap-1">
                            <Link
                              href={`/?prefillVersion=${resume.id}`}
                              className="neo-btn px-3 py-1.5 text-xs font-mono font-bold uppercase rounded text-[#1C2028] bg-white border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-[#F4F1EA] transition-colors"
                              onClick={() => {
                                analytics.trackEvent(analytics.events.TAILOR_ANOTHER_JOB_CLICK, {
                                  ...analytics.getTrackingContext({ section: "resume_table", element: "link", label: "Add version", resumeId: resume.id, source: "profile" }),
                                });
                              }}
                            >
                              Add version
                            </Link>
                            <AddVersionInfoPopover
                              content="Get another tailored resume for this job. The job description stays filled in so you can run again—tweak it or leave it as is. Every result is saved in your history."
                              ariaLabel="Get another tailored resume for this job. Job description stays filled in; you can change it or run again. Every result is saved in your history."
                            />
                          </span>
                          <button
                            onClick={() => {
                              analytics.trackEvent(analytics.events.VIEW_RESUME_CLICK, {
                                ...analytics.getTrackingContext({ section: "resume_table", element: "view_resume", resumeId: resume.id, jobTitle: resume.jobTitle?.slice(0, 80) }),
                              });
                              router.push(`/resume/${resume.id}`);
                            }}
                            className="neo-btn px-3 py-1.5 text-xs font-mono font-bold uppercase rounded text-[#1C2028] bg-[#F4F1EA] border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-white transition-colors"
                          >
                            View
                          </button>
                          {(hasAccess || resume.isUnlocked) ? (
                            <div className="relative inline-block">
                              <button
                                ref={(el) => {
                                  if (downloadDropdownId === resume.id) downloadTriggerRef.current = el;
                                }}
                                onClick={(e) => {
                                  if (downloadDropdownId === resume.id) {
                                    setDownloadDropdownId(null);
                                  } else {
                                    downloadTriggerRef.current = e.currentTarget;
                                    setDownloadDropdownId(resume.id);
                                  }
                                }}
                                disabled={pdfLoadingId === resume.id}
                                className="neo-btn px-3 py-1.5 text-xs font-mono font-bold uppercase rounded text-white bg-[#10B981] border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-[#059669] transition-colors disabled:opacity-50"
                              >
                                {pdfLoadingId === resume.id ? "Generating…" : "Download"}
                              </button>
                              {downloadDropdownId === resume.id &&
                                typeof document !== "undefined" &&
                                createPortal(
                                  <>
                                    <div
                                      className="fixed inset-0 z-[100]"
                                      onClick={() => setDownloadDropdownId(null)}
                                      aria-hidden="true"
                                    />
                                    <div
                                      className="fixed z-[101] py-1 w-48 rounded-lg bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] font-mono text-xs font-bold"
                                      style={
                                        downloadTriggerRef.current
                                          ? (() => {
                                              const rect = downloadTriggerRef.current!.getBoundingClientRect();
                                              const w = 192;
                                              return {
                                                top: rect.bottom + 4,
                                                left: Math.max(8, Math.min(rect.right - w, window.innerWidth - w - 8)),
                                              };
                                            })()
                                          : undefined
                                      }
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleDownload(resume.id, "pdf")}
                                        className="w-full text-left px-4 py-2.5 text-[#1C2028] hover:bg-white rounded-t-lg transition-colors border-b border-gray-200"
                                      >
                                        📄 Download as PDF
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDownload(resume.id, "docx")}
                                        className="w-full text-left px-4 py-2.5 text-[#1C2028] hover:bg-white transition-colors border-b border-gray-200"
                                      >
                                        📘 Download as Word (.docx)
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDownload(resume.id, "markdown")}
                                        className="w-full text-left px-4 py-2.5 text-[#1C2028] hover:bg-white rounded-b-lg transition-colors"
                                      >
                                        📝 Download as Markdown
                                      </button>
                                    </div>
                                  </>,
                                  document.body
                                )}
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                setTierModalResumeId(resume.id);
                                setShowTierModal(true);
                              }}
                              className="neo-btn px-3 py-1.5 text-xs font-mono font-bold uppercase rounded text-white bg-[#FF5722] border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-[#E64A19] transition-colors"
                            >
                              Get Access
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-6 pt-6 border-t-2 border-[#1C2028]">
                <div className="text-xs font-mono text-gray-600 order-2 sm:order-1">
                  Showing {startIndex + 1} to {endIndex} of {totalCount} resumes
                </div>
                <div className="flex items-center gap-2 order-1 sm:order-2">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1 || loading}
                    className="neo-btn px-4 py-2 text-xs font-mono font-bold uppercase rounded text-[#1C2028] bg-white border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-[#F4F1EA] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Previous
                  </button>
                  <div className="text-xs font-mono font-bold text-[#1C2028] px-2">
                    Page {currentPage} of {totalPages}
                  </div>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages || loading}
                    className="neo-btn px-4 py-2 text-xs font-mono font-bold uppercase rounded text-[#1C2028] bg-white border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-[#F4F1EA] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Self-Serve Privacy & Account Deletion */}
      <div className="mt-8 neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 max-w-lg md:max-w-none mx-auto text-[#1C2028]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-mono font-bold text-[#1C2028]">
              Privacy &amp; Account Deletion
            </h2>
            <p className="text-xs font-sans text-[#4B5563] mt-1">
              Permanently delete your account, saved resumes, tailored drafts, and Futureproof history immediately.
            </p>
          </div>
          {!showDeleteConfirm && (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="neo-btn px-4 py-2 text-xs font-mono font-bold uppercase text-[#B91C1C] bg-white border-2 border-[#B91C1C] hover:bg-[#FEF2F2] shrink-0"
            >
              Delete My Account
            </button>
          )}
        </div>

        {showDeleteConfirm && (
          <div className="mt-4 pt-4 border-t border-gray-200 space-y-3">
            <label htmlFor="delete-account-input" className="block text-xs font-mono font-bold text-[#B91C1C]">
              Type DELETE to confirm permanent account and resume removal:
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="delete-account-input"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  if (deleteError) setDeleteError(null);
                }}
                placeholder="Type DELETE"
                className="px-3 py-2 text-xs font-mono border-2 border-[#B91C1C] rounded bg-white text-[#1C2028]"
              />
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={deletingAccount}
                className="neo-btn px-4 py-2 text-xs font-mono font-bold uppercase bg-[#B91C1C] text-white border border-[#1C2028] disabled:opacity-50"
              >
                {deletingAccount ? "Deleting..." : "Confirm Permanent Delete"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmText("");
                  setDeleteError(null);
                }}
                className="px-3 py-2 text-xs font-mono text-gray-600 hover:text-[#1C2028]"
              >
                Cancel
              </button>
            </div>
            {deleteError && <p className="text-xs font-mono text-[#B91C1C]">{deleteError}</p>}
          </div>
        )}
      </div>
    </div>

    {/* Tier Selection Modal - rendered outside container for proper z-index */}
    <TierSelectionModal
      isOpen={showTierModal}
      onClose={() => {
        setShowTierModal(false);
        setTierModalResumeId(undefined);
      }}
      onSelectTier={(tier) => {
        // Tier selection is handled by the modal
      }}
      resumeId={tierModalResumeId}
    />
    <PdfTemplateSelectModal
      isOpen={showPdfTemplateModal}
      onClose={() => {
        setShowPdfTemplateModal(false);
        setPendingPdfContext(null);
      }}
      onSelect={async (templateId) => {
        if (!pendingPdfContext) return;
        const { content, baseName, resumeId: rid, jobTitle: jt } = pendingPdfContext;
        setShowPdfTemplateModal(false);
        setPendingPdfContext(null);
        setPdfLoadingId(rid);
        try {
          const pdfFilename = resumeDownloadFilenamePdf(baseName, templateId);
          await downloadResumeAsPdf(content, pdfFilename, templateId);
          analytics.trackEvent(analytics.events.EXPORT_RESUME, {
            ...analytics.getTrackingContext({ section: "resume_table", element: "download_pdf", source: "profile", resumeId: rid, jobTitle: jt || undefined }),
            format: "pdf",
          });
          try {
            if (typeof window !== "undefined") sessionStorage.setItem("airesumetailor_converted", "1");
          } catch {
            // ignore
          }
          feedback?.showDidThisHelpPrompt("download");
        } catch (e) {
          console.error("PDF download failed:", e);
          alert("Failed to generate PDF. Please try again.");
        } finally {
          setPdfLoadingId(null);
        }
      }}
    />
    </>
  );
}

