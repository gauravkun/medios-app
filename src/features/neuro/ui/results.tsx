import { Text, View } from "react-native";

import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import type { LocalisationResult, LogicResult, LogicId, TestGroup } from "../engine";
import { LEVEL_NAMES, LOGIC_NAMES, prettyId, subName } from "../engine/labels";
import { Notice, ProbBar, ResultCard, Tag } from "./common";

/** Shown above every stroke result: bedside accuracy is about 59%, so imaging comes first. */
export const CT_FIRST =
  "Non-contrast CT head first: bedside features cannot reliably separate infarct from haemorrhage.";

function Chips({ items, tone }: { items: string[]; tone: "positive" | "negative" | "ask" | "neutral" }) {
  const styles = useStyles();
  return (
    <View style={styles.chips}>
      {items.map((i) => (
        <Tag key={i} label={i} tone={tone} />
      ))}
    </View>
  );
}

function Label({ children }: { children: string }) {
  const styles = useStyles();
  return <Text style={styles.label}>{children}</Text>;
}

export function LocalisationPanel({ r }: { r: LocalisationResult }) {
  const styles = useStyles();
  const top = r.probs[0];
  const sub = r.sub.sub && r.sub.sub !== "no_call" ? subName(r.sub.sub) : null;
  return (
    <ResultCard
      title="Localisation"
      subtitle="Where is the lesion? Level, then sub-site."
      evidence="localisation"
      testID="neuro-localisation"
    >
      {r.lowConfidence ? (
        <Notice>
          Not enough findings for a firm level. Add more of the examination: side, face involvement, reflexes, sensory
          pattern and sphincters.
        </Notice>
      ) : null}
      <View>
        {r.probs.map((p, i) => (
          <ProbBar key={p.level} label={LEVEL_NAMES[p.level]} prob={p.prob} top={i === 0} />
        ))}
      </View>
      <Text style={styles.body}>
        Sub-site in {LEVEL_NAMES[top.level].toLowerCase()}:{" "}
        {sub ? (
          <Text style={styles.strong}>{sub}</Text>
        ) : (
          <Text style={styles.muted}>no call (not enough detail to separate the sub-sites)</Text>
        )}
      </Text>
      {r.why.length ? (
        <>
          <Label>Findings used</Label>
          <Chips items={r.why.map((w) => prettyId(w.marker))} tone="positive" />
        </>
      ) : null}
      {r.against.length ? (
        <>
          <Label>Findings against</Label>
          <Chips items={r.against.map((w) => prettyId(w.marker))} tone="negative" />
        </>
      ) : null}
    </ResultCard>
  );
}

/** How many unfired rules to offer as questions. */
const ASK = 6;

export function LogicPanel({ r }: { r: LogicResult }) {
  const styles = useStyles();
  const id = r.id as LogicId;
  const names = LOGIC_NAMES[id];
  const harrisonPresent = r.ranked.filter((d) => d.harrison > 0);
  return (
    <ResultCard title={names.title} subtitle={names.short} evidence={id} testID={`neuro-logic-${id}`}>
      {id === "stroke_type" ? <Notice tone="error">{CT_FIRST}</Notice> : null}
      {r.lowConfidence ? (
        <>
          <Notice>
            Not enough findings.{" "}
            {r.fired.length === 0 ? "No Harrison finding was recognised." : "No diagnosis reaches 50%."} Ask about the
            findings below before relying on this logic.
          </Notice>
          <Label>Questions to ask</Label>
          <Chips items={r.unfired.slice(0, ASK * 2).map((u) => `${prettyId(u.id)}?`)} tone="ask" />
        </>
      ) : (
        <>
          <View>
            {r.ranked.map((d, i) => (
              <ProbBar key={d.dx} label={prettyId(d.dx)} prob={d.prob} top={i === 0} />
            ))}
          </View>
          <Label>Harrison findings present</Label>
          <Chips items={r.fired.map(prettyId)} tone="positive" />
          {harrisonPresent.length ? (
            <Text style={styles.muted}>
              Harrison score: {harrisonPresent.map((d) => `${prettyId(d.dx)} ${d.harrison}`).join(" · ")}
            </Text>
          ) : null}
          {r.unfired.length ? (
            <>
              <Label>Not found: ask about</Label>
              <Chips items={r.unfired.slice(0, ASK).map((u) => prettyId(u.id))} tone="ask" />
            </>
          ) : null}
        </>
      )}
    </ResultCard>
  );
}

export function NextTestsPanel({ groups, stroke }: { groups: TestGroup[]; stroke: boolean }) {
  const styles = useStyles();
  const sourceName = (source: string) => {
    if (source in LEVEL_NAMES) return `Localisation: ${LEVEL_NAMES[source as keyof typeof LEVEL_NAMES]}`;
    const [logic, dx] = source.split("|");
    return `${LOGIC_NAMES[logic as LogicId]?.title ?? prettyId(logic)}: ${prettyId(dx)}`;
  };
  return (
    <ResultCard title="Next tests" subtitle="Grouped by the result that suggested them" testID="neuro-next-tests">
      {stroke ? <Notice tone="error">{CT_FIRST}</Notice> : null}
      {groups.length === 0 ? (
        <Text style={styles.muted}>Tests appear once there is a localisation or a confident diagnosis.</Text>
      ) : (
        groups.map((g) => (
          <View key={g.source} style={{ gap: 4 }}>
            <Label>{sourceName(g.source)}</Label>
            {g.tests.map((t) => (
              <Text key={t} style={styles.body}>
                {"\u2022"} {t}
              </Text>
            ))}
          </View>
        ))
      )}
    </ResultCard>
  );
}

const useStyles = makeStyles((colors) => ({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  label: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontWeight: "700", marginTop: spacing.xs },
  body: { color: colors.onSurface, fontSize: fs.base, lineHeight: 21 },
  strong: { fontWeight: "700" },
  muted: { color: colors.muted, fontSize: fs.sm },
}));
