import React from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import MicroToolClient from "../../MicroToolClient";
import { isMicroToolId, MICRO_TOOLS } from "../../microTools";

/**
 * ART-157 embed surface: compact, frameable (middleware relaxes
 * frame-ancestors for /tools/embed/* only), noindex so embeds never
 * compete with the canonical tool pages in search.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function EmbedPage({
  params,
}: {
  params: Promise<{ tool: string }>;
}) {
  const { tool } = await params;
  if (!isMicroToolId(tool)) notFound();
  return (
    <main className="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <h1 className="text-xl font-extrabold">{MICRO_TOOLS[tool].name}</h1>
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {MICRO_TOOLS[tool].tagline}
      </p>
      <MicroToolClient tool={tool} embed />
    </main>
  );
}
