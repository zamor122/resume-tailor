"use client";

/**
 * ART-153–157 micro-tool UI. All analysis runs in the browser via the pure
 * functions in ./microTools — zero inference, zero network, instant results.
 * Analytics receives only the tool id + score band, never pasted content.
 */
import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  analyzeBullet,
  analyzeKeywordGap,
  buildCtaHref,
  buildEmbedSnippet,
  buildShareText,
  buildShareUrl,
  decodeJobPost,
  runLieDetector,
  sanitizeAttributionCode,
  sanitizeBrandName,
  scoreBand,
  MICRO_TOOLS,
  type MicroToolId,
} from "./microTools";
import { analytics } from "@/app/services/analytics";

const SAMPLES: Record<MicroToolId, { primary: string; secondary?: string }> = {
  "bullet-xray": {
    primary:
      "Responsible for various projects and helped with team tasks",
  },
  "keyword-gap": {
    primary:
      "Operations manager. Led inventory management in Excel, trained 12 staff, cut stock-outs 18%.",
    secondary:
      "Requirements: inventory management, SQL, Salesforce, supply chain. SQL reporting required. Salesforce dashboards required.",
  },
  "job-post-decoder": {
    primary:
      "Entry level rockstar wanted for our fast-paced team — we are like a family.\nRequirements\n- 5+ years of experience in operations\n- Must have SQL and Excel\nNice to have\n- Salesforce preferred\nCompetitive salary. Unlimited PTO. Wear many hats.",
  },
  "lie-detector": {
    primary:
      "Results-driven dynamic team player, world-class expert.\nSQL, Python, AWS, Kubernetes, Docker, Terraform, React, TypeScript, GraphQL, Salesforce, Tableau, Excel\nSQL SQL SQL SQL SQL SQL SQL SQL",
    secondary: "Requirements: SQL, Python, AWS, Kubernetes, React, TypeScript.",
  },
};

const LABELS: Record<MicroToolId, { primary: string; secondary?: string; button: string }> = {
  "bullet-xray": { primary: "Your resume bullet", button: "X-Ray my bullet" },
  "keyword-gap": {
    primary: "Your resume",
    secondary: "The job post",
    button: "Find my keyword gap",
  },
  "job-post-decoder": { primary: "The job description", button: "Decode this job post" },
  "lie-detector": {
    primary: "The resume to test",
    secondary: "Job post (optional — enables raw-match comparison)",
    button: "Run the Lie Detector",
  },
};

const subscribeNoop = () => () => {};
function useAttribution() {
  // URL params are client-only; server snapshot is null to avoid hydration
  // mismatch, then the real (sanitized) values render after mount.
  const search = React.useSyncExternalStore(
    subscribeNoop,
    () => window.location.search,
    () => ""
  );
  const params = new URLSearchParams(search);
  return {
    ref: sanitizeAttributionCode(params.get("ref")),
    brand: sanitizeBrandName(params.get("brand")),
  };
}

