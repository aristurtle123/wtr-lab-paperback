import type { Provider } from "./models";

const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
const DEEPSEEK_MODEL = "deepseek-flash";

export type AIProvider = Exclude<Provider, "google">;

const NAMES: Record<AIProvider, string> = { gemini: "Gemini", deepseek: "DeepSeek" };

/** A problem only the user can fix (key, balance), so no backup is tried. */
export class TranslatorSetupError extends Error {}

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json {
  return value && typeof value === "object" ? (value as Json) : {};
}

function first(value: unknown): Json {
  return asRecord(Array.isArray(value) ? value[0] : undefined);
}

export async function askAI(
  provider: AIProvider,
  key: string,
  instructions: string,
  text: string,
): Promise<string> {
  const name = NAMES[provider];
  if (!key) {
    throw new TranslatorSetupError(`Add your ${name} API key in the Quanben5 settings.`);
  }

  const [response, buffer] = await Application.scheduleRequest(
    provider === "gemini"
      ? {
          url: GEMINI_URL,
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: instructions }] },
            contents: [{ role: "user", parts: [{ text }] }],
          }),
        }
      : {
          url: DEEPSEEK_URL,
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model: DEEPSEEK_MODEL,
            messages: [
              { role: "system", content: instructions },
              { role: "user", content: text },
            ],
            thinking: { type: "disabled" },
            max_tokens: 16000,
          }),
        },
  );

  let json: Json = {};
  try {
    json = asRecord(JSON.parse(Application.arrayBufferToUTF8String(buffer)));
  } catch {
    // Handled below through the status code or the missing text.
  }

  const { status } = response;
  if (status !== 200) {
    const detail = asRecord(json.error).message;
    const reason = typeof detail === "string" ? `: ${detail.slice(0, 200)}` : "";
    if (status === 402) {
      throw new TranslatorSetupError(`Your ${name} account is out of credit.`);
    }
    if (status === 400 || status === 401 || status === 403 || status === 404) {
      throw new TranslatorSetupError(`${name} refused the request (HTTP ${status})${reason}`);
    }
    if (status === 429) {
      throw new Error(`${name}'s limit is reached (HTTP 429). Wait a minute, or try tomorrow.`);
    }
    throw new Error(`${name} is having trouble (HTTP ${status})${reason}`);
  }

  let output = "";
  let finish: unknown;
  if (provider === "gemini") {
    const candidate = first(json.candidates);
    finish = candidate.finishReason;
    const parts = asRecord(candidate.content).parts;
    for (const part of Array.isArray(parts) ? parts : []) {
      const { text: piece, thought } = asRecord(part);
      if (typeof piece === "string" && thought !== true) output += piece;
    }
  } else {
    const choice = first(json.choices);
    finish = choice.finish_reason;
    const { content } = asRecord(choice.message);
    if (typeof content === "string") output = content;
  }

  output = output.trim();
  if (!output || (finish !== "STOP" && finish !== "stop")) {
    throw new Error(`${name} didn't finish this translation (${String(finish ?? "blocked")}).`);
  }
  return output;
}
