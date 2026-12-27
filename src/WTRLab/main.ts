import {
  BasicRateLimiter,
  CloudflareError,
  CookieStorageInterceptor,
  DiscoverSectionType,
  type AdvancedSearchForm,
  type Chapter,
  type ChapterDetails,
  type Cookie,
  type DiscoverSection,
  type DiscoverSectionItem,
  type ExtensionImpl,
  type Form,
  type PagedResults,
  type Request,
  type SearchQuery,
  type SearchResultItem,
  type SortingOption,
  type SourceManga,
} from "@paperback/types";
import * as cheerio from "cheerio";

import {
  WTRLabAdvancedSearchForm,
  WTRLabSettingsForm,
  getFallbackModeSetting,
  getRequireSignInSetting,
  getTranslationModeSetting,
} from "./forms";
import {
  DISCOVER_LISTINGS,
  SORT_ORDERS,
  type SearchMetadata,
  type TranslationMode,
  type WTRLabMetadata,
} from "./models";
import {
  WTRLabInterceptor,
  fetchChapterMeta,
  fetchChaptersApi,
  fetchContentUrl,
  fetchListingPage,
  fetchNovelPage,
  fetchSearchPage,
} from "./network";
import {
  extractApiError,
  extractContentUrl,
  getWebsiteShareUrl,
  isLastListingPage,
  parseChapterDetails,
  parseChapters,
  parseJsonSafe,
  parseMangaDetails,
  parseNovelEntries,
} from "./parsers";
import type WTRLabConfig from "./pbconfig";
import { isSignedIn, requireSignIn, resetSession, signInError } from "./session";
import { extractRawId, getChapterUrl, getModeTitle, isCloudflareError, isRecord } from "./utils";
import { renderChapterInWebView } from "./webView";

export class WTRLabExtension implements ExtensionImpl<typeof WTRLabConfig> {
  // WTR-LAB triggers Cloudflare/captcha after ~25-30 rapid chapter requests; keep pacing gentle.
  globalRateLimiter = new BasicRateLimiter("ratelimiter", {
    numberOfRequests: 1,
    bufferInterval: 1.5,
    ignoreImages: true,
  });

  cookieStorageInterceptor = new CookieStorageInterceptor({
    storage: "stateManager",
  });

