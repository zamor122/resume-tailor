import DiffMatchPatch from "diff-match-patch";

export interface LineDiffEntry {
  type: "added" | "removed" | "unchanged";
  text: string;
}

/**
 * Compute a clean line-level diff between two resume iterations using
 * Google's diff-match-patch line-mode algorithm.
 */
export function computeLineDiff(
  beforeText: string,
  afterText: string
): LineDiffEntry[] {
  const dmp = new DiffMatchPatch();
  const normBefore = beforeText.replace(/\r\n/g, "\n");
  const normAfter = afterText.replace(/\r\n/g, "\n");

  const { chars1, chars2, lineArray } = dmp.diff_linesToChars_(
    normBefore,
    normAfter
  );
  const diffs = dmp.diff_main(chars1, chars2, false);
  dmp.diff_charsToLines_(diffs, lineArray);

  const entries: LineDiffEntry[] = [];

  for (const [op, chunk] of diffs) {
    const type: LineDiffEntry["type"] =
      op === 1 ? "added" : op === -1 ? "removed" : "unchanged";
    const lines = chunk.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Skip trailing empty string produced by splitting chunk ending with \n
      if (i === lines.length - 1 && line === "") continue;
      entries.push({ type, text: line });
    }
  }

  return entries;
}
