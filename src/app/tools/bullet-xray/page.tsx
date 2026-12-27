import React from "react";
import type { Metadata } from "next";
import MicroToolClient from "../MicroToolClient";
import { FAQStructuredData } from "@/app/components/StructuredData";

export const metadata: Metadata = {
  title: "Free Resume Bullet X-Ray \u2014 Instant Bullet Score",
  description: "Paste one resume bullet and get an instant deterministic score: strong verb, quantified result, outcome, specificity \u2014 plus one concrete fix per miss. Free, no signup, runs in your browser.",
  alternates: { canonical: "https://airesumetailor.com/tools/bullet-xray" },
  openGraph: {
    title: "Free Resume Bullet X-Ray \u2014 Instant Bullet Score",
    description: "Paste one resume bullet and get an instant deterministic score: strong verb, quantified result, outcome, specificity \u2014 plus one concrete fix per miss. Free, no signup, runs in your browser.",
    url: "https://airesumetailor.com/tools/bullet-xray",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const FAQ_ITEMS = [
  {
    "q": "Is the Bullet X-Ray really free?",
    "a": "Yes. It runs entirely in your browser with deterministic rules \u2014 no signup, no upload, no AI inference cost. Your bullet never leaves your device."
  },
  {
    "q": "What makes a strong resume bullet?",
    "a": "A strong action verb, a quantified result, the outcome it produced, and a specific tool or domain \u2014 in 10 to 32 words with no filler like 'responsible for'."
  },
  {
    "q": "Is the score deterministic?",
    "a": "Yes. The same bullet always gets the same score and the same fixes, so you can iterate and watch it improve."
  }
];

export default function Page() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-8">
      <FAQStructuredData items={FAQ_ITEMS} />
      <header className="space-y-3 text-center">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Bullet X-Ray</h1>
        <p className="text-gray-600 dark:text-gray-300">Paste one resume bullet. Get an instant score, checkmarks, and one fix per miss.</p>
        <p className="text-xs uppercase tracking-wider text-cyan-700 dark:text-cyan-300 font-semibold">
          Free · Instant · No signup · Runs in your browser
        </p>
      </header>
      <MicroToolClient tool="bullet-xray" />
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
