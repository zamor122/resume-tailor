import type { Metadata } from "next";
import MyResumeClient from "./MyResumeClient";
import { safeJsonLd } from "@/app/utils/safeJsonLd";

export const metadata: Metadata = {
  title: "My Resume Vault & Versions",
  description:
    "Keep your main resume versions and previous iterations organized in one place. Pin your default resume for Tailor & Futureproof.",
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
};

const webAppSchema = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "My Resume by AI Resume Tailor",
  url: "https://airesumetailor.com/resume",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description:
    "Resume version vault with default resume pinning, attached job tracking, diff viewer, and LinkedIn alignment scoring & sync.",
};

export default function MyResumePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(webAppSchema) }}
      />
      <MyResumeClient />
    </>
  );
}
