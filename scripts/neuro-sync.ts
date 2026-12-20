// Copy the validated neurology bundle into the app, unchanged.
//   bun scripts/neuro-sync.ts <path to medios-neuro-all-latest>
// Engine, data and model files are copied byte for byte (their rules, weights and thresholds were
// validated as they are). The proforma .txt is only split into sections and lines; no wording changes.
// A manifest with SHA-256 checksums records exactly what was copied.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const src = process.argv[2];
if (!src) throw new Error("Usage: bun scripts/neuro-sync.ts <path to medios-neuro-all-latest>");

const DATA = "src/features/neuro/data";
const FIXTURES = "src/features/neuro/__tests__/fixtures";
mkdirSync(join(DATA, "logic"), { recursive: true });
mkdirSync(FIXTURES, { recursive: true });

const manifest: Record<string, { from: string; sha256: string }> = {};
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
function copy(from: string, to: string) {
  copyFileSync(join(src, from), to);
  manifest[to] = { from, sha256: sha(to) };
}

copy("localisation-app/engine.js", join(DATA, "engine.js"));
copy("localisation-app/data.json", join(DATA, "localisation.json"));
copy("flowchart-logic/models_v2.json", join(DATA, "models_v2.json"));
copy("neurology-kb/medios-neurology-kb.json", join(DATA, "kb.json"));
copy("localisation-engine-v2/v2_1/tier1_metrics_v2_vs_v2_1.json", join(DATA, "localisation_metrics.json"));
for (const f of readdirSync(join(src, "flowchart-logic/logic")).filter((f) => f.endsWith(".json"))) {
  copy(`flowchart-logic/logic/${f}`, join(DATA, "logic", f));
}
copy("localisation-proforma/case_tests.json", join(FIXTURES, "case_tests.json"));
copy("localisation-proforma/phrase_tests.json", join(FIXTURES, "phrase_tests.json"));
copy("flowchart-logic/case_outputs.csv", join(FIXTURES, "case_outputs.csv"));

// Proforma: "== TITLE ==" starts a section; every other non-empty line is one phrase, kept verbatim.
const proformaFile = "localisation-proforma/localisation_proforma_v2_1.txt";
const lines = readFileSync(join(src, proformaFile), "utf8").split(/\r?\n/);
const sections: { title: string; phrases: string[] }[] = [{ title: "PATIENT", phrases: [] }];
for (const line of lines.map((l) => l.trim()).filter(Boolean)) {
  const head = /^== (.+) ==$/.exec(line);
  if (head) sections.push({ title: head[1], phrases: [] });
  else sections[sections.length - 1].phrases.push(line);
}
const proformaOut = join(DATA, "proforma.json");
writeFileSync(proformaOut, JSON.stringify({ source: basename(proformaFile), sections }, null, 2) + "\n");
manifest[proformaOut] = { from: `${proformaFile} (split into sections, wording unchanged)`, sha256: sha(proformaOut) };

writeFileSync(join(DATA, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`Copied ${Object.keys(manifest).length} files into ${DATA} and ${FIXTURES}`);
