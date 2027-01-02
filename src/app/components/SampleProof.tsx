import React from "react";
import Link from "next/link";

/**
 * ART-011 — honest proof block.
 *
 * Everything shown here is copied from the public, anonymized sample at
 * /sample-result (Operations Lead -> Supply Chain & Inventory role, 54 -> 81
 * under the deterministic rubric). There are deliberately NO user quotes,
 * user counts, hiring logos, or outcome multipliers on this component:
 * none exist that the owner has supplied and consented to publish. When the
 * owner supplies real, dated, consented quotes they belong on
 * /sample-result first and can be mirrored here — never invented.
 */
export default function SampleProof() {
  return (
    <section
      data-testid="sample-proof"
      aria-label="Sample before and after proof"
      className="max-w-6xl mx-auto px-4 sm:px-6 py-10"
    >
      <div className="neo-box bg-[var(--design-surface)] border-2 border-[var(--design-border)] rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--design-accent)]">
            Proof, not promises — anonymized sample
          </p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[var(--design-ink)]">
            See a real before/after before you upload anything
          </h2>
          <p className="text-sm sm:text-base text-[var(--design-ink-muted)] leading-relaxed max-w-3xl">
            One anonymized sample run — an Operations Lead applying to a Supply
            Chain &amp; Inventory role — scored <strong>54/100 before</strong>{" "}
            and <strong>81/100 after</strong> grounded rewrites, with zero
            invented metrics and zero fake titles. Same input, same score:
            the rubric is deterministic and reproducible.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-4 text-sm leading-relaxed">
          <div className="rounded-2xl border border-[var(--design-border-soft)] p-4 space-y-2">
            <p className="text-xs font-mono font-bold uppercase text-[var(--design-ink-muted)]">
              Before
            </p>
            <p className="text-[var(--design-ink)]">
              “Used Excel spreadsheets to check stock levels and order
              replacements for 3 stores.”
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--design-border-soft)] bg-[var(--design-success-tint)] p-4 space-y-2">
            <p className="text-xs font-mono font-bold uppercase text-[var(--design-success)]">
              After — grounded rewrite
            </p>
            <p className="text-[var(--design-ink)]">
              “<strong>Executed weekly inventory reconciliation and
              purchase-order replenishment</strong> in Excel across 3 retail
              locations to prevent stockouts.”
            </p>
            <p className="text-xs text-[var(--design-ink-muted)]">
              Why: surfaces real experience — “inventory reconciliation”,
              “SOP training”, “quality audits” — without fabricating
              percentages. Keywords your resume cannot support are refused,
              not stuffed.
            </p>
          </div>
        </div>

        <ol className="grid sm:grid-cols-3 gap-4 text-sm">
          {[
            ["1. Score first, free", "Run a free ATS audit and see your deterministic match score and missing keywords before paying anything."],
            ["2. Accept or deny every change", "Each rewrite is shown as a diff with its rationale. Nothing enters your resume without your say-so."],
            ["3. Honesty gate, always", "Claims are checked against your source resume. Unsupported keywords are refused — the score never inflates on invented experience."],
          ].map(([title, body]) => (
            <li key={title} className="rounded-2xl border border-[var(--design-border-soft)] p-4 space-y-1.5">
              <p className="font-bold text-[var(--design-ink)]">{title}</p>
              <p className="text-[var(--design-ink-muted)] leading-relaxed">{body}</p>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/sample-result"
            className="inline-flex items-center min-h-[44px] px-5 py-2.5 rounded-full font-bold text-sm bg-[var(--design-accent)] text-[var(--design-accent-ink)] hover:underline"
          >
            Inspect the full anonymized sample result →
          </Link>
          <Link
            href="/how-scoring-works"
            className="inline-flex items-center min-h-[44px] px-5 py-2.5 rounded-full font-bold text-sm border-2 border-[var(--design-border)] text-[var(--design-ink)] hover:underline"
          >
            How the score is calculated →
          </Link>
        </div>
      </div>
    </section>
  );
}
