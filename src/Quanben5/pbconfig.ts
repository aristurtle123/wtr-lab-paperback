import { ContentRating, SourceIntents, type ExtensionInfo } from "@paperback/types";

export default {
  name: "Quanben5 (Google TL)",
  description:
    "Pulls Chinese raw web novels from big5.quanben5.io and translates chapters to English with Google Translate, and optionally Gemini or DeepSeek for chapter text.",
  version: "1.0.0-alpha.5",
  icon: "icon.png",
  language: "en",
  contentRating: ContentRating.EVERYONE,
  capabilities: [
    SourceIntents.CHAPTER_PROVIDING,
    SourceIntents.CLOUDFLARE_BYPASS_PROVIDING,
    SourceIntents.DISCOVER_SECTION_PROVIDING,
    SourceIntents.SEARCH_RESULT_PROVIDING,
    SourceIntents.SETTINGS_FORM_PROVIDING,
  ],
  badges: [],
  developers: [
    {
      name: "aristurtle123",
      github: "https://github.com/aristurtle123",
    },
  ],
} satisfies ExtensionInfo;
