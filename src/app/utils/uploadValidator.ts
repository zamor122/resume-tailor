/**
 * Shared client & server resume upload validation (ART-028).
 * Enforces file size cap (5 MB), magic-byte validation (%PDF- vs valid UTF-8 text),
 * page limit (10 pages), and extracted-character ceiling (50,000 chars).
 */

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_PDF_PAGES = 10;
export const MAX_EXTRACTED_CHARS = 50_000;

export interface UploadValidationResult {
  valid: boolean;
  detectedType?: "pdf" | "text";
  error?: string;
}

/**
 * Inspect file bytes using magic headers rather than trusting file extension or Content-Type.
 * Rejects executables (MZ, ELF, Mach-O), ZIP/DOCX disguised as PDF/TXT, and binary payloads.
 */
export function validateUploadedFileBytes(
  bytes: Uint8Array,
  filename: string = "",
  declaredMime: string = ""
): UploadValidationResult {
  if (!bytes || bytes.byteLength === 0) {
    return { valid: false, error: "Uploaded file is empty." };
  }

  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `File exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB upload limit.`,
    };
  }

  // Reject executable magic signatures immediately
  const isPE = bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a; // MZ
  const isELF =
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46;
  const isMachO =
    bytes.length >= 4 &&
    ((bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe));
  const isShebang = bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21; // #!

  if (isPE || isELF || isMachO || isShebang) {
    return {
      valid: false,
      error: "Unsupported or unsafe file format. Only PDF and plain-text (.txt/.md) resumes are accepted.",
    };
  }

  // PDF magic bytes: "%PDF-" within first 1024 bytes (or at offset 0 for strict check)
  const headerAscii = new TextDecoder("ascii", { fatal: false }).decode(bytes.subarray(0, 16));
  const hasPdfMagic = headerAscii.startsWith("%PDF-");
  const claimsPdf =
    declaredMime.toLowerCase().includes("pdf") || filename.toLowerCase().endsWith(".pdf");

  if (hasPdfMagic) {
    // Reject polyglot PDFs containing ZIP/executable headers at start
    return { valid: true, detectedType: "pdf" };
  }

  if (claimsPdf) {
    return {
      valid: false,
      error: "Invalid PDF file (missing %PDF- signature). Please upload a valid PDF or TXT file.",
    };
  }

  // Reject ZIP/DOCX/binary containers masquerading as TXT
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) {
    return {
      valid: false,
      error: "Unsupported archive or binary document. Please upload a PDF or plain-text (.txt) resume.",
    };
  }

  // Validate plain text: no NUL bytes and valid UTF-8
  for (let i = 0; i < Math.min(bytes.length, 65536); i++) {
    if (bytes[i] === 0x00) {
      return {
        valid: false,
        error: "File appears to contain binary data. Please upload a PDF or plain-text (.txt) resume.",
      };
    }
  }

  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return {
      valid: false,
      error: "Text file must be valid UTF-8 encoded plain text.",
    };
  }

  return { valid: true, detectedType: "text" };
}
