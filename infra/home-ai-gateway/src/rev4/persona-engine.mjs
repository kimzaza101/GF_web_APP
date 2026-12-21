/**
 * Persona Engine (Plain-Text Token Stream)
 * Phase C0 Draft
 *
 * Streams plain-text response tokens from ModelProvider.
 * Buffers tokens into sentence units and dispatches sentence boundaries
 * to Behavior and Speech orchestrators.
 */

import { isExactPersonaPromptEcho } from "../persona-engine.mjs";

function normalizeForEchoCheck(value) {
  return typeof value === "string"
    ? value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase()
    : "";
}

function addEchoRetryInstruction(messages) {
  const retryMessages = [...messages];
  const systemIndex = retryMessages.findIndex(
    (message) => message.role === "system",
  );
  const retryInstruction =
    "ข้อกำชับสำหรับการลองครั้งนี้: ห้ามคัดลอกหรือทวนข้อความผู้ใช้ ให้ตอบสนองต่อความต้องการด้วยถ้อยคำใหม่อย่างกระชับและตามนโยบายเดิม";
  if (systemIndex >= 0) {
    const message = retryMessages[systemIndex];
    const field = typeof message.text === "string" ? "text" : "content";
    retryMessages[systemIndex] = {
      ...message,
      [field]: `${message[field] || ""}\n\n${retryInstruction}`,
    };
  } else {
    retryMessages.unshift({ role: "system", text: retryInstruction });
  }
  return retryMessages;
}

export class PersonaEngine {
  constructor(modelProvider) {
    this.modelProvider = modelProvider;
  }

  async *streamResponse({
    messages,
    userMessage = "",
    signal = null,
    onSentence = null,
    sanitizeSentence = null,
    safeStreamingPrefixLength = null,
  }) {
    // Regex for sentence boundaries (punctuation or polite particles + space/newline)
    const sentenceSplitRegex = /([.!?\n]|(?:ค่ะ|ครับ|นะคะ|นะครับ)(?=\s))/u;
    const normalizedUserMessage = normalizeForEchoCheck(userMessage);
    let requestMessages = messages;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let fullText = "";
      let sentenceBuffer = "";
      let emittedTextLength = 0;
      let bufferedTokens = [];
      let holdingPossibleEcho = Boolean(normalizedUserMessage);

      function* publishSentence(segment) {
        const publishedSegment =
          typeof sanitizeSentence === "function"
            ? sanitizeSentence(segment)
            : segment;
        const remainingText = publishedSegment.slice(emittedTextLength);
        emittedTextLength = 0;
        if (remainingText.length > 0) yield remainingText;
        const sentence = publishedSegment.trim();
        if (sentence.length > 0 && onSentence) onSentence(sentence);
      }

      function* publishToken(token) {
        sentenceBuffer += token;
        let match = sentenceBuffer.match(sentenceSplitRegex);
        while (match) {
          const splitIndex = match.index + match[0].length;
          const segment = sentenceBuffer.slice(0, splitIndex);
          sentenceBuffer = sentenceBuffer.slice(splitIndex);
          yield* publishSentence(segment);
          match = sentenceBuffer.match(sentenceSplitRegex);
        }

        const safeLength =
          typeof safeStreamingPrefixLength === "function"
            ? Math.max(
                0,
                Math.min(
                  sentenceBuffer.length,
                  safeStreamingPrefixLength(sentenceBuffer),
                ),
              )
            : typeof sanitizeSentence === "function"
              ? 0
              : sentenceBuffer.length;
        const nextLength = Math.max(emittedTextLength, safeLength);
        const availableText = sentenceBuffer.slice(
          emittedTextLength,
          nextLength,
        );
        emittedTextLength = nextLength;
        if (availableText.length > 0) yield availableText;
      }

      for await (const token of this.modelProvider.streamText({
        messages: requestMessages,
        signal,
        temperature: attempt === 0 ? undefined : 0.2,
      })) {
        fullText += token;
        if (holdingPossibleEcho) {
          bufferedTokens.push(token);
          const normalizedOutput = normalizeForEchoCheck(fullText);
          if (
            normalizedUserMessage.startsWith(normalizedOutput) &&
            normalizedOutput.length <= normalizedUserMessage.length
          ) {
            continue;
          }
          holdingPossibleEcho = false;
          for (const bufferedToken of bufferedTokens) {
            yield* publishToken(bufferedToken);
          }
          bufferedTokens = [];
          continue;
        }
        yield* publishToken(token);
      }

      if (isExactPersonaPromptEcho(fullText, userMessage)) {
        if (attempt === 1) {
          const error = new Error(
            "Persona model repeated the user message after one retry.",
          );
          error.status = 502;
          error.code = "PERSONA_PROMPT_ECHO";
          throw error;
        }
        requestMessages = addEchoRetryInstruction(requestMessages);
        continue;
      }

      for (const bufferedToken of bufferedTokens) {
        yield* publishToken(bufferedToken);
      }
      if (sentenceBuffer.length > 0) {
        yield* publishSentence(sentenceBuffer);
      }
      return fullText;
    }
  }
}
