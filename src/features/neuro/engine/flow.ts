// Port of flow.py (flowchart-logic/code): rule firing with clause-level negation, Harrison scores,
// and the v2 logistic model. Pure functions, no UI imports. Rules, patterns and weights come from the
// data files unchanged.
import type { Logic, LogicModel } from "./types";

// flow.py NEG, verbatim.
const NEG =
  /\b(?:no|not|denie[sd]|den(?:y|ied)|without|negative for|absence of|absent|nor|never|neither|ruled out|free of)\b/i;

/** flow.py `hit`: true if the pattern matches at least once with no negation cue earlier in the same clause. */
export function hit(rx: RegExp, text: string): boolean {
  for (const m of text.matchAll(rx)) {
    const start = m.index ?? 0;
    // Python rfind(sub, 0, start) only finds occurrences that end before the match starts.
    const before = text.slice(0, start);
    const clauseStart = Math.max(before.lastIndexOf("."), before.lastIndexOf(";"), before.lastIndexOf(" but "));
    if (!NEG.test(text.slice(clauseStart + 1, start))) return true;
  }
  return false;
}

export type CompiledLogic = {
  logic: Logic;
  model: LogicModel;
  rules: { id: string; rx: RegExp; weights: Record<string, number> }[];
  vocabIndex: Map<string, number>;
  stop: Set<string>;
};

export function compileLogic(logic: Logic, model: LogicModel, stop: string[]): CompiledLogic {
  return {
    logic,
    model,
    rules: logic.rules.map((r) => ({ id: r.id, rx: new RegExp(r.pattern, "gi"), weights: r.harrison_weights })),
    vocabIndex: new Map(model.vocab.map((t, i) => [t, i])),
    stop: new Set(stop),
  };
}

/** flow.py `rule_engine` without the v1 decision: fired rule ids and summed Harrison weights per diagnosis. */
export function ruleEngine(c: CompiledLogic, text: string): { fired: string[]; scores: Record<string, number> } {
  const scores: Record<string, number> = Object.fromEntries(Object.keys(c.logic.classes).map((k) => [k, 0]));
  const fired: string[] = [];
  for (const r of c.rules) {
    if (hit(r.rx, text)) {
      fired.push(r.id);
      for (const [dx, w] of Object.entries(r.weights)) scores[dx] += w;
    }
  }
  return { fired, scores };
}

/** flow.py `toks` (unigrams and adjacent bigrams after stop words; "dx" is dropped). */
export function tokens(text: string, stop: Set<string>): Set<string> {
  const words = (text.toLowerCase().match(/[a-z][a-z-]{2,}/g) ?? []).filter((w) => !stop.has(w) && w !== "dx");
  const out = new Set(words);
  for (let i = 0; i + 1 < words.length; i++) out.add(`${words[i]} ${words[i + 1]}`);
  // flow.py also drops tokens matching its DRUG/LEAK lists; those can never be in the model vocabulary
  // (the vocabulary was built from filtered tokens), so after the vocabulary filter the result is identical.
  return out;
}

/** Linear score per diagnosis (model.classes order) over features present in the vocabulary. */
export function modelScores(c: CompiledLogic, text: string, fired: string[]) {
  const feats = tokens(text, c.stop);
  for (const id of fired) feats.add(`RULE:${id}`);
  const present = [...feats].filter((f) => c.vocabIndex.has(f));
  const scores = c.model.intercept.map(
    (b, i) => b + present.reduce((sum, f) => sum + c.model.coef[i][c.vocabIndex.get(f)!], 0),
  );
  return { scores, present };
}

/**
 * Class probabilities. Multi-class: softmax of the scores (sklearn multinomial predict_proba).
 * Two-class models are stored as rows [-w, w] and [-b, b] (flow.py vstack), so the softmax uses half
 * the scores: that equals sklearn's binary predict_proba, sigmoid(w.x + b). A plain softmax would give
 * sigmoid(2(w.x + b)) and overstate confidence. The ranking is the same either way.
 */
export function probabilities(scores: number[]): number[] {
  const z = scores.length === 2 ? scores.map((s) => s / 2) : scores;
  const max = Math.max(...z);
  const e = z.map((v) => Math.exp(v - max));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

export type LogicResult = {
  id: string;
  ranked: { dx: string; prob: number; harrison: number }[];
  fired: string[];
  /** Rules that did not fire, most informative (highest Harrison weight) first. */
  unfired: { id: string; pointsTo: string; weight: number }[];
  harrison: Record<string, number>;
  lowConfidence: boolean;
};

/** Below this top probability (or with no rule fired) the UI shows "Not enough findings". */
export const LOW_CONFIDENCE = 0.5;

export function runLogic(c: CompiledLogic, text: string): LogicResult {
  const { fired, scores: harrison } = ruleEngine(c, text);
  const { scores } = modelScores(c, text, fired);
  const probs = probabilities(scores);
  const ranked = c.model.classes
    .map((dx, i) => ({ dx, prob: probs[i], harrison: harrison[dx] ?? 0 }))
    .sort((a, b) => b.prob - a.prob);
  const firedSet = new Set(fired);
  const unfired = c.rules
    .filter((r) => !firedSet.has(r.id))
    .map((r) => {
      const [pointsTo, weight] = Object.entries(r.weights).sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
      return { id: r.id, pointsTo, weight };
    })
    .filter((r) => r.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  return {
    id: c.logic.id,
    ranked,
    fired,
    unfired,
    harrison,
    lowConfidence: ranked[0].prob < LOW_CONFIDENCE || fired.length === 0,
  };
}
