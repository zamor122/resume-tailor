import type { AgentState, BulletPlan, JobAudit, JobBulletChange, RecencyTier } from "../state";
import { emitAgentProgress } from "@/app/utils/agentProgressEmitter";
import { roleEndRank } from "@/app/utils/changeQuality";

export function getRecencyTier(jobIndex: number): RecencyTier {
  if (jobIndex === 0 || jobIndex === 1) {
    return "recent_deep";
  }
  if (jobIndex === 2 || jobIndex === 3) {
    return "mid_career";
  }
  return "foundational";
}

export function getRecencyRationale(
  tier: RecencyTier,
  jobIndex: number,
  job?: { company?: string | null; title?: string | null; dates?: string | null },
  keywords: string[] = []
): string {
  const role = job?.company ? `your ${job.company} role${job.dates ? ` (${job.dates})` : ""}` : `role ${jobIndex + 1}`;
  const terms = keywords.slice(0, 3).map((k) => `“${k}”`).join(", ");
  const focus = terms ? `only where a bullet can truthfully show ${terms}` : "only where a bullet has concrete evidence to surface";
  return tier === "recent_deep"
    ? `Rewrite ${role} first, ${focus}`
    : `Touch ${role} lightly, ${focus}; leave the rest as you wrote it`;
}

/** Older roles: at most the 2 most relevant bullets (job-term overlap / quantified evidence first). Trivial rewrites are suppressed later, so an older role is never padded with no-op diffs. */
function pickOlderRoleBullets(description: string, keywords: string[]): number[] {
  return getBulletsList(description || "")
    .map((bullet, bulletIndex) => {
      const lower = bullet.toLowerCase();
      const overlap = keywords.filter((k) => lower.includes(k.toLowerCase())).length;
      const quantified = /\b\d[\d,.]*\s*(%|people|customers|tickets|cases|orders|stores|hours|days|weeks|months|users|records)\b|\$\d/i.test(bullet) ? 1 : 0;
      const action = /\b(led|managed|built|delivered|improved|reduced|increased|trained|supported|resolved|coordinated|maintained|provided|assisted)\b/i.test(bullet) ? 0.5 : 0;
      return { bulletIndex, score: overlap * 2 + quantified + action + Math.min(bullet.length, 160) / 1000 };
    })
    .sort((a, b) => b.score - a.score || a.bulletIndex - b.bulletIndex)
    .slice(0, 2)
    .map((c) => c.bulletIndex)
    .sort((a, b) => a - b);
}

export function bulletPlannerNode(state: AgentState): Partial<AgentState> {
  const { preferences, resumeAST, sortedMissingKeywords = [] } = state;
  const experience = resumeAST?.experience || [];
  const { intensity, sectionsToModify } = preferences;

  console.log(`[bulletPlanner] ▶ Starting planner`, {
    intensity,
    experienceJobsCount: experience.length,
    missingKeywordsCount: sortedMissingKeywords.length,
    sectionsToModify,
  });

  emitAgentProgress({
    step: "matching",
    tool: "Tailoring Planner",
    message: `Selecting high-impact edits across ${experience.length} role${experience.length === 1 ? "" : "s"} (${sortedMissingKeywords.length} keyword targets)...`,
    progress: 58,
  });

  let bulletPlan: BulletPlan;
  const hasOriginalSummary = Boolean(resumeAST?.summary && resumeAST.summary.trim().length > 0);
  const planSummaryChange = sectionsToModify?.summary !== false && hasOriginalSummary;
  const planSkillsChange = sectionsToModify?.skills !== false;

  if (intensity === "minimal") {
    // Touch at most 2 bullets across jobs where missing keywords are highest
    const topChanges = sectionsToModify?.experience !== false
      ? pickTopBulletsAcrossJobs(experience, sortedMissingKeywords, 2).map((c) => ({
          ...c,
          recencyTier: getRecencyTier(c.jobIndex),
        }))
      : [];
    bulletPlan = {
      summaryChange: false,
      skillsChange: false,
      jobBulletChanges: topChanges,
    };
  } else if (intensity === "targeted") {
    // Universal Recency-Graduated Pipeline: process every job chunk with recency-graduated depth
    const recencyOrder = experience
      .map((job, i) => ({ i, rank: roleEndRank(job.dates) }))
      .sort((a, b) => b.rank - a.rank || a.i - b.i)
      .map((x) => x.i);
    const jobChanges: JobBulletChange[] = sectionsToModify?.experience !== false
      ? experience.flatMap((job, i): JobBulletChange[] => {
          const tier = getRecencyTier(i);
          const isRecent = recencyOrder.indexOf(i) < 2;
          if (isRecent) {
            return [{ jobIndex: i, bulletIndices: "all" as const, reason: getRecencyRationale(tier, i, job, sortedMissingKeywords), recencyTier: tier }];
          }
          const bulletIndices = pickOlderRoleBullets(job.description || "", sortedMissingKeywords);
          return bulletIndices.length
            ? [{ jobIndex: i, bulletIndices, reason: getRecencyRationale(tier, i, job, sortedMissingKeywords), recencyTier: tier }]
            : [];
        })
      : [];
    bulletPlan = {
      summaryChange: planSummaryChange,
      skillsChange: planSkillsChange,
      jobBulletChanges: jobChanges,
    };
  } else {
    // Complete Overhaul: all bullets across all jobs
    const jobChanges: JobBulletChange[] = sectionsToModify?.experience !== false
      ? experience.map((_, i) => {
          const tier = getRecencyTier(i);
          return {
            jobIndex: i,
            bulletIndices: "all" as const,
            reason: getRecencyRationale(tier, i, experience[i], sortedMissingKeywords),
            recencyTier: tier,
          };
        })
      : [];
    bulletPlan = {
      summaryChange: planSummaryChange,
      skillsChange: planSkillsChange,
      jobBulletChanges: jobChanges,
    };
  }

  const jobAudits: JobAudit[] = experience.map((job, idx) => {
    const tier = getRecencyTier(idx);
    const planChange = bulletPlan.jobBulletChanges.find((c) => c.jobIndex === idx);
    if (planChange) {
      return {
        jobIndex: idx,
        hasChanges: true,
        bulletIndices: planChange.bulletIndices,
        auditRationale: planChange.reason || getRecencyRationale(tier, idx, job, sortedMissingKeywords),
        recencyTier: tier,
      };
    }
    return {
      jobIndex: idx,
      hasChanges: false,
      bulletIndices: [],
      auditRationale: `Left your ${job.company || `role ${idx + 1}`} role${job.dates ? ` (${job.dates})` : ""} unchanged — no bullet there truthfully shows ${sortedMissingKeywords.slice(0, 2).map((k) => `“${k}”`).join(" or ") || "new evidence"}`,
      recencyTier: tier,
    };
  });

  bulletPlan.jobAudits = jobAudits;

  const totalBulletsToModify = bulletPlan.jobBulletChanges.reduce(
    (sum, c) => sum + (c.bulletIndices === "all" ? 99 : c.bulletIndices.length),
    0
  );

  console.log(`[bulletPlanner] ✔ Plan generated`, {
    intensity,
    summaryChange: bulletPlan.summaryChange,
    skillsChange: bulletPlan.skillsChange,
    totalBulletsToModify,
    jobChanges: bulletPlan.jobBulletChanges.map((c) => ({
      jobIndex: c.jobIndex,
      company: experience[c.jobIndex]?.company || `Job ${c.jobIndex}`,
      bulletIndices: c.bulletIndices,
    })),
  });

  return {
    bulletPlan,
    logs: [
      `[bulletPlanner] Intensity: ${intensity.toUpperCase()} -> Plan: ${bulletPlan.summaryChange ? "Summary + " : ""}${totalBulletsToModify > 50 ? "All experience bullets" : `${totalBulletsToModify} experience bullets`}`,
    ],
  };
}

