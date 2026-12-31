import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Staging only (ART-151). No incremental-cache R2/KV binding yet: staging
// proves runtime/CPU first; add R2 cache before any prod cutover decision.
export default defineCloudflareConfig({});
