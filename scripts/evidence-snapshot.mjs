/**
 * Evidence snapshot — the numbers Shayne can publish, with receipts.
 *
 * Pulls the three evidence sources and writes ONE dated markdown snapshot:
 *   - Supabase: registered users (auth), audit/run volume (resumes +
 *     anonymous_tailors tables), recorded payments
 *   - Stripe:   gross revenue to date (succeeded charges) + paying customers
 *
 * Credentials come from the environment ONLY (.env.local via dotenv, or the
 * shell): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, STRIPE_SECRET_KEY.
 * Nothing is committed and no number is ever invented — a section whose
 * credential is missing or whose query fails is reported as UNAVAILABLE
 * with the reason, and the snapshot still writes.
 *
 * Usage:
 *   node scripts/evidence-snapshot.mjs [output-path]
 * Default output: ~/workspace/evidence-snapshots/evidence-<date>.md when
 * that directory is writable, else ./evidence-snapshot.md in the repo.
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import Stripe from "stripe";

const now = new Date();
const isoNow = now.toISOString();
const dateStamp = isoNow.slice(0, 10);

function resolveOutputPath() {
  const arg = process.argv[2];
  if (arg) return path.resolve(arg);
  const preferredDir = path.join(os.homedir(), "workspace", "evidence-snapshots");
  try {
    fs.mkdirSync(preferredDir, { recursive: true });
    fs.accessSync(preferredDir, fs.constants.W_OK);
    return path.join(preferredDir, `evidence-${dateStamp}.md`);
  } catch {
    return path.resolve("evidence-snapshot.md");
  }
}

const unavailable = (reason) => ({ status: "UNAVAILABLE", reason });

async function supabaseSection() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  const missing = [
    ...(!url ? ["NEXT_PUBLIC_SUPABASE_URL"] : []),
    ...(!key ? ["SUPABASE_SECRET_KEY"] : []),
  ];
  if (missing.length) {
    return unavailable(`missing env: ${missing.join(", ")} (set in .env.local)`);
  }
  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const out = { status: "OK" };

  // Registered users: page the auth admin API (50/page default silently
  // undercounts — the webhook's guest-resolution code learned this too).
  try {
    let total = 0;
    for (let page = 1; page <= 100; page++) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw new Error(error.message);
      const users = data?.users ?? [];
      total += users.length;
      if (users.length < 200) break;
    }
    out.registeredUsers = total;
  } catch (e) {
    out.registeredUsers = unavailable(e instanceof Error ? e.message : String(e));
  }

  // Audit/run volume: tailored-resume rows are the product's run record;
  // anonymous_tailors holds guest runs. Either may not exist in a given
  // project — report per-table instead of failing the section.
  for (const [field, table] of [
    ["tailorRuns (resumes table)", "resumes"],
    ["guestRuns (anonymous_tailors table)", "anonymous_tailors"],
    ["recordedPayments (payments table)", "payments"],
  ]) {
    try {
      const { count, error } = await supabase
        .from(table)
        .select("id", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      out[field] = count ?? 0;
    } catch (e) {
      out[field] = unavailable(e instanceof Error ? e.message : String(e));
    }
  }
  return out;
}

async function stripeSection() {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    return unavailable("missing env: STRIPE_SECRET_KEY (set in .env.local)");
  }
  const stripe = new Stripe(key);
  const mode = key.startsWith("sk_test_") ? "test" : key.startsWith("sk_live_") ? "live" : "unknown";
  let grossCents = 0;
  let chargeCount = 0;
  const customers = new Set();
  try {
    for await (const charge of stripe.charges.list({ limit: 100 })) {
      if (charge.status !== "succeeded" || charge.refunded) continue;
      grossCents += charge.amount - (charge.amount_refunded ?? 0);
      chargeCount += 1;
      if (typeof charge.customer === "string") customers.add(charge.customer);
      else if (charge.customer?.id) customers.add(charge.customer.id);
    }
  } catch (e) {
    return unavailable(e instanceof Error ? e.message : String(e));
  }
  return {
    status: "OK",
    mode,
    grossRevenueUsd: (grossCents / 100).toFixed(2),
    succeededCharges: chargeCount,
    payingCustomers: customers.size,
  };
}

function renderSection(title, section) {
  const lines = [`## ${title}`, ""];
  if (section.status === "UNAVAILABLE") {
    lines.push(`- **UNAVAILABLE** — ${section.reason}`, "");
    return lines.join("\n");
  }
  for (const [k, v] of Object.entries(section)) {
    if (k === "status") continue;
    if (v && typeof v === "object") lines.push(`- ${k}: **UNAVAILABLE** — ${v.reason}`);
    else lines.push(`- ${k}: **${v}**`);
  }
  lines.push("");
  return lines.join("\n");
}

const [supabase, stripeData] = await Promise.all([supabaseSection(), stripeSection()]);
const outPath = resolveOutputPath();
const md = [
  `# Evidence snapshot — ${dateStamp}`,
  "",
  `Generated: ${isoNow} by scripts/evidence-snapshot.mjs`,
  "Every number below names its source. UNAVAILABLE means the credential or",
  "query was not reachable from this environment — never an estimate.",
  "",
  renderSection("Supabase (source: project database + auth)", supabase),
  renderSection("Stripe (source: Stripe API, succeeded charges net of refunds)", stripeData),
].join("\n");

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, md);
console.log(md);
console.log(`Snapshot written to ${outPath}`);
