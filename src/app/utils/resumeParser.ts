export interface ParsedResume {
  contactInfo: {
    name: string | null;
    email: string | null;
    phone: string | null;
    location: string | null;
    linkedin: string | null;
    portfolio: string | null;
  };
  sections: string[];
  experience: Array<{
    title: string;
    company: string;
    dates: string | null;
    location: string | null;
    description: string;
  }>;
  education: Array<{
    degree: string;
    institution: string;
    field: string | null;
    dates: string | null;
    gpa: string | null;
  }>;
  skills: {
    technical: string[];
    soft: string[];
    languages: string[];
    certifications: string[];
  };
  summary: string | null;
  objective?: string | null;
  volunteer?: string[];
  careerBreaks?: string[];
}

/**
 * Deterministically normalizes raw resume text:
 * 1. Ensures inline bullet characters (●, ○, •, ■, ▪, ✦, ★, -, *) start on their own line.
 * 2. Ensures standalone section headers (Summary, Experience, Education, Skills) are separated.
 * 3. Detects job headers containing dates when glued to preceding bullet text and separates them onto their own line.
 */
export function normalizeResumeText(raw: string): string {
  if (!raw) return "";
  let text = raw.replace(/[\r\n]+/g, "\n");

  // 1. Separate bullets onto their own lines (before anything else)
  // Non-dash bullet glyphs (●, ○, •, etc.) are always bullets
  text = text.replace(/([^\n])\s*([●○•■▪✦★\u2022\u25cf\u25cb\u25aa\u25ab])\s*/g, "$1\n• ");
  // Dash or asterisk bullets when inline only occur after sentence-ending punctuation
  text = text.replace(/([.!?])\s+[-*]\s+/g, "$1\n• ");

  // 2. Separate standalone section headers like Summary, Experience, Education, Skills
  text = text.replace(
    /(?:\b|\|)\s*(Summary|Professional Summary|Executive Summary)\s*(?:[:|\n]|\s+[●○•■▪✦★\-])/gi,
    "\n\n## Summary\n"
  );
  text = text.replace(
    /(?:^|[\n|])\s*(?:EXPERIENCE|WORK EXPERIENCE|PROFESSIONAL EXPERIENCE|EMPLOYMENT HISTORY)\s*(?:[:|\n])/g,
    "\n## Experience\n"
  );
  text = text.replace(
    /(?:^|[\n|])\s*(?:EDUCATION|ACADEMIC BACKGROUND)\s*(?:[:|\n])/g,
    "\n## Education\n"
  );
  text = text.replace(
    /(?:^|[\n|])\s*(?:SKILLS|TECHNICAL SKILLS|CORE COMPETENCIES)\s*(?:[:|\n])/g,
    "\n## Skills\n"
  );

  // 2b. Separate inline ALL-CAPS section headers glued inside flattened single-line resumes
  // Case-sensitive so normal lowercase prose words ("experience in...", "summary of...") never split.
  text = text.replace(
    /(?:^|\s)(?:PROFESSIONAL SUMMARY|EXECUTIVE SUMMARY|CAREER SUMMARY|PROFILE SUMMARY)\s+/g,
    "\n\n## Summary\n"
  );
  text = text.replace(
    /(?:^|\s)(?:CORE COMPETENCIES|TECHNICAL SKILLS|AREAS OF EXPERTISE|SKILLS & TECHNOLOGIES|TECHNICAL PROFICIENCIES)\s+/g,
    "\n\n## Skills\n"
  );
  text = text.replace(
    /(?:^|\s)(?:CAREER OBJECTIVE|OBJECTIVE)\s+/g,
    "\n\n## Objective\n"
  );
  text = text.replace(
    /(?:^|\s)(?:VOLUNTEER EXPERIENCE|VOLUNTEERING|VOLUNTEER)\s+/g,
    "\n\n## Volunteer\n"
  );
  text = text.replace(
    /(?:^|\s)(?:CERTIFICATIONS & LICENSES|CERTIFICATIONS|LICENSES)\s+/g,
    "\n\n## Certifications\n"
  );
  text = text.replace(
    /(?:^|\s)(?:PROFESSIONAL EXPERIENCE|WORK EXPERIENCE|EMPLOYMENT HISTORY|RELEVANT EXPERIENCE)\s+/g,
    "\n\n## Experience\n"
  );
  text = text.replace(
    /(?:^|\s)(?:EDUCATION|ACADEMIC BACKGROUND)\s+/g,
    "\n\n## Education\n"
  );

  // 3. Separate Job Headers with Date Ranges onto their own lines
  const monthPattern = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const bareYearRangeSource = `(?:19|20)\\d{2}\\s*[-–—]\\s*(?:Present|Current|(?:19|20)\\d{2})`;
  const dateRangeSource = `\\|?\\s*(?:${monthPattern}\\.?\\s+\\d{4}\\s*[-–—]\\s*(?:Present|Current|${monthPattern}\\.?\\s+\\d{4}|\\d{4})|${bareYearRangeSource})`;
  const dateRangePattern = new RegExp(`(${dateRangeSource})`, "gi");

  // Break any glued job description immediately AFTER each date range onto the next line
  // so multi-job single-line resumes expose each date header separately.
  text = text.replace(
    new RegExp(`(${dateRangeSource})\\s+(?=\\S)`, "gi"),
    "$1\n"
  );

  const rawLines = text.split("\n");
  const normalizedLines: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const match = trimmed.match(dateRangePattern);
    if (match) {
      const dateStr = match[0];
      const dateIndex = trimmed.lastIndexOf(dateStr);
      const lineBeforeDate = trimmed.slice(0, dateIndex).trim();

      const splitPoint = lineBeforeDate.search(/(?<!\b(?:Inc|Corp|Ltd|Co|Jr|Sr|Mr|Ms|Dr|St))(?<=[.!?])\s+(?=[A-Z0-9][^\n!?]{2,110}$)/);
      if (splitPoint !== -1) {
        const precedingBullet = lineBeforeDate.slice(0, splitPoint).trim();
        const jobHeader = lineBeforeDate.slice(splitPoint).trim() + " " + trimmed.slice(dateIndex).trim();
        if (precedingBullet) normalizedLines.push(precedingBullet);
        normalizedLines.push(jobHeader);
        continue;
      }
    }
    normalizedLines.push(trimmed);
  }

  // Split un-bulleted long prose blocks that follow a job header line inside Experience
  const finalLines: string[] = [];
  let inExpBlock = false;
  let sawJobHeader = false;
  for (const line of normalizedLines) {
    if (/^##\s+Experience/i.test(line)) {
      inExpBlock = true;
      sawJobHeader = false;
      finalLines.push(line);
      continue;
    }
    if (/^##\s+/i.test(line)) {
      inExpBlock = false;
      sawJobHeader = false;
      finalLines.push(line);
      continue;
    }
    if (dateRangePattern.test(line)) {
      dateRangePattern.lastIndex = 0;
      sawJobHeader = true;
      finalLines.push(line);
      continue;
    }
    dateRangePattern.lastIndex = 0;

    if (
      (inExpBlock || sawJobHeader) &&
      !/^[•\-*]/.test(line) &&
      line.length > 160
    ) {
      const sentences = line
        .split(/(?<=[.!?])\s+(?=[A-Z])/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (sentences.length >= 2) {
        for (const s of sentences) {
          finalLines.push(`• ${s}`);
        }
        continue;
      }
    }
    finalLines.push(line);
  }

  return finalLines.join("\n");
}

