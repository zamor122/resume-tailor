import { describe, expect, it } from "vitest";
import { weaveEvidenceFacts, integrateFactClause, specificChangeReason } from "@/app/utils/changeQuality";
import { plainEnglishReason } from "@/app/utils/changeReason";
import { fallbackElicitationQuestions } from "@/app/utils/elicitation";

const experience = [
  { company: "Northwind", title: "Operations Analyst", dates: "2022-Present", description: "- Built reporting workflows for operations managers\n- Cleaned customer records in the database" },
  { company: "Cascade", title: "Support Specialist", dates: "2020-2022", description: "- Answered support requests from customers by phone and email\n- Filed paperwork for the office" },
];
const suggestions = [
  { id: "s1", section: "Cascade – Support Specialist", originalText: "Answered support requests from customers by phone and email", suggestedText: "Answered support requests from customers by phone and email", reason: "", keywords: [], status: "accepted", jobIndex: 1, bulletIndex: 0 },
  { id: "s2", section: "Northwind – Operations Analyst", originalText: "Cleaned customer records in the database", suggestedText: "Cleaned customer records in the database", reason: "", keywords: [], status: "accepted", jobIndex: 0, bulletIndex: 1 },
] as never[];

describe("interview placement", () => {
  it("places manager/turnaround fact on reporting-workflows bullet, integrated not parenthesized", () => {
    const out = weaveEvidenceFacts(suggestions, [{ question: "How many managers used your reporting, and what happened to turnaround?", answer: "6 managers, cut from 60 to 35 minutes" }], experience);
    const hit = out.find((s) => s.suggestedText.includes("6 managers"));
    expect(hit?.originalText).toContain("reporting workflows");
    expect(hit?.suggestedText).toContain("covering 6 managers, cut from 60 to 35 minutes");
    expect(hit?.suggestedText).not.toContain("(");
  });

  it("places records fact on records bullet and requests fact on support bullet", () => {
    const out = weaveEvidenceFacts(suggestions, [
      { question: "How many records did you clean?", answer: "2,400 records" },
      { question: "How many requests per week?", answer: "120 requests/week" },
    ], experience);
    expect(out.find((s) => s.suggestedText.includes("2,400"))?.originalText).toContain("records");
    expect(out.find((s) => s.suggestedText.includes("120"))?.originalText).toContain("support requests");
  });

  it("integrates pronoun-verb answers as gerund clause keeping numbers", () => {
    expect(integrateFactClause("Improved the intake process", "I reduced wait times from 5 weeks to 3 weeks"))
      .toBe("Improved the intake process, reducing wait times from 5 weeks to 3 weeks.");
  });

  it("WHY never duplicates the same quote", () => {
    const fact = { question: "Scale?", answer: "6 managers, cut from 60 to 35 minutes" };
    const s = { id: "x", section: "Northwind", originalText: "Built workflows", suggestedText: "Built workflows, covering 6 managers, cut from 60 to 35 minutes.", reason: "", keywords: [], status: "accepted", evidenceFacts: [fact, fact] } as never;
    const reason = specificChangeReason(s);
    expect(reason.match(/6 managers/g)).toHaveLength(1);
    const plain = plainEnglishReason({ ...(s as object), reason: `Added what you told us: “${fact.answer}”; Added what you told us: “${fact.answer}”` } as never);
    expect(plain?.match(/6 managers/g)).toHaveLength(1);
    // weaving twice does not duplicate
    const once = weaveEvidenceFacts(suggestions, [fact], experience);
    const twice = weaveEvidenceFacts(once, [fact], experience);
    expect(JSON.stringify(twice).match(/6 managers/g)?.length).toBeLessThanOrEqual(3); // bullet + reason + fact record
    expect(twice.find((x) => x.evidenceFacts?.length)?.evidenceFacts).toHaveLength(1);
  });

  it("fallback questions are grounded in resume and job", () => {
    const qs = fallbackElicitationQuestions({
      resume: "Jordan Ellis\nNorthwind | Operations Analyst | 2022 - Present\n- Built reporting workflows for operations managers\n- Cleaned customer records in the database\nCascade | Support Specialist | 2020 - 2022\n- Answered support requests from customers",
      jobDescription: "SaaS Operations Analyst. You will own churn reduction analytics for enterprise accounts. Experience with stakeholder reporting and process improvement required.",
      jobTitle: "SaaS Operations Analyst",
    });
    expect(qs).toHaveLength(3);
    expect(qs[0].question).toContain("reporting workflows");
    expect(qs.map((q) => q.question).join(" ")).toMatch(/churn|Northwind/);
    expect(qs[0].question).not.toContain("most proud of in this area");
  });
});
