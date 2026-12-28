import type { Provider } from "./models";

// Translated chapters go in a fixed number of reused slots, so storage can't
// grow without limit. The index lists slots from oldest to most recently read.
const MAX_CHAPTERS = 50;
const INDEX_KEY = "quanben-saved-chapters";
const slotKey = (slot: number) => `quanben-saved-chapter-${slot}`;

export interface TranslatedChapter {
  title: string;
  paragraphs: string[];
}

interface IndexEntry {
  id: string;
  slot: number;
}

const entryId = (chapterId: string, provider: Provider) => `${provider}:${chapterId}`;

function readIndex(): IndexEntry[] {
  const stored = Application.getState(INDEX_KEY);
  return Array.isArray(stored) ? [...(stored as IndexEntry[])] : [];
}

export function readSavedChapter(
  chapterId: string,
  provider: Provider,
): TranslatedChapter | undefined {
  const id = entryId(chapterId, provider);
  const index = readIndex();
  const entry = index.find((e) => e.id === id);
  if (!entry) return undefined;

  const saved = Application.getState(slotKey(entry.slot)) as
    | (TranslatedChapter & { id: string })
    | undefined;
  if (saved?.id !== id) return undefined;

  Application.setState([...index.filter((e) => e !== entry), entry], INDEX_KEY);
  return saved;
}

export function saveChapter(
  chapterId: string,
  provider: Provider,
  chapter: TranslatedChapter,
): void {
  const id = entryId(chapterId, provider);
  const index = readIndex();
  const reused =
    index.find((e) => e.id === id) ?? (index.length >= MAX_CHAPTERS ? index[0] : undefined);
  const slot = reused?.slot ?? index.length;

  Application.setState({ id, ...chapter }, slotKey(slot));
  Application.setState([...index.filter((e) => e !== reused), { id, slot }], INDEX_KEY);
}

export function countSavedChapters(): number {
  return readIndex().length;
}

export function clearSavedChapters(): void {
  for (const { slot } of readIndex()) Application.setState("", slotKey(slot));
  Application.setState([], INDEX_KEY);
}
