import { CloudflareError, type Cookie } from "@paperback/types";

import { type TranslationMode } from "./models";
import { getChapterUrl, isRecord } from "./utils";

const RENDER_TIMEOUT_MS = 40_000;

// Runs inside the reader page. Web and Web+ chapters are prepared by the site's own
// scripts, so wait until the text has stopped changing and is no longer Chinese.
const COLLECTOR = `
(function () {
  var finish;
  window.__wtrLabChapter = new Promise(function (resolve) { finish = resolve; });
  var started = Date.now(), previous = "", stable = 0;
  function read() {
    var body = document.querySelector(".chapter-body");
    if (!body) return [];
    var hasLines = body.querySelector(".wtr-line, [data-line]");
    var items = [];
    body.querySelectorAll(hasLines ? ".wtr-line, [data-line], img" : "p, img").forEach(function (el) {
      if (el.tagName === "IMG") {
        var src = el.getAttribute("src") || el.getAttribute("data-src");
        if (src) items.push({ image: src });
        return;
      }
      if (el.parentElement.closest(".wtr-line, [data-line]")) return;
      var text = (el.textContent || "").trim();
      if (text) items.push({ text: text });
    });
    return items;
  }
  var timer = setInterval(function () {
    var items = read();
    var text = items.map(function (i) { return i.text || ""; }).join("");
    var chinese = (text.match(/[\\u3400-\\u9fff]/g) || []).length;
    var translated = text.length > 0 && chinese / text.length < 0.2;
    var snapshot = JSON.stringify(items);
    stable = snapshot === previous ? stable + 1 : 0;
    previous = snapshot;
    var timedOut = Date.now() - started > ${RENDER_TIMEOUT_MS};
    if (!(translated && stable >= 3) && !timedOut) return;
    clearInterval(timer);
    finish(JSON.stringify({
      items: items,
      translated: translated,
      captcha: !!document.querySelector('.cf-turnstile, iframe[src*="challenges.cloudflare.com"]'),
    }));
  }, 500);
})();`;

/** Lets WTR-LAB's own reader page render a chapter, then returns it in the reader API's shape. */
export async function renderChapterInWebView(
  mangaId: string,
  chapterNo: string,
  mode: TranslationMode,
  cookiesForUrl: (url: string) => Cookie[],
): Promise<{ body: string[]; images: string[] }> {
  const url = `${getChapterUrl(mangaId, chapterNo)}?service=${mode}`;
  const [, buffer] = await Application.scheduleRequest({ url, method: "GET" });
  const page = Application.arrayBufferToUTF8String(buffer);
  const html = page.replace(/<head[^>]*>/i, (head) => `${head}<script>${COLLECTOR}</script>`);

  const { result } = await Application.executeInWebView({
    source: {
      html,
      baseUrl: url,
      loadCSS: false,
      loadImages: false,
      userAgent: await Application.getDefaultUserAgent(),
    },
    inject: "return window.__wtrLabChapter;",
    storage: { cookies: cookiesForUrl(url) },
  });

  const parsed: unknown = typeof result === "string" ? JSON.parse(result) : undefined;
  const items = isRecord(parsed) && Array.isArray(parsed.items) ? parsed.items : [];
  if (!isRecord(parsed) || !parsed.translated) {
    if (isRecord(parsed) && parsed.captcha) {
      throw new CloudflareError(
        { url, method: "GET" },
        "WTR-LAB wants a captcha solved before loading more chapters.",
      );
    }
    throw new Error(
      items.length > 0
        ? "the page loaded but its translation did not finish."
        : "the page loaded without any chapter text.",
    );
  }

  const body: string[] = [];
  const images: string[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (typeof item.image === "string") {
      body.push("[image]");
      images.push(item.image);
    } else if (typeof item.text === "string") {
      body.push(item.text);
    }
  }
  return { body, images };
}
