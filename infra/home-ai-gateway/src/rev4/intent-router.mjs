/**
 * Intent Router
 * Phase C0 Draft (Embedding & Hybrid Classifier)
 *
 * Classifies CoreInput intent into 'conversation' | 'command' | 'system'.
 * - 'system': Immediate system control (stop/mute/cancel); does not wait for LLM.
 * - 'conversation': Social/emotional dialogues; strictly suppresses Tool Planner calls.
 * - 'command': Actionable requests that may require Tool Planner evaluation.
 *
 * Architecture:
 * 1. Tier 1 Fast-Path Guardrails:
 *    - Instant system control keywords (0ms)
 *    - Critical emotional expression guardrails (0ms, prevents accidental tool calling)
 * 2. Tier 2 Semantic Embedding Routing:
 *    - Uses 768-dim vector embeddings (e.g. EmbeddingGemma via ModelProvider)
 *    - Compares cosine similarity against canonical anchor prototypes
 *    - Evaluates semantic intent with confidence thresholds
 * 3. Fallback Heuristics:
 *    - Deterministic regex/pattern matching if model provider is unavailable or fails
 */

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function meanVector(vectors) {
  if (!vectors?.length) return null;
  const dim = vectors[0].length;
  const mean = new Array(dim).fill(0);
  for (const v of vectors) {
    for (let i = 0; i < dim; i++) {
      mean[i] += v[i];
    }
  }
  for (let i = 0; i < dim; i++) {
    mean[i] /= vectors.length;
  }
  return mean;
}

const SYSTEM_CONTROL_WORDS = ["stop", "หยุด", "ยกเลิก", "mute", "cancel", "เงียบ", "ปิดเสียง"];

const CONVERSATION_GREETINGS = ["สวัสดี", "หวัดดี", "ฮัลโหล", "hello", "hi", "hey"];

const EMOTIONAL_EXPRESSIONS = [
  "เหนื่อย",
  "สบายดีไหม",
  "ขอบคุณ",
  "เหงา",
  "ท้อ",
  "ดีใจ",
  "รัก",
  "คิดถึง",
  "หมดไฟ",
  "กอดหน่อย",
  "วันนี้อากาศดี",
];

const AGENDA_COMMAND_PATTERNS = [
  /วันนี้มี(?:งาน|อะไร|นัด|กิจกรรม|ประชุม)(?:อะไร)?(?:บ้าง|ไหม)?/u,
  /ตาราง(?:งาน)?วันนี้/u,
  /มีนัดอะไร(?:วันนี้)?/u,
  /มีงานอะไร(?:บ้าง)?(?:วันนี้)?/u,
  /agenda/iu,
  /ขอดูงานวันนี้/u,
  /สรุปงานวันนี้/u,
];

const AGENDA_ANCHOR_PROMPTS = [
  "วันนี้มีงานอะไรบ้าง",
  "ตารางนัดหมายและสิ่งที่ต้องทำวันนี้",
  "เช็คสิ่งที่ต้องทำวันนี้ให้หน่อย",
  "ขอสรุป agenda ประจำวัน",
  "วันนี้มีประชุมหรือกิจกรรมอะไรบ้าง",
  "what is my schedule and tasks for today",
];

const SOCIAL_ANCHOR_PROMPTS = [
  "สวัสดีครับ สบายดีไหม",
  "วันนี้อากาศดีจังเลย",
  "คุยเป็นเพื่อนหน่อย เล่าเรื่องสนุกๆ ให้ฟังที",
  "คุณชื่ออะไรและทำอะไรได้บ้าง",
  "ขอบคุณมากนะ",
  "hello how are you doing today",
];

export class IntentRouter {
  constructor(options = {}) {
    this.modelProvider = options.modelProvider || null;
    this.agendaAnchor = null;
    this.socialAnchor = null;
    this.isInitializing = false;
  }

