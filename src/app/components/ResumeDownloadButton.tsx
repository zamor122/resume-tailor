"use client";

import React, { useState } from "react";
import {
  downloadResumeAsPdf,
  downloadResumeAsMarkdown,
  resumeDownloadFilename,
  resumeDownloadFilenamePdf,
} from "@/app/utils/resumeDownload";
import { downloadResumeAsDocx } from "@/app/utils/docxGenerator";
import { analytics } from "@/app/services/analytics";
import { useFeedback } from "@/app/contexts/FeedbackContext";
import PdfTemplateSelectModal from "./PdfTemplateSelectModal";

interface ResumeDownloadButtonProps {
  markdownContent: string;
  jobTitle?: string;
  variant?: "buttons" | "dropdown";
  className?: string;
  resumeId?: string;
  /** Where download was triggered: resume_detail or profile */
  source?: "resume_detail" | "profile";
  /** UI section for analytics */
  section?: string;
}

const ResumeDownloadButton: React.FC<ResumeDownloadButtonProps> = ({
  markdownContent,
  jobTitle = "",
  variant = "buttons",
  className = "",
  resumeId,
  source = "resume_detail",
  section,
}) => {
  const [pdfLoading, setPdfLoading] = useState(false);
  const [docxLoading, setDocxLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [showPdfTemplateModal, setShowPdfTemplateModal] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const baseName = resumeDownloadFilename(jobTitle || "resume");
  const feedback = useFeedback();

  const downloadWithTemplate = async (templateId: string) => {
    setDownloadError(null);
    setPdfLoading(true);
    try {
      const pdfFilename = resumeDownloadFilenamePdf(baseName, templateId);
      await downloadResumeAsPdf(markdownContent, pdfFilename, templateId);
      analytics.trackEvent(analytics.events.EXPORT_RESUME, {
        ...analytics.getTrackingContext({ section, resumeId, jobTitle: jobTitle || undefined }),
        element: "download_pdf",
        format: "pdf",
        source,
      });
      try {
        if (typeof window !== "undefined") sessionStorage.setItem("airesumetailor_converted", "1");
      } catch {
        // ignore
      }
      feedback?.showDidThisHelpPrompt("download");
    } catch (e) {
      console.error("PDF download failed:", e);
      setDownloadError("PDF generation failed — your resume is safe. Please try again, or download the Word (.docx) version.");
    } finally {
      setPdfLoading(false);
    }
  };

  const openPdfModal = () => {
    setDropdownOpen(false);
    setShowPdfTemplateModal(true);
  };

  const handleMarkdown = () => {
    downloadResumeAsMarkdown(markdownContent, `${baseName}.md`);
    analytics.trackEvent(analytics.events.EXPORT_RESUME, {
      ...analytics.getTrackingContext({ section, resumeId, jobTitle: jobTitle || undefined }),
      element: "download_markdown",
      format: "markdown",
      source,
    });
    try {
      if (typeof window !== "undefined") sessionStorage.setItem("airesumetailor_converted", "1");
    } catch {
      // ignore
    }
    feedback?.showDidThisHelpPrompt("download");
    setDropdownOpen(false);
  };

  const handleDocx = async () => {
    setDropdownOpen(false);
    setDocxLoading(true);
    try {
      await downloadResumeAsDocx(markdownContent, `${baseName}.docx`);
      analytics.trackEvent(analytics.events.EXPORT_RESUME, {
        ...analytics.getTrackingContext({ section, resumeId, jobTitle: jobTitle || undefined }),
        element: "download_docx",
        format: "docx",
        source,
      });
      try {
        if (typeof window !== "undefined") sessionStorage.setItem("airesumetailor_converted", "1");
      } catch {
        // ignore
      }
      feedback?.showDidThisHelpPrompt("download");
    } catch (e) {
      console.error("DOCX download failed:", e);
      setDownloadError("Word (.docx) generation failed — your resume is safe. Please try again, or download the PDF version.");
    } finally {
      setDocxLoading(false);
    }
  };

  const buttonBase =
    "neo-btn inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-mono font-bold border-2 border-[#1C2028] transition-all";

  if (variant === "dropdown") {
    return (
      <>
        <div className={`relative inline-block ${className}`}>
          <button
            type="button"
            onClick={() => setDropdownOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={dropdownOpen}
            className={`${buttonBase} bg-[#FAF7F0] hover:bg-[#FFE0B2] text-[#1C2028] dark:bg-[#21262D] dark:text-[#FAF7F0] shadow-[2px_2px_0px_#1C2028]`}
          >
            DOWNLOAD
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {dropdownOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setDropdownOpen(false)} aria-hidden="true" />
              <div className="absolute right-0 mt-1.5 py-1 w-48 rounded-xl bg-[#FAF7F0] dark:bg-[#161B22] shadow-[4px_4px_0px_#1C2028] border-2 border-[#1C2028] z-20 overflow-hidden font-mono text-xs">
                <button
                  type="button"
                  onClick={openPdfModal}
                  disabled={pdfLoading}
                  className="w-full text-left px-3.5 py-2 min-h-[44px] text-[#1C2028] dark:text-[#FAF7F0] hover:bg-[#FFE0B2] disabled:opacity-50 font-bold"
                >
                  {pdfLoading ? "GENERATING…" : "📄 DOWNLOAD AS PDF"}
                </button>
                <button
                  type="button"
                  onClick={handleDocx}
                  disabled={docxLoading}
                  className="w-full text-left px-3.5 py-2 min-h-[44px] text-[#1C2028] dark:text-[#FAF7F0] hover:bg-[#FFE0B2] disabled:opacity-50 font-bold border-t border-[#1C2028]/20"
                >
                  {docxLoading ? "GENERATING DOCX…" : "📘 DOWNLOAD AS WORD (.DOCX)"}
                </button>
                <button
                  type="button"
                  onClick={handleMarkdown}
                  className="w-full text-left px-3.5 py-2 min-h-[44px] text-[#1C2028] dark:text-[#FAF7F0] hover:bg-[#FFE0B2] font-bold border-t border-[#1C2028]/20"
                >
                  📝 DOWNLOAD AS TEXT / MD
                </button>
              </div>
            </>
          )}
        </div>
        {downloadError && (
          <p role="alert" className="mt-2 text-xs font-mono font-bold text-[#B91C1C] bg-[#FEE2E2] border-2 border-[#B91C1C] rounded-lg px-3 py-2">
            {downloadError}
          </p>
        )}
        <PdfTemplateSelectModal
          isOpen={showPdfTemplateModal}
          onClose={() => setShowPdfTemplateModal(false)}
          onSelect={(templateId) => {
            setShowPdfTemplateModal(false);
            downloadWithTemplate(templateId);
          }}
        />
      </>
    );
  }

  return (
    <>
      <div className={`inline-flex items-center gap-2 ${className}`}>
        <button
          type="button"
          onClick={openPdfModal}
          disabled={pdfLoading}
          aria-label="Download resume as PDF"
          className={`${buttonBase} bg-[#FF5722] hover:bg-[#F4511E] text-white shadow-[2px_2px_0px_#1C2028] disabled:opacity-50`}
        >
          {pdfLoading ? (
            <>
              <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              <span>GENERATING PDF…</span>
            </>
          ) : (
            <>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span>PDF</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={handleDocx}
          disabled={docxLoading}
          aria-label="Download resume as Word DOCX"
          className={`${buttonBase} bg-[#FAF7F0] hover:bg-[#FFE0B2] text-[#1C2028] dark:bg-[#21262D] dark:text-[#FAF7F0] shadow-[2px_2px_0px_#1C2028] disabled:opacity-50`}
        >
          <span>{docxLoading ? "DOCX…" : "DOCX"}</span>
        </button>
        <button
          type="button"
          onClick={handleMarkdown}
          aria-label="Download resume as Markdown or text"
          className={`${buttonBase} bg-[#FAF7F0] hover:bg-[#FFE0B2] text-[#1C2028] dark:bg-[#21262D] dark:text-[#FAF7F0] shadow-[2px_2px_0px_#1C2028]`}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          <span>TEXT / MD</span>
        </button>
      </div>
      {downloadError && (
          <p role="alert" className="mt-2 text-xs font-mono font-bold text-[#B91C1C] bg-[#FEE2E2] border-2 border-[#B91C1C] rounded-lg px-3 py-2">
            {downloadError}
          </p>
        )}
        <PdfTemplateSelectModal
        isOpen={showPdfTemplateModal}
        onClose={() => setShowPdfTemplateModal(false)}
        onSelect={(templateId) => {
          setShowPdfTemplateModal(false);
          downloadWithTemplate(templateId);
        }}
      />
    </>
  );
};

export default ResumeDownloadButton;
