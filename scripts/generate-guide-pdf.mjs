#!/usr/bin/env node
/**
 * Generate the lead-magnet guide PDF from its Markdown source.
 *
 * Source of truth: content/guides/beat-the-ats-honestly.md
 * Output:          public/guides/beat-the-ats-honestly.pdf  (committed, so the
 *                  PDF is a plain static asset served identically by Vercel,
 *                  AWS Lambda/OpenNext, and Cloudflare — no build-time or
 *                  runtime PDF work on any host.)
 *
 * Uses jsPDF, which is already a project dependency (resume exports). No new
 * dependencies. Supports the Markdown subset the guide uses: # / ## headings,
 * paragraphs, - bullets, 1. numbered lists, --- rules, **bold**, *italic*,
 * and `code` spans.
 *
 * Usage: npm run guide:pdf
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jsPDF } from "jspdf";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = resolve(root, "content/guides/beat-the-ats-honestly.md");
const OUT = resolve(root, "public/guides/beat-the-ats-honestly.pdf");

const PAGE_W = 612; // US Letter, points
const PAGE_H = 792;
const MARGIN_X = 68;
const TOP = 76;
const BOTTOM = 72;
const TEXT_W = PAGE_W - MARGIN_X * 2;

const doc = new jsPDF({ unit: "pt", format: "letter", compress: true });
doc.setProperties({
  title: "Beat the ATS Honestly — The No-Fabrication Guide to a Resume That Scores",
  author: "AI Resume Tailor",
  subject:
    "How deterministic ATS match scoring works, how to earn keyword credit without stuffing, and how to tailor a resume without fabricating a single claim.",
  keywords: "ATS, resume, match score, keyword alignment, honesty gate, AI Resume Tailor",
  creator: "AI Resume Tailor (airesumetailor.com)",
});

let y = TOP;
let pageHasContent = false;

function setStyle(style, size) {
  const font =
    style === "code"
      ? ["courier", "normal"]
      : ["helvetica", style === "bold" ? "bold" : style === "italic" ? "italic" : "normal"];
  doc.setFont(font[0], font[1]);
  doc.setFontSize(size);
}

function newPage() {
  doc.addPage();
  y = TOP;
  pageHasContent = false;
}

function ensureSpace(needed) {
  if (y + needed > PAGE_H - BOTTOM) newPage();
}

/** Split inline markdown into styled runs: [{text, style}] */
function tokenizeRuns(text) {
  const runs = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index), style: "normal" });
    const tok = m[0];
    if (tok.startsWith("**")) runs.push({ text: tok.slice(2, -2), style: "bold" });
    else if (tok.startsWith("`")) runs.push({ text: tok.slice(1, -1), style: "code" });
    else runs.push({ text: tok.slice(1, -1), style: "italic" });
    last = m.index + tok.length;
  }
  if (last < text.length) runs.push({ text: text.slice(last), style: "normal" });
  return runs.filter((r) => r.text.length > 0);
}

/** Lay out a paragraph (array of runs) with greedy word wrap. Returns height used. */
function layoutRuns(runs, { size = 11, lineHeight = 16, x = MARGIN_X, width = TEXT_W, align = "left" } = {}) {
  // Flatten to words with styles, preserving spaces as glue.
  const words = [];
  for (const run of runs) {
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) words.push({ space: true });
      else words.push({ text: part, style: run.style });
    }
  }
  const spaceW = (() => {
    setStyle("normal", size);
    return doc.getTextWidth(" ");
  })();

  // Greedy line breaking.
  const lines = [];
  let line = [];
  let lineW = 0;
  for (const w of words) {
    if (w.space) continue;
    setStyle(w.style, size);
    const ww = doc.getTextWidth(w.text);
    const add = (line.length ? spaceW : 0) + ww;
    if (line.length && lineW + add > width) {
      lines.push(line);
      line = [{ ...w, width: ww }];
      lineW = ww;
    } else {
      line.push({ ...w, width: ww });
      lineW += add;
    }
  }
  if (line.length) lines.push(line);

  for (const ln of lines) {
    ensureSpace(lineHeight);
    const totalW = ln.reduce((s, w) => s + w.width, 0) + spaceW * (ln.length - 1);
    let cx = align === "center" ? x + (width - totalW) / 2 : x;
    ln.forEach((w, i) => {
      if (i > 0) cx += spaceW;
      setStyle(w.style, size);
      doc.text(w.text, cx, y);
      cx += w.width;
    });
    y += lineHeight;
    pageHasContent = true;
  }
  return lines.length * lineHeight;
}

