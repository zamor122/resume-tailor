export type SupportedLanguage = "en" | "es";

export interface LanguageDetectionResult {
  detectedLanguage: SupportedLanguage | "unsupported";
  languageLabel: string;
  supported: boolean;
  warning?: string;
}

const SPANISH_STOPWORDS_RE =
  /\b(?:experiencia|educación|habilidades|resumen|objetivo|responsabilidades|empresa|puesto|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|actualidad|con|para|como|gestión|desarrollo|años)\b/gi;

const NON_LATIN_SCRIPT_RE = /[\u0400-\u04FF\u0600-\u06FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g;
const OTHER_EUROPEAN_STOPWORDS_RE =
  /\b(?:berufserfahrung|ausbildung|kenntnisse|lebenslauf|expérience|compétences|entreprise|formazione|esperienza|experiência|habilidades)\b/gi;

/**
 * Deterministic language detection for supported resume languages (ART-067).
 * Supports English ('en') and Spanish ('es'); warns clearly on unsupported languages
 * before consuming an audit.
 */
export function detectResumeLanguage(text: string): LanguageDetectionResult {
  const sample = (text || "").trim();
  const nonLatinMatches = (sample.match(NON_LATIN_SCRIPT_RE) || []).length;
  if (nonLatinMatches >= 12) {
    return {
      detectedLanguage: "unsupported",
      languageLabel: "Non-Latin script",
      supported: false,
      warning:
        "Right now AI Resume Tailor only supports English and Spanish resumes reliably. Please paste an English or Spanish resume before running an audit.",
    };
  }

  const spanishHits = (sample.match(SPANISH_STOPWORDS_RE) || []).length;
  const accentedSpanish = (sample.match(/[ñáéíóúü¿¡]/gi) || []).length;
  if (spanishHits >= 2 || (spanishHits >= 1 && accentedSpanish >= 2)) {
    return {
      detectedLanguage: "es",
      languageLabel: "Español",
      supported: true,
    };
  }

  const otherEuroHits = (sample.match(OTHER_EUROPEAN_STOPWORDS_RE) || []).length;
  if (otherEuroHits >= 2) {
    return {
      detectedLanguage: "unsupported",
      languageLabel: "Unsupported language",
      supported: false,
      warning:
        "Right now AI Resume Tailor supports English and Spanish resumes only. Translate to English or Spanish first to avoid mixed-language results.",
    };
  }

  return {
    detectedLanguage: "en",
    languageLabel: "English",
    supported: true,
  };
}
