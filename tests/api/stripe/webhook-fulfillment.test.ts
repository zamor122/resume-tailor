import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/stripe/webhook/route';

const mockInsertAccessGrants = vi.fn();
const mockUpdateAccessGrants = vi.fn();
const mockInsertPayments = vi.fn();
const mockSelectPayment = vi.fn();
const mockListLineItems = vi.fn();
const mockConstructEvent = vi.fn();

vi.mock('@/app/lib/stripe', () => ({
  stripe: {
    webhooks: {
      constructEvent: (...args: unknown[]) => mockConstructEvent(...args),
    },
    checkout: {
      sessions: {
        listLineItems: (...args: unknown[]) => mockListLineItems(...args),
      },
    },
  },
}));

vi.mock('@/app/lib/supabase/server', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === 'access_grants') {
        return {
          insert: (...args: unknown[]) => mockInsertAccessGrants(...args),
          update: (payload: unknown) => ({
            eq: (col: string, val: unknown) => mockUpdateAccessGrants(payload, col, val),
          }),
        };
      }
      if (table === 'payments') {
        return {
          insert: (...args: unknown[]) => mockInsertPayments(...args),
          select: (cols: string) => ({
            eq: (col: string, val: unknown) => ({
              maybeSingle: () => mockSelectPayment(cols, col, val),
            }),
          }),
        };
      }
      return {
        insert: vi.fn().mockResolvedValue({ error: null }),
      };
    },
  },
}));

vi.mock('@/app/config/pricing', () => ({
  getTierConfig: (tier: string) => {
    if (tier === '7D') return { tier: '7D', priceId: 'price_7d', price: 19.0, durationDays: 7 };
    if (tier === '2D') return { tier: '2D', priceId: 'price_2d', price: 9.0, durationDays: 7 };
    if (tier === '30D') return { tier: '30D', priceId: 'price_30d', durationDays: 30 };
    if (tier === 'BUNDLE') return { tier: 'BUNDLE', priceId: 'price_bundle', price: 79.0, durationDays: 90 };
    return undefined;
  },
}));

