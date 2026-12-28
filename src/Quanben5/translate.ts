const GOOGLE_TL_BASE = "https://translate.googleapis.com/translate_a/single";

function chunkParagraphs(paragraphs: string[], maxChars = 1500): string[] {
  const chunks: string[] = [];
  let current = "";

  for (const p of paragraphs) {
    const clean = p.trim();
    if (!clean) continue;

    if (!current) {
      current = clean;
    } else if (current.length + clean.length + 2 <= maxChars) {
      current += `\n\n${clean}`;
    } else {
      chunks.push(current);
      current = clean;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

export async function translateTextGoogle(
  text: string,
  sourceLang: string = "auto",
  targetLang: string = "en",
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return "";

  const url =
    `${GOOGLE_TL_BASE}?client=gtx` +
    `&sl=${encodeURIComponent(sourceLang)}` +
    `&tl=${encodeURIComponent(targetLang)}` +
    `&dt=t&ie=UTF-8&oe=UTF-8` +
    `&q=${encodeURIComponent(trimmed)}`;

  const [, buf] = await Application.scheduleRequest({
    url,
    method: "GET",
    headers: {
      accept: "application/json",
    },
  });

  const raw = Application.arrayBufferToUTF8String(buf);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("Google Translate returned non-JSON (possible temporary rate limit).");
  }

  if (!Array.isArray(json) || !Array.isArray(json[0])) {
    throw new Error("Unexpected Google Translate response format.");
  }

  const segments = json[0] as unknown[];
  const out: string[] = [];
  for (const seg of segments) {
    if (Array.isArray(seg) && typeof seg[0] === "string") {
      out.push(seg[0]);
    }
  }
  return out.join("");
}

export async function translateParagraphsGoogle(
  paragraphs: string[],
  sourceLang: string = "zh-TW",
  targetLang: string = "en",
): Promise<string[]> {
  const chunks = chunkParagraphs(paragraphs, 1500);
  const translatedChunks: string[] = [];

  for (const chunk of chunks) {
    const translated = await translateTextGoogle(chunk, sourceLang, targetLang);
    translatedChunks.push(translated);
  }

  return translatedChunks
    .join("\n\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}
