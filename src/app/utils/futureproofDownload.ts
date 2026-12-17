import type { FutureproofGenerateResponse } from "@/app/utils/futureproofSanitizer";

/**
 * Futureproof PDF exporter reusing the lazy-loaded @react-pdf/renderer pipeline (ART-084 / ART-043).
 * Respects paywall boundaries (free users export only their unlocked attested preview + learning goals)
 * and renders Learning Goals explicitly separate from work experience.
 */
export async function downloadFutureproofAsPdf(
  result: FutureproofGenerateResponse,
  filename: string = "futureproof-resume.pdf"
): Promise<void> {
  const { pdf, Document, Page, Text, View, StyleSheet } = await import(
    "@react-pdf/renderer"
  );

  const styles = StyleSheet.create({
    page: { padding: 36, fontFamily: "Helvetica", fontSize: 10, color: "#1C2028", lineHeight: 1.4 },
    title: { fontSize: 15, fontFamily: "Helvetica-Bold", marginBottom: 4 },
    subtitle: { fontSize: 9, color: "#4B5563", marginBottom: 14 },
    sectionHeading: {
      fontSize: 11,
      fontFamily: "Helvetica-Bold",
      marginTop: 12,
      marginBottom: 6,
      borderBottomWidth: 1,
      borderBottomColor: "#D1D5DB",
      paddingBottom: 2,
    },
    bullet: { marginBottom: 5, paddingLeft: 8 },
    roleLabel: { fontSize: 9, fontFamily: "Helvetica-Bold", color: "#374151" },
    body: { fontSize: 10 },
    goalNote: { fontSize: 9.5, color: "#1F2937", marginBottom: 4, paddingLeft: 8 },
  });

  const React = await import("react");

  const unlockedBullets = result.bulletUpgrades.filter((b) => !b.isLocked);
  const learningGoals = result.learningGoals || [];

  const docElement = React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: "LETTER", style: styles.page },
      React.createElement(Text, { style: styles.title }, "Futureproof Resume Upgrades"),
      React.createElement(
        Text,
        { style: styles.subtitle },
        `${result.industryDisplayName} • ${result.isUnlocked ? "Full Pass Export" : "Free Preview Export (Attested Items Only)"}`
      ),

      result.isUnlocked && result.mergedResume
        ? React.createElement(
            View,
            null,
            React.createElement(Text, { style: styles.sectionHeading }, "COMPLETE UPDATED RESUME"),
            React.createElement(Text, { style: styles.body }, result.mergedResume)
          )
        : null,

      !result.isUnlocked && unlockedBullets.length > 0
        ? React.createElement(
            View,
            null,
            React.createElement(
              Text,
              { style: styles.sectionHeading },
              "VERIFIED EXPERIENCE UPGRADES (UNLOCKED PREVIEW)"
            ),
            ...unlockedBullets.map((b) =>
              React.createElement(
                View,
                { key: b.id, style: styles.bullet },
                React.createElement(
                  Text,
                  { style: styles.roleLabel },
                  `${b.roleTitle}${b.company ? ` · ${b.company}` : ""} (${b.toolName})`
                ),
                React.createElement(Text, { style: styles.body }, `• ${b.upgradedBullet}`)
              )
            )
          )
        : null,

      result.skillsBlock.length > 0
        ? React.createElement(
            View,
            null,
            React.createElement(Text, { style: styles.sectionHeading }, "ATTESTED AI WORKFLOW SKILLS"),
            React.createElement(Text, { style: styles.body }, result.skillsBlock.join(" • "))
          )
        : null,

      learningGoals.length > 0
        ? React.createElement(
            View,
            null,
            React.createElement(
              Text,
              { style: styles.sectionHeading },
              "CURRENT LEARNING GOALS (NOT PRIOR WORK EXPERIENCE)"
            ),
            ...learningGoals.map((g) =>
              React.createElement(
                Text,
                { key: g.toolId, style: styles.goalNote },
                `• ${g.toolName}: ${g.goalNote}`
              )
            )
          )
        : null
    )
  );

  const blob = await pdf(docElement).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
