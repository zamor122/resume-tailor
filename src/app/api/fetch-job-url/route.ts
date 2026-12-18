import { lookup } from "node:dns/promises";
import net from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateWithFallback } from "@/app/services/model-fallback";
import { requireAuth } from "@/app/utils/auth";
import {
  apiErrorResponse,
  enforceDistributedRateLimit,
  methodNotAllowed,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";

export async function GET() {
  return methodNotAllowed(["POST"]);
}
export async function PUT() {
  return methodNotAllowed(["POST"]);
}
export async function DELETE() {
  return methodNotAllowed(["POST"]);
}

export const runtime = "nodejs";
export const preferredRegion = "auto";
export const maxDuration = 45;

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB HTML cap (ART-036)
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 8000;
const MIN_JD_LENGTH = 80;
const MAX_JD_LENGTH = 15000;

const FetchJobUrlSchema = z.object({
  url: z.string().min(1, "Job URL is required").max(2048),
  accessToken: z.string().max(4096).optional(),
});

const BLOCKED_AUTH_WALL_DOMAINS = [
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
];

function isPrivateOrReservedIp(ip: string): boolean {
  if (!ip) return true;
  const clean = ip.trim().toLowerCase();
  const v4 = clean.startsWith("::ffff:") ? clean.slice(7) : clean;
  const match = v4.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (match) {
    const [a, b] = [Number(match[1]), Number(match[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
    return false;
  }

  // IPv6 check: allow global unicast (2000::/3), block loopback (::1), unspecified (::),
  // unique-local (fc00::/7), link-local (fe80::/10), and multicast (ff00::/8).
  if (clean === "::1" || clean === "::" || clean === "0:0:0:0:0:0:0:1") return true;
  const firstHextetMatch = clean.match(/^([0-9a-f]{1,4}):/i);
  if (!firstHextetMatch) return true;
  const firstWord = parseInt(firstHextetMatch[1], 16);
  if (Number.isNaN(firstWord)) return true;
  if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstWord & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  // Require global unicast 2000::/3
  return (firstWord & 0xe000) !== 0x2000;
}

function isDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata" ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isPrivateOrReservedIp(host);
  }
  return false;
}

function isBlockedJobBoardHost(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  for (const domain of BLOCKED_AUTH_WALL_DOMAINS) {
    if (host === domain || host.endsWith(`.${domain}`)) {
      return domain;
    }
  }
  return null;
}

async function assertPublicDnsResolution(
  hostname: string
): Promise<"ok" | "dns_failed" | "private_ip"> {
  if (net.isIP(hostname)) {
    return isPrivateOrReservedIp(hostname) ? "private_ip" : "ok";
  }
  try {
    const records = await lookup(hostname, { all: true });
    if (!records || records.length === 0) return "dns_failed";
    return records.every((r) => !isPrivateOrReservedIp(r.address)) ? "ok" : "private_ip";
  } catch {
    return "dns_failed";
  }
}

function htmlToText(html: string): { text: string; title?: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]?.replace(/\s+/g, " ").trim();
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "\n")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, "\n")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "\n")
    .replace(/<(header|footer|nav|aside)[\s\S]*?<\/\1>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote|br)>/gi, "\n")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, title };
}

function detectBotWallOrNotFound(text: string, status: number): string | null {
  if (status === 404 || status === 410) {
    return "That job posting URL returned 404 Not Found. Copy the posting text manually if it moved.";
  }
  if (status === 401 || status === 403 || status === 429) {
    return "That job board blocked automated access (sign-in or bot protection). Please copy and paste the job description directly.";
  }
  const lower = text.toLowerCase();
  if (
    /\b(enable javascript and cookies|attention required|cloudflare|verify you are human|captcha|sign in to view this job|join linkedin|job you were looking for was not found|page not found|404 error)\b/i.test(
      lower
    ) &&
    text.length < 1800
  ) {
    return "The page appears to be a sign-in gate, CAPTCHA challenge, or expired posting rather than a full job description. Please paste the job text directly.";
  }
  return null;
}

