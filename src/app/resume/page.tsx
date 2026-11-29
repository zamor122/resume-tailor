import type { Metadata } from "next";
import MyResumeClient from "./MyResumeClient";
import { safeJsonLd } from "@/app/utils/safeJsonLd";

export const metadata: Metadata = {
  title: "My Resume — Default Resume Vault, Version History & LinkedIn Sync",
  description:
    "Keep your main resume versions and previous iterations organized in one place. Pin your default resume for Tailor & Futureproof, track attached jobs, and score & sync your resume with LinkedIn.",
  alternates: {
    canonical: "https://airesumetailor.com/resume",
  },
  openGraph: {
    title: "My Resume — Default Resume Vault & LinkedIn Sync",
    description:
      "Pin a default resume across Tailor & Futureproof, inspect every iteration and attached tailoring job, and keep your LinkedIn About & Experience aligned.",
    url: "https://airesumetailor.com/resume",
    type: "website",
    siteName: "AI Resume Tailor",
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