function isBullet(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^<\/?(?:think|thought|reasoning|cot)/i.test(trimmed)) return false;
  if (/^(\*{1,3}|#{1,6})\s*Analyze/i.test(trimmed)) return false;
  if (/^\*{1,2}[a-zA-Z0-9]/.test(trimmed)) return false;
  if (/^#{1,6}\s+/.test(trimmed)) return false;

  return (
    /^([-*•–—●○■▪✦★◦▸\u2022\u25cf\u25cb\u25aa\u25ab]|\d+[.)])\s+/.test(trimmed) ||
    /^[•–—●○■▪✦★◦▸\u2022\u25cf\u25cb\u25aa\u25ab]/.test(trimmed)
  );
}

function getBulletsList(text: string): string[] {
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const bulletLines = lines.filter(isBullet);
  if (bulletLines.length > 0) return bulletLines;
  return lines;
}

function pickTopBulletsAcrossJobs(
  experience: Array<{ description: string }>,
  missingKeywords: string[],
  maxTotal: number
): Array<{ jobIndex: number; bulletIndices: number[]; reason: string }> {
  if (experience.length === 0) return [];

  const candidates: Array<{ jobIndex: number; bulletIndex: number; gapScore: number }> = [];

  experience.forEach((job, ji) => {
    const bullets = getBulletsList(job.description || "");

    bullets.forEach((b, bi) => {
      const bLower = b.toLowerCase();
      // Count how many missing keywords could be relevant or are missing
      const keywordGap = missingKeywords.filter((kw) => !bLower.includes(kw.toLowerCase())).length;
      // Recency bonus: recent roles are higher priority for recruiters
      const recencyBonus = Math.max(0, 10 - ji * 2);
      // Slight bonus for top bullets in a job (first 2 bullets are highest impact)
      const positionBonus = bi === 0 ? 3 : bi === 1 ? 2 : 0;
      const gapScore = keywordGap * 2 + recencyBonus + positionBonus;

      candidates.push({ jobIndex: ji, bulletIndex: bi, gapScore });
    });
  });

  candidates.sort((a, b) => b.gapScore - a.gapScore);

  // Distribute across jobs rather than dumping all into job 0
  const maxPerJob = experience.length > 1
    ? Math.max(2, Math.ceil(maxTotal / Math.min(experience.length, 3)))
    : maxTotal;

  const jobCounts: Record<number, number> = {};
  const selected: Array<{ jobIndex: number; bulletIndex: number }> = [];

  for (const cand of candidates) {
    if (selected.length >= maxTotal) break;
    const currentCount = jobCounts[cand.jobIndex] || 0;
    if (currentCount < maxPerJob) {
      selected.push(cand);
      jobCounts[cand.jobIndex] = currentCount + 1;
    }
  }

  // If strict per-job cap left remaining slots, fill from top remaining candidates
  if (selected.length < maxTotal) {
    for (const cand of candidates) {
      if (selected.length >= maxTotal) break;
      if (!selected.some(s => s.jobIndex === cand.jobIndex && s.bulletIndex === cand.bulletIndex)) {
        selected.push(cand);
      }
    }
  }

  const byJob: Record<number, number[]> = {};
  selected.forEach(({ jobIndex, bulletIndex }) => {
    if (!byJob[jobIndex]) byJob[jobIndex] = [];
    byJob[jobIndex].push(bulletIndex);
  });

  return Object.entries(byJob).map(([ji, bis]) => ({
    jobIndex: Number(ji),
    bulletIndices: bis.sort((a, b) => a - b),
    reason: "highest keyword gap optimization",
  }));
}
