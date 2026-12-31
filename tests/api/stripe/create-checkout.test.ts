import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/stripe/create-checkout/route';

const mockCreateSession = vi.fn();
const mockRequireAuth = vi.fn();
const mockVerifyUserIdMatch = vi.fn();
const mockGetTierConfig = vi.fn();
const mockGetAccessInfoServer = vi.fn();

vi.mock('@/app/lib/stripe', () => ({
  stripe: {
    checkout: {
      sessions: {
        create: (...args: unknown[]) => mockCreateSession(...args),
      },
    },
  },
}));

vi.mock('@/app/utils/auth', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
  verifyUserIdMatch: (...args: unknown[]) => mockVerifyUserIdMatch(...args),
}));

vi.mock('@/app/utils/accessManagerServer', () => ({
  getAccessInfoServer: (...args: unknown[]) => mockGetAccessInfoServer(...args),
}));

vi.mock('@/app/config/pricing', () => ({
  getTierConfig: (...args: unknown[]) => mockGetTierConfig(...args),
  ALL_VALID_CHECKOUT_TIERS: new Set(['2D', '14D', '30D', '90D', 'BUNDLE']),
}));

vi.mock('@/app/config/pricingServer', () => ({
  getStripePriceIdForTier: (tier: string) => {
    if (tier === '14D') return 'price_14d_test';
    if (tier === '2D') return 'price_2d_test';
    if (tier === '30D') return 'price_30d_test';
    return '';
  },
}));

vi.mock('@/app/utils/siteUrl', () => ({
  getURL: () => 'https://app.resumetailor.ai',
}));

