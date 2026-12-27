import {
  ContentRating,
  type Chapter,
  type ChapterDetails,
  type SourceManga,
  type Tag,
} from "@paperback/types";
import { type CheerioAPI } from "cheerio";

import { getShowHeadingSetting, getShowNoticeSetting } from "./forms";
import { DOMAIN, type NovelEntry, type TranslationMode } from "./models";
import {
  asString,
  escapeXml,
  fixVoidElements,
  formatImageUrl,
  getModeTitle,
  getNovelUrl,
  isRecord,
  mapStatus,
  parseMangaIdFromHref,
  resolveTokens,
} from "./utils";

export function parseJsonSafe(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error("WTR-LAB returned non-JSON data (possible rate limit or captcha).");
  }
}

function getNextData($: CheerioAPI): Record<string, unknown> | undefined {
  const script = $("script#__NEXT_DATA__").first().text().trim();
  if (!script) return undefined;
  try {
    const parsed: unknown = JSON.parse(script);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function toNovelEntry(node: Record<string, unknown>): NovelEntry | undefined {
  // Only raw_id works in URLs and API calls; nodes with `order` are chapters.
  const rawId = asString(node.raw_id);
  if (!/^\d+$/.test(rawId) || node.order !== undefined) return undefined;

  const dataObj = isRecord(node.data)
    ? node.data
    : isRecord(node.serie_data)
      ? node.serie_data
      : undefined;
  const slug = asString(node.slug ?? dataObj?.slug);
  const title = resolveTokens(asString(dataObj?.title ?? node.title)).trim();
  if (!title) return undefined;

  // Require at least one novel-specific signal so random objects aren't matched.
  const hasNovelSignal =
    Boolean(slug) ||
    node.chapter_count !== undefined ||
    dataObj?.image !== undefined ||
    dataObj?.description !== undefined ||
    node.serie_data !== undefined;
  if (!hasNovelSignal) return undefined;

  const mangaId = slug ? `${rawId}/${slug}` : rawId;
  const imageUrl = formatImageUrl(asString(dataObj?.image ?? node.image ?? node.cover));
  const description =
    resolveTokens(asString(dataObj?.description ?? node.description)).trim() || undefined;
  const chapterCount = asString(node.chapter_count ?? dataObj?.chapter_count);
  const ratingNum = asString(node.rating ?? dataObj?.rating);

  return {
    mangaId,
    title,
    imageUrl,
    description,
    chapters: chapterCount ? `${chapterCount} chs` : undefined,
    rating: ratingNum || undefined,
  };
}

function collectNovelEntries(node: unknown, out: Map<string, NovelEntry>, depth: number): void {
  if (depth > 8 || node === null || node === undefined) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectNovelEntries(item, out, depth + 1);
    }
    return;
  }
  if (!isRecord(node)) return;

  const entry = toNovelEntry(node);
  if (entry && !out.has(entry.mangaId)) {
    out.set(entry.mangaId, entry);
    return;
  }

  for (const value of Object.values(node)) {
    collectNovelEntries(value, out, depth + 1);
  }
}

export function parseNovelEntries($: CheerioAPI): NovelEntry[] {
  const entries = new Map<string, NovelEntry>();
  const nextData = getNextData($);

  if (nextData && isRecord(nextData.props) && isRecord(nextData.props.pageProps)) {
    collectNovelEntries(nextData.props.pageProps, entries, 0);
  }

  if (entries.size > 0) {
    return Array.from(entries.values());
  }

  // HTML fallback matching novel links on trending/ranking/novel-finder cards.
  for (const anchor of $('a[href*="/novel/"]').toArray()) {
    const $a = $(anchor);
    const href = $a.attr("href") ?? "";
    const mangaId = parseMangaIdFromHref(href);
    if (!mangaId || entries.has(mangaId)) continue;

    const card = $a.closest("div.serie-card, div.card, article, li").first();
    const scope = card.length > 0 ? card : $a.parent();
    const title =
      scope.find("h2, h3, h4, .title").first().text().trim() ||
      $a.attr("title")?.trim() ||
      $a.text().trim();
    if (
      !title ||
      title.toLowerCase() === "start reading" ||
      title.toLowerCase() === "novel details"
    ) {
      continue;
    }

    const imageUrl = formatImageUrl(scope.find("img").first().attr("src") ?? "");
    entries.set(mangaId, {
      mangaId,
      title,
      imageUrl,
    });
  }

  return Array.from(entries.values());
}

