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

// Waits (in seconds) before each retry of a failed translation request.
const RETRY_DELAYS = [2, 5];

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
    `&dt=t&ie=UTF-8&oe=UTF-8`;

  let status = 0;
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    const delay = attempt > 0 ? RETRY_DELAYS[attempt - 1] : undefined;
    if (delay !== undefined) await Application.sleep(delay);

    // The text goes in the body: encoded Chinese makes the URL too long.
    const [response, buf] = await Application.scheduleRequest({
      url,
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body: `q=${encodeURIComponent(trimmed)}`,
    });
    status = response.status;

    const translated = parseGoogleResponse(Application.arrayBufferToUTF8String(buf));
    if (translated !== undefined) return translated;
    // Retrying quickly only prolongs a rate limit.
    if (status === 429) break;
  }

  throw new Error(
    status === 429
      ? "Google Translate is limiting requests right now (HTTP 429). Wait a while, then tap Retry."
      : `Google Translate didn't return a translation (HTTP ${status}). Tap Retry.`,
  );
}

function parseGoogleResponse(raw: string): string | undefined {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!Array.isArray(json) || !Array.isArray(json[0])) return undefined;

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

/**
 * Translates one title per line. If the lines don't match up, the batch is
 * halved, at most `splits` times so a long list can't flood Google; titles
 * that still don't match come back empty.
 */
async function translateLines(lines: string[], splits = 2): Promise<string[]> {
  const translated = (await translateTextGoogle(lines.join("\n"), "zh-TW", "en")).trim();
  if (lines.length === 1) return [translated.replace(/\s+/g, " ")];

  const out = translated
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (out.length === lines.length) return out;
  if (splits === 0) return lines.map(() => "");

  const half = Math.ceil(lines.length / 2);
  return [
    ...(await translateLines(lines.slice(0, half), splits - 1)),
    ...(await translateLines(lines.slice(half), splits - 1)),
  ];
}

function readTitleCache(cacheKey: string): Record<string, string> {
  const stored = Application.getState(cacheKey);
  return stored && typeof stored === "object" ? { ...(stored as Record<string, string>) } : {};
}

/**
 * Translates titles in batches and remembers the results under `cacheKey`.
 * If Google refuses, the remaining titles stay in Chinese so lists still load.
 */
export async function translateTitles(titles: string[], cacheKey: string): Promise<string[]> {
  const clean = titles.map((t) => t.replace(/\s+/g, " ").trim());
  const known = new Map(Object.entries(readTitleCache(cacheKey)));
  const missing = [...new Set(clean)].filter((t) => /\p{Script=Han}/u.test(t) && !known.has(t));

  const batches: string[][] = [];
  let size = 0;
  for (const title of missing) {
    const last = batches[batches.length - 1];
    if (last && size + title.length + 1 <= 1500) {
      last.push(title);
      size += title.length + 1;
    } else {
      batches.push([title]);
      size = title.length;
    }
  }

  for (const batch of batches) {
    try {
      const translated = await translateLines(batch);
      const fresh: Record<string, string> = {};
      batch.forEach((title, i) => {
        const result = translated[i];
        if (result) fresh[title] = result;
      });
      for (const [title, result] of Object.entries(fresh)) known.set(title, result);
      // Re-read before saving: other lists may have added titles meanwhile.
      Application.setState({ ...readTitleCache(cacheKey), ...fresh }, cacheKey);
    } catch (error) {
      console.log(`[Quanben5] title translation stopped: ${String(error)}`);
      break;
    }
  }

  return clean.map((t) => known.get(t) ?? t);
}
