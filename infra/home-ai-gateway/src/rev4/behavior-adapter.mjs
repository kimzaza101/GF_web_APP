/**
 * Behavior Adapter
 * Phase C0 Draft
 *
 * Bridges streamed text and sentence chunks to the pure TypeScript
 * Behavior Planner (@secretary/behavior-planner).
 */

import { RuleBasedBehaviorPolicy } from "../../../../packages/behavior-planner/dist/index.js";

export class BehaviorAdapter {
  constructor(options = {}) {
    this.policy = new RuleBasedBehaviorPolicy(options);
  }

  analyzeSentence(sentenceText) {
    const text = (sentenceText || "").toLowerCase();

    // Semantic emotion extraction from sentence content
    if (
      text.includes("ดีใจ") ||
      text.includes("ยินดี") ||
      text.includes("สำเร็จ") ||
      text.includes("พร้อม")
    ) {
      return { emotion: "happy", intensity: 0.8 };
    }
    if (
      text.includes("เหนื่อย") ||
      text.includes("ขออภัย") ||
      text.includes("กังวล") ||
      text.includes("ผิดพลาด")
    ) {
      return { emotion: "worried", intensity: 0.7 };
    }
    if (
      text.includes("กำลังคิด") ||
      text.includes("ตรวจสอบ") ||
      text.includes("รอยืนยัน")
    ) {
      return { emotion: "thinking", intensity: 0.6 };
    }

    return { emotion: "neutral", intensity: 0.5 };
  }

  planForSentence(sentenceText, chunkIndex = 0, correlation = {}) {
    const { emotion, intensity } = this.analyzeSentence(sentenceText);

    const intent = this.policy.predict({
      appState: "speaking",
      emotion,
      intensity,
      speaking: true,
    });

    return {
      intent,
      utteranceId: correlation.utteranceId,
      chunkId: correlation.chunkId,
      chunkIndex,
    };
  }

  planThinking() {
    return this.policy.predict({
      appState: "thinking",
      emotion: "thinking",
      intensity: 0.5,
      speaking: false,
    });
  }

  planIdle() {
    return this.policy.predict({
      appState: "idle",
      emotion: "neutral",
      intensity: 0.5,
      speaking: false,
    });
  }

  reset() {
    this.policy.reset();
  }
}