  async initAnchors(signal = null) {
    if (this.agendaAnchor && this.socialAnchor) return;
    if (!this.modelProvider || typeof this.modelProvider.embed !== "function") return;

    try {
      const [agendaVectors, socialVectors] = await Promise.all([
        Promise.all(AGENDA_ANCHOR_PROMPTS.map((p) => this.modelProvider.embed({ text: p }, { signal }))),
        Promise.all(SOCIAL_ANCHOR_PROMPTS.map((p) => this.modelProvider.embed({ text: p }, { signal }))),
      ]);

      if (agendaVectors.length > 0 && agendaVectors[0]?.length > 0) {
        this.agendaAnchor = meanVector(agendaVectors);
      }
      if (socialVectors.length > 0 && socialVectors[0]?.length > 0) {
        this.socialAnchor = meanVector(socialVectors);
      }
    } catch {
      // Non-blocking fallback to heuristics if embedding service unavailable
    }
  }

  async route(text, { signal = null } = {}) {
    const normalized = (text || "").trim().toLowerCase();

    // 1. Tier 1 Fast-path: System control words (Instant, 0ms)
    for (const word of SYSTEM_CONTROL_WORDS) {
      if (normalized === word || normalized.startsWith(word + " ") || normalized.endsWith(" " + word)) {
        return { intent: "system", systemAction: "stop", confidence: 1.0, method: "system_keyword" };
      }
    }

    // 2. Tier 1 Fast-path: Emotional guardrails (Instant, 0ms)
    for (const emotion of EMOTIONAL_EXPRESSIONS) {
      if (normalized.includes(emotion)) {
        return { intent: "conversation", reason: "emotional_expression", confidence: 0.98, method: "emotional_guard" };
      }
    }

    // 3. Tier 2 Semantic Embedding Routing
    if (this.modelProvider && typeof this.modelProvider.embed === "function") {
      try {
        if (!this.agendaAnchor || !this.socialAnchor) {
          await this.initAnchors(signal);
        }

        if (this.agendaAnchor && this.socialAnchor) {
          const queryVector = await this.modelProvider.embed({ text: normalized }, { signal });
          const isDummy = queryVector?.length && queryVector.every((val) => val === queryVector[0]);

          if (queryVector?.length === this.agendaAnchor.length && !isDummy) {
            const simAgenda = cosineSimilarity(queryVector, this.agendaAnchor);
            const simSocial = cosineSimilarity(queryVector, this.socialAnchor);

            if (Math.abs(simAgenda - simSocial) > 0.01) {
              // Command classification criteria:
              // Agenda similarity must exceed social similarity and reach confidence baseline
              if (simAgenda > simSocial && simAgenda >= 0.50) {
                return {
                  intent: "command",
                  action: "agenda.today.read",
                  confidence: Number(simAgenda.toFixed(3)),
                  method: "embedding_cosine",
                };
              }

              return {
                intent: "conversation",
                reason: "semantic_social",
                confidence: Number(simSocial.toFixed(3)),
                method: "embedding_cosine",
              };
            }
          }
        }
      } catch {
        // Fallback to Tier 3 heuristics
      }
    }

    // 4. Tier 3 Heuristics & Pattern fallback
    return routeIntent(text);
  }
}

export function routeIntent(text) {
  const normalized = (text || "").trim().toLowerCase();

  for (const word of SYSTEM_CONTROL_WORDS) {
    if (normalized === word || normalized.startsWith(word + " ") || normalized.endsWith(" " + word)) {
      return { intent: "system", systemAction: "stop", confidence: 1.0, method: "system_keyword" };
    }
  }

  for (const emotion of EMOTIONAL_EXPRESSIONS) {
    if (normalized.includes(emotion)) {
      return { intent: "conversation", reason: "emotional_expression", confidence: 0.95, method: "emotional_guard" };
    }
  }

  for (const greeting of CONVERSATION_GREETINGS) {
    if (normalized.startsWith(greeting) && normalized.length < 30 && !normalized.includes("มีอะไร")) {
      return { intent: "conversation", reason: "greeting", confidence: 0.95, method: "greeting_pattern" };
    }
  }

  for (const pattern of AGENDA_COMMAND_PATTERNS) {
    if (pattern.test(normalized)) {
      return { intent: "command", action: "agenda.today.read", confidence: 0.9, method: "regex_pattern" };
    }
  }

  return { intent: "conversation", reason: "general_chat", confidence: 0.8, method: "default_fallback" };
}
