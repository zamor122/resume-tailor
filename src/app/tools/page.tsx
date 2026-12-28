import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { MICRO_TOOL_IDS, MICRO_TOOLS } from "./microTools";

export const metadata: Metadata = {
  title: "Free Resume Micro-Tools — Instant, Honest, No Signup",
  description:
    "Four free deterministic micro-tools: Bullet X-Ray, Keyword Gap, Job Post Decoder, and the Lie Detector. Instant results in your browser — no signup, no upload.",
  alternates: { canonical: "https://airesumetailor.com/tools" },
  openGraph: {
    title: "Free Resume Micro-Tools — Instant, Honest, No Signup",
    description:
      "Bullet X-Ray, Keyword Gap, Job Post Decoder, Lie Detector. Free, instant, deterministic.",
    url: "https://airesumetailor.com/tools",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function ToolsIndexPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-8">
      <header className="space-y-3 text-center">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
          Free resume micro-tools
        </h1>
        <p className="text-gray-600 dark:text-gray-300">
          Instant, deterministic, and honest — every tool runs in your browser,
          nothing is uploaded, and stuffed resumes cannot buy points.
        </p>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2">
        {MICRO_TOOL_IDS.map((id) => (
          <li
            key={id}
            className="rounded-xl border border-gray-200 dark:border-gray-800 p-5"
          >
            <Link href={MICRO_TOOLS[id].path} className="font-bold text-lg hover:underline">
              {MICRO_TOOLS[id].name}
            </Link>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
              {MICRO_TOOLS[id].tagline}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-center text-sm">
        Want the full picture?{" "}
        <Link
          href="/free-audit?utm_source=micro-tool&utm_medium=tools-index&utm_campaign=art-153-157"
          className="font-semibold text-cyan-700 dark:text-cyan-300 hover:underline"
        >
          Run a free full audit
        </Link>
        .
      </p>
    </main>
  );
}
