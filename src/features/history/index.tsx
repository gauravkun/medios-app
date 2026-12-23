// Shared helpers for the Structured History workflow (Part 3).
import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/toast";
import {
  currentSession,
  dropUnsaved,
  keepUnsaved,
  takeUnsaved,
  unsavedChanged,
  type Section,
  type Unsaved,
} from "./saves";

export type RespState = "positive" | "negative" | "unknown" | "not_assessed" | "not_applicable" | "unable_to_obtain";

// Labels are explicit so "unknown" / "not assessed" are never read as "no".
export const STATES: { key: RespState; label: string; short: string }[] = [
  { key: "positive", label: "Yes / present", short: "Yes" },
  { key: "negative", label: "No / absent", short: "No" },
  { key: "unknown", label: "Unknown", short: "Unknown" },
  { key: "not_assessed", label: "Not assessed", short: "Not asked" },
  { key: "not_applicable", label: "Not applicable", short: "N/A" },
  { key: "unable_to_obtain", label: "Unable to obtain", short: "Unable" },
];
export const stateLabel = (s?: string) => STATES.find((x) => x.key === s)?.label || "No response";

export const SETTINGS = ["OPD", "ER", "Ward", "ICU", "Telemedicine", "Home visit"];

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  in_progress: "In progress",
  completed: "Completed",
  closed: "Closed",
};
export const statusTone = (s: string): any =>
  s === "completed" ? "success" : s === "closed" ? "neutral" : s === "in_progress" ? "info" : "warning";

export function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export type SaveState = "idle" | "saving" | "saved" | "error";