export default function MicroToolClient({
  tool,
  embed = false,
}: {
  tool: MicroToolId;
  embed?: boolean;
}) {
  const { ref, brand } = useAttribution();
  const [primary, setPrimary] = useState("");
  const [secondary, setSecondary] = useState("");
  const [ran, setRan] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const labels = LABELS[tool];
  const meta = MICRO_TOOLS[tool];

  const result = useMemo(() => {
    if (ran === 0 || !primary.trim()) return null;
    switch (tool) {
      case "bullet-xray":
        return { kind: tool, data: analyzeBullet(primary) } as const;
      case "keyword-gap":
        return { kind: tool, data: analyzeKeywordGap(primary, secondary) } as const;
      case "job-post-decoder":
        return { kind: tool, data: decodeJobPost(primary) } as const;
      case "lie-detector":
        return { kind: tool, data: runLieDetector(primary, secondary) } as const;
    }
  }, [ran, primary, secondary, tool]);

  const score =
    result?.kind === "bullet-xray"
      ? result.data.score
      : result?.kind === "keyword-gap"
        ? result.data.matchPercent
        : result?.kind === "lie-detector"
          ? result.data.honestScore
          : result?.kind === "job-post-decoder"
            ? Math.max(0, 100 - result.data.redFlags.length * 15)
            : null;

  const run = () => {
    setRan((n) => n + 1);
    // Score band only — pasted content never leaves the browser.
    const band =
      tool === "bullet-xray"
        ? scoreBand(analyzeBullet(primary).score)
        : tool === "keyword-gap"
          ? scoreBand(analyzeKeywordGap(primary, secondary).matchPercent)
          : tool === "lie-detector"
            ? scoreBand(runLieDetector(primary, secondary).honestScore)
            : "n/a";
    void analytics.trackEvent(analytics.events.TOOL_COMPLETED, {
      tool,
      score_band: band,
      embed,
      has_ref: Boolean(ref),
    });
  };

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied(null);
    }
  };

  const downloadShareCard = () => {
    if (score === null) return;
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, 1200, 630);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 44px system-ui, sans-serif";
    ctx.fillText(meta.name, 72, 130);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 190px system-ui, sans-serif";
    ctx.fillText(`${score}/100`, 72, 360);
    ctx.font = "36px system-ui, sans-serif";
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText("Instant. Free. Refuses to inflate stuffed resumes.", 72, 460);
    ctx.fillText("airesumetailor.com" + meta.path, 72, 530);
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${tool}-score-${score}.png`;
    a.click();
  };

  return (
    <section aria-label={meta.name} className="space-y-5">
      {brand && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Brought to you by <span className="font-semibold">{brand}</span> · powered by
          AI Resume Tailor
        </p>
      )}

      <div className="space-y-4">
        <div>
          <label htmlFor={`${tool}-primary`} className="block text-sm font-semibold mb-1">
            {labels.primary}
          </label>
          <textarea
            id={`${tool}-primary`}
            value={primary}
            onChange={(e) => setPrimary(e.target.value)}
            rows={tool === "bullet-xray" ? 3 : 8}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
            placeholder="Paste here — analysis runs in your browser, nothing is uploaded."
          />
        </div>
        {labels.secondary && (
          <div>
            <label htmlFor={`${tool}-secondary`} className="block text-sm font-semibold mb-1">
              {labels.secondary}
            </label>
            <textarea
              id={`${tool}-secondary`}
              value={secondary}
              onChange={(e) => setSecondary(e.target.value)}
              rows={8}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
              placeholder="Paste the job post here."
            />
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={run}
            disabled={!primary.trim()}
            className="rounded-lg bg-cyan-600 px-5 py-2.5 font-semibold text-white disabled:opacity-40"
          >
            {labels.button}
          </button>
          <button
            type="button"
            onClick={() => {
              setPrimary(SAMPLES[tool].primary);
              setSecondary(SAMPLES[tool].secondary ?? "");
              setRan(0);
            }}
            className="rounded-lg border border-gray-300 dark:border-gray-700 px-5 py-2.5 font-semibold"
          >
            Try a sample
          </button>
        </div>
      </div>

      {result && score !== null && (
        <div
          data-testid="micro-tool-result"
          className="rounded-xl border border-gray-200 dark:border-gray-800 p-5 space-y-4"
        >
          <div className="flex items-baseline gap-3">
            <span className="text-5xl font-extrabold" data-testid="micro-tool-score">
              {score}
            </span>
            <span className="text-gray-500">/ 100</span>
            <span className="font-semibold">
              {result.kind === "bullet-xray" && result.data.grade}
              {result.kind === "keyword-gap" &&
                `${result.data.matched.length} of ${result.data.totalKeywords} keywords matched`}
              {result.kind === "job-post-decoder" &&
                `${result.data.redFlags.length} red flag${result.data.redFlags.length === 1 ? "" : "s"} found`}
              {result.kind === "lie-detector" && result.data.verdict}
            </span>
          </div>
          <div
            className="h-3 rounded-full bg-gray-200 dark:bg-gray-800"
            role="progressbar"
            aria-valuenow={score}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${meta.name} score`}
          >
            <div
              className="h-3 rounded-full bg-cyan-500"
              style={{ width: `${score}%` }}
            />
          </div>

          {result.kind === "bullet-xray" && (
            <ul className="space-y-2 text-sm">
              {result.data.checks.map((c) => (
                <li key={c.id}>
                  <span aria-hidden>{c.pass ? "✓" : "✗"}</span>{" "}
                  <span className="font-medium">{c.label}</span>{" "}
                  <span className="text-gray-500">
                    ({c.points}/{c.maxPoints})
                  </span>
                  {c.fix && <span className="block pl-5 text-gray-600 dark:text-gray-300">Fix: {c.fix}</span>}
                </li>
              ))}
            </ul>
          )}

          {result.kind === "keyword-gap" && (
            <div className="space-y-3 text-sm">
              <p>
                <span className="font-semibold">Matched:</span>{" "}
                {result.data.matched.join(", ") || "none yet"}
              </p>
              <p>
                <span className="font-semibold">Missing:</span>{" "}
                {result.data.missing.join(", ") || "nothing — full coverage"}
              </p>
              <p className="text-gray-600 dark:text-gray-300">{result.data.honestyNote}</p>
            </div>
          )}

          {result.kind === "job-post-decoder" && (
            <div className="space-y-3 text-sm">
              <div>
                <p className="font-semibold">Must-haves (plain English)</p>
                <ul className="list-disc pl-5">
                  {result.data.mustHaves.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                  {result.data.mustHaves.length === 0 && <li>None stated clearly — ask.</li>}
                </ul>
              </div>
              <div>
                <p className="font-semibold">Nice-to-haves</p>
                <ul className="list-disc pl-5">
                  {result.data.niceToHaves.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                  {result.data.niceToHaves.length === 0 && <li>None stated.</li>}
                </ul>
              </div>
              <div>
                <p className="font-semibold">Red flags</p>
                <ul className="space-y-1">
                  {result.data.redFlags.map((r) => (
                    <li key={r.flag}>
                      <span aria-hidden>⚠</span> <span className="font-medium">{r.flag}</span> — {r.plain}
                    </li>
                  ))}
                  {result.data.redFlags.length === 0 && <li>None detected.</li>}
                </ul>
              </div>
            </div>
          )}

          {result.kind === "lie-detector" && (
            <div className="space-y-2 text-sm">
              <p className="font-semibold">The receipt</p>
              <ul className="list-disc pl-5 space-y-1">
                {result.data.receipt.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Share card + CTA (ART-157) */}
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href={buildCtaHref(tool, ref)}
              className="rounded-lg bg-cyan-600 px-5 py-2.5 font-semibold text-white"
            >
              Run my free full audit
            </Link>
            <button
              type="button"
              onClick={() =>
                copy(
                  "share",
                  `${buildShareText(tool, score)} ${buildShareUrl(tool, score, ref)}`
                )
              }
              className="rounded-lg border border-gray-300 dark:border-gray-700 px-5 py-2.5 font-semibold"
            >
              {copied === "share" ? "Copied!" : "Copy share text"}
            </button>
            <button
              type="button"
              onClick={downloadShareCard}
              className="rounded-lg border border-gray-300 dark:border-gray-700 px-5 py-2.5 font-semibold"
            >
              Download share card
            </button>
          </div>
        </div>
      )}

      {!embed && (
        <details className="rounded-xl border border-gray-200 dark:border-gray-800 p-5">
          <summary className="cursor-pointer font-semibold">
            Embed this tool on your blog or coaching site
          </summary>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            Free to embed. Add <code>?ref=your-code</code> for attribution and{" "}
            <code>&amp;brand=Your Name</code> for co-branding.
          </p>
          <textarea
            readOnly
            aria-label="Embed code"
            rows={3}
            value={buildEmbedSnippet(tool, { ref, brand })}
            className="mt-3 w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-3 py-2 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => copy("embed", buildEmbedSnippet(tool, { ref, brand }))}
            className="mt-2 rounded-lg border border-gray-300 dark:border-gray-700 px-4 py-2 text-sm font-semibold"
          >
            {copied === "embed" ? "Copied!" : "Copy embed code"}
          </button>
        </details>
      )}
    </section>
  );
}
