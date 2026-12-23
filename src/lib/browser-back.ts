// Lets the page answer the browser's Back button instead of expo-router, which would leave the screen at once.
// A browser calls the listeners for Back in the order they were added (Chrome ignores `capture` here), so this file is
// imported by the root layout: its listener is there before the router's.
import { Platform } from "react-native";

type Guard = { onBack: () => void; losesText: () => boolean };
const guards: Guard[] = [];
/** The step forward that puts the address back is on its way. */
let returning = false;

/**
 * While registered, Back calls `onBack` and the address stays. The newest guard gets it. When `losesText` is true, the
 * browser also asks before a reload or before the site is left. Returns the way to stop.
 */
export function onBrowserBack(onBack: () => void, losesText: () => boolean) {
  if (Platform.OS !== "web") return () => {};
  const guard = { onBack, losesText };
  guards.push(guard);
  return () => void guards.splice(guards.indexOf(guard), 1);
}

function onPop(e: PopStateEvent) {
  if (returning) {
    returning = false;
    e.stopImmediatePropagation();
    return;
  }
  const guard = guards[guards.length - 1];
  if (!guard) return;
  e.stopImmediatePropagation();
  // shortcut: takes every move for a Back. After the browser's Forward the page stays and asks as well, but the address
  // is that of the other page until the next move.
  returning = true;
  setTimeout(() => (returning = false), 1000); // there was no step forward to take
  window.history.forward();
  guard.onBack();
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("popstate", onPop, true);
  window.addEventListener("beforeunload", (e) => {
    if (guards.some((g) => g.losesText())) e.preventDefault();
  });
}
