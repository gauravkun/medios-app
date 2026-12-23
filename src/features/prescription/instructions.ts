// The list of general instructions while the doctor edits it.
import type { InstructionBundle, InstructionLine } from "./types";

export const LINES_MAX = 40;
export const LINE_MAX_LENGTH = 500;

/** `key` identifies the row on screen: the set and item it came from, or a counter for the doctor's own lines. */
export type EditLine = InstructionLine & { key: string };

const bundleItemKey = (bundleKey: string, itemId: string) => `${bundleKey}/${itemId}`;

export const toEditLines = (saved: InstructionLine[]): EditLine[] =>
  saved.map((l, i) => ({
    ...l,
    key: l.bundle_key && l.item_id ? bundleItemKey(l.bundle_key, l.item_id) : `saved-${i}`,
  }));

/** The same advice has the same item id in every set, so it counts as chosen whichever set it was ticked in. */
export const hasLine = (lines: EditLine[], itemId: string) => lines.some((l) => l.item_id === itemId);

/** Tick or untick one bundle item. */
export function toggleBundleItem(
  lines: EditLine[],
  bundle: InstructionBundle,
  item: { id: string; text: string },
): EditLine[] {
  if (hasLine(lines, item.id)) return lines.filter((l) => l.item_id !== item.id);
  const key = bundleItemKey(bundle.key, item.id);
  return [...lines, { key, bundle_key: bundle.key, item_id: item.id, text: item.text }];
}

/** Lines to send: trimmed, without empty ones, and with only the fields the API accepts. */
export const toInstructionBody = (lines: InstructionLine[]): InstructionLine[] =>
  lines
    .map(({ bundle_key, item_id, text }) => ({
      ...(bundle_key ? { bundle_key } : {}),
      ...(item_id ? { item_id } : {}),
      text: text.trim(),
    }))
    .filter((l) => l.text);

export const sameInstructions = (a: InstructionLine[], b: InstructionLine[]) =>
  JSON.stringify(toInstructionBody(a)) === JSON.stringify(toInstructionBody(b));

export function linesProblem(lines: InstructionLine[]): string | null {
  const body = toInstructionBody(lines);
  if (body.length > LINES_MAX)
    return `At most ${LINES_MAX} instructions can be saved. Remove ${body.length - LINES_MAX}.`;
  if (body.some((l) => l.text.length > LINE_MAX_LENGTH))
    return `One instruction is too long (at most ${LINE_MAX_LENGTH} characters).`;
  return null;
}
