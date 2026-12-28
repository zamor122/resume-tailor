# Funnel baseline recording (ART-143–147)

Events (Umami, via `src/app/services/funnelAnalytics.ts`, allowlisted props
only — never resume/JD content, names, or emails):

| Step | Event | Fired from |
|---|---|---|
| Visit | `funnel_visit` | Homepage mount |
| Free run started/completed | `funnel_free_run_started` / `funnel_free_run_completed` | Tailor submit / success (score bucket only) |
| Pricing viewed | `funnel_pricing_viewed` | Pricing page + post-free-run/sample pricing strip |
| Checkout started | `funnel_checkout_started` | Pricing tier select (tier code only) |
| Paid | `funnel_paid` | /success after verify-payment confirms paid |

## Recording the baseline (do once, before any traffic push)
1. Note the date/time (PT) and deploy commit.
2. In Umami, export counts for each event above for the trailing 7 and 28 days
   (expect ~0 for the new `funnel_*` events before this ships — that zero
   state IS the baseline; do not backfill from page views).
3. Record: visits, free runs completed, pricing views, checkouts, paid,
   and the step conversion rates, in the campaign log with the date.
4. Re-measure at 30/60/90 days against the same windows. A channel counts as
   working only if `funnel_paid` moves, not on visits alone.

Baseline recorded: _pending first deploy of this change (owner to fill date + counts)._
