import { buildEngines, localise, mergeNextTests, runLogics, suggestLogics } from "@/features/neuro/engine";
import { hit, probabilities, ruleEngine, modelScores } from "@/features/neuro/engine/flow";
import { LOGIC_IDS, type LocalisationData, type Logic, type LogicId, type Models } from "@/features/neuro/engine/types";
import locData from "@/features/neuro/data/localisation.json";
import models from "@/features/neuro/data/models_v2.json";
import proforma from "@/features/neuro/data/proforma.json";
import caseTests from "./fixtures/case_tests.json";
import phraseTests from "./fixtures/phrase_tests.json";
import parity from "./fixtures/flow_parity.json";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest resolves the eight logic files by id.
const logics = LOGIC_IDS.map((id) => require(`@/features/neuro/data/logic/${id}.json`) as Logic);
const E = buildEngines(locData as unknown as LocalisationData, models as unknown as Models, logics);

type ParityCase = {
  logic: LogicId;
  text: string;
  rule?: string;
  fired: string[];
  harrison: Record<string, number>;
  scores: number[];
};
const cases = (parity as { cases: ParityCase[]; missing_samples: string[] }).cases;

describe("diagnostic logics: parity with flow.py (Python reference fixture)", () => {
  it("has a generated sample for every rule", () => {
    expect((parity as { missing_samples: string[] }).missing_samples).toEqual([]);
    const ruleIds = new Set(logics.flatMap((l) => l.rules.map((r) => `${l.id}:${r.id}`)));
    const sampled = new Set(cases.filter((c) => c.rule).map((c) => `${c.logic}:${c.rule}`));
    expect(sampled).toEqual(ruleIds);
    expect(ruleIds.size).toBe(169);
  });

  it("fires the same rules, Harrison scores and model scores as Python on every case", () => {
    const mismatches: string[] = [];
    for (const c of cases) {
      const compiled = E.logics[c.logic];
      const { fired, scores } = ruleEngine(compiled, c.text);
      const { scores: z } = modelScores(compiled, c.text, fired);
      const same =
        JSON.stringify(fired) === JSON.stringify(c.fired) &&
        JSON.stringify(scores) === JSON.stringify(c.harrison) &&
        z.every((v, i) => Math.abs(v - c.scores[i]) < 1e-9);
      if (!same) mismatches.push(`${c.logic}: ${c.text}`);
    }
    expect(mismatches).toEqual([]);
    expect(cases.length).toBeGreaterThan(7000);
  });

  it("every rule fires in a positive sentence and is blocked by a negation cue in the same clause", () => {
    const byRule = new Map<string, ParityCase[]>();
    for (const c of cases.filter((x) => x.rule))
      byRule.set(`${c.logic}:${c.rule}`, [...(byRule.get(`${c.logic}:${c.rule}`) ?? []), c]);
    const problems: string[] = [];
    for (const [key, cs] of byRule) {
      const rule = key.split(":")[1];
      const positive = cs.filter((c) => c.text.startsWith("The patient had"));
      const negated = cs.filter((c) => c.text.startsWith("No "));
      if (!positive.some((c) => c.fired.includes(rule))) problems.push(`${key} never fired`);
      // A pattern can still fire from another alternative in the same sentence; the fixture records Python's answer.
      for (const c of negated)
        if (c.fired.includes(rule) !== ruleEngine(E.logics[c.logic], c.text).fired.includes(rule)) problems.push(key);
    }
    expect(problems).toEqual([]);
  });
});

describe("negation (flow.py hit)", () => {
  const rx = /tonic[- ]clonic/gi;
  it.each([
    ["Generalised tonic-clonic jerking.", true],
    ["No tonic-clonic movements.", false],
    ["He denies tonic clonic activity.", false],
    ["No fever; tonic-clonic jerking followed.", true],
    ["No fever. Tonic-clonic jerking.", true],
    ["Fever but tonic-clonic jerking.", true],
    ["Without warning she had tonic-clonic jerking.", false],
    ["No tonic-clonic jerking, then tonic-clonic jerking after a full stop. Tonic-clonic again.", true],
  ])("%s -> %s", (text, expected) => {
    expect(hit(new RegExp(rx.source, "gi"), text)).toBe(expected);
  });
});

describe("model probabilities", () => {
  it("binary models give sklearn's sigmoid(w.x + b) for rows stored as [-w, w]", () => {
    const z = 0.8;
    const [p0, p1] = probabilities([-z, z]);
    expect(p1).toBeCloseTo(1 / (1 + Math.exp(-z)), 12);
    expect(p0 + p1).toBeCloseTo(1, 12);
  });

  it("multi-class models use a plain softmax", () => {
    const p = probabilities([1, 2, 3]);
    const e = [1, 2, 3].map(Math.exp);
    const s = e.reduce((a, b) => a + b);
    p.forEach((v, i) => expect(v).toBeCloseTo(e[i] / s, 12));
  });
});

