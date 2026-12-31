import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
// @ts-expect-error -- plain .mjs Lambda handler, no type declarations
import { handler, parseSections, renderTextExport, secretMatches } from "../../../infra/lambda-overflow/handler.mjs";

const root = path.resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("ART-151 Cloudflare staging config", () => {
  it("wrangler.jsonc enables nodejs_compat and commits no secrets", () => {
    const toml = read("wrangler.jsonc");
    expect(toml).toContain("nodejs_compat");
    expect(toml).toContain("airesumetailor-staging");
    expect(toml).not.toMatch(/sk_(live|test)_|STRIPE_SECRET_KEY\s*=|SUPABASE_SECRET_KEY\s*=/);
  });

  it("_routes.json excludes static assets from Function invocation", () => {
    const routes = JSON.parse(read("cloudflare/_routes.json")) as {
      include: string[];
      exclude: string[];
    };
    expect(routes.include).toContain("/*");
    for (const pattern of ["/_next/static/*", "/favicon.ico", "/llms.txt", "/openapi.json"]) {
      expect(routes.exclude).toContain(pattern);
    }
    expect(routes.exclude.some((p) => p.startsWith("/api"))).toBe(false);
  });

  it("_headers mirrors security headers without vetoing embeds", () => {
    const headers = read("cloudflare/_headers");
    expect(headers).toContain("Strict-Transport-Security");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("/_next/static/*");
    expect(headers).toContain("immutable");
    expect(headers).not.toMatch(/^\s*X-Frame-Options:/m);
  });
});

describe("ART-152 Lambda overflow template", () => {
  it("caps cost: reserved concurrency, budget alarm, no API Gateway", () => {
    const tpl = read("infra/lambda-overflow/template.yaml");
    expect(tpl).toContain("ReservedConcurrentExecutions: 5");
    expect(tpl).toContain("AWS::Budgets::Budget");
    expect(tpl).toContain("Amount: 1");
    expect(tpl).toContain("FunctionUrlConfig");
    expect(tpl).not.toContain("AWS::ApiGateway");
    expect(tpl).toContain("NoEcho: true");
  });
});

describe("ART-152 Lambda overflow handler", () => {
  const event = (method: string, rawPath: string, body?: unknown, headers = {}) => ({
    requestContext: { http: { method } },
    rawPath,
    headers,
    body: body === undefined ? "" : JSON.stringify(body),
    isBase64Encoded: false,
  });

  it("health is public; everything else needs the shared secret", async () => {
    process.env.OVERFLOW_SHARED_SECRET = "test-secret-value";
    expect((await handler(event("GET", "/health"))).statusCode).toBe(200);
    expect((await handler(event("POST", "/parse/sections", { text: "x" }))).statusCode).toBe(401);
    expect(
      (await handler(event("POST", "/parse/sections", { text: "x" }, { "x-overflow-secret": "wrong" })))
        .statusCode
    ).toBe(401);
    expect(secretMatches("abc", "abc")).toBe(true);
    expect(secretMatches("abc", "abd")).toBe(false);
    expect(secretMatches("", "abc")).toBe(false);
  });

  it("parse/sections splits a synthetic resume deterministically", async () => {
    process.env.OVERFLOW_SHARED_SECRET = "test-secret-value";
    const text = "Jane Doe\nSummary\nOps manager.\nExperience\nLed a team of 12.\nSkills\nSQL, Excel";
    const res = await handler(
      event("POST", "/parse/sections", { text }, { "x-overflow-secret": "test-secret-value" })
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.sections.map((s: { heading: string }) => s.heading)).toEqual([
      "header",
      "summary",
      "experience",
      "skills",
    ]);
    expect(parseSections(text)).toEqual(parseSections(text));
  });

  it("export/text renders deterministic markdown and rejects junk", async () => {
    process.env.OVERFLOW_SHARED_SECRET = "test-secret-value";
    const payload = {
      name: "Jane Doe",
      headline: "Operations Manager",
      format: "markdown",
      sections: [{ heading: "Experience", text: "Led a team of 12." }],
    };
    const res = await handler(
      event("POST", "/export/text", payload, { "x-overflow-secret": "test-secret-value" })
    );
    expect(JSON.parse(res.body).content).toContain("# Jane Doe");
    expect(renderTextExport(payload)).toBe(renderTextExport(payload));
    expect(
      (await handler(event("POST", "/nope", {}, { "x-overflow-secret": "test-secret-value" })))
        .statusCode
    ).toBe(404);
    expect((await handler(event("DELETE", "/health"))).statusCode).toBe(405);
  });

  it("enforces the body size cap", async () => {
    process.env.OVERFLOW_SHARED_SECRET = "test-secret-value";
    const res = await handler(
      event(
        "POST",
        "/parse/sections",
        { text: "x".repeat(1_100_000) },
        { "x-overflow-secret": "test-secret-value" }
      )
    );
    expect(res.statusCode).toBe(413);
  });
});
