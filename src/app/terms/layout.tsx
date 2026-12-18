import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Use",
  description:
    "Terms of service, refund policy, honest resume usage guidelines, and one-time pass terms for AI Resume Tailor.",
  alternates: { canonical: "https://airesumetailor.com/terms" },
  openGraph: {
    title: "Terms of Use — AI Resume Tailor",
    description:
      "Transparent one-time pass terms, 7-day money-back guarantee, and candidate ownership rules.",
    url: "https://airesumetailor.com/terms",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