export function SaveStatus({ state, onRetry }: { state: SaveState; onRetry?: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (state === "idle") return null;
  if (state === "saving")
    return (
      <View style={styles.row} testID="save-status-saving">
        <ActivityIndicator size="small" color={colors.muted} />
        <Text style={styles.muted}>Saving…</Text>
      </View>
    );
  if (state === "saved")
    return (
      <View style={styles.row} testID="save-status-saved">
        <Icon name="check-circle" size={14} color={colors.success} />
        <Text style={[styles.muted, { color: colors.success }]}>Saved</Text>
      </View>
    );
  return (
    <Pressable
      style={styles.row}
      onPress={onRetry}
      disabled={!onRetry}
      hitSlop={12}
      accessibilityRole={onRetry ? "button" : "alert"}
      testID="save-status-error"
    >
      <Icon name="alert-circle" size={14} color={colors.error} />
      <Text style={[styles.muted, { color: colors.error }]}>{onRetry ? "Not saved — tap to retry" : "Not saved"}</Text>
    </Pressable>
  );
}

/**
 * Debounced autosave of one record. Only the newest value is sent and saves never overlap, so an older one cannot land
 * last. A failed value is kept and `flush` sends it again. Nothing is sent while `locked`.
 * With `section`, leaving the screen saves at once, and what could not be saved is given back by `restore` once the
 * record is `ready` on the next visit (false: it no longer fits the record). `lost` is a change that was refused by the lock or by a change made elsewhere:
 * the record may have moved on since, so it is only shown and never sent again by itself. It stays kept, and the
 * encounter names it, until the next `schedule` is saved, the doctor discards it on the encounter screen, or the screen
 * finds that it is stored after all and calls `dismiss`.
 */
export function useAutosave<T>(
  send: (value: T) => Promise<void>,
  delay: number,
  locked: boolean,
  section?: Section & { ready: boolean; restore: (value: T) => boolean | void },
) {
  const toast = useToast();
  const [state, setState] = useState<SaveState>("idle");
  const [lost, setLost] = useState<{ value: T } | null>(null);
  const [session] = useState(currentSession);
  const unsaved = useRef<Unsaved<T> | null>(null);
  const aside = useRef<Unsaved<T> | null>(null); // the change that `lost` shows; the screen itself shows the saved version
  const running = useRef<Promise<boolean> | null>(null);
  // Not cancelled on unmount: a change made just before leaving the screen is still saved.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lockedNow = useRef(locked);

  const drop = (change: Unsaved<T>) => {
    if (unsaved.current === change) unsaved.current = null;
    dropUnsaved(change);
  };
  const refuse = (change: Unsaved<T>) => {
    change.failed = change.refused = true;
    unsavedChanged();
  };
  const keep = (value: T, refused: boolean) => {
    const where = section ?? { record: "", label: "", href: "/" as const };
    const send = () => newest.current();
    const change: Unsaved<T> = { ...where, value, send, open: true, failed: refused, refused };
    unsaved.current = change;
    if (section) keepUnsaved(change);
    return change;
  };
  const setAside = (change: Unsaved<T>) => {
    aside.current = change;
    setLost({ value: change.value });
    setState("idle");
  };

  useEffect(() => {
    lockedNow.current = locked;
    const change = unsaved.current;
    if (locked) {
      clearTimeout(timer.current);
      if (change && !running.current) refuse(change); // a running save may still have made it
    } else if (change?.refused) {
      // An addendum was started, and the record may have been changed under it.
      setAside(change);
    }
  }, [locked]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendAll = async () => {
    try {
      while (unsaved.current) {
        if (session !== currentSession()) return false;
        const next = unsaved.current;
        await send(next.value);
        drop(next);
      }
      setState("saved");
      return true;
    } catch (e: any) {
      if (unsaved.current) {
        unsaved.current.failed = true;
        unsaved.current.refused = e?.status === 409 || lockedNow.current;
        unsavedChanged();
      }
      setState("error");
      // Only API errors have a status; their text is meant for the doctor.
      const reason = typeof e?.status === "number" ? e.message : "Check your connection and try again.";
      // Signed out: the sign-in page says enough, and the next doctor must not read it.
      if (e?.status !== 401 && session === currentSession()) toast.show(`Not saved. ${reason}`, "error");
      return false;
    } finally {
      running.current = null;
    }
  };

  /** Sends what is not saved yet; false when it could not be saved. */
  const flush = async () => {
    clearTimeout(timer.current);
    if (!unsaved.current || unsaved.current === aside.current) return true;
    if (locked) return false;
    setState("saving");
    running.current ??= sendAll();
    return running.current;
  };

  const newest = useRef(flush);
  useEffect(() => {
    newest.current = flush;
  });
  useEffect(
    () => () => {
      const change = unsaved.current;
      if (!section || !change) return;
      change.open = false;
      if (!change.refused) newest.current();
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const schedule = (value: T) => {
    keep(value, false);
    setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => newest.current(), delay);
  };

  /** Replaces the kept value of a refused change, for example while the doctor compares two versions. Sends nothing. */
  const amend = (value: T) => {
    if (unsaved.current?.refused) unsaved.current.value = value;
  };

  /** Lets go of the change that `lost` shows, as long as `value` is what is kept of it. Sends nothing. */
  const dismiss = (value: T) => {
    const change = aside.current;
    if (!change || change.value !== value) return;
    drop(change);
    setLost(null);
  };

  useEffect(() => {
    if (!section?.ready) return;
    const [left] = takeUnsaved<T>(section.record, true);
    if (!left) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- kept outside React while this screen was closed
    if (left.refused || locked || section.restore(left.value) === false) setAside(keep(left.value, true));
    else schedule(left.value);
  }, [section?.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // A change that was still waiting when the lock arrived will not be sent, so do not show it as saving.
  const shown: SaveState = locked && state === "saving" ? "error" : state;
  return { state: shown, schedule, flush, amend, dismiss, lost };
}

/**
 * Shown when the lock arrived before the doctor's last change was saved. `text` is for input that is now hidden;
 * `again` is for a change that is no longer on screen and cannot be shown as text.
 */
export function UnsavedNotice({ text, again }: { text?: string; again?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.note} testID="unsaved-notice" accessibilityRole="alert">
      <Icon name="alert-circle" size={14} color={colors.error} />
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Text style={styles.unsavedHint}>
          Your last change was not saved before the encounter was locked.{" "}
          {again ? "Check this section and enter it again if you still need it." : "Copy it if you still need it."}
        </Text>
        {text ? (
          <Text style={styles.unsaved} selectable>
            {text}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function ProgressBar({ value, total }: { value: number; total: number }) {
  const styles = useStyles();
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <View style={styles.track} accessibilityLabel={`${value} of ${total} answered`}>
      <View style={[styles.fill, { width: `${pct}%` }]} />
    </View>
  );
}

export function PrototypeNote({ text }: { text?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.note}>
      <Icon name="info" size={14} color={colors.warning} />
      <Text style={styles.noteText}>
        {text ||
          "Prototype templates — not clinically validated. Review by a qualified clinician is required before production use."}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  muted: { color: colors.muted, fontSize: fs.sm, fontWeight: "600" },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: colors.surfaceTertiary, overflow: "hidden" },
  fill: { height: 6, borderRadius: radius.pill, backgroundColor: colors.brandPrimary },
  note: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
  },
  noteText: { flex: 1, color: colors.onSurfaceTertiary, fontSize: fs.sm, lineHeight: 18 },
  unsavedHint: { color: colors.onSurfaceTertiary, fontSize: fs.sm, lineHeight: 18 },
  unsaved: { color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
}));
