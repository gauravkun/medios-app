import {
  hasLine,
  linesProblem,
  sameInstructions,
  toEditLines,
  toggleBundleItem,
  toInstructionBody,
} from "../instructions";
import type { InstructionBundle, InstructionLine } from "../types";

const walk = { id: "walk", text: "Walk 30 minutes a day" };
const bundle: InstructionBundle = { key: "dm", version: 1, title: "Diabetes", review_status: "draft", items: [walk] };

it("ticks and unticks a bundle item, also after its wording was edited", () => {
  const ticked = toggleBundleItem([], bundle, walk);
  expect(toInstructionBody(ticked)).toEqual([{ bundle_key: "dm", item_id: "walk", text: walk.text }]);
  const saved = toEditLines([{ bundle_key: "dm", item_id: "walk", text: "Walk 20 minutes a day" }]);
  expect(hasLine(saved, "walk")).toBe(true);
  expect(toggleBundleItem(saved, bundle, walk)).toEqual([]);
});

it("treats an item that is in two sets as one line", () => {
  const other: InstructionBundle = { ...bundle, key: "htn", title: "Hypertension" };
  const ticked = toggleBundleItem([], bundle, walk);
  expect(hasLine(ticked, "walk")).toBe(true);
  expect(toggleBundleItem(ticked, other, walk)).toEqual([]);
});

it("loads a plan that already holds the same item twice, and unticking clears both", () => {
  const saved = toEditLines([
    { bundle_key: "dm", item_id: "walk", text: walk.text },
    { bundle_key: "htn", item_id: "walk", text: "Walk slowly" },
    { text: "Rest" },
  ]);
  expect(saved.map((l) => l.text)).toEqual([walk.text, "Walk slowly", "Rest"]);
  expect(new Set(saved.map((l) => l.key)).size).toBe(3);
  expect(toInstructionBody(toggleBundleItem(saved, bundle, walk))).toEqual([{ text: "Rest" }]);
});

it("sends only the fields the API accepts and drops empty lines", () => {
  // The API adds an id to each saved line but refuses it in a request.
  const saved = [{ id: "x1", bundle_key: null, item_id: null, text: " Rest " }, { text: "  " }] as InstructionLine[];
  expect(toInstructionBody(saved)).toEqual([{ text: "Rest" }]);
});

it("sees edits, but not an empty line that would not be saved", () => {
  const initial = toEditLines([{ text: "Rest" }]);
  expect(sameInstructions(initial, [...initial, { text: "" }])).toBe(true);
  expect(sameInstructions(initial, [{ text: "Rest well" }])).toBe(false);
});

it("refuses more lines or longer text than the API takes", () => {
  expect(linesProblem([{ text: "Rest" }])).toBeNull();
  expect(linesProblem(Array(41).fill({ text: "Rest" }))).toMatch("Remove 1");
  expect(linesProblem([{ text: "x".repeat(501) }])).toMatch("too long");
});
