import { DiscoverSectionType, type JSONObject } from "@paperback/types";

export const DOMAIN = "https://wtr-lab.com";
export const LANGUAGE = "en";

export type TranslationMode = "ai" | "webplus" | "web";

export const TRANSLATION_MODES: { id: TranslationMode; title: string }[] = [
  { id: "ai", title: "AI" },
  { id: "webplus", title: "Web+" },
  { id: "web", title: "Web" },
];

export const DISCOVER_LISTINGS: {
  id: string;
  title: string;
  path: string;
  type: DiscoverSectionType;
}[] = [
  {
    id: "trending",
    title: "Trending",
    path: `/${LANGUAGE}/trending`,
    type: DiscoverSectionType.featured,
  },
  {
    id: "ranking-daily",
    title: "Daily Ranking",
    path: `/${LANGUAGE}/ranking/daily`,
    type: DiscoverSectionType.simpleCarousel,
  },
  {
    id: "popular",
    title: "Popular (Weighted)",
    path: `/${LANGUAGE}/novel-finder?orderBy=weighted`,
    type: DiscoverSectionType.simpleCarousel,
  },
  {
    id: "novel-list",
    title: "Novel List",
    path: `/${LANGUAGE}/novel-list`,
    type: DiscoverSectionType.simpleCarousel,
  },
];

export const STATUSES: { id: string; title: string }[] = [
  { id: "ALL", title: "All" },
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "Hiatus" },
  { id: "dropped", title: "Dropped" },
];

export const SORT_ORDERS: { id: string; label: string }[] = [
  { id: "weighted", label: "Weighted" },
  { id: "view", label: "Views" },
  { id: "rating", label: "Rating" },
  { id: "update", label: "Last Updated" },
  { id: "date", label: "Newest Added" },
];

export interface WTRLabMetadata extends JSONObject {
  page?: number;
}

export interface SearchMetadata extends JSONObject {
  status?: string;
  ascending?: boolean;
}

export interface NovelEntry {
  mangaId: string;
  title: string;
  imageUrl: string;
  description?: string;
  chapters?: string;
  rating?: string;
}

export interface SearchParams {
  text: string;
  orderBy: string;
  ascending?: boolean;
  status?: string;
  page: number;
}
