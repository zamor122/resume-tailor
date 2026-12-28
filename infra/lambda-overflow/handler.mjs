/**
 * ART-152 — Lambda overflow function (Function URL, no API Gateway).
 *
 * Hosts CPU-heavy work that does not fit the Cloudflare Workers/Pages
 * free-tier 10ms CPU/request limit. Full Node runtime, zero dependencies.
 *
 * Routes (all JSON):
 *   GET  /health          -> { ok: true }
 *   POST /export/text     -> deterministic plain-text/markdown resume export
 *   POST /parse/sections  -> normalize + section-split a large resume text
 *
 * Security: Function URL AuthType is NONE (IAM auth would need SigV4
 * signing from the edge); every non-health request must carry the
 * `x-overflow-secret` header matching OVERFLOW_SHARED_SECRET, compared in
 * constant time. CORS is locked to ALLOWED_ORIGIN. Body size is capped.
 * This file is staging prep — it is not deployed by this PR.
 */
import { timingSafeEqual } from "node:crypto";

export const MAX_BODY_BYTES = 1_000_000; // 1 MB hard cap
export const MAX_TEXT_CHARS = 200_000;

function json(statusCode, body, origin) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "content-type,x-overflow-secret,idempotency-key",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "cache-control": "no-store",
    },
    body: JSON.stringify(body),
  };
}

export function secretMatches(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const SECTION_HEADINGS = [
  "summary", "experience", "work experience", "professional experience",
  "education", "skills", "technical skills", "projects", "certifications",
  "achievements", "languages", "publications", "volunteer experience",
];

/** Deterministic section split for large resume text (pure). */
export function parseSections(text) {
  const capped = String(text ?? "").slice(0, MAX_TEXT_CHARS);
  const lines = capped.replace(/\r\n?/g, "\n").split("\n");
  const sections = [];
  let current = { heading: "header", lines: [] };
  for (const raw of lines) {
    const line = raw.trim();
    const normalized = line.toLowerCase().replace(/[:\-–—]+$/, "").trim();
    if (line.length <= 40 && SECTION_HEADINGS.includes(normalized)) {
      if (current.lines.length > 0 || current.heading !== "header") {
        sections.push({ heading: current.heading, text: current.lines.join("\n").trim() });
      }
      current = { heading: normalized, lines: [] };
    } else if (line) {
      current.lines.push(line);
    }
  }
  sections.push({ heading: current.heading, text: current.lines.join("\n").trim() });
  return {
    sections: sections.filter((s) => s.text.length > 0),
    wordCount: capped.split(/\s+/).filter(Boolean).length,
    truncated: String(text ?? "").length > MAX_TEXT_CHARS,
  };
}

/** Deterministic plain-text / markdown export rendering (pure). */
export function renderTextExport({ name = "", headline = "", sections = [], format = "text" }) {
  const md = format === "markdown";
  const out = [];
  if (name) out.push(md ? `# ${String(name).slice(0, 120)}` : String(name).slice(0, 120).toUpperCase());
  if (headline) out.push(String(headline).slice(0, 200));
  for (const section of Array.isArray(sections) ? sections.slice(0, 20) : []) {
    const heading = String(section?.heading ?? "").slice(0, 80);
    const body = String(section?.text ?? "").slice(0, MAX_TEXT_CHARS);
    if (!heading && !body) continue;
    out.push("");
    out.push(md ? `## ${heading}` : heading.toUpperCase());
    out.push(body);
  }
  return out.join("\n").trim() + "\n";
}

export async function handler(event) {
  const origin = process.env.ALLOWED_ORIGIN || "https://airesumetailor.com";
  const method = event?.requestContext?.http?.method || event?.httpMethod || "GET";
  const path = event?.rawPath || event?.path || "/";

  if (method === "OPTIONS") return json(204, {}, origin);
  if (method === "GET" && path === "/health") return json(200, { ok: true }, origin);
  if (method !== "POST") return json(405, { error: "method_not_allowed" }, origin);

  const headers = Object.fromEntries(
    Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  if (!secretMatches(headers["x-overflow-secret"], process.env.OVERFLOW_SHARED_SECRET)) {
    return json(401, { error: "unauthorized" }, origin);
  }

  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body || "", "base64").toString("utf8")
    : event.body || "";
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
    return json(413, { error: "payload_too_large", maxBytes: MAX_BODY_BYTES }, origin);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody || "{}");
  } catch {
    return json(400, { error: "invalid_json" }, origin);
  }

  const idempotencyKey = headers["idempotency-key"] || null;
  if (path === "/parse/sections") {
    if (typeof payload.text !== "string" || !payload.text.trim()) {
      return json(400, { error: "text_required" }, origin);
    }
    return json(200, { ...parseSections(payload.text), idempotencyKey }, origin);
  }
  if (path === "/export/text") {
    const format = payload.format === "markdown" ? "markdown" : "text";
    return json(
      200,
      { format, content: renderTextExport({ ...payload, format }), idempotencyKey },
      origin
    );
  }
  return json(404, { error: "not_found" }, origin);
}
