import {
  BasicRateLimiter,
  CookieStorageInterceptor,
  DiscoverSectionType,
  PaperbackInterceptor,
  type Chapter,
  type ChapterDetails,
  type Cookie,
  type DiscoverSection,
  type DiscoverSectionItem,
  type ExtensionImpl,
  type Form,
  type PagedResults,
  type Request,
  type Response,
  type SearchQuery,
  type SearchResultItem,
  type SourceManga,
} from "@paperback/types";
import * as cheerio from "cheerio";

import { readSavedChapter, saveChapter, type TranslatedChapter } from "./chapterCache";
import { DISCOVER_LISTINGS, DOMAIN, type NovelEntry, type Provider, type QuanbenMetadata } from "./models";
import {
  buildChapterHtml,
  extractRawChapterParagraphs,
  parseChapters,
  parseMangaDetails,
  parseNovelList,
} from "./parsers";
import type QuanbenConfig from "./pbconfig";
import { buildSearchUrl, readSearchResponse } from "./search";
import { getProvider, QuanbenSettingsForm } from "./settings";
import {
  knownTitle,
  translateDescription,
  translateParagraphs,
  translateTitles,
} from "./translate";

const NOVEL_TITLES_KEY = "quanben-novel-titles";
const chapterTitlesKey = (mangaId: string) => `quanben-chapter-titles-${mangaId}`;

async function withEnglishTitles(entries: NovelEntry[]): Promise<NovelEntry[]> {
  const titles = await translateTitles(
    entries.map((e) => e.title),
    NOVEL_TITLES_KEY,
  );
  return entries.map((e, i) => ({ ...e, title: titles[i] ?? e.title }));
}

class QuanbenInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    if (request.url.startsWith(DOMAIN)) {
      return {
        ...request,
        headers: {
          referer: `${DOMAIN}/`,
          "user-agent": await Application.getDefaultUserAgent(),
          ...request.headers,
        },
      };
    }
    return request;
  }

  override async interceptResponse(
    _request: Request,
    _response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    return data;
  }
}

export class Quanben5Extension implements ExtensionImpl<typeof QuanbenConfig> {
  // Keep pacing gentle so neither quanben5 nor Google's free endpoint rate-limits you.
  globalRateLimiter = new BasicRateLimiter("quanben-ratelimiter", {
    numberOfRequests: 1,
    bufferInterval: 1.0,
    ignoreImages: true,
  });

  cookieStorageInterceptor = new CookieStorageInterceptor({
    storage: "stateManager",
  });

  private pendingChapters = new Map<string, Promise<TranslatedChapter>>();

  requestManager = new QuanbenInterceptor("quanben-main");

  async initialise(): Promise<void> {
    this.globalRateLimiter.registerInterceptor();
    this.cookieStorageInterceptor.registerInterceptor();
    this.requestManager.registerInterceptor();
  }

  async cloudflareBypassCompleted(
    _request: Request,
    cookies: Cookie[],
    _localStorage: Record<string, string>,
  ): Promise<void> {
    for (const cookie of cookies) {
      if (cookie.value) {
        this.cookieStorageInterceptor.setCookie(cookie);
      }
    }
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    return DISCOVER_LISTINGS.map((l) => ({
      id: l.id,
      title: l.title,
      type: l.type,
    }));
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    _metadata: QuanbenMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const listing = DISCOVER_LISTINGS.find((l) => l.id === section.id);
    if (!listing) return { items: [], metadata: undefined };

    const [, buffer] = await Application.scheduleRequest({
      url: `${DOMAIN}${listing.path}`,
      method: "GET",
    });
    const $ = cheerio.load(Application.arrayBufferToUTF8String(buffer));
    const entries = await withEnglishTitles(parseNovelList($));

    const items = entries.map((e): DiscoverSectionItem => {
      const base = {
        mangaId: e.mangaId,
        title: e.title,
        imageUrl: e.imageUrl,
      };
      return section.type === DiscoverSectionType.featured
        ? { ...base, type: "featuredCarouselItem" }
        : { ...base, type: "simpleCarouselItem" };
    });

    return { items, metadata: undefined };
  }

