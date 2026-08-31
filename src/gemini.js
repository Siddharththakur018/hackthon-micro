import { GoogleGenAI } from "@google/genai";

export const MODEL = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

export function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isRetryable(error) {
  const causeCode = error?.cause?.code;
  return error?.status === 429
    || error?.code === 429
    || ["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(causeCode)
    || /429|resource exhausted|rate.?limit|fetch failed|timed?\s*out/i.test(error?.message ?? "");
}

export async function generateText({
  prompt,
  systemInstruction,
  maxOutputTokens = 12000,
  thinkingBudget = 1024,
  attempts = 4,
}) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing. Export it or run Node with --env-file=.env");
  }
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: prompt,
        config: {
          systemInstruction,
          maxOutputTokens,
          thinkingConfig: { thinkingBudget },
        },
      });
      return { text: response.text ?? "", usage: response.usageMetadata ?? {} };
    } catch (error) {
      if (!isRetryable(error) || attempt === attempts) throw error;
      const waitMs = 5000 * (2 ** (attempt - 1));
      console.warn(`Rate limited; retrying in ${waitMs / 1000}s (attempt ${attempt + 1}/${attempts})`);
      await sleep(waitMs);
    }
  }
  throw new Error("Gemini request failed after retries");
}

export function stripMarkdownFences(text) {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:javascript|js|csv)?\s*\n?([\s\S]*?)\n?```$/i);
  return (match ? match[1] : trimmed).trim();
}

export function tokenSummary(usage = {}) {
  return {
    input_tokens: usage.promptTokenCount ?? usage.inputTokens ?? 0,
    output_tokens: usage.candidatesTokenCount ?? usage.outputTokens ?? 0,
    total_tokens: usage.totalTokenCount ?? usage.totalTokens ?? 0,
  };
}
