// Types for the neurology bundle files in src/features/neuro/data (shapes as shipped; see manifest.json).

// ---- Localisation engine (data/localisation.json + data/engine.js) ----
export type LocLevel =
  "cerebrum" | "brainstem" | "spinal_cord" | "spinal_roots" | "peripheral_nerve" | "neuromuscular_junction" | "muscle";

export type LocalisationData = {
  levels: LocLevel[];
  stop: string[];
  /** Tier-1 finding name -> regex source (matched against lower-cased text). */
  R: Record<string, string>;
  vocab: string[];
  coef: number[][];
  intercept: number[];
  subs: Record<LocLevel, string[]>;
  /** Sub-site -> [regex source, weight][]. */
  RU: Record<string, [string, number][]>;
  tests: Record<LocLevel, string[]>;
};

export type Tier1Result = {
  probs: { level: LocLevel; prob: number }[];
  why: { marker: string; weight: number }[];
  against: { marker: string; weight: number }[];
  nMarkers: number;
};

export type Tier2Result = { sub: string | "no_call" | null; scores: { sub: string; score: number }[] };

export type LocalisationEngine = {
  findings(text: string): Set<string>;
  feats(text: string): Set<string>;
  tier1(text: string): Tier1Result;
  tier2(level: LocLevel, text: string): Tier2Result;
};

// ---- Diagnostic logics (data/logic/*.json + data/models_v2.json) ----
export const LOGIC_IDS = [
  "tloc_seizure_vs_syncope",
  "stroke_type",
  "headache_primary_vs_secondary",
  "dementia_subtype",
  "parkinsonism_cause",
  "cns_demyelination",
  "acute_weakness",
  "myelopathy_cause",
] as const;
export type LogicId = (typeof LOGIC_IDS)[number];

export type ClassMetrics = {
  n: number;
  TP: number;
  FP: number;
  FN: number;
  TN: number;
  sensitivity: number | null;
  specificity: number | null;
  PPV: number | null;
  NPV: number | null;
  sens_CI95?: [number, number] | null;
  spec_CI95?: [number, number] | null;
  PPV_CI95?: [number, number] | null;
  NPV_CI95?: [number, number] | null;
};

export type EvalSet = {
  n: number;
  no_call: number;
  accuracy: number | null;
  macro_sensitivity?: number | null;
  classes: Record<string, ClassMetrics>;
};

export type LogicRule = {
  id: string;
  pattern: string;
  harrison_weights: Record<string, number>;
  fitted_weights: Record<string, number>;
  performance: Record<string, unknown>[];
};

export type Logic = {
  id: LogicId;
  title: string;
  source: string;
  input: string;
  classes: Record<string, { next_tests: string[]; label_pattern_used_for_testing?: string }>;
  rules: LogicRule[];
  decision: string;
  test_results: {
    title: string;
    source: string;
    n_train: number;
    train_counts: Record<string, number>;
    n_mined_markers: number;
    v1_harrison_rules: Record<string, EvalSet>;
    v1b_harrison_rules_reweighted: Record<string, EvalSet>;
    v2_data_tuned: { pmc_heldout: EvalSet; medqa?: EvalSet };
  };
  top_mined_markers: Record<string, unknown>;
};

export type LogicModel = { classes: string[]; vocab: string[]; coef: number[][]; intercept: number[] };
export type Models = Record<LogicId, LogicModel>;

// ---- Knowledge base (data/kb.json) ----
export type Provenance = "harrison_text" | "harrison_text_partly_completed_from_standard_sources";

export type TableBlock = {
  type: "table";
  id?: string;
  title?: string;
  columns: string[];
  rows: Record<string, string>[];
  note?: string;
  provenance?: Provenance;
  harrison_refs?: string[];
};
export type ParagraphBlock = { type: "paragraph"; text: string };
export type ListBlock = { type: "list"; ordered: boolean; items: string[] };
export type KbBlock = TableBlock | ParagraphBlock | ListBlock;

export type KbSection = { id: string; title: string; harrison_refs?: string[]; blocks: KbBlock[] };

export type KbChapter = {
  id: string;
  chapter: number;
  title: string;
  source: { book: string; part: string; section: string; book_pages: string };
  detail_level: string;
  summary: string;
  stats: { sections: number; tables: number; table_rows: number; quick_revision_items: number };
  sections: KbSection[];
  quick_revision: { question: string; answer: string }[];
};

export type KnowledgeBase = {
  meta: Record<string, unknown> & { provenance_rule?: string };
  index: { id: string; chapter: number; title: string; file: string }[];
  exam: { id: string; title: string; provenance: string; summary: string; sections: KbSection[] };
  modules: Record<string, unknown>[];
  chapters: KbChapter[];
};

// ---- Proforma (data/proforma.json, built from localisation_proforma_v2_1.txt) ----
export type Proforma = { source: string; sections: { title: string; phrases: string[] }[] };
