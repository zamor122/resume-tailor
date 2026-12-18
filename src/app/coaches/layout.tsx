import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Career Coaches & University Bulk Resume Passes",
  description:
    "Purchase transferable bulk pass bundles at 40%–60% off for career coaching clients, bootcamps, and university career centers (.edu/.mil discounts available).",
  alternates: { canonical: "https://airesumetailor.com/coaches" },
  openGraph: {
    title: "Career Coaches & University Bulk Resume Passes",
    description:
      "Self-serve bulk pass codes (40%–60% off) with 12-month redemption window and simple client issuance tracking.",
    url: "https://airesumetailor.com/coaches",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function CoachesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
