/**
 * Thai text preprocessing for F5-TTS-THAI v1, ported from f5_tts_th (normalize.py + utils_infer.chunk_text).
 * Bugs in the Python original (e.g. "เอ็ด" only after tens digit 1/2, "." stripped from decimals) are kept
 * on purpose: the model was trained and is served with exactly this normalization.
 */

const THAI_DIGITS = [
  "ศูนย์",
  "หนึ่ง",
  "สอง",
  "สาม",
  "สี่",
  "ห้า",
  "หก",
  "เจ็ด",
  "แปด",
  "เก้า",
];
const THAI_PLACES = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน", "ล้าน"];
const REMOVED_SYMBOLS = new Set(',.{}[]()-_?/\\|!*%$&@#^<>+";:~`=“”');

function num2th(numStr: string, digitByDigit = false): string {
  // Python int() drops leading zeros; BigInt keeps >7-digit runs exact.
  const canonical = BigInt(numStr).toString();
  const num = Number(canonical);
  if (num === 0) return THAI_DIGITS[0];
  if (digitByDigit)
    return [...canonical].map((d) => THAI_DIGITS[Number(d)]).join(" ");
  if (num >= 1_000_000) {
    const remainder = num % 1_000_000;
    let result = num2th(String(Math.floor(num / 1_000_000))) + "ล้าน";
    if (remainder > 0) result += num2th(String(remainder));
    return result;
  }
  const digits = [...canonical].map(Number).reverse();
  const result: string[] = [];
  digits.forEach((digit, i) => {
    if (digit === 0) return;
    if (i === 1) {
      result.push(
        digit === 1
          ? THAI_PLACES[1]
          : digit === 2
            ? "ยี่" + THAI_PLACES[1]
            : THAI_DIGITS[digit] + THAI_PLACES[1],
      );
    } else if (i === 0 && digit === 1) {
      result.push(
        digits.length > 1 && (digits[1] === 1 || digits[1] === 2)
          ? "เอ็ด"
          : THAI_DIGITS[1],
      );
    } else {
      result.push(THAI_DIGITS[digit] + THAI_PLACES[i]);
    }
  });
  return result.reverse().join("");
}

function convertNumber(word: string): string {
  const numStr = word.replace(/,/g, "");
  if (!numStr || numStr === ".") return word;
  if (numStr.includes(".")) {
    const [integerPart, decimalPart = ""] = numStr.split(".");
    let result = num2th(integerPart || "0", integerPart.length > 7);
    if (decimalPart)
      result += "จุด " + [...decimalPart].map((d) => num2th(d)).join(" ");
    return result;
  }
  return num2th(numStr, numStr.length > 7);
}

export function number2text(text: string): string {
  // Python str.isdigit()/\d accept Thai digits; map them so the ASCII-only logic below matches.
  const ascii = text.replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0e50));
  return ascii
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (/^[\d,]+(\.\d+)?$/.test(word))
        return convertNumber(word.match(/[\d,.]+/)![0]);
      if (!/\d/.test(word)) return word;
      let processed = "";
      let numChunk = "";
      for (const char of word) {
        if (/\d/.test(char)) {
          numChunk += char;
          continue;
        }
        if (numChunk) {
          processed += [...numChunk].map((d) => num2th(d)).join(" ") + " ";
          numChunk = "";
        }
        processed += char + " ";
      }
      if (numChunk) processed += [...numChunk].map((d) => num2th(d)).join(" ");
      return processed.trim();
    })
    .join(" ");
}

const wordSegmenter = () => new Intl.Segmenter("th", { granularity: "word" });

/**
 * Repeat the token before "ๆ" and drop the mark.
 * shortcut: Python uses ssg syllable_tokenize, we repeat the previous Intl.Segmenter *word*
 * (differs only for multi-syllable words before ๆ); port ssg if listeners notice.
 */
export function maiyamok(text: string): string {
  const cleaned = [...text]
    .filter((c) => !REMOVED_SYMBOLS.has(c))
    .join("")
    .replace(/ ๆ/g, "ๆ");
  const pieces = cleaned.split("ๆ");
  const seg = wordSegmenter();
  return pieces
    .map((piece, i) => {
      if (i === pieces.length - 1) return piece;
      const words = [...seg.segment(piece)].filter((s) => s.segment.trim());
      return piece + (words.at(-1)?.segment ?? "");
    })
    .join("");
}

export function normalizeThaiText(text: string): string {
  return number2text(maiyamok(text));
}

/** utils_infer.chunk_text: greedy word packing up to maxChars (pythainlp word_tokenize replaced by Intl.Segmenter). */
export function chunkThaiText(text: string, maxChars = 100): string[] {
  const chunks: string[] = [];
  let chunk = "";
  for (const { segment: word } of wordSegmenter().segment(text)) {
    if (chunk.length + word.length > maxChars) {
      if (chunk) chunks.push(chunk.trim());
      chunk = word;
    } else {
      chunk += word;
    }
  }
  if (chunk) chunks.push(chunk.trim());
  return chunks;
}
