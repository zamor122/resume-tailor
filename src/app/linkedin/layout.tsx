import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "LinkedIn Profile Optimizer (Paste-In, No Scraping)",
  description:
    "Audit and optimize your LinkedIn Headline, About summary, and Experience alignment using safe paste-in review with deterministic keyword checks.",
  alternates: { canonical: "https://airesumetailor.com/linkedin" },
  openGraph: {
    title: "LinkedIn Profile Optimizer (Paste-In, No Scraping)",
    description:
      "Safe paste-in LinkedIn headline, About, and keyword alignment review with zero credential sharing.",
    url: "https://airesumetailor.com/linkedin",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function LinkedInLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
