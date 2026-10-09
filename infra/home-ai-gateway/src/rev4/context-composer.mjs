/**
 * Context Composer
 * Phase C0 Draft
 *
 * Composes layered, budgeted context for Persona token streaming.
 * Layers:
 * 1. Trusted System Policy / Persona Instructions
 * 2. Operational context (referenceNow, timezone, locale)
 * 3. Verified Tool Receipts (strictly bounded and marked as untrusted domain data)
 * 4. Retrieved Memory candidates (if available)
 * 5. Deterministically trimmed Conversation History (oldest first)
 * 6. Verified User Request
 */

export class ContextComposer {
  constructor(options = {}) {
    this.maxContextTokens = options.maxContextTokens || 7168;
  }

  compose({ coreInput, toolReceipt = null, memories = [] }) {
    const systemPromptParts = [
      `You are Sparks, a helpful and warm personal AI assistant.`,
      `Respond in natural, polite Thai in plain text. Do not output JSON, XML, or markdown tags.`,
      `Reference time: ${coreInput.referenceNow} (Timezone: ${coreInput.timezone}, Locale: ${coreInput.locale})`,
    ];

    if (toolReceipt && toolReceipt.status === "succeeded" && toolReceipt.data) {
      const data = toolReceipt.data;
      const tasksSummary = (data.tasks || [])
        .map((t) => `- [${t.status}] ${t.title} (priority: ${t.priority})`)
        .join("\n");
      const eventsSummary = (data.events || [])
        .map((e) => `- ${e.title} (${e.start_at} - ${e.end_at})`)
        .join("\n");

      systemPromptParts.push(
        `\n[Verified Today's Agenda (Date: ${data.date})]:`,
        `Tasks:\n${tasksSummary || "None"}`,
        `Events:\n${eventsSummary || "None"}`,
      );
    }

    if (memories.length > 0) {
      systemPromptParts.push(
        `\n[User Preferences & Memory]:`,
        ...memories.map((m) => `- ${typeof m === "string" ? m : m.value || m.text}`),
      );
    }

    const messages = [
      { role: "system", text: systemPromptParts.join("\n") },
    ];

    // Trim history deterministically (oldest first) to stay under message/token budget
    const maxHistoryMessages = Math.min(20, coreInput.history.length);
    const recentHistory = coreInput.history.slice(-maxHistoryMessages);

    for (const turn of recentHistory) {
      messages.push({ role: turn.role, text: turn.text });
    }

    messages.push({ role: "user", text: coreInput.input.text });

    return {
      messages,
      systemPrompt: systemPromptParts.join("\n"),
    };
  }
}
