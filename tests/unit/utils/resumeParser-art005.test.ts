import { describe, it, expect } from "vitest";
import { parseResume, validateParsedResume } from "@/app/utils/resumeParser";
import { parseResumeSections } from "@/app/utils/resumePdfStructure";

describe("ART-005 & ART-050 parser edge-cases and section separation", () => {
  it("preserves parenthesized phone numbers like (555) 010-2847 intact", () => {
    const raw = `Alex Morgan
(555) 010-2847 | alex.morgan@example.com | Austin, TX

EXPERIENCE
BrightHome Retail - Assistant Manager
2018 – 2021
- Managed 12 floor associates and inventory receiving.`;
    const parsed = parseResume(raw);
    expect(parsed.contactInfo.phone).toBe("(555) 010-2847");
    expect(parsed.contactInfo.email).toBe("alex.morgan@example.com");

    const check = validateParsedResume(raw, parsed);
    expect(check.checks.phoneIntact).toBe(true);
    expect(check.checks.emailIntact).toBe(true);
  });

  it("handles inverted multi-column headers like '2021 - ASSISTANT MANAGER, BRIGHTHOME RETAIL 2018'", () => {
    const raw = `Jordan Lee
(555) 010-2847 | jordan@example.com

EXPERIENCE
2021 - ASSISTANT MANAGER, BRIGHTHOME RETAIL 2018
- Oversaw shift scheduling and customer escalations.
- Cut shrink by 14% across seasonal cycles.`;
    const parsed = parseResume(raw);
    expect(parsed.experience.length).toBe(1);
    expect(parsed.experience[0].title).toBe("ASSISTANT MANAGER");
    expect(parsed.experience[0].company).toBe("BRIGHTHOME RETAIL");
    expect(parsed.experience[0].dates).toBe("2018 – 2021");
  });

  it("keeps Objective, Volunteer, Caregiving Gap, Education, and Certifications strictly separate", () => {
    const raw = `# Taylor Brooks
(555) 010-2847 | taylor@example.com

## Objective
Transitioning retail operations lead targeting regional inventory management.

## Experience
Northstar Logistics - Shift Supervisor
2019 – 2022
- Coordinated 18 warehouse associates across 2 shifts.

2022 – 2024 Caregiving Sabbatical
- Full-time family caregiving break.

## Volunteer
Habitat for Humanity Volunteer
2020 – 2021
- Organized weekend site supplies.

## Education
B.S. Supply Chain Management - Texas State University - 2018

## Certifications
OSHA 10-Hour General Industry
Lean Six Sigma Yellow Belt`;

    const parsed = parseResume(raw);
    expect(parsed.sections).toContain("Objective");
    expect(parsed.sections).toContain("Volunteer");
    expect(parsed.sections).toContain("Education");
    expect(parsed.sections).toContain("Certifications");
    expect(parsed.objective).toContain("Transitioning retail operations lead");
    expect(parsed.volunteer?.some((v) => v.includes("Habitat for Humanity"))).toBe(true);
    expect(parsed.careerBreaks?.some((c) => c.includes("Caregiving"))).toBe(true);
    expect(parsed.skills.certifications).toContain("OSHA 10-Hour General Industry");
    expect(parsed.education).toHaveLength(1);
    expect(parsed.education[0].degree).not.toContain("OSHA");

    const pdfSections = parseResumeSections(raw);
    expect(pdfSections?.education).toContain("B.S. Supply Chain");
    expect(pdfSections?.education).not.toContain("OSHA");
    expect(pdfSections?.certifications).toContain("OSHA 10-Hour General Industry");
  });
});
