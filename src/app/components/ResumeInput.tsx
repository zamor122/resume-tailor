"use client";

import React, { useRef } from "react";
import { getInputFontSizeClass } from "@/app/utils/fontSize";
import { analytics } from "@/app/services/analytics";

const MIN_CHARS = 100;
const PASTE_DELTA_THRESHOLD = 50;

interface ResumeInputProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  fontSize?: "small" | "medium" | "large";
  fileDropComponent?: React.ReactNode;
}

const ResumeInput: React.FC<ResumeInputProps> = ({
  label,
  placeholder,
  value,
  onChange,
  fontSize = "medium",
  fileDropComponent,
}) => {
  const inputStartedFired = useRef(false);
  const prevLengthRef = useRef(0);
  const fontSizeClass = getInputFontSizeClass(fontSize);
  const charCount = value.length;
  const isSufficient = charCount >= MIN_CHARS;

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    const newLen = newValue.length;

    if (newLen >= 10 && !inputStartedFired.current) {
      inputStartedFired.current = true;
      analytics.trackEvent(analytics.events.RESUME_INPUT_STARTED, {
        ...analytics.getTrackingContext({ section: "tailorResume", element: "resume_textarea" }),
        charCount: newLen,
      });
    }
    if (newLen - prevLengthRef.current >= PASTE_DELTA_THRESHOLD) {
      analytics.trackEvent(analytics.events.RESUME_PASTED, {
        ...analytics.getTrackingContext({ section: "tailorResume", element: "resume_textarea" }),
        charCount: newLen,
        inputMethod: "paste",
      });
    }
    prevLengthRef.current = newLen;
    onChange(e);
  };

  return (
    <div className="input-container flex flex-col flex-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--design-border-soft)] flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="neo-tag bg-[var(--design-accent)] text-[var(--design-accent-ink)] text-xs px-2.5 py-1 font-bold">
            Step 1
          </span>
          <div>
            <label htmlFor="resume" className="block text-base sm:text-lg font-bold text-[var(--design-ink)] leading-snug mb-0 cursor-pointer">
              Your Current Resume
            </label>
            <p id="resume-help" className="text-xs text-[var(--design-ink-muted)] mb-0">
              Upload PDF/TXT or paste below (minimum {MIN_CHARS} characters)
            </p>
          </div>
        </div>
        <span
          className={`neo-tag text-xs font-bold px-3 py-1 ${
            charCount === 0
              ? "bg-[var(--design-surface-tint)] text-[var(--design-ink-muted)]"
              : isSufficient
                ? "bg-[#128C66] text-white"
                : "bg-[#F7B93E] text-[#3A0C22]"
          }`}
        >
          {charCount.toLocaleString()} chars
          {charCount > 0 && charCount < MIN_CHARS && (
            <span className="ml-1 opacity-90">(min {MIN_CHARS})</span>
          )}
          {isSufficient && charCount > 0 && (
            <span className="ml-1">Ready ✓</span>
          )}
        </span>
      </div>

      {fileDropComponent && (
        <div className="space-y-3">
          {fileDropComponent}
          <div className="flex items-center gap-3 text-xs font-semibold text-[var(--design-ink-muted)] my-1">
            <div className="h-px flex-1 bg-[var(--design-border-soft)]" />
            <span>Or paste resume text</span>
            <div className="h-px flex-1 bg-[var(--design-border-soft)]" />
          </div>
        </div>
      )}

      <textarea
        id="resume"
        placeholder={placeholder}
        value={value}
        onChange={handleChange}
        onInput={(e) => {
          const el = e.currentTarget;
          el.style.height = "auto";
          const maxPx = typeof window !== "undefined" ? Math.round(window.innerHeight * 0.6) : 520;
          el.style.height = `${Math.min(maxPx, Math.max(220, el.scrollHeight))}px`;
        }}
        className={`form-textarea ${fontSizeClass} flex-1 min-h-[220px] md:min-h-[260px] max-h-[60vh] overscroll-contain touch-pan-y`}
        aria-describedby="resume-help"
      />
    </div>
  );
};

export default ResumeInput;
