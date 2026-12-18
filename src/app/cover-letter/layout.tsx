import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Zero-Fabrication AI Cover Letter Builder",
  description:
    "Generate concise, role-aligned cover letters grounded strictly in your real resume and target job posting. Zero fabricated claims.",
  alternates: { canonical: "https://airesumetailor.com/cover-letter" },
  openGraph: {
    title: "Zero-Fabrication AI Cover Letter Builder",
    description:
      "Tailored cover letters strictly anchored to your uploaded resume facts and target job description.",
    url: "https://airesumetailor.com/cover-letter",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function CoverLetterLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
