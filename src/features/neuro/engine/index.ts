// Neurology engines: pure functions over the bundle data. No UI imports, so they can be unit-tested and
// moved to a worker later. Data is imported lazily (the app bundle does not carry it until first use).
import { makeEngine } from "../data/engine";
import { compileLogic, runLogic, type CompiledLogic, type LogicResult } from "./flow";
import {
  LOGIC_IDS,
  type LocalisationData,
  type LocalisationEngine,
  type LocLevel,
  type Logic,
  type LogicId,
  type Models,
  type Tier1Result,
  type Tier2Result,
} from "./types";

export * from "./types";
export { LOW_CONFIDENCE, type LogicResult } from "./flow";

export type NeuroEngines = {
  loc: LocalisationEngine;
  locData: LocalisationData;
  logics: Record<LogicId, CompiledLogic>;
};

// Metro and Jest wrap JSON in a module object for import(); take the JSON itself.
const json = <T>(m: unknown): T => ((m as { default?: T }).default ?? m) as T;

export function buildEngines(locData: LocalisationData, models: Models, logics: Logic[]): NeuroEngines {
  const compiled = Object.fromEntries(logics.map((l) => [l.id, compileLogic(l, models[l.id], locData.stop)])) as Record<
    LogicId,
    CompiledLogic
  >;
  return { loc: makeEngine(locData), locData, logics: compiled };
}

let enginesPromise: Promise<NeuroEngines> | null = null;
export function loadEngines(): Promise<NeuroEngines> {
  enginesPromise ??= Promise.all([
    import("../data/localisation.json"),
    import("../data/models_v2.json"),
    import("../data/logic/tloc_seizure_vs_syncope.json"),
    import("../data/logic/stroke_type.json"),
    import("../data/logic/headache_primary_vs_secondary.json"),
    import("../data/logic/dementia_subtype.json"),
    import("../data/logic/parkinsonism_cause.json"),
    import("../data/logic/cns_demyelination.json"),
    import("../data/logic/acute_weakness.json"),
    import("../data/logic/myelopathy_cause.json"),
  ])
    .then(([loc, models, ...logics]) =>
      buildEngines(
        json<LocalisationData>(loc),
        json<Models>(models),
        logics.map((l) => json<Logic>(l)),
      ),
    )
    .catch((e) => {
      enginesPromise = null; // allow a retry after a failed chunk load
      throw e;
    });
  return enginesPromise;
}

// ---- Localisation ----
export type LocalisationResult = Tier1Result & { sub: Tier2Result; tests: string[]; lowConfidence: boolean };

export function localise(e: NeuroEngines, text: string): LocalisationResult {
  const t1 = e.loc.tier1(text);
  const top = t1.probs[0].level;
  return {
    ...t1,
    sub: e.loc.tier2(top, text),
    tests: e.locData.tests[top] ?? [],
    // Same rule as the reference page (index.html): under 50% or no supporting finding.
    lowConfidence: t1.probs[0].prob < 0.5 || t1.why.length === 0,
  };
}

// ---- Diagnostic logics ----
export function runLogics(e: NeuroEngines, ids: LogicId[], text: string): LogicResult[] {
  return ids.map((id) => runLogic(e.logics[id], text));
}

// Keyword triggers that suggest which logics are relevant. Suggestions only: the doctor can always
// add or remove any logic by hand.
const TRIGGERS: Record<LogicId, RegExp> = {
  tloc_seizure_vs_syncope:
    /faint|syncop|collaps|black ?out|loss of consciousness|lost consciousness|passed out|seizure|convuls|\bfits?\b|epilep/i,
  stroke_type:
    /stroke|hemipar|hemipleg|facial droop|aphasi|dysarthri|slurred speech|sided weakness|sudden (?:onset )?(?:weakness|numbness)|thunderclap/i,
  headache_primary_vs_secondary: /headache|migraine|head pain|cephalg/i,
  dementia_subtype: /memory|forget|dementia|cognitive|personality change|behaviou?r change|hallucinat/i,
  parkinsonism_cause: /parkinson|tremor|rigid|bradykines|shuffl|slowness of movement|masked face|falls backward/i,
  cns_demyelination:
    /optic neuritis|visual loss|blurred vision|demyelin|multiple sclerosis|relaps|internuclear|lhermitte/i,
  acute_weakness: /weakness|paraly|ptosis|diplopia|double vision|dysphagia|areflex|ascending|fatigab/i,
  myelopathy_cause: /parapar|parapleg|sensory level|both legs|urinary retention|bladder|spastic|myelo|cord/i,
};

export function suggestLogics(text: string): LogicId[] {
  return LOGIC_IDS.filter((id) => TRIGGERS[id].test(text));
}

// ---- Next tests ----
export type TestGroup = { source: string; tests: string[] };

/**
 * Merge the localisation tests for the top level and each logic's tests for its top diagnosis, grouped
 * by who suggested them; a test already listed in an earlier group is not repeated.
 */
export function mergeNextTests(
  loc: { level: LocLevel; tests: string[] } | null,
  logics: { logic: string; dx: string; tests: string[] }[],
): TestGroup[] {
  const seen = new Set<string>();
  const groups: TestGroup[] = [];
  const add = (source: string, tests: string[]) => {
    const fresh = tests.filter((t) => {
      const k = t.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (fresh.length) groups.push({ source, tests: fresh });
  };
  if (loc) add(loc.level, loc.tests);
  for (const l of logics) add(`${l.logic}|${l.dx}`, l.tests);
  return groups;
}
