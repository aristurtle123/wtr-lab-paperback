import { ContentRating, SourceIntents, type ExtensionInfo } from "@paperback/types";

export default {
  name: "WTR-LAB",
  description:
    "Extension that pulls translated web novels from wtr-lab.com and renders their chapters as readable pages.",
  version: "1.0.0-alpha.2",
  icon: "icon.png",
  language: "en",
  contentRating: ContentRating.MATURE,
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
