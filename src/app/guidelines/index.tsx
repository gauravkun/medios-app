import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { uploadForm } from "@/lib/upload";
import { Icon } from "@/components/Icon";
import { AppHeader, Badge, Button, Card, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { KStatus } from "@/features/knowledge";

export default function Guidelines() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { presentation } = useLocalSearchParams<{ presentation?: string }>();
  const [onlyPres, setOnlyPres] = useState(true);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ov = useQuery({
    queryKey: ["gl"],
    queryFn: () => apiFetch<any>("/clinical/guidelines"),
    refetchInterval: 8000,
  });
  const org = useQuery({ queryKey: ["org"], queryFn: () => apiFetch<any>("/clinical/orgs/me") });
  const srcs = useQuery({
    queryKey: ["gl-srcs"],
    queryFn: () => apiFetch<any>("/clinical/guidelines/chief/sources"),
    refetchInterval: 8000,
  });
  const hdocs = useQuery({
    enabled: !!org.data?.org,
    queryKey: ["gl-hdocs"],
    queryFn: () => apiFetch<any>("/clinical/guidelines/hospital/documents"),
    refetchInterval: 6000,
  });
  const job = useQuery({
    enabled: !!jobId,
    queryKey: ["gl-job", jobId],
    queryFn: () => apiFetch<any>(`/clinical/guidelines/jobs/${jobId}`),
    refetchInterval: (q: any) => (q.state.data?.status === "running" ? 3000 : false),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["gl"] });
    qc.invalidateQueries({ queryKey: ["org"] });
    qc.invalidateQueries({ queryKey: ["gl-hdocs"] });
  };
  const call = useMutation({
    mutationFn: ({ path, body }: any) => apiFetch<any>(path, { method: "POST", body: body || {} }),
    onSuccess: (d: any) => {
      if (d?.kind) setJobId(d.id);
      refresh();
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const upload = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: [
        "application/pdf",
        "text/plain",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setBusy(true);
    try {
      await uploadForm(
        "/clinical/guidelines/hospital/documents",
        { uri: a.uri, name: a.name, file: a.file },
        { title: a.name.replace(/\.[a-z]+$/i, "") },
      );
      toast.show("Uploaded — reading the guideline", "success");
      refresh();
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  if (ov.isError)
    return (
      <View style={styles.c}>
        <AppHeader title="Treatment guidelines" onBack={() => router.back()} />
        <Text style={[styles.note, { padding: spacing.lg }]}>{(ov.error as any).message}</Text>
      </View>
    );
  if (ov.isLoading || org.isLoading || !ov.data)
    return (
      <View style={styles.c}>
        <AppHeader title="Treatment guidelines" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  const d = ov.data;
  const o = org.data?.org;
  const icmr = d.icmr_document;
  return (
    <View style={styles.c}>
      <AppHeader
        title="Treatment guidelines"
        subtitle={o ? `National + ${o.name}` : "National chief guidelines"}
        onBack={() => router.back()}
        testID="gl-header"
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
      >
        <Text style={styles.note}>
          Guideline text with page citations. The treating doctor decides — nothing is prescribed automatically.
        </Text>

        <Card style={{ gap: spacing.sm }} testID="gl-icmr-card">
          <View style={styles.row}>
            <Icon name="award" size={18} color={colors.info} />
            <Text style={styles.h}>National chief guidelines</Text>
          </View>
          <Text style={styles.muted}>
            ICMR leads for common infections; NTEP leads for TB; NCVBDC leads for its vector-borne diseases.
          </Text>
          {(srcs.data?.items || []).map((s: any) => (
            <View key={s.key} style={styles.doc} testID={`gl-src-${s.key}`}>
              <View style={styles.wrap}>
                <Badge label={s.label} tone="info" />
                <Text style={styles.h2}>
                  {s.title} ({s.year})
                </Text>
              </View>
              <Text style={styles.muted}>
                {s.document
                  ? `${s.document.processing_status}${s.document.extraction ? ` · ${s.document.extraction.page_count} pages` : ""}`
                  : "Not downloaded yet"}{" "}
                · {s.syndromes.length} syndrome{s.syndromes.length === 1 ? "" : "s"}
              </Text>
              {d.can_review && !s.document ? (
                <Button
                  title={`Download ${s.label} guideline`}
                  icon="download"
                  variant="secondary"
                  loading={call.isPending}
                  onPress={() =>
                    call.mutate({ path: "/clinical/guidelines/chief/bootstrap", body: { source_key: s.key } })
                  }
                  testID={`gl-bootstrap-${s.key}`}
                />
              ) : null}
            </View>
          ))}
          {d.can_review && icmr && ["extracted", "indexed"].includes(icmr.processing_status) ? (
            <Button
              title="Build / rebuild logic maps (AI)"
              icon="cpu"
              variant="secondary"
              loading={call.isPending}
              onPress={() => call.mutate({ path: "/clinical/guidelines/chief/generate" })}
              testID="gl-generate"
            />
          ) : null}
          {d.can_review && d.items.some((s: any) => s.chief?.status === "awaiting_review") ? (
            <Button
              title="Approve all logic awaiting review"
              icon="check-circle"
              variant="secondary"
              loading={call.isPending}
              onPress={() => call.mutate({ path: "/clinical/guidelines/chief/approve-all", body: { comment: "" } })}
              testID="gl-approve-all"
            />
          ) : null}
        </Card>

        {job.data ? (
          <Card style={{ gap: 4 }} testID="gl-job">
            <Text style={styles.h2}>
              {job.data.kind === "chief_generate" ? "Building logic maps" : "Comparing with national guidelines"} —{" "}
              {job.data.status}
            </Text>
            {job.data.progress.map((p: any, i: number) => (
              <Text key={i} style={styles.muted}>
                {p.syndrome}: {p.result}
                {p.dropped_unverified ? ` (${p.dropped_unverified} unverifiable items dropped)` : ""}
              </Text>
            ))}
          </Card>
        ) : null}

        <Card style={{ gap: spacing.sm }} testID="gl-hospital-card">
          <View style={styles.row}>
            <Icon name="home" size={18} color={colors.info} />
            <Text style={styles.h}>{"Your hospital's guidelines"}</Text>
          </View>
          {!o ? (
            <>
              <Text style={styles.body}>
                Join or create your hospital so its own treatment guidelines apply to all its doctors.
              </Text>
              <Field label="Hospital name" value={name} onChangeText={setName} testID="gl-org-name" />
              <Button
                title="Create hospital"
                disabled={name.trim().length < 2}
                onPress={() => call.mutate({ path: "/clinical/orgs", body: { name: name.trim() } })}
                testID="gl-org-create"
              />
              <Field
                label="…or invite code"
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
                testID="gl-org-code"
              />
              <Button
                title="Join hospital"
                variant="secondary"
                disabled={code.trim().length < 4}
                onPress={() => call.mutate({ path: "/clinical/orgs/join", body: { code: code.trim() } })}
                testID="gl-org-join"
              />
            </>
          ) : (
            <>
              <Text style={styles.body}>
                {o.name}
                {org.data.is_org_admin ? ` · invite code ${o.invite_code}` : ""} · {org.data.members.length} member(s)
              </Text>
              {org.data.is_org_admin ? (
                <Button
                  title="Upload hospital guideline"
                  icon="upload"
                  loading={busy}
                  onPress={upload}
                  testID="gl-upload"
                />
              ) : null}
              {(hdocs.data?.items || []).map((h: any) => (
                <View key={h.id} style={styles.doc}>
                  <Text style={styles.h2}>{h.title}</Text>
                  <Text style={[styles.muted, h.processing_status === "failed" && { color: colors.error }]}>
                    {h.processing_status}
                    {h.extraction ? ` · ${h.extraction.page_count} pages` : ""}
                    {h.extraction_error ? ` · ${h.extraction_error}` : ""}
                  </Text>
                  {org.data.is_org_admin && ["extracted", "indexed"].includes(h.processing_status) ? (
                    <Button
                      title="Compare with national guidelines (AI)"
                      icon="git-pull-request"
                      variant="secondary"
                      onPress={() =>
                        call.mutate({ path: "/clinical/guidelines/hospital/compare", body: { document_id: h.id } })
                      }
                      testID={`gl-compare-${h.id}`}
                    />
                  ) : null}
                </View>
              ))}
            </>
          )}
        </Card>

        <Text style={styles.section}>Syndromes</Text>
        {presentation ? (
          <Pressable onPress={() => setOnlyPres(!onlyPres)} testID="gl-pres-filter">
            <Text style={styles.link}>
              {onlyPres
                ? `Showing syndromes linked to “${presentation.replace(/_/g, " ")}” · show all`
                : "Showing all syndromes · filter to this presentation"}
            </Text>
          </Pressable>
        ) : null}
        <Text style={styles.muted}>Page numbers (p.) are PDF page numbers of the source document.</Text>
        {d.items
          .filter((s: any) => !presentation || !onlyPres || s.presentations.includes(presentation))
          .map((s: any) => (
            <Pressable
              key={s.key}
              onPress={() => router.push({ pathname: "/guidelines/[key]", params: { key: s.key } })}
              testID={`gl-syn-${s.key}`}
            >
              <Card style={{ gap: 6 }}>
                <View style={styles.row}>
                  <Text style={styles.title}>{s.title}</Text>
                  <Icon name="chevron-right" size={18} color={colors.muted} />
                </View>
                <View style={styles.wrap}>
                  {s.chief ? (
                    <View style={styles.wrap}>
                      <Text style={styles.muted}>
                        {s.chief_label} v{s.chief.version}
                      </Text>
                      <KStatus status={s.chief.status} />
                    </View>
                  ) : (
                    <Text style={styles.muted}>
                      {d.can_review ? `${s.chief_label} logic not built` : `No approved ${s.chief_label} logic yet`}
                    </Text>
                  )}
                  {s.hospital ? <Badge label={`Hospital v${s.hospital.version}`} tone="info" /> : null}
                  {s.open_differences ? (
                    <Badge
                      label={`${s.open_differences} comparison${s.open_differences === 1 ? "" : "s"} to review`}
                      tone="warning"
                    />
                  ) : null}
                </View>
              </Card>
            </Pressable>
          ))}
        <Text style={styles.muted}>{d.chest_pain_note}</Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h: { flex: 1, color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  h2: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  title: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  section: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "800", marginTop: spacing.sm },
  body: { color: colors.onSurfaceSecondary, fontSize: fs.sm, lineHeight: 19 },
  note: { color: colors.warning, fontSize: fs.sm, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: fs.sm },
  link: { color: colors.info, fontSize: fs.sm, fontWeight: "700", paddingVertical: 14, minHeight: 44 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  doc: { gap: 6, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider },
}));