function scoreJobDescriptionSignals(text: string): number {
  const patterns = [
    /\b(responsibilities|what you['’]ll do|duties|role overview)\b/i,
    /\b(requirements|qualifications|what we['’]re looking for|must have)\b/i,
    /\b(experience|years of|bachelor|degree|proficiency)\b/i,
    /\b(skills|tools|technologies|stack)\b/i,
    /\b(benefits|compensation|salary|full-time|part-time|remote|hybrid|apply)\b/i,
  ];
  return patterns.filter((re) => re.test(text)).length;
}

async function readBoundedTextResponse(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return await res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        try {
          await reader.cancel();
        } catch {}
        throw new Error("PAGE_TOO_LARGE");
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

async function safeFetchWithRedirectValidation(startUrl: URL): Promise<
  | { ok: true; html: string; contentType: string; finalUrl: string; status: number }
  | { ok: false; status: number; message: string; code: string }
> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (isDisallowedHost(currentUrl.hostname)) {
      return { ok: false, status: 400, code: "SSRF_BLOCKED", message: "Target URL not allowed." };
    }
    const blockedBoard = isBlockedJobBoardHost(currentUrl.hostname);
    if (blockedBoard) {
      return {
        ok: false,
        status: 422,
        code: "BOARD_REQUIRES_PASTE",
        message: `${blockedBoard} blocks automated job URL imports behind login/bot walls. Please copy and paste the job description directly.`,
      };
    }

    const dnsStatus = await assertPublicDnsResolution(currentUrl.hostname);
    if (dnsStatus === "private_ip") {
      return {
        ok: false,
        status: 400,
        code: "SSRF_BLOCKED",
        message: "Target URL resolves to a private or reserved network address.",
      };
    }
    if (dnsStatus === "dns_failed") {
      return {
        ok: false,
        status: 422,
        code: "DNS_RESOLUTION_FAILED",
        message: "Could not resolve that domain name (DNS lookup failed). Check the URL or paste the job description directly.",
      };
    }

    let res: Response;
    try {
      res = await fetch(currentUrl.toString(), {
        redirect: "manual",
        headers: {
          "User-Agent": "AIResumeTailorBot/1.0 (+https://airesumetailor.com)",
          Accept: "text/html,text/plain;q=0.9",
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      return {
        ok: false,
        status: 422,
        code: "FETCH_FAILED",
        message: "Could not reach that job posting URL in time. Please copy and paste the job description instead.",
      };
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) {
        return { ok: false, status: 422, code: "INVALID_REDIRECT", message: "Invalid redirect from job site." };
      }
      let nextUrl: URL;
      try {
        nextUrl = new URL(loc, currentUrl);
      } catch {
        return { ok: false, status: 422, code: "INVALID_REDIRECT", message: "Invalid redirect URL." };
      }
      if (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") {
        return { ok: false, status: 400, code: "INVALID_PROTOCOL", message: "Target URL not allowed." };
      }
      currentUrl = nextUrl;
      continue;
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (contentType && !contentType.includes("text/html") && !contentType.includes("text/plain")) {
      return {
        ok: false,
        status: 422,
        code: "UNSUPPORTED_CONTENT_TYPE",
        message: "That URL does not point to an HTML or text job posting. Please paste the text instead.",
      };
    }

    let body = "";
    try {
      body = await readBoundedTextResponse(res);
    } catch (e) {
      if (e instanceof Error && e.message === "PAGE_TOO_LARGE") {
        return {
          ok: false,
          status: 422,
          code: "PAGE_TOO_LARGE",
          message: "The linked page was too large to parse safely. Please paste the job description directly.",
        };
      }
      return {
        ok: false,
        status: 422,
        code: "FETCH_FAILED",
        message: "Could not read job posting contents.",
      };
    }

    return {
      ok: true,
      html: body,
      contentType,
      finalUrl: currentUrl.toString(),
      status: res.status,
    };
  }

  return {
    ok: false,
    status: 422,
    code: "TOO_MANY_REDIRECTS",
    message: "Too many redirects while loading that URL. Please paste the job description directly.",
  };
}

export async function POST(req: NextRequest) {
  const parsedBody = await parseJsonBodyWithCap(req, FetchJobUrlSchema, { maxBytes: 16 * 1024 });
  if (!parsedBody.ok) return parsedBody.response;

  const trimmedUrl = parsedBody.data.url.trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmedUrl);
  } catch {
    return apiErrorResponse({
      code: "INVALID_URL",
      message: "Invalid URL format. Include https:// (e.g. https://jobs.lever.co/...)",
      status: 400,
      requestId: parsedBody.requestId,
    });
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return apiErrorResponse({
      code: "INVALID_PROTOCOL",
      message: "Only HTTP and HTTPS URLs are supported.",
      status: 400,
      requestId: parsedBody.requestId,
    });
  }

  // SSRF static check runs before auth so private/loopback URLs always return 400 with no outbound fetch
  if (isDisallowedHost(parsedUrl.hostname)) {
    return apiErrorResponse({
      code: "SSRF_BLOCKED",
      message: "Target URL not allowed.",
      status: 400,
      requestId: parsedBody.requestId,
    });
  }

  // ART-036: Authenticated users only for outbound job URL imports
  const auth = await requireAuth(req, { accessToken: parsedBody.data.accessToken });
  if ("error" in auth) {
    return NextResponse.json(
      {
        error: "Sign in for free to import job postings by URL, or paste the job description directly.",
        errorDetail: {
          code: "AUTH_REQUIRED",
          message: "Sign in required for URL import.",
          requestId: parsedBody.requestId,
        },
      },
      { status: 401 }
    );
  }

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "fetch-job-url",
    userId: auth.userId,
    maxPerMinute: 8,
    maxPerHour: 30,
    estimatedTokens: 800,
  });
  if (!rate.allowed) return rate.response;

  const fetched = await safeFetchWithRedirectValidation(parsedUrl);
  if (!fetched.ok) {
    return apiErrorResponse({
      code: fetched.code,
      message: fetched.message,
      status: fetched.status,
      requestId: parsedBody.requestId,
    });
  }

  const extracted = fetched.contentType.includes("text/plain")
    ? { text: fetched.html.trim(), title: undefined }
    : htmlToText(fetched.html);

  const wallError = detectBotWallOrNotFound(extracted.text, fetched.status);
  if (wallError) {
    return apiErrorResponse({
      code: "JOB_WALL_OR_NOT_FOUND",
      message: wallError,
      status: 422,
      requestId: parsedBody.requestId,
    });
  }

  let finalText = extracted.text.slice(0, MAX_JD_LENGTH).trim();
  const signalsMatched = scoreJobDescriptionSignals(finalText);

  if (finalText.length < MIN_JD_LENGTH || signalsMatched < 1) {
    return apiErrorResponse({
      code: "NOT_A_JOB_POSTING",
      message:
        "We fetched that page, but it didn't contain a clear job description (often due to client-side rendering or login gates). Please copy and paste the posting text directly.",
      status: 422,
      requestId: parsedBody.requestId,
    });
  }

  // Optional clean-up with LLM when raw page includes noisy chrome around real JD
  if (finalText.length > 6000 && signalsMatched >= 2) {
    try {
      const cleanedRes = await generateWithFallback(
        `Extract only the job title, company, responsibilities, qualifications, and skills from this scraped job posting text cleanly with no commentary:\n\n${finalText.slice(0, 8000)}`,
        undefined,
        { maxTokens: 1600, temperature: 0 }
      );
      if (cleanedRes?.text && cleanedRes.text.trim().length >= MIN_JD_LENGTH) {
        finalText = cleanedRes.text.trim().slice(0, MAX_JD_LENGTH);
      }
    } catch {
      // Keep deterministic HTML extraction if cleanup LLM unavailable
    }
  }

  return NextResponse.json({
    jobDescription: finalText,
    title: extracted.title || null,
    sourceUrl: fetched.finalUrl,
    domain: new URL(fetched.finalUrl).hostname.replace(/^www\./, ""),
    signalsMatched,
    method: "safe-direct",
  });
}
