import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/resume/link/route';
import { createHash } from 'node:crypto';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'test-secret-key';

const mockRequireAuth = vi.fn();
const mockVerifyUserIdMatch = vi.fn();

vi.mock('@/app/utils/auth', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
  verifyUserIdMatch: (...args: unknown[]) => mockVerifyUserIdMatch(...args),
}));

const mockFrom = vi.fn();
vi.mock('@/app/lib/supabase/server', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => mockFrom(...args) },
}));

const createChain = (findRes: { data: { id: string }[] }, updateRes: { data: { id: string }[] }) => {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    is: () => chain,
    then: (resolve: (v: { data: { id: string }[]; error: null }) => void) => {
      resolve(findRes);
    },
    update: () => ({
      in: () => ({
        select: () => Promise.resolve(updateRes),
      }),
    }),
  };
  return chain;
};

describe('POST /api/resume/link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ userId: 'user-1' });
    mockVerifyUserIdMatch.mockReturnValue({ ok: true });
    mockFrom.mockReturnValue(
      createChain(
        { data: [{ id: 'resume-1' }, { id: 'resume-2' }] },
        { data: [{ id: 'resume-1' }, { id: 'resume-2' }] }
      )
    );
  });

  it('should return 401 when userId is missing', async () => {
    const req = new NextRequest('http://localhost:3000/api/resume/link', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1' }),
    });

    const response = await POST(req);
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toContain('userId');
  });

  it('should return 401 when auth fails', async () => {
    mockRequireAuth.mockResolvedValueOnce({
      error: Response.json({ error: 'Authentication required.' }, { status: 401 }),
    });

    const req = new NextRequest('http://localhost:3000/api/resume/link', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1', userId: 'user-1' }),
    });

    const response = await POST(req);

    expect(response.status).toBe(401);
  });

  it('should return 403 when userId does not match authenticated user', async () => {
    mockRequireAuth.mockResolvedValueOnce({ userId: 'user-1' });
    mockVerifyUserIdMatch.mockReturnValueOnce({
      error: Response.json(
        { error: 'User ID does not match authenticated session.' },
        { status: 403 }
      ),
    });

    const req = new NextRequest('http://localhost:3000/api/resume/link', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 's1',
        userId: 'victim-uuid',
        accessToken: 'token',
      }),
    });

    const response = await POST(req);

    expect(response.status).toBe(403);
  });

  it('should reject legacy short sessionId and link high-entropy guest tokens with counted_against_quota=false (ART-002 / ART-033)', async () => {
    const highEntropyToken = 'guest_token_high_entropy_32_characters_ok';
    const req = new NextRequest('http://localhost:3000/api/resume/link', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: highEntropyToken,
        userId: 'user-1',
        accessToken: 'valid-token',
      }),
    });

    const response = await POST(req);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.linked).toBe(2);

    const legacyReq = new NextRequest('http://localhost:3000/api/resume/link', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'session-1760000000000-abc',
        userId: 'user-1',
        accessToken: 'valid-token',
      }),
    });
    const legacyRes = await POST(legacyReq);
    const legacyData = await legacyRes.json();
    expect(legacyRes.status).toBe(200);
    expect(legacyData.linked).toBe(0);
  });

  it('claims via auth cookie right after signup (no userId in body) without consuming a free audit (ART-001 / ART-002)', async () => {
    const guestToken = 'guest_token_high_entropy_32_characters_ok';
    const guestTokenHash = createHash('sha256').update(guestToken, 'utf8').digest('hex');
    let updatePayload: Record<string, unknown> | null = null;
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      then: (resolve: (v: unknown) => void) => {
        resolve({
          data: [
            {
              id: 'resume-1',
              user_id: null,
              session_id: null,
              guest_token_hash: guestTokenHash,
              guest_expires_at: new Date(Date.now() + 60_000).toISOString(),
              created_at: new Date().toISOString(),
            },
          ],
          error: null,
        });
      },
      update: (payload: Record<string, unknown>) => {
        updatePayload = payload;
        return {
          in: () => ({
            select: () => Promise.resolve({ data: [{ id: 'resume-1' }], error: null }),
          }),
        };
      },
    };
    mockFrom.mockReturnValue(chain);

    const req = new NextRequest('http://localhost:3000/api/resume/link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resumeId: 'resume-1' }),
    });
    req.cookies.set('art_access_token', 'cookie-token');
    req.cookies.set('art_guest_token', guestToken);

    const response = await POST(req);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.linked).toBe(1);
    expect(updatePayload).toMatchObject({
      user_id: 'user-1',
      counted_against_quota: false,
      guest_expires_at: null,
    });
  });
});