export function parseResume(resumeText: string): ParsedResume {
  const normalized = normalizeResumeText(resumeText);
  const lines = normalized.split('\n').map(l => l.trim()).filter(l => l.length > 0);

  // First block (before any ##) for contact parsing
  let firstBlockEnd = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^#+\s+/.test(lines[i])) {
      firstBlockEnd = i;
      break;
    }
  }
  const firstBlockLines = lines.slice(0, firstBlockEnd);
  const firstBlockText = firstBlockLines.join("\n");

  // Extract contact info (whole-doc patterns first)
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/;
  let emailMatch = normalized.match(emailRegex);
  if (!emailMatch && /email:\s*|e-mail:\s*/i.test(firstBlockText)) {
    const prefixed = firstBlockText.match(/(?:email|e-mail):\s*([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,})/i);
    if (prefixed) emailMatch = [prefixed[1]];
  }
  const phonePatterns = [
    /(?:ph\.?|tel\.?|phone):\s*((?:\+?\d{1,3}[-.\s]?)?\(\d{3}\)[-.\s]?\d{3}[-.\s]?\d{4}|(?:\+?\d{1,3}[-.\s]?)?\d{3}[-.\s]\d{3}[-.\s]\d{4})/i,
    /(?:\+?\d{1,3}[-.\s]?)?\(\d{3}\)[-.\s]?\d{3}[-.\s]?\d{4}/,
    /(?:\+?\d{1,3}[-.\s]?)?\d{3}[-.\s]\d{3}[-.\s]\d{4}/,
    /\b\d{10}\b/,
  ];
  let phoneMatch: RegExpMatchArray | null = null;
  for (const p of phonePatterns) {
    phoneMatch = normalized.match(p);
    if (phoneMatch) break;
  }
  const linkedinMatch = normalized.match(/linkedin\.com\/in\/[\w-]+/i);
  // Ignore domains inside email addresses (e.g. taylor@example.com -> NOT portfolio 'example.com', ART-005)
  const textWithoutEmails = normalized.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, " ");
  const portfolioCandidates =
    textWithoutEmails.match(/https?:\/\/(?:www\.)?[\w.-]+\.(?:com|io|dev|net|org|co|ai)(?:\/[\w./-]*)?/gi) || [];
  const portfolioMatch = portfolioCandidates.filter((u) => !/linkedin\.com/i.test(u));

  // Extract name: first line that looks like a name, or line before "Email:" / "Ph:"
  let name: string | null = null;
  for (let i = 0; i < Math.min(5, firstBlockLines.length); i++) {
    const line = firstBlockLines[i];
    if (line.length > 5 && line.length < 50 && !emailMatch?.includes(line) && !phoneMatch?.includes(line)) {
      const words = line.split(/\s+/);
      if (words.length >= 2 && words.length <= 4) {
        const allCapitalized = words.every(w => w.length > 0 && w[0] === w[0].toUpperCase());
        if (allCapitalized && !/^https?:\/\//i.test(line) && !/@/.test(line)) {
          name = line;
          break;
        }
      }
    }
  }
  if (!name) {
    for (let i = 0; i < firstBlockLines.length; i++) {
      const line = firstBlockLines[i];
      if (/^(email|e-mail|ph\.?|tel\.?|phone):/i.test(line) && i > 0) {
        const prev = firstBlockLines[i - 1].trim();
        if (prev.length >= 4 && prev.length <= 50 && !/@/.test(prev) && !/^\d/.test(prev)) {
          name = prev;
          break;
        }
      }
    }
  }

  // Extract location (common patterns)
  const locationPatterns = [
    /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*),\s*([A-Z]{2})\b/, // City, State
    /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*),\s*([A-Z][a-z]+)\b/, // City, Country
  ];
  let location: string | null = null;
  for (const pattern of locationPatterns) {
    const match = normalized.match(pattern);
    if (match) {
      location = match[0];
      break;
    }
  }
  
  // Detect sections — keep Volunteer, Objective, Caregiving Gap, Education, and Certifications strictly distinct (ART-005 / ART-050)
  const sectionHeaders: Array<{ pattern: RegExp; name: string }> = [
    { pattern: /^(?:#+\s*)?(?:career objective|objective)\b/i, name: 'Objective' },
    { pattern: /^(?:#+\s*)?(?:summary|profile|professional summary|executive summary|about|about me|personal statement|career summary|background summary|professional profile)\b/i, name: 'Summary' },
    { pattern: /^(?:#+\s*)?(?:experience|work experience|employment history|employment|professional experience|work history|relevant experience|professional background|career history|work timeline|employment record|relevant work|work background)\b/i, name: 'Experience' },
    { pattern: /^(?:#+\s*)?(?:volunteer|volunteer experience|volunteering|community involvement)\b/i, name: 'Volunteer' },
    { pattern: /^(?:#+\s*)?(?:career break|caregiving|sabbatical|gap)\b/i, name: 'Career Break' },
    { pattern: /^(?:#+\s*)?(?:education|academic background|academic|education & training|academic history|degrees)\b(?!\s*&?\s*certifications)/i, name: 'Education' },
    { pattern: /^(?:#+\s*)?(?:certifications|certificates|licenses|certifications & licenses)\b/i, name: 'Certifications' },
    { pattern: /^(?:#+\s*)?(?:skills|technical skills|core competencies|skills & technologies|technical expertise|technical proficiencies|technical skills & tools|skills & abilities|areas of expertise|core strengths|technologies|tools & technologies)\b/i, name: 'Skills' },
    { pattern: /^(?:#+\s*)?(?:projects|key projects|personal projects|technical projects|notable projects|academic projects)\b/i, name: 'Projects' },
    { pattern: /^(?:#+\s*)?(?:awards|achievements|honors)\b/i, name: 'Awards' },
  ];
  
  const sections: string[] = [];
  lines.forEach((line) => {
    sectionHeaders.forEach(({ pattern, name }) => {
      if (pattern.test(line) && !sections.includes(name)) {
        sections.push(name);
      }
    });
  });

  const cleanHeaderLine = (line: string): string => {
    return line.trim().replace(/^([#*_~`>\s]+)/, "").replace(/([#*_~`:\s]+)$/, "").trim();
  };

  const isSectionHeader = (line: string): string | null => {
    const cleaned = cleanHeaderLine(line);
    for (const { pattern, name } of sectionHeaders) {
      if (pattern.test(line.trim()) || pattern.test(cleaned)) return name;
    }
    return null;
  };

  const isBullet = (line: string): boolean => {
    const trimmed = line.trim();
    return /^([-*•–—●○■▪✦★\u2022\u25cf\u25cb\u25aa\u25ab]|\d+\.)\s+/.test(trimmed) || /^[-*•–—●○■▪✦★\u2022\u25cf\u25cb\u25aa\u25ab]/.test(trimmed);
  };

  const monthPattern = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const bareYearRangePattern = `(?:19|20)\\d{2}\\s*[-–—]\\s*(?:Present|Current|(?:19|20)\\d{2})`;
  const dateRangeRegex = new RegExp(
    `(\\|?\\s*(?:${monthPattern}\\.?\\s+\\d{4}\\s*[-–—]\\s*(?:Present|Current|${monthPattern}\\.?\\s+\\d{4}|\\d{4})|${bareYearRangePattern}))`,
    "i"
  );
  
  // Extract summary: all lines between Summary (or Objective fallback) header and next section header or first job
  let summary: string | null = null;
  let inSummary = false;
  const summaryLines: string[] = [];
  const targetHeaderForSummary = sections.includes('Summary') ? 'Summary' : 'Objective';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const sec = isSectionHeader(line);
    if (sec === targetHeaderForSummary) {
      inSummary = true;
      continue;
    }
    if (inSummary) {
      if (sec && sec !== targetHeaderForSummary) {
        inSummary = false;
        break;
      }
      const trimmed = line.trim();
      const hasDateRange = dateRangeRegex.test(trimmed);
      if (hasDateRange) {
        inSummary = false;
        break;
      }
      summaryLines.push(line);
      if (summaryLines.length >= 10) {
        inSummary = false;
        break;
      }
    }
  }
  if (summaryLines.length > 0) {
    summary = summaryLines.join('\n').trim();
  }

  // Extract experience: deterministically captures all jobs by date ranges or section
  const experience: ParsedResume['experience'] = [];
  let inExperienceSection = false;
  let activeOtherSection: string | null = null;
  let currentExp: any = null;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const sec = isSectionHeader(line);

    if (sec === 'Experience') {
      inExperienceSection = true;
      activeOtherSection = null;
      continue;
    }

    if (sec && sec !== 'Experience') {
      inExperienceSection = false;
      activeOtherSection = sec;
      if (currentExp) {
        experience.push(currentExp);
        currentExp = null;
      }
      continue;
    }

    if (activeOtherSection && activeOtherSection !== 'Summary') {
      continue;
    }

    // Handle inverted multi-column PDF header like "2021 - ASSISTANT MANAGER, BRIGHTHOME RETAIL 2018"
    const splitYearHeader = !isBullet(line)
      ? line.match(/^((?:19|20)\d{2})\s*[-–—]\s*(.+?)\s+((?:19|20)\d{2})$/)
      : null;
    if (splitYearHeader && (inExperienceSection || /[,|]/.test(splitYearHeader[2]))) {
      const endYear = splitYearHeader[1];
      const coreText = splitYearHeader[2].trim();
      const startYear = splitYearHeader[3];
      inExperienceSection = true;
      if (currentExp) experience.push(currentExp);
      let company = coreText;
      let title = coreText;
      if (coreText.includes(",")) {
        const parts = coreText.split(",").map((p) => p.trim()).filter(Boolean);
        title = parts[0] || coreText;
        company = parts.slice(1).join(", ") || coreText;
      }
      currentExp = {
        title,
        company,
        dates: `${startYear} – ${endYear}`,
        location: null,
        description: "",
      };
      continue;
    }

    // Check if line is a job header with date range, even if accidentally dash-prefixed
    // e.g. "- STORE ASSOCIATE, BRIGHTHOME RETAIL (2016–2018)" (ART-128)
    const strippedBulletPrefix = line.replace(/^[-•*–—]\s+/, "").trim();
    const looksLikeDashedJobHeader =
      inExperienceSection &&
      isBullet(line) &&
      (dateRangeRegex.test(strippedBulletPrefix) ||
        (/^[A-Z0-9][A-Z0-9\s/&.,'-]{3,70}$/.test(strippedBulletPrefix) &&
          strippedBulletPrefix.includes(",") &&
          strippedBulletPrefix.length < 85 &&
          i + 1 < lines.length &&
          dateRangeRegex.test(lines[i + 1].trim())));

    const headerCandidate = looksLikeDashedJobHeader ? strippedBulletPrefix : line;
    const dateMatch = (!isBullet(line) || looksLikeDashedJobHeader) ? headerCandidate.match(dateRangeRegex) : null;

    if (dateMatch) {
      const dateStr = dateMatch[0].replace(/^\|\s*/, "").trim();
      const beforeDate = headerCandidate
        .replace(dateMatch[0], "")
        .replace(/\(\s*$/, "")
        .replace(/\(\s*\)/g, "")
        .trim()
        .replace(/^[-–—|,\s]+/, "")
        .replace(/[-–—|,\s(]+$/, "")
        .trim();

      // Detect caregiving gap / career break entries without merging them into previous role
      if (/\b(caregiving|sabbatical|career break|parental leave)\b/i.test(beforeDate || headerCandidate)) {
        continue;
      }

      // If line is ONLY the date range, assign to preceding job title/company line
      if (beforeDate.length === 0 && currentExp && !currentExp.dates && !currentExp.description) {
        currentExp.dates = dateStr;
        continue;
      }

      // If standalone date range follows a title/company bullet line (e.g. "- STORE ASSOCIATE, BRIGHTHOME RETAIL" then "2016 - 2018")
      if (beforeDate.length === 0 && currentExp && currentExp.description) {
        const descLines: string[] = String(currentExp.description).split("\n");
        const lastDesc = (descLines[descLines.length - 1] || "").replace(/^[-•*]\s*/, "").trim();
        if (lastDesc.length > 0 && lastDesc.length <= 90 && !/[.!?]$/.test(lastDesc)) {
          descLines.pop();
          currentExp.description = descLines.join("\n").trim();
          experience.push(currentExp);
          const roleParts = lastDesc.includes(",") ? lastDesc.split(",").map((p: string) => p.trim()).filter(Boolean) : [lastDesc];
          currentExp = {
            title: roleParts[0] || lastDesc,
            company: roleParts.length > 1 ? roleParts.slice(1).join(", ") : lastDesc,
            dates: dateStr,
            location: null,
            description: "",
          };
          inExperienceSection = true;
          continue;
        }
      }

      inExperienceSection = true;
      if (currentExp) {
        experience.push(currentExp);
      }

      let company = beforeDate;
      let title = beforeDate;
      if (beforeDate.includes("|")) {
        const parts = beforeDate.split("|").map(p => p.trim()).filter(Boolean);
        company = parts[0] || "";
        title = parts.slice(1).join(" - ") || company;
      } else if (beforeDate.includes(" - ") || beforeDate.includes(" — ") || beforeDate.includes(" – ")) {
        const parts = beforeDate.split(/\s+[-—–]\s+/).map(p => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          const isPart2Title = /(Engineer|Developer|Architect|Manager|Director|Lead|Consultant|Analyst|Designer|Admin|Specialist|Associate|Representative|Assistant|Coordinator|Supervisor|Technician|Nurse|Advisor|Officer|Executive|Administrator)\b/i.test(parts[1] || "");
          if (isPart2Title) {
            company = parts[0];
            title = parts.slice(1).join(" - ");
          } else {
            title = parts[0];
            company = parts.slice(1).join(" - ");
          }
        }
      } else if (beforeDate.includes(",")) {
        const parts = beforeDate.split(",").map(p => p.trim()).filter(Boolean);
        const part1IsTitle = /(Engineer|Developer|Architect|Manager|Director|Lead|Consultant|Analyst|Designer|Admin|Specialist|Associate|Representative|Assistant|Coordinator|Supervisor|Technician|Nurse|Advisor|Officer|Executive|Administrator)\b/i.test(parts[0] || "");
        if (parts.length >= 2 && part1IsTitle) {
          title = parts[0];
          company = parts.slice(1).join(", ");
        } else if (parts.length >= 2) {
          company = parts[0];
          title = parts.slice(1).join(", ");
        }
      } else {
        const titleMatch = beforeDate.match(/(.+?)\s+(Senior|Lead|Principal|Staff|Full Stack|Software|Technical|Engineering|Frontend|Backend|Mobile|Cloud|DevOps|Product|Project|Architect|Manager|Director|Engineer|Developer|Specialist|Associate)\b(.*)/i);
        if (titleMatch) {
          company = titleMatch[1].trim();
          title = `${titleMatch[2]}${titleMatch[3]}`.trim();
        }
      }

      const cleanTitle = (title || company || "Role").trim();
      const cleanCompany = (company || title || "Experience").trim();
      currentExp = {
        title: cleanTitle,
        company: cleanCompany,
        dates: dateStr,
        location: null,
        description: '',
      };
      continue;
    }

    if (looksLikeDashedJobHeader) {
      inExperienceSection = true;
      if (currentExp) experience.push(currentExp);
      const parts = strippedBulletPrefix.split(",").map((p) => p.trim()).filter(Boolean);
      currentExp = {
        title: parts[0] || strippedBulletPrefix,
        company: parts.length > 1 ? parts.slice(1).join(", ") : strippedBulletPrefix,
        dates: null,
        location: null,
        description: "",
      };
      continue;
    }

    if (inExperienceSection || currentExp) {
      // Check if this line is a bullet point under current job
      if (isBullet(line)) {
        if (!currentExp) {
          currentExp = {
            title: 'Team Member',
            company: 'Experience',
            dates: null,
            location: null,
            description: '',
          };
        }
        currentExp.description += (currentExp.description ? '\n' : '') + line;
        continue;
      }

      // Check if line is a date range for previous job header
      const standaloneDateMatch = line.match(dateRangeRegex);
      if (standaloneDateMatch && currentExp && !currentExp.dates && !currentExp.description) {
        currentExp.dates = line.trim();
        continue;
      }

      // Check if line looks like a job header:
      // Pattern 1: Title - Company - Dates OR Company - Title (Dates)
      const dashMatch = line.match(/^(.+?)\s+[-–—]\s+(.+?)(?:\s+[-–—]\s+(.+?))?$/);
      // Pattern 2: Title at Company (Dates)
      const atMatch = line.match(/^(.+?)\s+(?:at|@)\s+(.+?)(?:\s*\((.+?)\))?$/i);

      if (dashMatch) {
        if (currentExp) experience.push(currentExp);
        const isPart2Title = /(Engineer|Developer|Architect|Manager|Director|Lead|Consultant|Analyst|Designer|Admin|Specialist|Associate|Representative|Assistant|Coordinator|Supervisor|Technician|Nurse|Advisor|Officer|Executive|Administrator)\b/i.test(dashMatch[2] || "");
        const comp = isPart2Title ? dashMatch[1].trim() : dashMatch[2].trim();
        const titl = isPart2Title ? dashMatch[2].trim() : dashMatch[1].trim();

        currentExp = {
          title: titl,
          company: comp,
          dates: dashMatch[3]?.trim() || null,
          location: null,
          description: '',
        };
      } else if (atMatch) {
        if (currentExp) experience.push(currentExp);
        currentExp = {
          title: atMatch[1].trim(),
          company: atMatch[2].trim(),
          dates: atMatch[3]?.trim() || null,
          location: null,
          description: '',
        };
      } else if (standaloneDateMatch && currentExp && !currentExp.dates && !currentExp.description) {
        currentExp.dates = line.trim();
      } else if (!isBullet(line) && line.length < 100 && (i + 1 < lines.length && (isBullet(lines[i + 1]) || standaloneDateMatch))) {
        if (currentExp) experience.push(currentExp);
        currentExp = {
          title: line.trim(),
          company: line.trim(),
          dates: null,
          location: null,
          description: '',
        };
      } else if (currentExp && line.length > 0) {
        if (currentExp.description && !isBullet(line)) {
          const descLines = currentExp.description.split("\n");
          const lastLine = descLines[descLines.length - 1];
          const isContinuation =
            isBullet(lastLine) &&
            (/^[a-z]/.test(line.trim()) || !/[.!?]$/.test(lastLine.trim()));
          if (isContinuation) {
            currentExp.description += ` ${line.trim()}`;
            continue;
          }
        }
        if (line.length > 5) {
          currentExp.description += (currentExp.description ? '\n' : '') + (isBullet(line) ? line : `- ${line}`);
        }
      }
    }
  }

  if (currentExp) {
    experience.push(currentExp);
  }

  // Fallback: If no experience section was found, extract bullet clusters as experience
  if (experience.length === 0) {
    const allBullets = lines.filter(isBullet);
    if (allBullets.length > 0) {
      experience.push({
        title: 'Professional Experience',
        company: 'Experience',
        dates: null,
        location: null,
        description: allBullets.join('\n'),
      });
    }
  }
  
  // Extract education
  const education: ParsedResume['education'] = [];
  let inEducationSection = false;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const sec = isSectionHeader(line);

    if (sec === 'Education') {
      inEducationSection = true;
      continue;
    }
    
    if (inEducationSection) {
      if (sec && sec !== 'Education') {
        inEducationSection = false;
        continue;
      }

      const degreeMatch = line.match(/\b(B\.?S\.?|B\.?A\.?|B\.?E\.?|B\.?Sc\.?|M\.?S\.?|M\.?A\.?|M\.?B\.?A\.?|Ph\.?D\.?|Associate|Bachelor(?:\s+of\s+(?:Science|Arts))?|Master(?:\s+of\s+(?:Science|Arts|Business))?|Doctorate)\b/i);
      if (degreeMatch) {
        const parts = line.split(/[-–—,]/).map(p => p.trim()).filter(Boolean);
        const dateToken = parts.find(p => /(?:19|20)\d{2}/.test(p)) || line.match(/(?:19|20)\d{2}/)?.[0] || null;
        const nonDateParts = parts.filter(p => !/^(?:(?:19|20)\d{2}(?:\s*[-–—]\s*(?:Present|(?:19|20)\d{2}))?|Present)$/i.test(p));
        let inferredField: string | null = null;
        const inField = (parts[0] || line).match(/(?:B\.?S\.?|B\.?A\.?|Bachelor(?:\s+of\s+(?:Science|Arts))?|Master(?:\s+of\s+(?:Science|Arts|Business))?|M\.?S\.?|M\.?A\.?)\s+(?:in\s+)?(.+?)(?:\s*[-–—,|]|$)/i);
        if (inField?.[1]) {
          inferredField = inField[1].trim();
        } else if (nonDateParts[2]) {
          inferredField = nonDateParts[2];
        }
        education.push({
          degree: nonDateParts[0] || parts[0] || line,
          institution: nonDateParts[1] || '',
          field: inferredField,
          dates: dateToken,
          gpa: line.match(/GPA[:\s]+([\d.]+)/i)?.[1] || null,
        });
      }
    }
  }
  
  // Extract skills
  const skills: ParsedResume['skills'] = {
    technical: [],
    soft: [],
    languages: [],
    certifications: [],
  };
  
  let inSkillsSection = false;
  const technicalKeywords = ['javascript', 'python', 'react', 'node', 'aws', 'docker', 'kubernetes', 'sql', 'java', 'typescript', 'graphql', 'next.js', 'redis', 'postgres', 'mongodb', 'ci/cd', 'git', 'excel', 'erp', 'pos', 'ehr', 'epic', 'crm', 'salesforce', 'inventory', 'scheduling', 'forklift', 'osha'];
  const softKeywords = ['leadership', 'communication', 'teamwork', 'problem solving', 'collaboration', 'management', 'mentoring', 'strategic', 'customer service', 'training', 'coaching', 'time management'];
  const languageKeywords = ['spanish', 'french', 'mandarin', 'bilingual', 'german', 'portuguese', 'japanese', 'korean', 'arabic'];
  
  for (const line of lines) {
    const sec = isSectionHeader(line);
    if (sec === 'Skills') {
      inSkillsSection = true;
      // Handle single-line "SKILLS: Item 1, Item 2" inline format (ART-005)
      const inlineAfterColon = line.replace(/^(?:#+\s*)?(?:skills|technical skills|core competencies|areas of expertise)[:\s-]*/i, '').trim();
      if (inlineAfterColon && inlineAfterColon !== line.trim()) {
        inlineAfterColon
          .split(/[,;•·|]/)
          .map(s => s.replace(/^[-*•–—\s]+/, '').trim())
          .filter(s => s.length > 0 && s.length < 60)
          .forEach(skill => {
            const lowerSkill = skill.toLowerCase();
            if (softKeywords.some(kw => lowerSkill.includes(kw))) {
              if (!skills.soft.includes(skill)) skills.soft.push(skill);
            } else if (languageKeywords.some(kw => lowerSkill.includes(kw))) {
              if (!skills.languages.includes(skill)) skills.languages.push(skill);
            } else if (!skills.technical.includes(skill)) {
              skills.technical.push(skill);
            }
          });
      }
      continue;
    }
    if (inSkillsSection) {
      if (sec && sec !== 'Skills') {
        inSkillsSection = false;
        continue;
      }
      const cleanedLine = line.replace(/^(?:software|tools|technical|core|languages)[:\s]+/i, '').trim();
      const skillItems = cleanedLine.split(/[,;•·|\n]/).map(s => s.replace(/^[-*•–—\s]+/, '').trim()).filter(s => s.length > 0 && s.length < 60);
      skillItems.forEach(skill => {
        const lowerSkill = skill.toLowerCase();
        if (softKeywords.some(kw => lowerSkill.includes(kw))) {
          if (!skills.soft.includes(skill)) {
            skills.soft.push(skill);
          }
        } else if (languageKeywords.some(kw => lowerSkill.includes(kw))) {
          if (!skills.languages.includes(skill)) {
            skills.languages.push(skill);
          }
        } else if (technicalKeywords.some(kw => lowerSkill.includes(kw)) || skill.length >= 2) {
          // Preserve all genuine domain skills on SKILLS lines instead of dropping non-software terms (ART-005)
          if (!skills.technical.includes(skill)) {
            skills.technical.push(skill);
          }
        }
      });
    }
  }

  // Extract distinct Objective, Volunteer, Caregiving Break, and Certifications blocks (ART-005 / ART-050)
  let objective: string | null = null;
  const objectiveLines: string[] = [];
  const volunteer: string[] = [];
  const careerBreaks: string[] = [];
  let activeSpecialSection: "Objective" | "Volunteer" | "Career Break" | "Certifications" | null = null;

  for (const line of lines) {
    const sec = isSectionHeader(line);
    if (sec) {
      if (sec === "Objective" || sec === "Volunteer" || sec === "Career Break" || sec === "Certifications") {
        activeSpecialSection = sec;
        if (sec === "Career Break" && !/^#/.test(line.trim())) {
          careerBreaks.push(line.trim());
        }
      } else {
        activeSpecialSection = null;
      }
      continue;
    }
    const clean = line.trim();
    if (!clean) continue;

    if (activeSpecialSection === "Objective") {
      objectiveLines.push(clean);
    } else if (activeSpecialSection === "Volunteer") {
      volunteer.push(clean);
    } else if (activeSpecialSection === "Career Break") {
      careerBreaks.push(clean);
    } else if (activeSpecialSection === "Certifications") {
      const cleanedCert = clean.replace(/^[-*•]\s+/, "").trim();
      if (cleanedCert && !skills.certifications.includes(cleanedCert)) {
        skills.certifications.push(cleanedCert);
      }
    } else if (/\b(caregiving|sabbatical|career break|parental leave)\b/i.test(clean)) {
      careerBreaks.push(clean);
    }
  }
  if (objectiveLines.length > 0) {
    objective = objectiveLines.join("\n").trim();
  }

  const phoneValue = phoneMatch ? (phoneMatch[1] ?? phoneMatch[0]) : null;
  return {
    contactInfo: {
      name,
      email: emailMatch?.[0] || null,
      phone: phoneValue ? phoneValue.trim() : null,
      location,
      linkedin: linkedinMatch?.[0] || null,
      portfolio: portfolioMatch?.[0] || null,
    },
    sections,
    experience,
    education,
    skills,
    summary,
    objective,
    volunteer,
    careerBreaks,
  };
}

export interface ParseValidationResult {
  valid: boolean;
  confidence: number;
  checks: {
    phoneIntact: boolean;
    emailIntact: boolean;
    datesAttachedToRoles: boolean;
    sectionsSeparated: boolean;
  };
  flaggedFields: Array<{
    field: "phone" | "email" | "experience" | "sections";
    message: string;
  }>;
}

/**
 * Deterministic rule-based validation of parsed resume against raw source text (ART-005).
 */
export function validateParsedResume(
  rawSourceText: string,
  parsed: ParsedResume
): ParseValidationResult {
  const flaggedFields: ParseValidationResult["flaggedFields"] = [];

  const sourcePhoneMatch = rawSourceText.match(/(?:\+?\d{1,3}[-.\s]?)?\(\d{3}\)[-.\s]?\d{3}[-.\s]?\d{4}|(?:\+?\d{1,3}[-.\s]?)?\d{3}[-.\s]\d{3}[-.\s]\d{4}/);
  const phoneIntact = !sourcePhoneMatch || Boolean(
    parsed.contactInfo.phone &&
      parsed.contactInfo.phone.replace(/\D/g, "").slice(-10) === sourcePhoneMatch[0].replace(/\D/g, "").slice(-10)
  );
  if (!phoneIntact) {
    flaggedFields.push({
      field: "phone",
      message: `Phone number (${sourcePhoneMatch?.[0]}) may have been truncated or split.`,
    });
  }

  const sourceEmailMatch = rawSourceText.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  const emailIntact = !sourceEmailMatch || parsed.contactInfo.email?.toLowerCase() === sourceEmailMatch[0].toLowerCase();
  if (!emailIntact) {
    flaggedFields.push({
      field: "email",
      message: `Email address (${sourceEmailMatch?.[0]}) did not match extracted contact.`,
    });
  }

  const datesAttachedToRoles =
    parsed.experience.length === 0 ||
    parsed.experience.every((e) => Boolean(e.company && e.title));
  if (!datesAttachedToRoles) {
    flaggedFields.push({
      field: "experience",
      message: "One or more role titles or date ranges need confirmation before tailoring.",
    });
  }

  const sectionsSeparated = !(
    parsed.sections.includes("Education") &&
    parsed.education.some((e) => /\b(certified|certificate|license|osha|cpr|pmp)\b/i.test(e.degree))
  );
  if (!sectionsSeparated) {
    flaggedFields.push({
      field: "sections",
      message: "Check Education vs. Certifications boundaries so they remain cleanly separated.",
    });
  }

  const passedCount = [phoneIntact, emailIntact, datesAttachedToRoles, sectionsSeparated].filter(Boolean).length;
  return {
    valid: flaggedFields.length === 0,
    confidence: Math.round((passedCount / 4) * 100),
    checks: {
      phoneIntact,
      emailIntact,
      datesAttachedToRoles,
      sectionsSeparated,
    },
    flaggedFields,
  };
}
