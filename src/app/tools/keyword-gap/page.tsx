import React from "react";
import type { Metadata } from "next";
import MicroToolClient from "../MicroToolClient";
import { FAQStructuredData } from "@/app/components/StructuredData";

export const metadata: Metadata = {
  title: "Free Keyword Gap Checker \u2014 Resume vs Job Post",
  description: "Paste your resume and a job post to see matched vs missing keywords instantly. Deterministic matching with an honesty guardrail: only add keywords that are true.",
  alternates: { canonical: "https://airesumetailor.com/tools/keyword-gap" },
  openGraph: {
    title: "Free Keyword Gap Checker \u2014 Resume vs Job Post",
    description: "Paste your resume and a job post to see matched vs missing keywords instantly. Deterministic matching with an honesty guardrail: only add keywords that are true.",
    url: "https://airesumetailor.com/tools/keyword-gap",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const FAQ_ITEMS = [
  {
    "q": "How does the Keyword Gap checker work?",
    "a": "It extracts the job post's high-signal keywords deterministically and checks which appear in your resume, including common synonyms and verb forms."
  },
  {
    "q": "Should I add every missing keyword?",
    "a": "No \u2014 only ones that are true of your work. Stuffing terms you cannot defend is what our Lie Detector tool catches, and interviewers catch it too."
  },
  {
    "q": "Does my resume get uploaded?",
    "a": "No. Matching runs in your browser; nothing is sent to a server."
  }
];

export default function Page() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-8">
      <FAQStructuredData items={FAQ_ITEMS} />
      <header className="space-y-3 text-center">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Keyword Gap</h1>
        <p className="text-gray-600 dark:text-gray-300">Paste your resume and a job post. See matched vs. missing keywords — honestly.</p>
        <p className="text-xs uppercase tracking-wider text-cyan-700 dark:text-cyan-300 font-semibold">
          Free · Instant · No signup · Runs in your browser
        </p>
      </header>
      <MicroToolClient tool="keyword-gap" />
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
