import type { AgentState, CandidateProfile } from "../state";
import { generateWithFallback } from "@/app/services/model-fallback";
import { resolveStepModel } from "@/app/runtime/cost-guard";
import { parseJSONFromText } from "@/app/utils/json-extractor";
import {
  classifySeniorityTier,
  extractSuccessPillars,
  buildCareerArcContext,
  type SeniorityTier,
} from "@/app/utils/seniorityClassifier";
import { detectIndustryCategory } from "@/app/config/domainTaxonomy";
import { getOrSynthesizeJobKnowledge, resolveCanonicalTitle } from "@/app/services/jobKnowledge";
import { emitAgentProgress } from "@/app/utils/agentProgressEmitter";

const PROFILE_PROMPT = (resumeSnippet: string) => `
You are analyzing a resume to extract candidate profile information.
Output ONLY valid JSON with these fields:
{
  "primaryTitle": "most recent job title or target role",
  "seniorityLevel": "entry|mid|senior|lead_manager|executive",
  "topSkills": ["skill1", "skill2", ...up to 8 primary skills],
  "domain": "e.g. Full Stack Web, Cloud Infrastructure, Healthcare, Finance",
  "searchQuery": "concise search query to find matching job postings, e.g. Senior Full Stack Engineer remote"
}

Resume (first 1500 chars):
${resumeSnippet}

JSON only, no markdown:`;

export async function candidateProfilerNode(
  state: AgentState
): Promise<Partial<AgentState>> {
  const jd = state.rawJobDescription || state.selectedJobDescription || "";
  try {
    emitAgentProgress({
      step: "analyzing",
      tool: "Career Profiler",
      message: "Classifying target industry domain and seniority scope...",
      progress: 34,
    });
    const snippet = state.rawResume.slice(0, 1500);
    const result = await Promise.race([
      generateWithFallback(
        PROFILE_PROMPT(snippet),
        resolveStepModel("readResume", state.modelKey),
        { maxTokens: 250, temperature: 0, seed: 42 },
        state.sessionApiKeys
      ),
      new Promise<{ text: string }>((resolve) =>
        setTimeout(() => resolve({ text: "" }), 3500)
      ),
    ]);

    const parsedProfile = result.text
      ? parseJSONFromText<CandidateProfile>(result.text)
      : null;

    // Prioritize target jobTitle over candidate's historical resume title for role classification
    const targetTitle = state.jobTitle || parsedProfile?.primaryTitle || state.resumeAST?.experience?.[0]?.title || "Professional";
    const seniorityTier: SeniorityTier = classifySeniorityTier(targetTitle, jd);
    const successPillars = extractSuccessPillars(jd, targetTitle);
    const careerArc = buildCareerArcContext(state.resumeAST?.experience, parsedProfile?.domain);

    const industryCategory = detectIndustryCategory(targetTitle, jd);
    const canonicalRole = resolveCanonicalTitle(targetTitle, industryCategory);
    let jobKnowledge = undefined;
    try {
      jobKnowledge = await Promise.race([
        getOrSynthesizeJobKnowledge(
          targetTitle,
          jd,
          state.sessionApiKeys?.["GOOGLE_GENERATIVE_AI_API_KEY"] || state.sessionApiKeys?.["GEMINI_API_KEY"]
        ),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3000)),
      ]);
    } catch {
      // Fallback silently if knowledge resolution fails
    }

    const profile: CandidateProfile = {
      primaryTitle: targetTitle,
      canonicalRole,
      industryCategory,
      seniorityLevel: seniorityTier,
      seniorityTier,
      topSkills: parsedProfile?.topSkills || [],
      domain: parsedProfile?.domain || "General",
      searchQuery: parsedProfile?.searchQuery || `${targetTitle} job opening`,
      successPillars,
      careerArc,
      jobKnowledge,
    };

    return {
      candidateProfile: profile,
      jobTitle: state.jobTitle || parsedProfile?.primaryTitle,
      canonicalRole,
      industryCategory,
      jobKnowledge,
      seniorityTier,
      successPillars,
      careerArc,
      logs: [
        `[candidateProfiler] Profile extracted: ${targetTitle} (${profile.seniorityLevel}, ${industryCategory})`,
      ],
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const fallbackTitle = state.jobTitle || "Professional";
    const seniorityTier: SeniorityTier = classifySeniorityTier(fallbackTitle, jd);
    const successPillars = extractSuccessPillars(jd, fallbackTitle);
    const careerArc = buildCareerArcContext(state.resumeAST?.experience);
    const industryCategory = detectIndustryCategory(fallbackTitle, jd);
    const canonicalRole = resolveCanonicalTitle(fallbackTitle, industryCategory);
    let jobKnowledge = undefined;
    try {
      jobKnowledge = await getOrSynthesizeJobKnowledge(
        fallbackTitle,
        jd,
        state.sessionApiKeys?.["GOOGLE_GENERATIVE_AI_API_KEY"] || state.sessionApiKeys?.["GEMINI_API_KEY"]
      );
    } catch {
      // Fallback silently if knowledge resolution fails
    }

    return {
      candidateProfile: {
        primaryTitle: fallbackTitle,
        canonicalRole,
        industryCategory,
        seniorityLevel: seniorityTier,
        seniorityTier,
        topSkills: [],
        domain: "General",
        searchQuery: `${fallbackTitle} job opening`,
        successPillars,
        careerArc,
        jobKnowledge,
      },
      jobTitle: state.jobTitle,
      canonicalRole,
      industryCategory,
      jobKnowledge,
      seniorityTier,
      successPillars,
      careerArc,
      errors: [`[candidateProfiler] Fallback used: ${errMsg}`],
    };
  }
}
