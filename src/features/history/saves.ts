// Changes that the sections of an encounter have not stored yet. A section keeps saving after it was left; what could
// not be saved stays here, so that opening the section shows it again and the encounter is not completed without it.
import { useSyncExternalStore } from "react";
import type { Href } from "expo-router";

export type Section = {
  /** What is stored, for example "pulse-bp/<encounter id>". */
  record: string;
  /** One part of the record, for example a question. */
  part?: string;
  /** Name for the doctor. */
  label: string;
  /** The encounter it belongs to; null for a record outside the encounter form. */
  hub?: string | null;
  href: Href;
};

export type Unsaved<T = unknown> = Section & {
  value: T;
  /** Sends the newest value, or joins the save that is running. False when it could not be saved. */
  send: () => Promise<boolean>;
  /** The section is still on screen, or below another screen. */
  open: boolean;
  failed: boolean;
  /** Refused because of the lock or a change made elsewhere: never sent again without the doctor. */
  refused: boolean;
};

const unsaved = new Map<string, Unsaved<any>>();
const listeners = new Set<() => void>();
let session = {};
let version = 0;

const keyOf = (s: Section) => `${s.record}#${s.part ?? ""}`;
const select = (test: (u: Unsaved<any>) => boolean) => [...unsaved.values()].filter(test);
/** Call after changing an entry, so that the encounter screen shows it. */
export function unsavedChanged() {
  version++;
  listeners.forEach((l) => l());
}

export function keepUnsaved(change: Unsaved<any>) {
  unsaved.set(keyOf(change), change);
  unsavedChanged();
}

/** Only this change: a newer one of the same section stays. */
export function dropUnsaved(change: Unsaved<any>) {
  if (unsaved.get(keyOf(change)) !== change) return;
  unsaved.delete(keyOf(change));
  unsavedChanged();
}

/** A change belongs to the session in which its screen was opened: in another one it is not sent and not reported. */
export const currentSession = () => session;

/** Sign-out: these are patient data. */
export function forgetUnsaved() {
  session = {};
  unsaved.clear();
  unsavedChanged();
}

/** Reading a record waits for the saves of a screen that was left, or it would show what was stored before them. */
export const savesSettled = (record: string) =>
  Promise.all(select((u) => u.record === record && !u.open && !u.refused).map((u) => u.send()));

/**
 * Changes of an earlier visit that could not be saved. The caller takes them over. With `refusedToo` also a refused one
 * whose screen is still open below: that screen never sends it, and the doctor was sent to this one to see it.
 */
export function takeUnsaved<T>(record: string, refusedToo = false): Unsaved<T>[] {
  const left = select((u) => u.record === record && (!u.open || (refusedToo && u.refused)));
  left.forEach(dropUnsaved);
  return left;
}

/** Everything that is not stored yet, in every encounter: signing out asks about it. */
export const allUnsaved = (): Section[] => [...unsaved.values()];

/** Stores everything the encounter's sections still hold. Returns the sections that could not be saved. */
export async function saveSections(hub: string): Promise<Section[]> {
  const tried = select((u) => u.hub === hub && !u.refused);
  const saved = await Promise.all(tried.map((u) => u.send()));
  const left = select((u) => u.hub === hub);
  // After a sign-out nothing is kept any more, but what could not be saved must still stop the completion.
  const lost = tried.filter((u, i) => !saved[i] && !left.some((x) => keyOf(x) === keyOf(u)));
  return [...left, ...lost];
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Sections of this encounter whose last change could not be saved. */
export function useFailedSaves(hub: string): Unsaved[] {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
  return select((u) => u.hub === hub && u.failed);
}
