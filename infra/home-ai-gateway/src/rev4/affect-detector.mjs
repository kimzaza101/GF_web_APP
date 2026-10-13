/**
 * Affect Detector
 *
 * Produces a small advisory signal for response tone. It is deliberately
 * separate from intent routing and never grants or removes tool permission.
 */

const AFFECT_TERMS = [
  {
    label: "tired",
    terms: ["เหนื่อย", "หมดแรง", "เพลีย", "ล้า", "tired", "exhausted"],
  },
  {
    label: "happy",
    terms: ["ดีใจ", "มีความสุข", "ยินดี", "happy", "excited", "glad"],
  },
  {
    label: "upset",
    terms: [
      "เสียใจ",
      "เศร้า",
      "ท้อ",
      "เครียด",
      "กังวล",
      "โกรธ",
      "โมโห",
      "upset",
      "sad",
      "angry",
      "stressed",
    ],
  },
];

const NEGATION_SUFFIX =
  /(?:ไม่(?:ได้)?ค่อย|ไม่(?:ได้)?|ไม่ได้รู้สึก|never|not|isn't|aren't)\s*$/iu;

function isNegated(text, index) {
  const prefix = text.slice(Math.max(0, index - 20), index);
  return NEGATION_SUFFIX.test(prefix);
}

export class AffectDetector {
  detect(inputText) {
    const text = (inputText || "").normalize("NFC").toLowerCase();

    for (const affect of AFFECT_TERMS) {
      for (const term of affect.terms) {
        const index = text.indexOf(term);
        if (index >= 0 && !isNegated(text, index)) {
          return {
            label: affect.label,
            confidence: 0.8,
            source: "lexicon",
          };
        }
      }
    }

    return { label: "neutral", confidence: 1, source: "fallback" };
  }
}
