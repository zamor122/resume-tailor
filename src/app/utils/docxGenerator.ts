/**
 * Real Microsoft Word (.docx) generator using the `docx` library (ART-043 / ART-075).
 * Lazy-loaded via dynamic import only when user chooses DOCX export so `/` stays lean (ART-056).
 */
async function buildResumeDocxDocument(content: string) {
  const { Document, Paragraph, TextRun, HeadingLevel, AlignmentType } =
    await import("docx");

  const lines = (content || "").replace(/\r\n/g, "\n").split("\n");
  const children: InstanceType<typeof Paragraph>[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      children.push(new Paragraph({ text: "" }));
      continue;
    }

    if (trimmed.startsWith("# ") && !trimmed.startsWith("## ")) {
      children.push(
        new Paragraph({
          text: trimmed.replace(/^#\s+/, "").trim(),
          heading: HeadingLevel.TITLE,
          alignment: AlignmentType.LEFT,
          spacing: { after: 100 },
        })
      );
      continue;
    }

    if (trimmed.startsWith("## ")) {
      children.push(
        new Paragraph({
          text: trimmed.replace(/^##\s+/, "").trim().toUpperCase(),
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
        })
      );
      continue;
    }

    if (trimmed.startsWith("### ")) {
      children.push(
        new Paragraph({
          text: trimmed.replace(/^###\s+/, "").trim(),
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 120, after: 40 },
        })
      );
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const bulletText = trimmed.replace(/^[-*•]\s+/, "").replace(/\*\*([^*]+)\*\*/g, "$1");
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 50 },
          children: [new TextRun({ text: bulletText, size: 22, font: "Calibri" })],
        })
      );
      continue;
    }

    const cleanLine = trimmed.replace(/\*\*([^*]+)\*\*/g, "$1");
    children.push(
      new Paragraph({
        spacing: { after: 60 },
        children: [new TextRun({ text: cleanLine, size: 22, font: "Calibri" })],
      })
    );
  }

  return new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children,
      },
    ],
  });
}

export async function generateResumeDocxBuffer(content: string): Promise<Uint8Array> {
  const [{ Packer }, doc] = await Promise.all([
    import("docx"),
    buildResumeDocxDocument(content),
  ]);
  const buffer = await Packer.toBuffer(doc);
  return new Uint8Array(buffer);
}

export async function downloadResumeAsDocx(
  content: string,
  filename: string = "tailored-resume.docx"
): Promise<void> {
  const [{ Packer }, doc] = await Promise.all([
    import("docx"),
    buildResumeDocxDocument(content),
  ]);
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".docx") ? filename : `${filename}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
