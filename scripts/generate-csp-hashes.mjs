#!/usr/bin/env node
/**
 * Generates src/generated/csp-hashes.json from the prerendered HTML of a
 * completed `next build`. `npm run build` runs: next build -> this script ->
 * next build, so the middleware bundle embeds hashes matching the static
 * HTML it serves. The generated file is committed (never `{}`) as a fallback
 * for single `next build`/dev runs that skip this script; deploys always
 * regenerate it from their own first build. This script must fail loudly
 * rather than write an empty file: empty hashes make the middleware fall
 * back to a per-request nonce that prerendered HTML cannot carry, which
 * blocks inline scripts on static pages.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const APP_SERVER_DIR = path.join(process.cwd(), ".next", "server", "app");
const OUT_FILE = path.join(process.cwd(), "src", "generated", "csp-hashes.json");

function walkHtmlFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkHtmlFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      results.push(full);
    }
  }
  return results;
}

function extractInlineScriptHashes(html) {
  const hashes = new Set();
  const scriptRe = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    const attrs = m[1] || "";
    const body = m[2] || "";
    if (!body.trim()) continue;
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const typeMatch = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
    if (typeMatch) {
      const mime = typeMatch[1].toLowerCase();
      if (mime === "application/ld+json" || mime === "text/plain" || mime === "application/json") {
        continue;
      }
    }
    const digest = crypto.createHash("sha256").update(body, "utf8").digest("base64");
    hashes.add(`'sha256-${digest}'`);
  }
  return Array.from(hashes);
}

function normalizeRouteFromHtmlPath(fullPath) {
  const rel = path.relative(APP_SERVER_DIR, fullPath).replace(/\\/g, "/");
  if (rel.startsWith("_")) return null;
  if (rel === "index.html") return "/";
  const noExt = rel.replace(/\.html$/, "");
  if (noExt.endsWith("/index")) {
    return "/" + noExt.slice(0, -"/index".length);
  }
  return "/" + noExt;
}

function main() {
  const htmlFiles = walkHtmlFiles(APP_SERVER_DIR);
  if (htmlFiles.length === 0) {
    console.error(
      `[generate-csp-hashes] ERROR: no prerendered HTML under ${APP_SERVER_DIR}. ` +
        "Run `next build` first; refusing to overwrite csp-hashes.json with an empty file."
    );
    process.exit(1);
  }
  const routeHashes = {};
  for (const fp of htmlFiles) {
    const route = normalizeRouteFromHtmlPath(fp);
    if (!route) continue;
    const html = fs.readFileSync(fp, "utf8");
    const hashes = extractInlineScriptHashes(html);
    if (hashes.length > 0) {
      routeHashes[route] = hashes.sort();
    }
  }
  if (Object.keys(routeHashes).length === 0) {
    console.error(
      "[generate-csp-hashes] ERROR: found HTML but extracted zero inline-script hashes. " +
        "Refusing to overwrite csp-hashes.json with an empty file."
    );
    process.exit(1);
  }
  // Deterministic key order so rebuilds produce stable diffs.
  const sorted = Object.fromEntries(
    Object.entries(routeHashes).sort(([a], [b]) => a.localeCompare(b))
  );
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(sorted, null, 2) + "\n", "utf8");
  console.log(`[generate-csp-hashes] Wrote ${Object.keys(sorted).length} static route hash entries to src/generated/csp-hashes.json`);
}

main();