function paragraph(text, opts = {}) {
  const used = layoutRuns(tokenizeRuns(text), opts);
  y += opts.after ?? 8;
  return used;
}

function heading(text, { size = 19, before = 0, after = 12, newPageFirst = false } = {}) {
  if (newPageFirst && pageHasContent) newPage();
  y += before;
  ensureSpace(size + after);
  setStyle("bold", size);
  doc.setTextColor(28, 32, 40);
  const lines = doc.splitTextToSize(text, TEXT_W);
  for (const ln of lines) {
    ensureSpace(size * 1.25);
    doc.text(ln, MARGIN_X, y);
    y += size * 1.25;
    pageHasContent = true;
  }
  doc.setTextColor(55, 65, 81);
  y += after;
}

function bullet(text, marker) {
  const indent = 16;
  const startY = y;
  setStyle("normal", 11);
  doc.setTextColor(200, 34, 74);
  ensureSpace(16);
  doc.text(marker, MARGIN_X + 2, y);
  doc.setTextColor(55, 65, 81);
  layoutRuns(tokenizeRuns(text), { x: MARGIN_X + indent, width: TEXT_W - indent });
  y += 4;
  return y - startY;
}

// ---------- Parse ----------
const md = readFileSync(SRC, "utf8");
const rawLines = md.split("\n");
const blocks = [];
let buf = [];
const flush = () => {
  if (buf.length) blocks.push({ type: "p", text: buf.join(" ") });
  buf = [];
};
for (const raw of rawLines) {
  const line = raw.trimEnd();
  if (/^# /.test(line)) {
    flush();
    blocks.push({ type: "h1", text: line.slice(2).trim() });
  } else if (/^## /.test(line)) {
    flush();
    blocks.push({ type: "h2", text: line.slice(3).trim() });
  } else if (/^---+$/.test(line.trim())) {
    flush();
    blocks.push({ type: "hr" });
  } else if (/^- /.test(line)) {
    flush();
    blocks.push({ type: "li", marker: "•", text: line.slice(2).trim() });
  } else if (/^\d+\. /.test(line)) {
    flush();
    const m = line.match(/^(\d+)\. (.*)$/);
    blocks.push({ type: "li", marker: `${m[1]}.`, text: m[2].trim() });
  } else if (line.trim() === "") {
    flush();
  } else {
    buf.push(line.trim());
  }
}
flush();

// ---------- Render ----------
// Title page = H1 title + first H2 (subtitle) + the byline paragraph.
// Every later H2 is a chapter and starts on a fresh page.
doc.setTextColor(55, 65, 81);
let stage = "title"; // title -> subtitle -> byline -> body

for (const block of blocks) {
  if (block.type === "h1" && stage === "title") {
    stage = "subtitle";
    y = 210;
    setStyle("bold", 32);
    doc.setTextColor(28, 32, 40);
    for (const ln of doc.splitTextToSize(block.text, TEXT_W)) {
      doc.text(ln, PAGE_W / 2, y, { align: "center" });
      y += 40;
    }
    y += 6;
    doc.setDrawColor(200, 34, 74);
    doc.setLineWidth(2.5);
    doc.line(PAGE_W / 2 - 42, y, PAGE_W / 2 + 42, y);
    y += 34;
    continue;
  }
  if (block.type === "h2" && stage === "subtitle") {
    stage = "byline";
    doc.setTextColor(55, 65, 81);
    layoutRuns(tokenizeRuns(block.text), { size: 14.5, lineHeight: 21, align: "center" });
    y += 10;
    continue;
  }
  if (block.type === "p" && stage === "byline") {
    stage = "body";
    layoutRuns(tokenizeRuns(block.text), { size: 11.5, lineHeight: 17, align: "center" });
    newPage();
    continue;
  }
  if (block.type === "h2") {
    heading(block.text, { newPageFirst: true, size: 18, after: 10 });
    continue;
  }
  if (block.type === "hr") {
    y += 4;
    continue;
  }
  if (block.type === "li") {
    bullet(block.text, block.marker);
    continue;
  }
  paragraph(block.text);
}

// Footers (skip the title page).
const total = doc.getNumberOfPages();
for (let i = 2; i <= total; i++) {
  doc.setPage(i);
  setStyle("normal", 8.5);
  doc.setTextColor(120, 128, 138);
  doc.text("AI Resume Tailor — airesumetailor.com", MARGIN_X, PAGE_H - 40);
  doc.text(`${i} / ${total}`, PAGE_W - MARGIN_X, PAGE_H - 40, { align: "right" });
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, Buffer.from(doc.output("arraybuffer")));
console.log(`Wrote ${OUT} — ${total} pages`);
