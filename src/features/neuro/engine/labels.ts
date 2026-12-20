// Display names (British spelling). Keys are the ids used in the data files.
import type { LocLevel, LogicId } from "./types";

export const LEVEL_NAMES: Record<LocLevel, string> = {
  cerebrum: "Cerebrum",
  brainstem: "Brainstem",
  spinal_cord: "Spinal cord",
  spinal_roots: "Spinal roots",
  peripheral_nerve: "Peripheral nerve",
  neuromuscular_junction: "Neuromuscular junction",
  muscle: "Muscle",
};

export const LOGIC_NAMES: Record<LogicId, { title: string; short: string }> = {
  tloc_seizure_vs_syncope: { title: "Transient loss of consciousness", short: "Seizure or syncope" },
  stroke_type: { title: "Acute stroke syndrome", short: "Stroke type" },
  headache_primary_vs_secondary: { title: "Headache", short: "Primary or secondary" },
  dementia_subtype: { title: "Dementia", short: "Which syndrome" },
  parkinsonism_cause: { title: "Parkinsonism", short: "Parkinson disease or other cause" },
  cns_demyelination: { title: "CNS demyelination", short: "MS, NMOSD, MOGAD or ADEM" },
  acute_weakness: { title: "Acute generalised weakness", short: "GBS, myasthenia and others" },
  myelopathy_cause: { title: "Acute or subacute myelopathy", short: "Which cause" },
};

const ACRONYMS = /\b(aca|mca|pca|als|gbs|mg|lems|ms|nmosd|mogad|adem|icp|sah|ich|cns|ck|ct|mri|ecg|eeg|csf|sle)\b/gi;

/** "intracerebral_haemorrhage" -> "Intracerebral haemorrhage"; keeps clinical acronyms upper-case. */
export function prettyId(id: string): string {
  const s = id
    .replace(/^RULE:/, "")
    .replace(/_/g, " ")
    .replace(ACRONYMS, (m) => m.toUpperCase());
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Sub-site names as the reference page shows them: C5, L4, T1, S1 upper-case. */
export function subName(sub: string): string {
  return prettyId(sub)
    .replace(/\bc(\d)/gi, "C$1")
    .replace(/\bt1\b/gi, "T1")
    .replace(/\bl(\d)/gi, "L$1")
    .replace(/\bs1\b/gi, "S1");
}