export function isLastListingPage($: CheerioAPI, entryCount: number, page: number): boolean {
  if (entryCount === 0) return true;

  const nextData = getNextData($);
  if (nextData && isRecord(nextData.props) && isRecord(nextData.props.pageProps)) {
    const pp = nextData.props.pageProps;
    if (typeof pp.hasNextPage === "boolean") return !pp.hasNextPage;

    const totalPagesRaw = pp.totalPages ?? pp.pageCount ?? pp.last_page;
    const totalPages = typeof totalPagesRaw === "number" ? totalPagesRaw : Number(totalPagesRaw);
    if (Number.isFinite(totalPages) && totalPages > 0) {
      return page >= totalPages;
    }
  }

  // Detect WTR-LAB's "1 / 5" pagination indicator if rendered.
  const bodyText = $("nav, .pagination, ul.pagination").text();
  const ratioMatch = bodyText.match(/\b(\d+)\s*\/\s*(\d+)\b/);
  if (ratioMatch?.[1] && ratioMatch[2]) {
    const current = Number(ratioMatch[1]);
    const total = Number(ratioMatch[2]);
    if (Number.isFinite(current) && Number.isFinite(total) && total > 0) {
      return current >= total;
    }
  }

  const nextButton = $('button[aria-label*="Next" i], a[aria-label*="Next" i]').first();
  if (nextButton.length > 0) {
    if (nextButton.attr("disabled") !== undefined) return true;
    if (nextButton.hasClass("disabled") || nextButton.parent().hasClass("disabled")) return true;
    return false;
  }

  return entryCount < 10;
}

export function parseMangaDetails($: CheerioAPI, mangaId: string): SourceManga {
  const nextData = getNextData($);
  const pageProps =
    nextData && isRecord(nextData.props) && isRecord(nextData.props.pageProps)
      ? nextData.props.pageProps
      : undefined;

  const serie = isRecord(pageProps?.serie) ? pageProps.serie : undefined;
  const serieData = isRecord(serie?.serie_data)
    ? serie.serie_data
    : isRecord(pageProps?.serie_data)
      ? pageProps.serie_data
      : undefined;
  const innerData = isRecord(serieData?.data) ? serieData.data : undefined;

  const title =
    resolveTokens(asString(innerData?.title ?? serieData?.title)).trim() ||
    $("h1").first().text().trim() ||
    $("meta[property='og:title']").attr("content")?.trim() ||
    "Untitled Novel";

  const rawTitle = asString(innerData?.raw_title ?? serieData?.raw_title).trim();
  const secondaryTitles = rawTitle && rawTitle !== title ? [rawTitle] : [];

  const author = resolveTokens(asString(innerData?.author ?? serieData?.author)).trim() || "Unknown";

  const synopsis = resolveTokens(
    Application.decodeHTMLEntities(
      asString(innerData?.description ?? serieData?.description).trim() ||
        $("meta[property='og:description']").attr("content")?.trim() ||
        "",
    ),
  );

  const thumbnailUrl = formatImageUrl(
    asString(innerData?.image ?? serieData?.image) ||
      $("meta[property='og:image']").attr("content") ||
      "",
  );

  const status = mapStatus(serieData?.status ?? serie?.status);

  // Genres arrive as numeric ids; their names only exist on the genre links.
  const genreNames = new Map<string, string>();
  for (const a of $('a[href*="genre="]').toArray()) {
    const genreId = ($(a).attr("href") ?? "").match(/[?&]genre=(\d+)/)?.[1];
    const name = $(a).text().trim();
    if (genreId && name) genreNames.set(genreId, name);
  }

  const tags: Tag[] = [];
  const rawTags = [
    ...(Array.isArray(pageProps?.tags) ? pageProps.tags : []),
    ...(Array.isArray(serie?.genres) ? serie.genres : []),
    ...(Array.isArray(serie?.tags) ? serie.tags : []),
    ...(Array.isArray(serieData?.genres) ? serieData.genres : []),
    ...(Array.isArray(serieData?.tags) ? serieData.tags : []),
  ];

  const seenTagIds = new Set<string>();
  for (const t of rawTags) {
    const raw = isRecord(t) ? asString(t.title ?? t.name).trim() : asString(t).trim();
    const label = /^\d+$/.test(raw) ? (genreNames.get(raw) ?? "") : resolveTokens(raw);
    if (!label) continue;
    const id = label.toLowerCase().replaceAll(" ", "-");
    if (seenTagIds.has(id)) continue;
    seenTagIds.add(id);
    tags.push({ id, title: label });
  }

  let contentRating: ContentRating = ContentRating.EVERYONE;
  // Site genre ids: 2 Adult, 31 Smut, 6 Ecchi, 17 Mature.
  const genreIds = new Set(rawTags.filter((t) => !isRecord(t)).map((t) => asString(t)));
  const hasAny = (...keys: string[]) => keys.some((k) => genreIds.has(k) || seenTagIds.has(k));
  if (hasAny("2", "31", "adult", "smut", "r-18")) {
    contentRating = ContentRating.ADULT;
  } else if (hasAny("6", "17", "ecchi", "mature", "gore")) {
    contentRating = ContentRating.MATURE;
  }

  return {
    mangaId,
    mangaInfo: {
      primaryTitle: title,
      secondaryTitles,
      contentType: "novel",
      status,
      author,
      tagGroups: tags.length > 0 ? [{ id: "genres", title: "Genres & Tags", tags }] : [],
      synopsis,
      thumbnailUrl,
      contentRating,
      shareUrl: getNovelUrl(mangaId),
    },
  };
}

