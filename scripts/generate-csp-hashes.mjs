#!/usr/bin/env node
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
  const routeHashes = {};
  for (const fp of htmlFiles) {
    const route = normalizeRouteFromHtmlPath(fp);
    if (!route) continue;
    const html = fs.readFileSync(fp, "utf8");
    const hashes = extractInlineScriptHashes(html);
    if (hashes.length > 0) {
      routeHashes[route] = hashes;
    }
  }
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(routeHashes, null, 2) + "\n", "utf8");
  console.log(`[generate-csp-hashes] Wrote ${Object.keys(routeHashes).length} static route hash entries to src/generated/csp-hashes.json`);
}

main();
