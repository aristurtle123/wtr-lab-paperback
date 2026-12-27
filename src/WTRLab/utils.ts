import { DOMAIN, LANGUAGE, TRANSLATION_MODES, type TranslationMode } from "./models";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

export function isCloudflareError(err: unknown): boolean {
  return isRecord(err) && err.type === "cloudflareError";
}

// WTR-LAB masks some words as %{"safe":"<base64>"} or %{safe|<base64>}.
export function resolveTokens(text: string): string {
  return text.replace(
    /%\{(?:"([^"]*)":\s*"?([\w+/=-]+)"?|([^|{}%\n]+?)\s*\|\s*([\w+/=-]+))\}/g,
    (match, safeA?: string, b64A?: string, safeB?: string, b64B?: string) => {
      const b64 = (b64A ?? b64B ?? "").replaceAll("-", "+").replaceAll("_", "/");
      const decoded = Application.base64Decode(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="));
      return (typeof decoded === "string" && decoded) || safeA || safeB || match;
    },
  );
}

export function escapeXml(text: string): string {
  return text
    // Control characters are illegal in XML 1.0 even when escaped.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Readium parses chapter HTML as strict XHTML, so void tags must self-close.
export function fixVoidElements(html: string): string {
  return html.replace(
    /<(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)(\b[^>]*?)?\/?>/gi,
    (_match, tag: string, attrs?: string) => {
      const cleanAttrs = (attrs ?? "").replace(/\/\s*$/, "");
      return `<${tag.toLowerCase()}${cleanAttrs} />`;
    },
  );
}

export function formatImageUrl(raw: string): string {
  const url = raw.trim();
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("/")) return `${DOMAIN}${url}`;
  return `${DOMAIN}/${url}`;
}

export function resolveUrl(raw: string, base: string = DOMAIN): string {
  const url = raw.trim();
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("/")) return `${base.replace(/\/+$/, "")}${url}`;
  return `${base.replace(/\/+$/, "")}/${url}`;
}

export function mapStatus(raw: unknown): string {
  const value = asString(raw).trim().toLowerCase();
  if (value === "0" || value.includes("ongoing") || value.includes("active")) return "Ongoing";
  if (value === "1" || value.includes("complete") || value.includes("finish"))
    return "Completed";
  if (value.includes("hiatus") || value.includes("pause")) return "Hiatus";
  if (value.includes("drop") || value.includes("cancel")) return "Dropped";
  return "Unknown";
}

export function parseMangaIdFromHref(href: string): string | undefined {
  const novelMatch = href.match(/\/novel\/(\d+)(?:\/([^/?#]+))?/i);
  if (novelMatch?.[1]) {
    const slug = novelMatch[2]?.trim();
    return slug ? `${novelMatch[1]}/${slug}` : novelMatch[1];
  }
  // Legacy /serie-<id>/<slug> URL fallback
  const serieMatch = href.match(/\/serie-(\d+)(?:\/([^/?#]+))?/i);
  if (serieMatch?.[1]) {
    const slug = serieMatch[2]?.trim();
    return slug ? `${serieMatch[1]}/${slug}` : serieMatch[1];
  }
  return undefined;
}

export function extractRawId(mangaId: string): string {
  const [rawId = ""] = mangaId.split("/");
  return rawId.trim();
}

export function getNovelUrl(mangaId: string): string {
  return `${DOMAIN}/${LANGUAGE}/novel/${mangaId.replace(/^\/+/, "")}`;
}

export function getModeTitle(mode: TranslationMode): string {
  return TRANSLATION_MODES.find((m) => m.id === mode)?.title ?? mode;
}

export function getChapterUrl(mangaId: string, chapterNo: string): string {
  return `${getNovelUrl(mangaId)}/chapter-${chapterNo}`;
}

export function appendPageParam(path: string, page: number): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${DOMAIN}${path}${separator}page=${page}`;
}

export function getHeaderValue(headers: Record<string, string> | undefined, name: string): string {
  if (!headers) return "";
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value ?? "";
  }
  return "";
}
