import type { KnowledgeBase } from "./types";

export type KbHit = {
  chapter: number;
  chapterTitle: string;
  sectionIndex: number;
  sectionTitle: string;
  tableTitle?: string;
  column: string;
  /** Short excerpt around the match. */
  excerpt: string;
};

/** Case-insensitive search across every table cell (and paragraph/list text) of every chapter. */
export function searchKb(kb: KnowledgeBase, query: string, limit = 200): KbHit[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const excerpt = (text: string) => {
    const i = text.toLowerCase().indexOf(q);
    const start = Math.max(0, i - 50);
    const end = Math.min(text.length, i + q.length + 70);
    return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
  };
  const hits: KbHit[] = [];
  for (const ch of kb.chapters) {
    ch.sections.forEach((s, sectionIndex) => {
      const base = { chapter: ch.chapter, chapterTitle: ch.title, sectionIndex, sectionTitle: s.title };
      for (const b of s.blocks) {
        if (hits.length >= limit) return;
        if (b.type === "table") {
          for (const row of b.rows) {
            for (const column of b.columns) {
              const cell = row[column] ?? "";
              if (cell.toLowerCase().includes(q) && hits.length < limit) {
                hits.push({ ...base, tableTitle: b.title, column, excerpt: excerpt(cell) });
              }
            }
          }
        } else {
          for (const text of b.type === "paragraph" ? [b.text] : b.items) {
            if (text.toLowerCase().includes(q) && hits.length < limit)
              hits.push({ ...base, column: "", excerpt: excerpt(text) });
          }
        }
      }
    });
    if (hits.length >= limit) break;
  }
  return hits;
}
