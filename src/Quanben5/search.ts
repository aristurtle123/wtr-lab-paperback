import { DOMAIN } from "./models";

// Lookup table used by the site's own search script.
const TABLE = "PXhw7UT1B0a9kQDKZsjIASmOezxYG4CHo5Jyfg2b8FLpEvRr3WtVnlqMidu6cN";

function randomChar(): string {
  return TABLE.charAt(Math.floor(Math.random() * TABLE.length));
}

/** The `b` value the site expects: each character shifted by 3 and padded. */
function encodeCheck(value: string): string {
  let out = "";
  for (const char of value) {
    const index = TABLE.indexOf(char);
    const code = index === -1 ? char : TABLE.charAt((index + 3) % TABLE.length);
    out += randomChar() + code + randomChar();
  }
  return out;
}

export function buildSearchUrl(title: string): string {
  const keywords = encodeURIComponent(title);
  return (
    `${DOMAIN}/?c=book&a=search.json&callback=search&t=${Date.now()}` +
    `&keywords=${keywords}&b=${encodeURIComponent(encodeCheck(keywords))}`
  );
}

/** The site answers `search({"content": "<html>"})`; returns that HTML. */
export function readSearchResponse(raw: string): string {
  const start = raw.indexOf("(");
  const end = raw.lastIndexOf(")");
  try {
    const data = JSON.parse(raw.slice(start + 1, end)) as { content?: unknown };
    if (typeof data.content === "string") return data.content;
  } catch {
    // Reported below.
  }
  throw new Error("Quanben5's search sent back something unexpected.");
}
