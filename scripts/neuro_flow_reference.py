"""Python reference for the neurology logic port (parity fixture generator).

Runs flow.py's own functions (hit, rule_engine, toks: copied verbatim below, including the DRUG and
LEAK token filters) on generated sentences and writes the expected outputs for the Jest parity test.

    python scripts/neuro_flow_reference.py <path to medios-neuro-all-latest>

Sentences: for every rule, one matching sample per top-level alternative of its pattern, each placed in a
positive sentence and in negated / other-clause variants; plus every proforma phrase and the localisation
test cases, run through all eight logics. The PMC-Patients and MedQA stems behind case_outputs.csv are
not available offline, so this replaces a replay of those cases.
"""

import json
import math
import re
import sys
from pathlib import Path

import re._constants as C
import re._parser as P

BUNDLE = Path(sys.argv[1])
APP = Path(__file__).resolve().parent.parent
DATA = APP / "src/features/neuro/data"
OUT = APP / "src/features/neuro/__tests__/fixtures/flow_parity.json"

# ---- flow.py, verbatim ----
NEG = re.compile(r'\b(?:no|not|denie[sd]|den(?:y|ied)|without|negative for|absence of|absent|nor|never|neither|ruled out|free of)\b', re.I)


def hit(rx, text):
    """True if the pattern occurs at least once without a negation cue earlier in the same clause."""
    for m in rx.finditer(text):
        s = max(text.rfind('.', 0, m.start()), text.rfind(';', 0, m.start()), text.rfind(' but ', 0, m.start()))
        if not NEG.search(text[s + 1:m.start()]):
            return True
    return False


mine_src = (BUNDLE / "flowchart-logic/code/mine.py").read_text(encoding="utf-8")
STOP = set(mine_src.split("STOP=set('")[1].split("'")[0].split())
DRUG = re.compile(re.search(r"DRUG=re\.compile\(r'(.*?)'\)\n", mine_src).group(1))
flow_src = (BUNDLE / "flowchart-logic/code/flow.py").read_text(encoding="utf-8")
LEAK = re.compile(re.search(r"LEAK=re\.compile\(r'(.*?)'\)\n", flow_src).group(1))


def toks(text):
    w = [x for x in re.findall(r'[a-z][a-z\-]{2,}', text.lower()) if x not in STOP and x != 'dx']
    s = set(w)
    s |= {a + ' ' + b for a, b in zip(w, w[1:])}
    return {t for t in s if not any(DRUG.search(p) or LEAK.search(p) for p in t.split())}


LOGICS = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((DATA / "logic").glob("*.json"))}
MODELS = json.loads((DATA / "models_v2.json").read_text(encoding="utf-8"))
COMP = {k: [(r['id'], re.compile(r['pattern'], re.I), r['harrison_weights']) for r in L['rules']] for k, L in LOGICS.items()}


def rule_engine(task, text):
    sc = {c: 0 for c in LOGICS[task]['classes']}
    fired = []
    for n, rx, w in COMP[task]:
        if hit(rx, text):
            fired.append(n)
            for c, v in w.items():
                sc[c] += v
    return sc, fired


def model_scores(task, text, fired):
    m = MODELS[task]
    ix = {t: i for i, t in enumerate(m['vocab'])}
    feats = toks(text) | {'RULE:' + f for f in fired}
    present = [f for f in feats if f in ix]
    return [m['intercept'][i] + sum(m['coef'][i][ix[f]] for f in present) for i in range(len(m['classes']))]


# ---- sample text generation from a regex ----
def sample(tree):
    out = []
    for op, av in tree:
        if op is C.LITERAL:
            out.append(chr(av))
        elif op is C.NOT_LITERAL:
            out.append('x' if chr(av) != 'x' else 'y')
        elif op is C.ANY:
            out.append('a')
        elif op is C.IN:
            out.append(sample_in(av))
        elif op is C.BRANCH:
            out.append(sample(av[1][0]))
        elif op is C.SUBPATTERN:
            out.append(sample(av[-1]))
        elif op in (C.MAX_REPEAT, C.MIN_REPEAT, getattr(C, 'POSSESSIVE_REPEAT', None)):
            lo, _hi, sub = av
            out.append(sample(sub) * lo)
        elif op in (C.AT, C.ASSERT, C.ASSERT_NOT, C.GROUPREF):
            pass
        elif op is C.ATOMIC_GROUP:
            out.append(sample(av))
        else:
            raise ValueError(f'unsupported regex op {op}')
    return ''.join(out)


def sample_in(items):
    if items and items[0][0] is C.NEGATE:
        banned = {chr(v) for o, v in items[1:] if o is C.LITERAL}
        return next(c for c in 'xyzq' if c not in banned)
    for o, v in items:
        if o is C.LITERAL:
            return chr(v)
        if o is C.RANGE:
            return chr(v[0])
        if o is C.CATEGORY:
            return {C.CATEGORY_DIGIT: '1', C.CATEGORY_SPACE: ' ', C.CATEGORY_WORD: 'a'}.get(v, 'a')
    return 'a'


def samples_for(pattern):
    tree = P.parse(pattern, re.I)
    branches = [tree]
    if len(tree.data) == 1 and tree.data[0][0] is C.BRANCH:
        branches = [P.SubPattern(tree.state, b) for b in tree.data[0][1][1]]
    rx = re.compile(pattern, re.I)
    out = []
    for b in branches[:8]:
        s = sample(b).strip()
        if s and rx.search(f' {s} '):
            out.append(s)
    return out


# ---- corpus ----
cases = []
missing = []
for task, L in LOGICS.items():
    for r in L['rules']:
        ss = samples_for(r['pattern'])
        if not ss:
            missing.append(f'{task}:{r["id"]}')
        for s in ss:
            for t in (
                f'The patient had {s}.',
                f'No {s}.',
                f'Denies fever; {s} on examination.',
                f'There was {s} but no fever.',
                f'There was fever but no {s}.',
                f'She was without {s}, then improved.',
            ):
                cases.append({'logic': task, 'text': t, 'rule': r['id']})

fill = {'[SIDE]': 'right', '[OTHER SIDE]': 'left', '[LEVEL]': 'T10', '[AGE]': '45', '[ROOT]': 'L5'}
proforma = json.loads((DATA / 'proforma.json').read_text(encoding='utf-8'))
texts = []
for sec in proforma['sections']:
    for ph in sec['phrases']:
        for k, v in fill.items():
            ph = ph.replace(k, v)
        texts.append(ph)
texts += [c['text'] for c in json.loads((BUNDLE / 'localisation-proforma/case_tests.json').read_text(encoding='utf-8'))]
for t in texts:
    for task in LOGICS:
        cases.append({'logic': task, 'text': t})

for c in cases:
    sc, fired = rule_engine(c['logic'], c['text'])
    c['fired'] = fired
    c['harrison'] = sc
    c['scores'] = model_scores(c['logic'], c['text'], fired)

OUT.write_text(json.dumps({'generated_from': 'flow.py hit/rule_engine/toks (verbatim)', 'missing_samples': missing, 'cases': cases}), encoding='utf-8')
fired_rules = {(c['logic'], f) for c in cases for f in c['fired']}
total_rules = sum(len(L['rules']) for L in LOGICS.values())
print(f'{len(cases)} cases; rules with a sample: {total_rules - len(missing)}/{total_rules}; rules fired at least once: {len(fired_rules)}/{total_rules}')
if missing:
    print('no sample for:', ', '.join(missing))
