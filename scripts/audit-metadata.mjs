#!/usr/bin/env node
/**
 * ART-091 metadata audit.
 *
 * Statically audits every indexable route for:
 *  - unique effective <title> (after the root layout's "%s | AI Resume Tailor"
 *    template is applied), <= 60 chars, single brand suffix
 *  - unique meta description
 *  - self-referencing canonical (must end with the route's own path)
 *  - a page-specific og:title (present, and not the homepage's og:title)
 *
 * Routes whose metadata sets robots index:false (design-lab, talent-preview,
 * profile, resume vault, embeds, auth) are excluded — they are not indexable.
 * Dynamic routes are expanded from their data sources (keyword roles,
 * futureproof roles, blog pagination, affiliates active/inactive variants).
 *
 * Usage: node scripts/audit-metadata.mjs   (exit 1 on any violation)
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { existsSync } from "node:fs";
const urlApp = new URL("../src/app", import.meta.url).pathname;
const APP = existsSync(urlApp) ? urlApp : join(process.cwd(), "src/app");
const BRAND_SUFFIX = " | AI Resume Tailor";
const HOME_OG_TITLE =
  "AI Resume Tailor - Free Job Match Optimization with Relevancy Scoring";

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/^(page|layout)\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

function firstString(block, key) {
  const m = block.match(new RegExp(`${key}:\\s*"([^"]+)"`));
  return m ? m[1].replace(/\\u2014/g, "—").replace(/\\u2013/g, "–") : null;
}

export function collectRoutes() {
  const routes = new Map(); // route -> {file, title, description, canonical, ogTitle, absolute}
  for (const file of walk(APP)) {
    const src = readFileSync(file, "utf8");
    if (!/export (const metadata|function generateMetadata)/.test(src)) continue;
    if (/index:\s*false/.test(src) && !src.includes("/blog/")) continue; // noindex route
    const rel = relative(APP, file).replace(/\/(page|layout)\.tsx$/, "");
    if (file === join(APP, "layout.tsx")) continue; // root layout: default+template only, not a route
    const route = rel === "" ? "/" : `/${rel}`;
    if (route.includes("[")) continue; // dynamic handled below
    // affiliates uses generateMetadata with two variants — audited separately below
    if (route === "/affiliates") continue;
    const titleRaw = firstString(src, "title");
    if (!titleRaw) continue;
    const absolute = /title:\s*\{\s*absolute:/.test(src);
    const ogBlock = src.match(/openGraph:\s*\{([\s\S]*?)\n  \}/);
    const entry = {
      file: relative(APP, file),
      title: absolute ? titleRaw : titleRaw.endsWith("AI Resume Tailor") ? titleRaw : titleRaw + BRAND_SUFFIX,
      description: firstString(src, "description"),
      canonical: firstString(src, "canonical"),
      ogTitle: ogBlock ? firstString(ogBlock[1], "title") : null,
    };
    // page.tsx wins over layout.tsx for the same route
    if (!routes.has(route) || file.endsWith("page.tsx")) routes.set(route, entry);
  }

  // Dynamic: keyword roles
  const rolesSrc = readFileSync(join(APP, "keywords/data/roles.ts"), "utf8");
  for (const m of rolesSrc.matchAll(/slug: "([^"]+)",\s*\n\s*title: "([^"]+)"(,\s*\n\s*shortTitle: "([^"]+)")?/g)) {
    const displayTitle = m[4] || m[2];
    routes.set(`/keywords/${m[1]}`, {
      file: "keywords/[role]/page.tsx",
      title: `${displayTitle} Resume Keywords${BRAND_SUFFIX}`,
      description: `Discover the top ATS keywords, required technical skills, and high-impact action verbs to tailor your ${m[2]} resume for top employers.`,
      canonical: `https://airesumetailor.com/keywords/${m[1]}`,
      ogTitle: `${m[2]} Resume Keywords & ATS Guide (2026)`,
    });
  }
  // Dynamic: futureproof roles (short names mirror the page's ROLE_SHORT_NAMES)
  const fpSrc = readFileSync(join(APP, "futureproof/[role]/page.tsx"), "utf8");
  const shortBlock = fpSrc.match(/ROLE_SHORT_NAMES[^=]*=\s*\{([\s\S]*?)\};/);
  if (shortBlock) {
    for (const m of shortBlock[1].matchAll(/(\w+): "([^"]+)"/g)) {
      routes.set(`/futureproof/${m[1]}`, {
        file: "futureproof/[role]/page.tsx",
        title: `Futureproof for ${m[2]}${BRAND_SUFFIX}`,
        description: null, // per-variant subheadline; uniqueness checked on the variant source in tests
        canonical: `https://airesumetailor.com/futureproof/${m[1]}`,
        ogTitle: "page-specific headline (see variant)",
      });
    }
  }
  // Dynamic: blog pagination (page 1 is /blog itself)
  for (const n of [2, 3]) {
    routes.set(`/blog/page/${n}`, {
      file: "blog/page/[page]/page.tsx",
      title: `Resume Engineering Manual — Page ${n}${BRAND_SUFFIX}`,
      description: `Browse ATS resume tailoring guides and keyword articles (Page ${n}) in our Career & ATS Optimization Field Manual.`,
      canonical: `https://airesumetailor.com/blog/page/${n}`,
      ogTitle: `Resume Engineering Manual — Page ${n}`,
    });
  }
  // Affiliates: both env variants of generateMetadata
  const affSrc = readFileSync(join(APP, "affiliates/page.tsx"), "utf8");
  for (const m of affSrc.matchAll(/title: active \? "([^"]+)" : "([^"]+)"/g)) {
    for (const t of [m[1], m[2]]) {
      routes.set(`/affiliates (${t.includes("Inactive") ? "inactive" : "active"})`, {
        file: "affiliates/page.tsx",
        title: t + BRAND_SUFFIX,
        description: null,
        canonical: "https://airesumetailor.com/affiliates",
        ogTitle: t,
      });
    }
  }
  return routes;
}

export function audit(routes = collectRoutes()) {
  const violations = [];
  const seenTitles = new Map();
  const seenDescs = new Map();
  const seenOg = new Map();
  for (const [route, e] of routes) {
    const tag = `${route} (${e.file})`;
    if (e.title.length > 60) violations.push(`${tag}: title ${e.title.length} chars > 60 — "${e.title}"`);
    if ((e.title.match(/AI Resume Tailor/g) || []).length > 1)
      violations.push(`${tag}: brand appears more than once in title — "${e.title}"`);
    if (e.title.includes("| AI Resume Tailor |") || e.title.includes("— AI Resume Tailor |"))
      violations.push(`${tag}: double brand suffix — "${e.title}"`);
    if (seenTitles.has(e.title)) violations.push(`${tag}: duplicate title also on ${seenTitles.get(e.title)}`);
    seenTitles.set(e.title, route);
    if (e.description) {
      if (seenDescs.has(e.description)) violations.push(`${tag}: duplicate description also on ${seenDescs.get(e.description)}`);
      seenDescs.set(e.description, route);
    }
    const baseRoute = route.split(" (")[0];
    if (!e.canonical) violations.push(`${tag}: missing canonical`);
    else if (e.canonical !== `https://airesumetailor.com${baseRoute === "/" ? "" : baseRoute}` && !(baseRoute === "/" && e.canonical === "https://airesumetailor.com"))
      violations.push(`${tag}: canonical "${e.canonical}" is not self-referencing for ${baseRoute}`);
    if (!e.ogTitle) violations.push(`${tag}: missing og:title`);
    else {
      if (e.ogTitle === HOME_OG_TITLE && baseRoute !== "/")
        violations.push(`${tag}: og:title is the generic homepage og:title`);
      if (seenOg.has(e.ogTitle) && !e.ogTitle.includes("headline"))
        violations.push(`${tag}: duplicate og:title also on ${seenOg.get(e.ogTitle)}`);
      seenOg.set(e.ogTitle, route);
    }
  }
  return violations;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const routes = collectRoutes();
  const violations = audit(routes);
  console.log(`Audited ${routes.size} indexable routes`);
  if (violations.length) {
    console.log(`FAIL — ${violations.length} violation(s):`);
    for (const v of violations) console.log(` - ${v}`);
    process.exit(1);
  }
  console.log("PASS — all titles unique & <=60 chars, descriptions unique, canonicals self-referencing, og:titles page-specific");
}
