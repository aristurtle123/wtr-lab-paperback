import {
  CloudflareError,
  PaperbackInterceptor,
  type Request,
  type Response,
} from "@paperback/types";

import { DOMAIN, LANGUAGE, type SearchParams } from "./models";
import { appendPageParam, getChapterUrl, getHeaderValue, getNovelUrl, resolveUrl } from "./utils";

export class WTRLabInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    const ua = await Application.getDefaultUserAgent();
    return {
      ...request,
      headers: {
        referer: `${DOMAIN}/`,
        "user-agent": ua,
        ...request.headers,
      },
    };
  }

  override async interceptResponse(
    request: Request,
    response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    const cfMitigated = getHeaderValue(response.headers, "cf-mitigated");
    const contentType = getHeaderValue(response.headers, "content-type").toLowerCase();
    const looksLikeChallenge =
      cfMitigated === "challenge" ||
      (contentType.includes("text/html") &&
        data.byteLength < 200_000 &&
        Application.arrayBufferToUTF8String(data).includes("<title>Just a moment"));

    if (looksLikeChallenge) {
      throw new CloudflareError({
        // The bypass web view needs a real page, not an API route or a body-less POST.
        url: request.url.includes("/api/") ? (request.headers?.referer ?? DOMAIN) : request.url,
        method: "GET",
        headers: {
          "user-agent": await Application.getDefaultUserAgent(),
        },
      });
    }

    if (response.status === 429) {
      throw new Error("WTR-LAB rate limit hit (HTTP 429). Wait a minute and try again.");
    }
    if (
      response.status >= 400 &&
      request.url.startsWith(DOMAIN) &&
      !contentType.includes("json") &&
      !contentType.startsWith("image/")
    ) {
      throw new Error(`WTR-LAB returned HTTP ${response.status} for ${request.url}`);
    }

    return data;
  }
}

export async function fetchListingPage(
  listingPath: string,
  page: number,
): Promise<[Response, ArrayBuffer]> {
  return await Application.scheduleRequest({
    url: appendPageParam(listingPath, page),
    method: "GET",
  });
}

export async function fetchSearchPage(params: SearchParams): Promise<[Response, ArrayBuffer]> {
  const qs: string[] = [
    `orderBy=${encodeURIComponent(params.orderBy)}`,
    `order=${params.ascending ? "asc" : "desc"}`,
    `page=${params.page}`,
  ];
  if (params.text.trim()) {
    qs.push(`text=${encodeURIComponent(params.text.trim())}`);
  }
  if (params.status && params.status !== "ALL") {
    qs.push(`status=${encodeURIComponent(params.status)}`);
  }

  return await Application.scheduleRequest({
    url: `${DOMAIN}/${LANGUAGE}/novel-finder?${qs.join("&")}`,
    method: "GET",
  });
}

export async function fetchNovelPage(mangaId: string): Promise<[Response, ArrayBuffer]> {
  return await Application.scheduleRequest({
    url: getNovelUrl(mangaId),
    method: "GET",
  });
}

export async function fetchChaptersApi(rawId: string): Promise<[Response, ArrayBuffer]> {
  return await Application.scheduleRequest({
    url: `${DOMAIN}/api/chapters/${encodeURIComponent(rawId)}`,
    method: "GET",
    headers: {
      accept: "application/json",
    },
  });
}

export async function fetchChapterMeta(
  rawId: string,
  chapterNo: string,
  mangaId: string,
): Promise<[Response, ArrayBuffer]> {
  const numericId = Number(rawId);
  const numericChapter = Number(chapterNo);

  return await Application.scheduleRequest({
    url: `${DOMAIN}/api/reader/get`,
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      origin: DOMAIN,
      referer: getChapterUrl(mangaId, chapterNo),
    },
    body: JSON.stringify({
      translate: "ai",
      language: LANGUAGE,
      raw_id: Number.isFinite(numericId) ? numericId : rawId,
      chapter_no: Number.isFinite(numericChapter) ? numericChapter : chapterNo,
      retry: false,
      force_retry: false,
    }),
  });
}

export async function fetchContentUrl(
  contentUrl: string,
  referer: string,
): Promise<[Response, ArrayBuffer]> {
  return await Application.scheduleRequest({
    url: resolveUrl(contentUrl, DOMAIN),
    method: "GET",
    headers: {
      accept: "application/json",
      referer,
    },
  });
}