  requestManager = new WTRLabInterceptor("main");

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
    this.saveCookies(cookies);
  }

  // Keeps Cloudflare clearance and the WTR-LAB login. Cookies without an expiry would be
  // forgotten when the app closes, so give those 30 days.
  private saveCookies(cookies: Cookie[]): void {
    const fallbackExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    for (const cookie of cookies) {
      if (cookie.value && /(^|\.)wtr-lab\.com$/i.test(cookie.domain)) {
        this.cookieStorageInterceptor.setCookie({
          ...cookie,
          expires: cookie.expires ?? fallbackExpiry,
        });
      }
    }
    resetSession();
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    return DISCOVER_LISTINGS.map((listing) => ({
      id: listing.id,
      title: listing.title,
      type: listing.type,
    }));
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: WTRLabMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const listing = DISCOVER_LISTINGS.find((l) => l.id === section.id);
    if (!listing) {
      return { items: [], metadata: undefined };
    }

    await requireSignIn();

    const page = metadata?.page ?? 1;
    const [, buffer] = await fetchListingPage(listing.path, page);
    const $ = cheerio.load(Application.arrayBufferToUTF8String(buffer));
    const entries = parseNovelEntries($);

    const items: DiscoverSectionItem[] = entries.map((entry) => ({
      type:
        section.type === DiscoverSectionType.featured
          ? "featuredCarouselItem"
          : "simpleCarouselItem",
      mangaId: entry.mangaId,
      title: entry.title,
      imageUrl: entry.imageUrl,
      subtitle: entry.chapters,
      infoItems: entry.rating ? [{ symbol: "star.fill", text: entry.rating }] : undefined,
      summary: entry.description,
    }));

    return {
      items,
      metadata: isLastListingPage($, entries.length, page) ? undefined : { page: page + 1 },
    };
  }

  getMangaShareUrl(mangaId: string): string {
    return getWebsiteShareUrl(mangaId);
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    await requireSignIn();
    const [, buffer] = await fetchNovelPage(mangaId);
    const $ = cheerio.load(Application.arrayBufferToUTF8String(buffer));
    return parseMangaDetails($, mangaId);
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const rawId = extractRawId(sourceManga.mangaId);
    const [, buffer] = await fetchChaptersApi(rawId);
    const json = parseJsonSafe(Application.arrayBufferToUTF8String(buffer));
    return parseChapters(json, sourceManga, rawId);
  }

  private async loadChapter(
    chapter: Chapter,
    mode: TranslationMode,
    usedFallback: boolean,
  ): Promise<ChapterDetails> {
    const mangaId = chapter.sourceManga.mangaId;
    const [rawId = "", chapterNo = "1"] = chapter.chapterId.split("/");

    if (mode !== "ai") {
      const content = await renderChapterInWebView(mangaId, chapterNo, mode, (url) =>
        this.cookieStorageInterceptor.cookiesForUrl(url),
      );
      return parseChapterDetails(chapter, undefined, content, mode, usedFallback);
    }

    const [, metaBuf] = await fetchChapterMeta(rawId, chapterNo, mangaId);
    const metaJson = parseJsonSafe(Application.arrayBufferToUTF8String(metaBuf));
    const chapterUrl = getChapterUrl(mangaId, chapterNo);

    if (isRecord(metaJson) && (metaJson.requireTurnstile || metaJson.code === 1401)) {
      // Guests only get AI for the first chapters; a captcha alone won't unlock the rest.
      if (!(await isSignedIn())) {
        if (getRequireSignInSetting()) throw signInError();
        throw new Error("sign in to WTR-LAB in the extension settings to read this chapter.");
      }
      throw new CloudflareError(
        { url: chapterUrl, method: "GET" },
        "WTR-LAB wants a captcha solved before loading more chapters.",
      );
    }

    const contentUrl = extractContentUrl(metaJson);
    let contentJson: unknown;
    if (contentUrl) {
      const [, contentBuf] = await fetchContentUrl(contentUrl, chapterUrl);
      contentJson = parseJsonSafe(Application.arrayBufferToUTF8String(contentBuf));
    } else {
      const apiError = extractApiError(metaJson);
      if (apiError) throw new Error(apiError);
    }
    return parseChapterDetails(chapter, metaJson, contentJson, mode, usedFallback);
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const preferred = getTranslationModeSetting();
    const fallback = getFallbackModeSetting();

    try {
      return await this.loadChapter(chapter, preferred, false);
    } catch (err) {
      if (isCloudflareError(err) || !fallback || fallback === preferred) throw err;
      try {
        return await this.loadChapter(chapter, fallback, true);
      } catch (fallbackErr) {
        if (isCloudflareError(fallbackErr)) throw fallbackErr;
        const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
        throw new Error(
          `${getModeTitle(preferred)}: ${msg(err)} | ${getModeTitle(fallback)}: ${msg(fallbackErr)}`,
        );
      }
    }
  }

  async supportsTagExclusion(): Promise<boolean> {
    return false;
  }

  async getSortingOptions(): Promise<SortingOption[]> {
    return SORT_ORDERS.map((order) => ({ id: order.id, label: order.label }));
  }

  async getSearchResults(
    query: SearchQuery<SearchMetadata>,
    metadata: WTRLabMetadata | undefined,
    sortingOption?: SortingOption,
  ): Promise<PagedResults<SearchResultItem>> {
    await requireSignIn();

    const page = metadata?.page ?? 1;
    const md = query.metadata ?? {};

    const [, buffer] = await fetchSearchPage({
      text: query.title ?? "",
      orderBy: sortingOption?.id ?? "weighted",
      ascending: md.ascending,
      status: md.status,
      page,
    });
    const $ = cheerio.load(Application.arrayBufferToUTF8String(buffer));
    const entries = parseNovelEntries($);

    const items: SearchResultItem[] = entries.map((entry) => ({
      mangaId: entry.mangaId,
      title: entry.title,
      imageUrl: entry.imageUrl,
      subtitle: entry.chapters,
    }));

    return {
      items,
      metadata: isLastListingPage($, entries.length, page) ? undefined : { page: page + 1 },
    };
  }

  async getAdvancedSearchForm(
    searchQuery: SearchQuery<SearchMetadata>,
  ): Promise<AdvancedSearchForm> {
    return new WTRLabAdvancedSearchForm(searchQuery);
  }

  async getSettingsForm(): Promise<Form> {
    return new WTRLabSettingsForm((cookies) => this.saveCookies(cookies));
  }
}

export const WTRLab = new WTRLabExtension();
