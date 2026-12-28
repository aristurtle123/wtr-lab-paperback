import {
  ContentRating,
  type Chapter,
  type ChapterDetails,
  type SourceManga,
} from "@paperback/types";
import { type CheerioAPI } from "cheerio";

import { DOMAIN, type NovelEntry } from "./models";

export function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fixUrl(raw: string): string {
  const url = raw.trim();
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("/")) return `${DOMAIN}${url}`;
  return `${DOMAIN}/${url}`;
}

export function parseNovelList($: CheerioAPI): NovelEntry[] {
  const seen = new Set<string>();
  const entries: NovelEntry[] = [];

  for (const anchor of $('a[href^="/n/"]').toArray()) {
    const $a = $(anchor);
    const href = $a.attr("href") ?? "";
    const match = href.match(/^\/n\/([^/?#]+)\/?$/i);
    const slug = match?.[1];
    if (!slug || seen.has(slug)) continue;

    const card = $a.closest("div.pic_txt_list, li, article, .item").first();
    const scope = card.length > 0 ? card : $a.parent();
    const title = $a.attr("title")?.trim() || $a.text().trim();
    if (!title) continue;

    seen.add(slug);
    entries.push({
      mangaId: slug,
      title,
      imageUrl: fixUrl(scope.find("img").first().attr("src") ?? ""),
    });
  }

  return entries;
}

export function parseMangaDetails($: CheerioAPI, mangaId: string): SourceManga {
  const title = $("h1").first().text().trim() || mangaId;
  const author =
    $(".info span").first().text().trim() ||
    $("p.info").first().text().trim() ||
    "Unknown";
  const synopsis =
    $(".description, #description, .intro").first().text().trim() || "";
  const thumbnailUrl = fixUrl($("img").first().attr("src") ?? "");

  return {
    mangaId,
    mangaInfo: {
      primaryTitle: title,
      secondaryTitles: [],
      contentType: "novel",
      status: "Ongoing",
      author,
      tagGroups: [],
      synopsis,
      thumbnailUrl,
      contentRating: ContentRating.EVERYONE,
      shareUrl: `${DOMAIN}/n/${mangaId}/`,
    },
  };
}

export function parseChapters($: CheerioAPI, sourceManga: SourceManga): Chapter[] {
  const chapters: Chapter[] = [];
  const seen = new Set<string>();

  for (const anchor of $(`a[href*="/n/${sourceManga.mangaId}/"]`).toArray()) {
    const $a = $(anchor);
    const href = $a.attr("href") ?? "";
    const match = href.match(/\/n\/[^/]+\/(\d+)\.html/i);
    const chId = match?.[1];
    if (!chId || seen.has(chId)) continue;

    seen.add(chId);
    const title = $a.text().trim() || `Chapter ${chapters.length + 1}`;
    chapters.push({
      chapterId: `${sourceManga.mangaId}/${chId}`,
      title,
      chapNum: chapters.length + 1,
      publishDate: new Date(),
      langCode: "en",
      volume: 0,
      sourceManga,
    });
  }

  if (chapters.length === 0) {
    throw new Error(`Couldn't find any chapters for ${sourceManga.mangaId}`);
  }
  return chapters;
}

export function extractRawChapterParagraphs($: CheerioAPI): {
  title: string;
  paragraphs: string[];
} {
  const title = $("h1").first().text().trim();
  const container = $("#content, .content, div#nr1").first();

  // Remove script/ad elements inside the chapter body.
  container.find("script, style, ins, .ad").remove();

  const paragraphs: string[] = [];
  const pTags = container.find("p").toArray();
  if (pTags.length > 0) {
    for (const p of pTags) {
      const text = $(p).text().trim();
      if (text) paragraphs.push(text);
    }
  } else {
    const rawText = container.text();
    for (const line of rawText.split(/\n+/)) {
      const clean = line.trim();
      if (clean) paragraphs.push(clean);
    }
  }

  if (paragraphs.length === 0) {
    throw new Error("Could not extract chapter text from Quanben5 page.");
  }

  return { title, paragraphs };
}

export function buildChapterHtml(
  chapter: Chapter,
  translatedTitle: string,
  translatedParagraphs: string[],
): ChapterDetails {
  const parts: string[] = [];
  if (translatedTitle) {
    parts.push(`<h2>${escapeXml(translatedTitle)}</h2>`);
  }
  for (const p of translatedParagraphs) {
    parts.push(`<p>${escapeXml(p)}</p>`);
  }

  const html =
    `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>` +
    `${parts.join("\n")}</body></html>`;

  return {
    id: chapter.chapterId,
    mangaId: chapter.sourceManga.mangaId,
    type: "html",
    html,
  };
}
