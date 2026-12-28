import { DiscoverSectionType, type JSONObject } from "@paperback/types";

export const DOMAIN = "https://big5.quanben5.io";

export const DISCOVER_LISTINGS: {
  id: string;
  title: string;
  path: string;
  type: DiscoverSectionType;
}[] = [
  { id: "all", title: "All Novels", path: "/category/0.html", type: DiscoverSectionType.featured },
  { id: "dushi", title: "Urban", path: "/category/1.html", type: DiscoverSectionType.simpleCarousel },
  { id: "xuanhuan", title: "Xuanhuan", path: "/category/2.html", type: DiscoverSectionType.simpleCarousel },
];

export interface QuanbenMetadata extends JSONObject {
  page?: number;
}

export interface NovelEntry {
  mangaId: string;
  title: string;
  imageUrl: string;
  subtitle?: string;
}
