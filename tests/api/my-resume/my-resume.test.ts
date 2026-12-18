import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { GET as GET_WORKSPACE, POST as POST_CREATE } from "@/app/api/my-resume/route";
import { GET as GET_DEFAULT } from "@/app/api/my-resume/default/route";
import { PATCH as PATCH_MASTER, DELETE as DELETE_MASTER } from "@/app/api/my-resume/[id]/route";
import { POST as POST_VERSION } from "@/app/api/my-resume/[id]/versions/route";

const mockRequireAuth = vi.fn();
const mockGetAccessInfoServer = vi.fn();
const mockGetMyResumeWorkspace = vi.fn();
const mockGetDefaultResumeForUser = vi.fn();
const mockCreateMasterResume = vi.fn();
const mockUpdateMasterResume = vi.fn();
const mockDeleteMasterResume = vi.fn();
const mockAppendMasterResumeVersion = vi.fn();

vi.mock("@/app/utils/auth", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

vi.mock("@/app/utils/accessManagerServer", () => ({
  getAccessInfoServer: (...args: unknown[]) => mockGetAccessInfoServer(...args),
}));

vi.mock("@/app/services/myResumeStore", () => ({
  getMyResumeWorkspace: (...args: unknown[]) => mockGetMyResumeWorkspace(...args),
  getDefaultResumeForUser: (...args: unknown[]) => mockGetDefaultResumeForUser(...args),
  createMasterResume: (...args: unknown[]) => mockCreateMasterResume(...args),
  updateMasterResume: (...args: unknown[]) => mockUpdateMasterResume(...args),
  deleteMasterResume: (...args: unknown[]) => mockDeleteMasterResume(...args),
  appendMasterResumeVersion: (...args: unknown[]) => mockAppendMasterResumeVersion(...args),
}));

const LONG_RESUME =
  "Jordan Ellis — Senior Product Manager at Stripe (2023 - Present). Led checkout conversion across 14 markets, lifting mobile conversion by 8.4% and shipping AI dispute workflows.";

describe("My Resume Vault API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ userId: "user-123" });
    mockGetAccessInfoServer.mockResolvedValue({ hasAccess: false, isExpired: true });
  });

  it("GET /api/my-resume returns 401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValueOnce({
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    const req = new NextRequest("http://localhost:3000/api/my-resume");
    const res = await GET_WORKSPACE(req);
    expect(res.status).toBe(401);
  });

  it("GET /api/my-resume returns workspace for authenticated user", async () => {
    mockGetMyResumeWorkspace.mockResolvedValueOnce({
      masterResumes: [
        {
          id: "mr-1",
          title: "Senior PM",
          isDefault: true,
          activeVersionId: "v-1",
          versions: [],
        },
      ],
      defaultMasterResumeId: "mr-1",
      linkedinProfile: null,
      isUnlocked: false,
    });

    const req = new NextRequest("http://localhost:3000/api/my-resume", {
      headers: { Authorization: "Bearer tok" },
    });
    const res = await GET_WORKSPACE(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.defaultMasterResumeId).toBe("mr-1");
    expect(mockGetMyResumeWorkspace).toHaveBeenCalledWith("user-123", false);
  });

  it("POST /api/my-resume rejects short content (<80 chars) and creates valid main resume", async () => {
    const shortReq = new NextRequest("http://localhost:3000/api/my-resume", {
      method: "POST",
      body: JSON.stringify({ title: "Short", content: "too short" }),
    });
    const shortRes = await POST_CREATE(shortReq);
    expect(shortRes.status).toBe(400);

    mockCreateMasterResume.mockResolvedValueOnce({
      id: "mr-1",
      title: "Senior PM",
      isDefault: true,
      activeVersionId: "v-1",
      versions: [{ id: "v-1", versionNumber: 1, attachedJobTitle: "Senior PM" }],
    });

    const validReq = new NextRequest("http://localhost:3000/api/my-resume", {
      method: "POST",
      body: JSON.stringify({
        title: "Senior PM",
        content: LONG_RESUME,
        sourceType: "tailor",
        setAsDefault: true,
        attachedJobTitle: "Senior PM",
        attachedCompany: "Stripe",
        attachedMatchScore: 92,
      }),
    });
    const validRes = await POST_CREATE(validReq);
    const data = await validRes.json();

    expect(validRes.status).toBe(201);
    expect(data.masterResume.id).toBe("mr-1");
    expect(mockCreateMasterResume).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-123",
        title: "Senior PM",
        sourceType: "tailor",
        setAsDefault: true,
        attachedJobTitle: "Senior PM",
        attachedCompany: "Stripe",
        attachedMatchScore: 92,
      })
    );
  });

  it("GET /api/my-resume/default returns active default resume payload", async () => {
    mockGetDefaultResumeForUser.mockResolvedValueOnce({
      masterResumeId: "mr-1",
      title: "Senior PM",
      isDefault: true,
      versionId: "v-3",
      versionNumber: 3,
      content: LONG_RESUME,
      attachedJobTitle: "Senior PM",
      attachedCompany: "Stripe",
      attachedMatchScore: 92,
    });

    const req = new NextRequest("http://localhost:3000/api/my-resume/default");
    const res = await GET_DEFAULT(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.defaultResume.versionNumber).toBe(3);
    expect(data.defaultResume.attachedCompany).toBe("Stripe");
  });

  it("PATCH and DELETE /api/my-resume/[id] update default and cascade cleanly", async () => {
    mockUpdateMasterResume.mockResolvedValueOnce({
      id: "mr-2",
      title: "TPM Track",
      is_default: true,
      active_version_id: "v-2",
      updated_at: "2026-11-28T12:00:00Z",
    });

    const patchReq = new NextRequest("http://localhost:3000/api/my-resume/mr-2", {
      method: "PATCH",
      body: JSON.stringify({ isDefault: true, activeVersionId: "v-2" }),
    });
    const patchRes = await PATCH_MASTER(patchReq, { params: Promise.resolve({ id: "mr-2" }) });
    const patchData = await patchRes.json();
    expect(patchRes.status).toBe(200);
    expect(patchData.isDefault).toBe(true);

    mockDeleteMasterResume.mockResolvedValueOnce({
      deleted: true,
      promotedDefaultId: "mr-1",
    });

    const delReq = new NextRequest("http://localhost:3000/api/my-resume/mr-2", {
      method: "DELETE",
    });
    const delRes = await DELETE_MASTER(delReq, { params: Promise.resolve({ id: "mr-2" }) });
    const delData = await delRes.json();
    expect(delRes.status).toBe(200);
    expect(delData.promotedDefaultId).toBe("mr-1");
  });

  it("POST /api/my-resume/[id]/versions appends new immutable version with job attachment", async () => {
    mockAppendMasterResumeVersion.mockResolvedValueOnce({
      id: "v-4",
      masterResumeId: "mr-1",
      versionNumber: 4,
      label: "Stripe Tailor",
      sourceType: "tailor",
      attachedJobTitle: "Staff PM",
      attachedCompany: "Stripe",
      attachedMatchScore: 95,
    });

    const req = new NextRequest("http://localhost:3000/api/my-resume/mr-1/versions", {
      method: "POST",
      body: JSON.stringify({
        content: LONG_RESUME,
        sourceType: "tailor",
        label: "Stripe Tailor",
        setAsDefault: true,
        attachedJobTitle: "Staff PM",
        attachedCompany: "Stripe",
        attachedMatchScore: 95,
      }),
    });
    const res = await POST_VERSION(req, { params: Promise.resolve({ id: "mr-1" }) });
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.version.versionNumber).toBe(4);
    expect(data.version.attachedMatchScore).toBe(95);
  });
});
