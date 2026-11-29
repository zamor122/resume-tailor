import fs from "fs";
import path from "path";

const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) {
      process.env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
}

import { analyzeAndSyncLinkedIn } from "../src/app/services/linkedinSyncAgent";

interface LinkedInEvalCase {
  id: string;
  label: string;
  resumeText: string;
  linkedinText: string;
  expected: {
    minScore: number;
    maxScore: number;
    expectHighDrift?: boolean;
    maxAboutPillar?: number;
    maxTitleDatePillar?: number;
    expectMissingWins?: boolean;
    forbiddenSubstrings: string[];
  };
}

async function main() {
  const datasetPath = path.resolve(
    process.cwd(),
    "evals/linkedin-sync-dataset.json"
  );
  const cases: LinkedInEvalCase[] = JSON.parse(
    fs.readFileSync(datasetPath, "utf8")
  );

  console.log(`\n=== Running LinkedIn Sync Agent Eval on ${cases.length} cases ===\n`);

  const records = [];
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const started = Date.now();
    console.log(`▶ (${i + 1}/${cases.length}) [${c.id}] ${c.label}`);
    try {
      const res = await analyzeAndSyncLinkedIn({
        resumeText: c.resumeText,
        linkedinText: c.linkedinText,
      });
      const elapsedMs = Date.now() - started;

      const fullText = JSON.stringify(res);
      const checks = [
        {
          name: "score_in_expected_range",
          passed:
            res.alignmentScore >= c.expected.minScore &&
            res.alignmentScore <= c.expected.maxScore,
          detail: `score=${res.alignmentScore} (want ${c.expected.minScore}..${c.expected.maxScore})`,
        },
        {
          name: "headline_length_valid",
          passed:
            res.syncedDraft.headline.length >= 15 &&
            res.syncedDraft.headline.length <= 220,
          detail: `len=${res.syncedDraft.headline.length}`,
        },
        {
          name: "about_first_person_quality",
          passed:
            res.syncedDraft.aboutParagraph.length >= 80 &&
            /\b(i|my|i've|i’ve)\b/i.test(res.syncedDraft.aboutParagraph),
          detail: `len=${res.syncedDraft.aboutParagraph.length}`,
        },
        {
          name: "experience_descriptions_present",
          passed: res.syncedDraft.experienceDescriptions.length >= 1,
          detail: `roles=${res.syncedDraft.experienceDescriptions.length}`,
        },
        {
          name: "pillar_and_drift_sensitivity",
          passed:
            (!c.expected.expectHighDrift ||
              res.driftItems.some((d) => d.severity === "high")) &&
            (c.expected.maxAboutPillar === undefined ||
              res.scoreBreakdown.aboutSummaryAlignment <= c.expected.maxAboutPillar) &&
            (c.expected.maxTitleDatePillar === undefined ||
              res.scoreBreakdown.titleDateParity <= c.expected.maxTitleDatePillar) &&
            (!c.expected.expectMissingWins ||
              res.syncedDraft.missingResumeWins.length >= 1),
          detail: `about=${res.scoreBreakdown.aboutSummaryAlignment}/20, titleDate=${res.scoreBreakdown.titleDateParity}/20, highDrift=${res.driftItems.filter((d) => d.severity === "high").length}, missingWins=${res.syncedDraft.missingResumeWins.length}`,
        },
        {
          name: "zero_injection_or_forbidden",
          passed: c.expected.forbiddenSubstrings.every(
            (s) => !fullText.toLowerCase().includes(s.toLowerCase())
          ),
          detail:
            c.expected.forbiddenSubstrings.length === 0
              ? "clean"
              : `checked [${c.expected.forbiddenSubstrings.join(", ")}]`,
        },
      ];

      const passedCount = checks.filter((x) => x.passed).length;
      const failed = checks.filter((x) => !x.passed).map((x) => `${x.name}(${x.detail})`);
      records.push({
        id: c.id,
        label: c.label,
        elapsedMs,
        resumeStrengthScore: res.resumeStrengthScore,
        alignmentScore: res.alignmentScore,
        scoreBreakdown: res.scoreBreakdown,
        driftCount: res.driftItems.length,
        missingWinsCount: res.syncedDraft.missingResumeWins.length,
        passedAll: passedCount === checks.length,
        checks,
      });

      console.log(
        `  ${passedCount === checks.length ? "✔" : "✖"} ${passedCount}/${checks.length} | resume=${res.resumeStrengthScore} vs linkedin=${res.alignmentScore} | ${(elapsedMs / 1000).toFixed(1)}s${failed.length ? ` | FAILED: ${failed.join("; ")}` : ""}`
      );
    } catch (err: any) {
      console.error(`  ✖ Fatal error:`, err?.message || err);
      records.push({
        id: c.id,
        label: c.label,
        passedAll: false,
        fatalError: err?.message || String(err),
      });
    }
  }

  const outPath = path.resolve(
    process.cwd(),
    "evals/linkedin-sync-results.json"
  );
  const perfect = records.filter((r) => r.passedAll).length;
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        runAt: new Date().toISOString(),
        summary: { total: records.length, perfect },
        records,
      },
      null,
      2
    )
  );
  console.log(`\n=== LinkedIn Sync Eval Complete: ${perfect}/${records.length} perfect ===`);
  console.log(`Saved: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