export function parseChapters(rawJson: unknown, sourceManga: SourceManga, rawId: string): Chapter[] {
  if (!isRecord(rawJson) || !Array.isArray(rawJson.chapters)) {
    throw new Error(`Unexpected /api/chapters/${rawId} response for ${sourceManga.mangaId}`);
  }

  const chapters: Chapter[] = [];
  rawJson.chapters.forEach((item: unknown, index: number) => {
    if (!isRecord(item)) return;
    const orderRaw = item.order ?? index + 1;
    const orderNum = typeof orderRaw === "number" ? orderRaw : Number(orderRaw);
    const chapNum = Number.isFinite(orderNum) && orderNum > 0 ? orderNum : index + 1;

    const titleText =
      resolveTokens(asString(item.title ?? item.name)).trim() || `Chapter ${chapNum}`;
    const dateRaw = asString(item.updated_at ?? item.created_at ?? item.date);
    const parsedDate = new Date(dateRaw);
    const publishDate = Number.isNaN(parsedDate.getTime()) ? undefined : parsedDate;

    chapters.push({
      chapterId: `${rawId}/${chapNum}`,
      title: titleText,
      chapNum,
      publishDate,
      langCode: "en",
      volume: 0,
      sourceManga,
    });
  });

  if (chapters.length === 0) {
    throw new Error(`Couldn't find any chapters for mangaId: ${sourceManga.mangaId}`);
  }

  return chapters;
}

export function extractContentUrl(metaJson: unknown): string | undefined {
  if (!isRecord(metaJson)) return undefined;
  const direct = asString(metaJson.content_url).trim();
  if (direct) return direct;
  if (isRecord(metaJson.data)) {
    const nested = asString(metaJson.data.content_url).trim();
    if (nested) return nested;
  }
  return undefined;
}

function findInnerPayload(json: unknown): Record<string, unknown> | undefined {
  if (!isRecord(json)) return undefined;
  if (json.body !== undefined) return json;
  if (isRecord(json.data)) {
    if (json.data.body !== undefined) return json.data;
    if (isRecord(json.data.data) && json.data.data.body !== undefined) return json.data.data;
  }
  return undefined;
}

function applyGlossaryTerms(line: string, terms: unknown[]): string {
  // Replace indexed glossary placeholders if present (e.g. ※0⛬, ※0〓 or ※0%).
  return line.replace(/(?:wtr-lab\s+)?※(\d+)[⛬〓%]/gi, (match, indexStr: string) => {
    const idx = Number(indexStr);
    const term = terms[idx];
    if (typeof term === "string") return term;
    if (Array.isArray(term) && term[0] !== undefined) return asString(term[0]) || match;
    if (isRecord(term)) {
      return asString(term.to ?? term.en ?? term.term ?? term.translated) || match;
    }
    return match;
  });
}

