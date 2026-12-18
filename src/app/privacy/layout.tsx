import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How AI Resume Tailor collects, stores, isolates, and deletes your resume data, guest tokens, and payment metadata.",
  alternates: { canonical: "https://airesumetailor.com/privacy" },
  openGraph: {
    title: "Privacy Policy — AI Resume Tailor",
    description:
      "Private by default: automatic 24h guest expiration, full data deletion control, and zero sale of candidate resumes.",
    url: "https://airesumetailor.com/privacy",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
