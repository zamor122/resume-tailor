import { NextRequest, NextResponse } from "next/server";
import {
  MAX_UPLOAD_BYTES,
  validateUploadedFileBytes,
} from "@/app/utils/uploadValidator";
import { enforceDistributedRateLimit } from "@/app/utils/apiSecurity";

export const runtime = "nodejs";
export const maxDuration = 20;

/**
 * Server-side file upload validation (ART-028).
 * Validates magic bytes (%PDF- vs UTF-8 text) and size cap (5 MB) without relying
 * on client-supplied MIME type or filename extension.
 */
export async function POST(req: NextRequest) {
  const limitRes = await enforceDistributedRateLimit({
    req,
    endpoint: "upload-validate",
    maxPerMinute: 20,
    maxPerHour: 100,
    consumeGlobalBudget: false,
  });
  if (!limitRes.allowed) return limitRes.response;

  try {
    const contentLength = Number(req.headers.get("content-length") || "0");
    if (contentLength > MAX_UPLOAD_BYTES + 65_536) {
      return NextResponse.json(
        { error: "Uploaded file exceeds the 5 MB size limit." },
        { status: 413 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Missing file field in multipart request." },
        { status: 400 }
      );
    }

    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const validation = validateUploadedFileBytes(bytes, file.name, file.type);

    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error || "Invalid upload file." },
        { status: bytes.byteLength > MAX_UPLOAD_BYTES ? 413 : 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      detectedType: validation.detectedType,
      bytes: bytes.byteLength,
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart upload request." },
      { status: 400 }
    );
  }
}