  getMangaShareUrl(mangaId: string): string {
    return `${DOMAIN}/n/${mangaId}/`;
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const [, buffer] = await Application.scheduleRequest({
      url: `${DOMAIN}/n/${mangaId}/`,
      method: "GET",
    });
    const $ = cheerio.load(Application.arrayBufferToUTF8String(buffer));
    const manga = parseMangaDetails($, mangaId);
    const original = manga.mangaInfo.primaryTitle;
    const [title = original] = await translateTitles([original], NOVEL_TITLES_KEY);
    const synopsis = await translateDescription(
      manga.mangaInfo.synopsis,
      `quanben-description-${mangaId}`,
    );
    return {
      ...manga,
      mangaInfo: {
        ...manga.mangaInfo,
        primaryTitle: title,
        synopsis,
        secondaryTitles: title === original ? [] : [original],
      },
    };
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const [, buffer] = await Application.scheduleRequest({
      url: `${DOMAIN}/n/${sourceManga.mangaId}/xiaoshuo.html`,
      method: "GET",
    });
    const $ = cheerio.load(Application.arrayBufferToUTF8String(buffer));
    const chapters = parseChapters($, sourceManga);
    const titles = await translateTitles(
      chapters.map((c) => c.title ?? ""),
      chapterTitlesKey(sourceManga.mangaId),
    );
    return chapters.map((c, i) => ({ ...c, title: titles[i] ?? c.title }));
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const provider = getProvider();
    const id = `${provider}:${chapter.chapterId}`;

    // Reopening a chapter mid-translation joins the request already running.
    let pending = this.pendingChapters.get(id);
    if (!pending) {
      pending = this.loadChapter(chapter, provider).finally(() => {
        this.pendingChapters.delete(id);
      });
      this.pendingChapters.set(id, pending);
    }
    const { title, paragraphs } = await pending;
    return buildChapterHtml(chapter, title, paragraphs);
  }

  private async loadChapter(chapter: Chapter, provider: Provider): Promise<TranslatedChapter> {
    const saved = readSavedChapter(chapter.chapterId, provider);
    if (saved) return saved;

    const [slug = "", chId = ""] = chapter.chapterId.split("/");
    const [, buffer] = await Application.scheduleRequest({
      url: `${DOMAIN}/n/${slug}/${chId}.html`,
      method: "GET",
    });
    const $ = cheerio.load(Application.arrayBufferToUTF8String(buffer));
    const raw = extractRawChapterParagraphs($);

    // Reuse the chapter list's title; otherwise translate it with the text.
    const heading = raw.title || (chapter.title ?? "");
    const known = knownTitle(heading, chapterTitlesKey(slug));
    const { paragraphs, usedBackup } = await translateParagraphs(
      known === undefined ? [heading, ...raw.paragraphs] : raw.paragraphs,
      provider,
    );
    const title = known ?? paragraphs.shift() ?? "";

    // A backup translation isn't kept, so the chosen translator can try again.
    if (paragraphs.length > 0 && !usedBackup) {
      saveChapter(chapter.chapterId, provider, { title, paragraphs });
    }
    return { title, paragraphs };
  }

  async getSettingsForm(): Promise<Form> {
    return new QuanbenSettingsForm();
  }

  async supportsTagExclusion(): Promise<boolean> {
    return false;
  }

  async getSearchResults(
    query: SearchQuery<QuanbenMetadata>,
    _metadata: QuanbenMetadata | undefined,
  ): Promise<PagedResults<SearchResultItem>> {
    const q = (query.title ?? "").trim();
    if (!q) return { items: [], metadata: undefined };

    const [, buffer] = await Application.scheduleRequest({
      url: buildSearchUrl(q),
      method: "GET",
      headers: { referer: `${DOMAIN}/search.html` },
    });
    const $ = cheerio.load(readSearchResponse(Application.arrayBufferToUTF8String(buffer)));
    const entries = await withEnglishTitles(parseNovelList($));

    return {
      items: entries.map((e) => ({
        mangaId: e.mangaId,
        title: e.title,
        imageUrl: e.imageUrl,
      })),
      metadata: undefined,
    };
  }
}

export const Quanben5 = new Quanben5Extension();
