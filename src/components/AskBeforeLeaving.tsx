import { useCallback, useEffect, useState } from "react";
import { useIsFocused, useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";

import { ConfirmDialog } from "@/features/encounters/ConfirmDialog";
import { onBrowserBack } from "@/lib/browser-back";

/**
 * Asks before the screen is left while `when` is true: header Back, the phone's Back and the browser's Back.
 * `unclear`: a save had no clear answer, so the text may be stored and is not simply called lost.
 */
export function AskBeforeLeaving({ when, text, unclear }: { when: boolean; text: string; unclear?: boolean }) {
  const navigation = useNavigation();
  const focused = useIsFocused();
  /** How to go on to where the doctor was heading. */
  const [ask, setAsk] = useState<{ go: () => void } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const guard = when && !leaving;
  if (ask && !when && !leaving) setAsk(null); // saved while the question was open: it is not true any more

  usePreventRemove(guard, ({ data }) => setAsk({ go: () => navigation.dispatch(data.action) }));
  const onBack = useCallback(() => setAsk({ go: () => window.history.back() }), []);
  useEffect(() => (guard && focused ? onBrowserBack(onBack, () => true) : undefined), [guard, focused, onBack]);
  useEffect(() => {
    if (leaving) ask?.go(); // after the guards above are off
  }, [leaving, ask]);

  return (
    <ConfirmDialog
      visible={!!ask && !leaving}
      title="Leave without saving?"
      body={`${text} ${unclear ? "What is not saved" : "It"} will be lost if you leave.`}
      confirmLabel="Leave"
      onConfirm={() => setLeaving(true)}
      onCancel={() => setAsk(null)}
    />
  );
}
