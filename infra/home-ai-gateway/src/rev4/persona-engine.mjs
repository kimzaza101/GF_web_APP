/**
 * Persona Engine (Plain-Text Token Stream)
 * Phase C0 Draft
 *
 * Streams plain-text response tokens from ModelProvider.
 * Buffers tokens into sentence units and dispatches sentence boundaries
 * to Behavior and Speech orchestrators.
 */

export class PersonaEngine {
  constructor(modelProvider) {
    this.modelProvider = modelProvider;
  }

  async *streamResponse({ messages, signal = null, onSentence = null }) {
    let fullText = "";
    let sentenceBuffer = "";

    // Regex for sentence boundaries (punctuation or polite particles + space/newline)
    const sentenceSplitRegex = /([.!?\n]|(?:ค่ะ|ครับ|นะคะ|นะครับ)(?:\s+|$))/u;

    for await (const token of this.modelProvider.streamText({ messages, signal })) {
      fullText += token;
      sentenceBuffer += token;

      const match = sentenceBuffer.match(sentenceSplitRegex);
      if (match) {
        const splitIndex = match.index + match[0].length;
        const sentence = sentenceBuffer.slice(0, splitIndex).trim();
        sentenceBuffer = sentenceBuffer.slice(splitIndex);

        if (sentence.length > 0 && onSentence) {
          onSentence(sentence);
        }
      }

      yield token;
    }

    // Flush any remaining buffer as the final sentence
    const remaining = sentenceBuffer.trim();
    if (remaining.length > 0 && onSentence) {
      onSentence(remaining);
    }

    return fullText;
  }
}
