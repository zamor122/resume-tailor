import React from "react";
import type { Metadata } from "next";
import MicroToolClient from "../MicroToolClient";
import { FAQStructuredData } from "@/app/components/StructuredData";

export const metadata: Metadata = {
  title: "Free Job Post Decoder \u2014 Must-Haves & Red Flags",
  description: "Paste a job description and get plain-English must-haves, nice-to-haves, and red flags like 'wear many hats' or entry-level roles demanding 5 years. Instant and free.",
  alternates: { canonical: "https://airesumetailor.com/tools/job-post-decoder" },
  openGraph: {
    title: "Free Job Post Decoder \u2014 Must-Haves & Red Flags",
    description: "Paste a job description and get plain-English must-haves, nice-to-haves, and red flags like 'wear many hats' or entry-level roles demanding 5 years. Instant and free.",
    url: "https://airesumetailor.com/tools/job-post-decoder",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const FAQ_ITEMS = [
  {
    "q": "What red flags does the decoder look for?",
    "a": "Phrases like 'wear many hats', 'fast-paced', 'rockstar', 'unlimited PTO', 'competitive salary' with no range, entry-level roles requiring 3+ years, and postings with no salary at all."
  },
  {
    "q": "Is this AI-generated?",
    "a": "No. It is a deterministic rule set, so the same posting always decodes the same way, instantly and for free."
  },
  {
    "q": "What should I do with the must-haves?",
    "a": "Audit your resume against them \u2014 our free audit shows exactly which ones your resume already proves."
  }
];

export default function Page() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-8">
      <FAQStructuredData items={FAQ_ITEMS} />
      <header className="space-y-3 text-center">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Job Post Decoder</h1>
        <p className="text-gray-600 dark:text-gray-300">Paste a job description. Get must-haves, nice-to-haves, and red flags in plain English.</p>
        <p className="text-xs uppercase tracking-wider text-cyan-700 dark:text-cyan-300 font-semibold">
          Free · Instant · No signup · Runs in your browser
        </p>
      </header>
      <MicroToolClient tool="job-post-decoder" />
      <section className="space-y-4">
        <h2 className="text-xl font-bold">Questions</h2>
        {FAQ_ITEMS.map((item) => (
          <div key={item.q}>
            <h3 className="font-semibold">{item.q}</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">{item.a}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