describe('POST /api/stripe/create-checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ userId: 'user-123' });
    mockVerifyUserIdMatch.mockReturnValue({ ok: true });
    mockGetAccessInfoServer.mockResolvedValue({ hasAccess: false, isExpired: true });
    mockGetTierConfig.mockImplementation((tier: string) => {
      if (tier === '14D') return { tier: '14D', price: 19.0, durationDays: 14 };
      if (tier === '2D') return { tier: '2D', price: 9.0, durationDays: 7, label: '7-Day Sprint Pass', description: 'Unlimited Tailor for 7 days' };
      if (tier === '30D') return { tier: '30D', price: 29.0, durationDays: 30 };
      return undefined;
    });
    mockCreateSession.mockResolvedValue({
      id: 'cs_test_session_123',
      url: 'https://checkout.stripe.com/pay/cs_test_session_123',
    });
  });

  it('should return 409 alreadyHasAccess without creating a Stripe session when user already has an active pass', async () => {
    mockGetAccessInfoServer.mockResolvedValueOnce({
      hasAccess: true,
      isExpired: false,
      tier: '7D',
      tierLabel: 'Pro Week',
      expiresAt: new Date(Date.now() + 86400000),
    });

    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ tier: '7D', userId: 'user-123', email: 'paid@example.com' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.alreadyHasAccess).toBe(true);
    expect(data.tierLabel).toBe('Pro Week');
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it('should return 401 when userId is missing from request body', async () => {
    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ tier: '7D' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain('Authentication required');
  });

  it('should return 401 when requireAuth rejects the request', async () => {
    mockRequireAuth.mockResolvedValueOnce({
      error: Response.json({ error: 'Invalid or expired session' }, { status: 401 }),
    });

    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ userId: 'user-123', tier: '14D' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toBe('Invalid or expired session');
  });

  it('should return 403 when claimed userId does not match session', async () => {
    mockVerifyUserIdMatch.mockReturnValueOnce({
      error: Response.json({ error: 'User ID does not match authenticated session.' }, { status: 403 }),
    });

    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ userId: 'attacker-id', tier: '7D' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBe('User ID does not match authenticated session.');
  });

  it('should return 400 when tier is missing', async () => {
    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ userId: 'user-123' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('tier is required');
  });

  it('should return 400 when tier price is not configured', async () => {
    mockGetTierConfig.mockReturnValueOnce(undefined);

    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ userId: 'user-123', tier: '30D' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('Invalid tier or price not configured');
  });

  it('should successfully create checkout session with valid tier and return checkout URL', async () => {
    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({
        userId: 'user-123',
        tier: '14D',
        email: 'candidate@example.com',
        resumeId: 'resume-xyz',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.url).toBe('https://checkout.stripe.com/pay/cs_test_session_123');
    expect(data.sessionId).toBe('cs_test_session_123');

    expect(mockCreateSession).toHaveBeenCalledWith({
      mode: 'payment',
      payment_method_types: ['card', 'amazon_pay'],
      allow_promotion_codes: true,
      invoice_creation: { enabled: true },
      line_items: [{ price: 'price_14d_test', quantity: 1 }],
      metadata: {
        tier: '14D',
        durationDays: '14',
        resumeId: 'resume-xyz',
        userId: 'user-123',
      },
      success_url: 'https://app.resumetailor.ai/success?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: 'https://app.resumetailor.ai/',
      customer_email: 'candidate@example.com',
    }, expect.objectContaining({ idempotencyKey: expect.any(String) }));
  });

  it('should sanitize returnUrl to prevent open redirects', async () => {
    // Malicious external returnUrl
    const reqMalicious = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({
        userId: 'user-123',
        tier: '2D',
        returnUrl: 'https://evil-phishing-site.com/drain',
      }),
    });

    await POST(reqMalicious);
    expect(mockCreateSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ cancel_url: 'https://app.resumetailor.ai/' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) })
    );

    // Legitimate same-origin returnUrl
    const reqLegit = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({
        userId: 'user-123',
        tier: '2D',
        returnUrl: 'https://app.resumetailor.ai/pricing?ref=upgrade',
      }),
    });

    await POST(reqLegit);
    expect(mockCreateSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ cancel_url: 'https://app.resumetailor.ai/pricing?ref=upgrade' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) })
    );
  });

  it('should return a structured retryable 502 without leaking Stripe detail when Stripe API fails', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockCreateSession.mockRejectedValueOnce(new Error('Stripe network timeout'));

    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ userId: 'user-123', tier: '14D' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(502);
    const data = await res.json();
    expect(data.code).toBe('CHECKOUT_FAILED');
    expect(data.retryable).toBe(true);
    expect(data.error).toContain('not been charged');
    expect(data.error).not.toContain('Stripe network timeout');
    consoleSpy.mockRestore();
  });

  it('rejects legacy 7D tier for new purchases with 400 and creates no session (ART-136)', async () => {
    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ userId: 'user-123', tier: '7D', email: 'candidate@example.com' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('Invalid tier');
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it('stamps durationDays=7 into checkout metadata for the $9 pass', async () => {
    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({ userId: 'user-123', tier: '2D', email: 'candidate@example.com' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockCreateSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        line_items: [{ price: 'price_2d_test', quantity: 1 }],
        metadata: expect.objectContaining({ tier: '2D', durationDays: '7' }),
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) })
    );
  });

  it('uses Stripe price_data fallback for expanded tiers (90D) with a single line item; legacy cover-letter flag is ignored, never charged', async () => {
    mockGetTierConfig.mockReturnValueOnce({
      tier: '90D',
      priceId: '',
      price: 49.0,
      label: '90-Day Job Search Season Pass',
      description: 'Built for your entire hiring cycle',
      durationDays: 90,
    });

    const req = new NextRequest('http://localhost:3000/api/stripe/create-checkout', {
      method: 'POST',
      body: JSON.stringify({
        userId: 'user-123',
        tier: '90D',
        email: 'candidate@example.com',
        includeCoverLetterBump: true,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const payload = mockCreateSession.mock.calls.at(-1)[0];
    // Exactly one line item: the pass itself. No cover-letter line item,
    // even though the legacy includeCoverLetterBump flag was sent.
    expect(payload.line_items).toHaveLength(1);
    expect(payload.line_items[0]).toEqual(
      expect.objectContaining({
        price_data: expect.objectContaining({ unit_amount: 4900, currency: 'usd' }),
        quantity: 1,
      })
    );
    expect(JSON.stringify(payload.line_items)).not.toMatch(/cover letter add-on|700/i);
    expect(payload.metadata).not.toHaveProperty('includeCoverLetter');
    expect(payload.metadata).toMatchObject({ tier: '90D', durationDays: '90' });
  });
});
