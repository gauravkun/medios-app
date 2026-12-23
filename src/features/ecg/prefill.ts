// Turns the AI's free text into one of the choices on the ECG form. The doctor saves these as confirmed values, so
// nothing is guessed: a text that is doubtful, negative or names more than one rhythm gives "", no choice.

const DOUBT =
  /\b(?:no|non|not|without|absent|cannot|unable|unclear|unknown|possibl[ey]|probabl[ey]|likely|suspect(?:ed)?|suggest\w*|consider|versus|vs|or|may|might|could|appears?|ruled? out|excluded?|indeterminate|differential)\b|\?/;

// The whole wording is needed: "fibrillation" is also ventricular, and a bundle branch block is not an AV block.
const RHYTHMS: [string, RegExp][] = [
  ["Sinus brady", /\bsinus brady(?:cardia)?\b/g],
  ["Sinus tachy", /\bsinus tachy(?:cardia)?\b/g],
  ["Sinus rhythm", /(?<!coronary )\bsinus(?: rhythm\b|\s*$)|\bnsr\b/g],
  ["Atrial fibrillation", /\batrial fibrillation\b|\ba-?fib\b|\baf\b/g],
  ["Atrial flutter", /\batrial flutter\b|\ba-?flutter\b/g],
  ["SVT", /\bsupraventricular tachycardia\b|\bp?svt\b|\bavn?rt\b/g],
  ["VT", /\bventricular tachycardia\b|\bvt\b/g],
  ["Paced", /\bpac(?:ed|ing|emaker spikes?)\b/g],
  ["AV block", /\b(?:av|a-v|atrioventricular|heart) block\b/g],
  ["Junctional", /\bjunctional(?: escape| ectopic)?(?: (?:rhythm|bradycardia|tachycardia)\b|\s*$)/g],
];
const OTHER_RHYTHM = /fib|flutter|tach|brady|sinus|junction|escape|pace|asystol|idioventric|\bvf\b/;

export function rhythmChoice(words: unknown): string {
  let rest = String(words ?? "")
    .toLowerCase()
    .replace(/\bsupra[- ]ventricular/g, "supraventricular");
  if (DOUBT.test(rest)) return "";
  const found = RHYTHMS.filter(([, pattern]) => {
    const before = rest;
    rest = rest.replace(pattern, " ");
    return rest !== before;
  });
  return found.length === 1 && !OTHER_RHYTHM.test(rest) ? found[0][0] : "";
}

export function axisChoice(words: unknown): string {
  const text = String(words ?? "").toLowerCase();
  if (DOUBT.test(text)) return "";
  // The "right superior" or "north-west" axis is the extreme one, not a right axis.
  if (/\b(?:extreme|right superior|north[- ]?west)\b/.test(text)) return "Extreme";
  const found = [
    /\bnormal\b/.test(text) && "Normal",
    /\bleft/.test(text) && "Left axis",
    /\bright/.test(text) && "Right axis",
  ].filter(Boolean);
  return found.length === 1 ? String(found[0]) : "";
}