function isDuplicateTitleLine(line: string, title: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const a = norm(line);
  const b = norm(title);
  return Boolean(a && b && (a === b || a.startsWith(`chapter `) && a.endsWith(b)));
}

export function extractApiError(json: unknown): string | undefined {
  if (!isRecord(json)) return undefined;
  if (json.success === false) {
    return asString(json.error) || asString(json.message) || asString(json.code) || "Chapter fetch failed";
  }
  if (typeof json.error === "string" && json.error.trim()) {
    return json.error.trim();
  }
  return undefined;
}

export function parseChapterDetails(
  chapter: Chapter,
  metaJson: unknown,
  contentJson: unknown,
  modeUsed: TranslationMode,
  usedFallback: boolean,
): ChapterDetails {
  const payload = findInnerPayload(contentJson) ?? findInnerPayload(metaJson);
  if (!payload) {
    const apiError = extractApiError(contentJson) ?? extractApiError(metaJson);
    throw new Error(
      apiError
        ? `WTR-LAB reader error: ${apiError}`
        : `WTR-LAB returned an empty or unsupported chapter payload for ${chapter.chapterId}.`,
    );
  }

  const glossaryData = isRecord(payload.glossary_data) ? payload.glossary_data : undefined;
  const terms = Array.isArray(glossaryData?.terms) ? glossaryData.terms : [];
  const images = Array.isArray(payload.images) ? payload.images : [];
  let imageCursor = 0;

  const blocks: string[] = [];

  if (getShowNoticeSetting() && usedFallback) {
    blocks.push(
      `<p><em>[Preferred translation unavailable. Loaded ${escapeXml(getModeTitle(modeUsed))} instead.]</em></p><hr />`,
    );
  }

  const showHeading = getShowHeadingSetting();
  const chapterTitle = chapter.title?.trim() || `Chapter ${chapter.chapNum}`;
  if (showHeading) {
    blocks.push(`<h2>${escapeXml(chapterTitle)}</h2>`);
  }

  const pushParagraph = (raw: string, isLeading: boolean): void => {
    const decoded = resolveTokens(Application.decodeHTMLEntities(raw)).trim();
    if (!decoded) return;
    if (showHeading && isLeading && isDuplicateTitleLine(decoded, chapterTitle)) return;
    const replaced = terms.length > 0 ? applyGlossaryTerms(decoded, terms) : decoded;
    blocks.push(`<p>${escapeXml(replaced)}</p>`);
  };

  const rawBody = payload.body;
  if (typeof rawBody === "string" && /^(arr|str):/.test(rawBody)) {
    throw new Error("WTR-LAB only returned encrypted, untranslated text for this chapter.");
  }
  if (Array.isArray(rawBody)) {
    let seenTextParagraph = false;
    for (const rawItem of rawBody) {
      const text = asString(rawItem).trim();
      if (!text) continue;

      if (text === "[image]" || text === "[[image]]") {
        const imgUrl = formatImageUrl(asString(images[imageCursor]));
        imageCursor += 1;
        if (imgUrl) {
          blocks.push(`<p><img src="${escapeXml(imgUrl)}" alt="" /></p>`);
        }
        continue;
      }

      pushParagraph(text, !seenTextParagraph);
      seenTextParagraph = true;
    }
  } else if (typeof rawBody === "string" && rawBody.trim()) {
    const paragraphs = rawBody
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    paragraphs.forEach((p, idx) => {
      pushParagraph(p, idx === 0);
    });
  } else {
    throw new Error(`No readable chapter text found for ${chapter.chapterId}.`);
  }

  const body = fixVoidElements(blocks.join("\n"));
  const html = `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>${body}</body></html>`;

  return {
    id: chapter.chapterId,
    mangaId: chapter.sourceManga.mangaId,
    type: "html",
    html,
  };
}

export function getWebsiteShareUrl(mangaId: string): string {
  return `${DOMAIN}/en/novel/${mangaId.replace(/^\/+/, "")}`;
}