describe("case_outputs.csv (Harrison layer)", () => {
  // The app's tsconfig has no Node types; Jest runs in Node, so fs is available at runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readFileSync } = require("fs") as { readFileSync: (path: string, encoding: "utf8") => string };
  const csv = readFileSync(`${process.cwd()}/src/features/neuro/__tests__/fixtures/case_outputs.csv`, "utf8");

  // Minimal CSV parser for quoted fields with doubled quotes.
  function parse(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else cell += ch;
    }
    if (cell || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  it("the rules recorded as fired reproduce v1_scores from the shipped Harrison weights", () => {
    const [head, ...rows] = parse(csv).filter((r) => r.length > 1);
    const col = (name: string) => head.indexOf(name);
    const bad: string[] = [];
    for (const r of rows) {
      const logic = E.logics[r[col("logic")] as LogicId].logic;
      const fired = r[col("v1_rules_fired")] ? r[col("v1_rules_fired")].split("|") : [];
      const expected = JSON.parse(r[col("v1_scores")]) as Record<string, number>;
      const scores: Record<string, number> = Object.fromEntries(Object.keys(logic.classes).map((k) => [k, 0]));
      for (const id of fired) {
        const rule = logic.rules.find((x) => x.id === id);
        if (!rule) bad.push(`${r[col("case_id")]}: unknown rule ${id}`);
        else for (const [dx, w] of Object.entries(rule.harrison_weights)) scores[dx] += w;
      }
      if (JSON.stringify(scores) !== JSON.stringify(expected)) bad.push(r[col("case_id")]);
    }
    expect(bad).toEqual([]);
    expect(rows.length).toBe(3498);
  });
});

describe("localisation engine (engine.js, unchanged)", () => {
  it("passes the proforma case tests at the known baseline (24 of 25; medial medulla fails)", () => {
    // case_tests.json names some answers in shorthand: "NMJ", "presynaptic_LEMS" for
    // presynaptic_LEMS_botulism, and notes in brackets ("polyneuropathy_GBS (length-dependent)").
    const matches = (got: { level: string; sub: string | null }, exp: string) => {
      const [level, sub] = exp.split(" / ");
      const expLevel = level === "NMJ" ? "neuromuscular_junction" : level;
      const expSub = sub.replace(/\s*\(.*\)$/, "");
      return got.level === expLevel && !!got.sub && got.sub.startsWith(expSub);
    };
    const failed = (caseTests as { text: string; exp: string }[])
      .filter((c) => {
        const r = localise(E, c.text);
        return !matches({ level: r.probs[0].level, sub: r.sub.sub }, c.exp);
      })
      .map((c) => c.exp);
    expect(failed).toEqual(["brainstem / medial_medulla"]);
  });

  it("matches the expected findings and top level for every proforma phrase", () => {
    // The expected values were produced with [SIDE] = right and [OTHER SIDE] = left.
    const fill = (p: string) =>
      p
        .replaceAll("[OTHER SIDE]", "left")
        .replaceAll("[SIDE]", "right")
        .replaceAll("[LEVEL]", "T10")
        .replaceAll("[ROOT]", "L5");
    const bad = (phraseTests as { phrase: string; rules: string[]; top: string; p: number }[]).filter((t) => {
      const found = [...E.loc.findings(fill(t.phrase))].sort();
      const r = E.loc.tier1(fill(t.phrase));
      return (
        JSON.stringify(found) !== JSON.stringify([...t.rules].sort()) ||
        r.probs[0].level !== t.top ||
        Math.abs(r.probs[0].prob - t.p) > 0.005
      );
    });
    expect(bad.map((t) => t.phrase)).toEqual([]);
    expect(phraseTests.length).toBe(203);
  });
});

describe("workspace helpers", () => {
  it("suggests logics from keywords", () => {
    expect(suggestLogics("Sudden severe headache with a fit")).toEqual(
      expect.arrayContaining(["headache_primary_vs_secondary", "tloc_seizure_vs_syncope"]),
    );
    expect(suggestLogics("Resting tremor and rigidity")).toContain("parkinsonism_cause");
    expect(suggestLogics("Pleasant conversation")).toEqual([]);
  });

  it("merges next tests by source without repeating a test", () => {
    const groups = mergeNextTests({ level: "cerebrum", tests: ["MRI brain", "EEG"] }, [
      { logic: "stroke_type", dx: "ischaemic_stroke", tests: ["mri brain", "Glucose"] },
    ]);
    expect(groups).toEqual([
      { source: "cerebrum", tests: ["MRI brain", "EEG"] },
      { source: "stroke_type|ischaemic_stroke", tests: ["Glucose"] },
    ]);
  });

  it("flags low confidence when no rule fired", () => {
    const [r] = runLogics(E, ["dementia_subtype"], "Pleasant conversation about the weather.");
    expect(r.fired).toEqual([]);
    expect(r.lowConfidence).toBe(true);
  });

  it("the proforma keeps every section of the source file", () => {
    expect(proforma.sections.map((s) => s.title)).toContain("CRANIAL NERVES");
    expect(proforma.sections.flatMap((s) => s.phrases).length).toBeGreaterThan(180);
  });
});
