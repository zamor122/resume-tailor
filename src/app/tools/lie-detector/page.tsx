import React from "react";
import type { Metadata } from "next";
import MicroToolClient from "../MicroToolClient";
import { FAQStructuredData } from "@/app/components/StructuredData";

export const metadata: Metadata = {
  title: "Resume Lie Detector \u2014 Will It Inflate a Stuffed Resume?",
  description: "Paste a keyword-stuffed resume and watch the score refuse to inflate, with a receipt showing every stuffing signal. The honest-scoring wedge, as a free playable tool.",
  alternates: { canonical: "https://airesumetailor.com/tools/lie-detector" },
  openGraph: {
    title: "Resume Lie Detector \u2014 Will It Inflate a Stuffed Resume?",
    description: "Paste a keyword-stuffed resume and watch the score refuse to inflate, with a receipt showing every stuffing signal. The honest-scoring wedge, as a free playable tool.",
    url: "https://airesumetailor.com/tools/lie-detector",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const FAQ_ITEMS = [
  {
    "q": "What does the Lie Detector detect?",
    "a": "Repeated keyword stuffing, comma-dense keyword lists with no verbs, buzzword piles, and superlatives with zero quantified results."
  },
  {
    "q": "Why does the score stay low?",
    "a": "Because repetition is not evidence. Each stuffing signal caps the score, and the receipt shows exactly why."
  },
  {
    "q": "Can I test my own resume?",
    "a": "Yes \u2014 paste it (and optionally a job post) and see your honest score. Analysis runs in your browser only."
  }
];

export default function Page() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-8">
      <FAQStructuredData items={FAQ_ITEMS} />
      <header className="space-y-3 text-center">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Lie Detector</h1>
        <p className="text-gray-600 dark:text-gray-300">Paste a stuffed resume. The score refuses to inflate — and shows its receipt.</p>
        <p className="text-xs uppercase tracking-wider text-cyan-700 dark:text-cyan-300 font-semibold">
          Free · Instant · No signup · Runs in your browser
        </p>
      </header>
      <MicroToolClient tool="lie-detector" />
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