describe('Stripe Webhook Fulfillment & Lifecycle', () => {
  const originalSecret = process.env.STRIPE_WEBHOOK_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_valid_secret';
    mockInsertAccessGrants.mockResolvedValue({ error: null });
    mockUpdateAccessGrants.mockResolvedValue({ error: null });
    mockSelectPayment.mockResolvedValue({
      data: { stripe_session_id: 'cs_default_session' },
      error: null,
    });
    mockInsertPayments.mockResolvedValue({ error: null });
    mockListLineItems.mockResolvedValue({
      data: [{ price: { id: 'price_7d' } }],
    });
  });

  describe('GET /api/stripe/webhook', () => {
    it('returns a liveness status WITHOUT disclosing whether the webhook secret is configured', async () => {
      const res = await GET();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.ok).toBe(true);
      // Configuration state must not be readable by anyone who can reach this URL.
      expect(data.hasSecret).toBeUndefined();
    });
  });

  describe('POST /api/stripe/webhook - Configuration & Validation', () => {
    it('should return 500 when STRIPE_WEBHOOK_SECRET is unconfigured or invalid format', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      delete process.env.STRIPE_WEBHOOK_SECRET;

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: '{}',
      });

      const res = await POST(req);
      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toBe('Webhook secret not configured');
      consoleSpy.mockRestore();
    });

    it('should return 400 when stripe signature is missing', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe('Missing signature');
      consoleSpy.mockRestore();
    });

    it('should return 400 when constructEvent throws signature error', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockConstructEvent.mockImplementationOnce(() => {
        throw new Error('Signature mismatch');
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'invalid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain('Webhook signature verification failed');
      consoleSpy.mockRestore();
    });
  });

  describe('POST /api/stripe/webhook - Fulfillment Processing', () => {
    it('should acknowledge non-checkout events without granting access', async () => {
      mockConstructEvent.mockReturnValueOnce({
        type: 'customer.subscription.updated',
        data: { object: {} },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.received).toBe(true);
      expect(mockInsertAccessGrants).not.toHaveBeenCalled();
      expect(mockInsertPayments).not.toHaveBeenCalled();
    });

    it('should ignore checkout.session.completed when payment_status is not paid', async () => {
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_unpaid_123',
            payment_status: 'unpaid',
            metadata: { tier: '7D', userId: 'user-1' },
          },
        },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.received).toBe(true);
      expect(mockInsertAccessGrants).not.toHaveBeenCalled();
      expect(mockInsertPayments).not.toHaveBeenCalled();
    });

    it('should ignore checkout.session.completed when tier is missing or invalid', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_badtier_123',
            payment_status: 'paid',
            metadata: { tier: 'UNKNOWN_TIER', userId: 'user-1' },
          },
        },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(mockInsertAccessGrants).not.toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should successfully grant access and insert payment record for paid 7D tier', async () => {
      const mockSession = {
        id: 'cs_success_7d',
        payment_status: 'paid',
        payment_intent: 'pi_test_123',
        amount_total: 1000,
        total_details: { amount_discount: 200 },
        metadata: {
          tier: '7D',
          userId: 'user-candidate-123',
          resumeId: 'resume-tailored-999',
        },
      };

      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: { object: mockSession },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.received).toBe(true);

      // Verify access_grants insert
      expect(mockInsertAccessGrants).toHaveBeenCalledTimes(1);
      const grantPayload = mockInsertAccessGrants.mock.calls[0][0];
      expect(grantPayload.user_id).toBe('user-candidate-123');
      expect(grantPayload.stripe_session_id).toBe('cs_success_7d');
      expect(grantPayload.tier_purchased).toBe('7D');
      expect(grantPayload.is_active).toBe(true);
      expect(grantPayload.payment_timestamp).toBeDefined();
      expect(grantPayload.expires_at).toBeDefined();

      const paymentDate = new Date(grantPayload.payment_timestamp);
      const expiryDate = new Date(grantPayload.expires_at);
      const diffDays = Math.round((expiryDate.getTime() - paymentDate.getTime()) / (1000 * 60 * 60 * 24));
      expect(diffDays).toBe(7);

      // Verify payments audit insert
      expect(mockInsertPayments).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-candidate-123',
          resume_id: 'resume-tailored-999',
          stripe_session_id: 'cs_success_7d',
          stripe_payment_intent_id: 'pi_test_123',
          stripe_price_id: 'price_7d',
          amount_cents: 1000,
          currency: 'usd',
          status: 'completed',
          metadata: {
            tier: '7D',
            source: 'access_grant',
            amount_discount: 200,
          },
        })
      );
    });

    it('grants 7-day expiry for the $9 pass (tier code 2D, stamped durationDays)', async () => {
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_sprint_9',
            payment_status: 'paid',
            payment_intent: 'pi_sprint_9',
            amount_total: 900,
            total_details: { amount_discount: 0 },
            metadata: { tier: '2D', durationDays: '7', userId: 'user-sprint' },
          },
        },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(mockInsertAccessGrants).toHaveBeenCalledTimes(1);
      const grantPayload = mockInsertAccessGrants.mock.calls[0][0];
      expect(grantPayload.tier_purchased).toBe('2D');
      const diffDays = Math.round(
        (new Date(grantPayload.expires_at).getTime() -
          new Date(grantPayload.payment_timestamp).getTime()) /
          (1000 * 60 * 60 * 24)
      );
      expect(diffDays).toBe(7);
    });

    it('honours the duration stamped at checkout over current config (sold terms)', async () => {
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_sprint_old_terms',
            payment_status: 'paid',
            payment_intent: 'pi_sprint_old',
            amount_total: 900,
            total_details: { amount_discount: 0 },
            // Session created under pre-Dec-26 terms: grant exactly what was sold.
            metadata: { tier: '2D', durationDays: '2', userId: 'user-sprint-old' },
          },
        },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const grantPayload = mockInsertAccessGrants.mock.calls[0][0];
      const diffDays = Math.round(
        (new Date(grantPayload.expires_at).getTime() -
          new Date(grantPayload.payment_timestamp).getTime()) /
          (1000 * 60 * 60 * 24)
      );
      expect(diffDays).toBe(2);
    });

    it('grants cover letter + LinkedIn entitlements with a core pass (everything included)', async () => {
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_core_everything',
            payment_status: 'paid',
            payment_intent: 'pi_core_everything',
            amount_total: 900,
            total_details: { amount_discount: 0 },
            metadata: { tier: '2D', durationDays: '7', userId: 'user-core' },
          },
        },
      });
      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const grantPayload = mockInsertAccessGrants.mock.calls[0][0];
      expect(grantPayload.includes_cover_letter).toBe(true);
      expect(grantPayload.includes_linkedin_review).toBe(true);
      expect(grantPayload.includes_interview_pack ?? false).toBe(false);
    });

    it('tolerates legacy checkout metadata/amount from before the add-on was dropped', async () => {
      // Session created under old terms: extra metadata flag + $9 + $7 total.
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_legacy_addon',
            payment_status: 'paid',
            payment_intent: 'pi_legacy_addon',
            amount_total: 1600,
            total_details: { amount_discount: 0 },
            metadata: {
              tier: '2D',
              durationDays: '7',
              userId: 'user-legacy-addon',
              includeCoverLetter: 'true',
            },
          },
        },
      });
      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const grantPayload = mockInsertAccessGrants.mock.calls[0][0];
      expect(grantPayload.tier_purchased).toBe('2D');
      expect(grantPayload.includes_cover_letter).toBe(true);
      expect(grantPayload.includes_linkedin_review).toBe(true);
      expect(mockInsertPayments).toHaveBeenCalledWith(
        expect.objectContaining({ amount_cents: 1600 })
      );
    });

    it('bundle grant adds the Interview Pack on top of universal entitlements', async () => {
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_bundle_pack',
            payment_status: 'paid',
            payment_intent: 'pi_bundle_pack',
            amount_total: 7900,
            total_details: { amount_discount: 0 },
            metadata: { tier: 'BUNDLE', durationDays: '90', userId: 'user-bundle' },
          },
        },
      });
      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const grantPayload = mockInsertAccessGrants.mock.calls[0][0];
      expect(grantPayload.includes_cover_letter).toBe(true);
      expect(grantPayload.includes_linkedin_review).toBe(true);
      expect(grantPayload.includes_interview_pack).toBe(true);
    });

    it('should handle idempotent duplicate webhooks gracefully without crashing (code 23505)', async () => {
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_duplicate_session',
            payment_status: 'paid',
            metadata: { tier: '2D', userId: 'user-duplicate' },
          },
        },
      });

      // Simulate Postgres unique constraint violation
      mockInsertAccessGrants.mockResolvedValueOnce({
        error: { code: '23505', message: 'duplicate key value violates unique constraint' },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.received).toBe(true);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[Webhook] Duplicate session, skipping:'),
        'cs_duplicate_session'
      );
      consoleWarnSpy.mockRestore();
    });
  });

  describe('POST /api/stripe/webhook - Revocation (refunds & chargebacks)', () => {
    it('revokes the access grant when a charge is refunded', async () => {
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'charge.refunded',
        data: { object: { id: 'ch_refund_1', payment_intent: 'pi_refund_1' } },
      });
      mockSelectPayment.mockResolvedValueOnce({
        data: { stripe_session_id: 'cs_refunded_1' },
        error: null,
      });
      mockUpdateAccessGrants.mockResolvedValueOnce({ error: null });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);

      expect(mockUpdateAccessGrants).toHaveBeenCalledTimes(1);
      const [payload, col, val] = mockUpdateAccessGrants.mock.calls[0];
      expect(payload).toMatchObject({ is_active: false, revoked_reason: 'refunded' });
      expect(payload.revoked_at).toBeDefined();
      expect(col).toBe('stripe_session_id');
      expect(val).toBe('cs_refunded_1');
      consoleWarnSpy.mockRestore();
    });

    it('revokes the access grant on charge.dispute.created', async () => {
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'charge.dispute.created',
        data: { object: { id: 'dp_1', payment_intent: 'pi_disputed_1' } },
      });
      mockSelectPayment.mockResolvedValueOnce({
        data: { stripe_session_id: 'cs_disputed_1' },
        error: null,
      });
      mockUpdateAccessGrants.mockResolvedValueOnce({ error: null });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);

      const [payload] = mockUpdateAccessGrants.mock.calls[0];
      expect(payload).toMatchObject({ is_active: false, revoked_reason: 'disputed' });
      consoleWarnSpy.mockRestore();
    });

    it('does not revoke when no matching payment record exists', async () => {
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'charge.refunded',
        data: { object: { id: 'ch_unknown', payment_intent: 'pi_unknown' } },
      });
      mockSelectPayment.mockResolvedValueOnce({ data: null, error: null });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(mockUpdateAccessGrants).not.toHaveBeenCalled();
      consoleWarnSpy.mockRestore();
    });
  });

  describe('POST /api/stripe/webhook - Failure signalling (Stripe retries)', () => {
    it('returns 500 when the access_grants insert fails, so Stripe retries', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_db_fail',
            payment_status: 'paid',
            metadata: { tier: '7D', userId: 'user-db-fail' },
          },
        },
      });
      mockInsertAccessGrants.mockResolvedValueOnce({
        error: { code: '08006', message: 'connection failure' },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(500);
      consoleErrorSpy.mockRestore();
    });

    it('returns 500 for a paid session with no userId (cannot be fulfilled)', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_no_user',
            payment_status: 'paid',
            metadata: { tier: '7D' },
          },
        },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);
      expect(res.status).toBe(500);
      expect(mockInsertAccessGrants).not.toHaveBeenCalled();
      consoleErrorSpy.mockRestore();
    });

    it('returns 500 when the payment ledger row cannot be written, so the sale is not silently lost', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockConstructEvent.mockReturnValueOnce({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_ledger_fail',
            payment_status: 'paid',
            metadata: { tier: '7D', userId: 'user-ledger' },
          },
        },
      });
      mockInsertAccessGrants.mockResolvedValueOnce({ error: null });
      mockInsertPayments.mockResolvedValueOnce({
        error: { code: '08006', message: 'connection failure' },
      });

      const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'stripe-signature': 'valid_sig' },
      });

      const res = await POST(req);

      expect(res.status).toBe(500);
      // The grant was written, so the retry only re-attempts the ledger row —
      // the grant insert hits 23505 and is skipped as a duplicate.
      expect(mockInsertAccessGrants).toHaveBeenCalledTimes(1);
      consoleErrorSpy.mockRestore();
    });
  });
});
