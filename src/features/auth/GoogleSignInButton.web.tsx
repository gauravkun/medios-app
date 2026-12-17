// Web: Google Identity Services button. Returns a Google ID token to the caller.
import React, { useEffect, useRef } from "react";

import { env } from "@/config/env";

const GSI_SRC = "https://accounts.google.com/gsi/client";
const CLIENT_ID = env.googleClientId;

let gsiPromise: Promise<void> | null = null;
function loadGsi(): Promise<void> {
  if (gsiPromise) return gsiPromise;
  gsiPromise = new Promise((resolve, reject) => {
    if ((window as any).google?.accounts?.id) return resolve();
    const s = document.createElement("script");
    s.src = GSI_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gsiPromise = null;
      reject(new Error("Could not load Google sign-in"));
    };
    document.head.appendChild(s);
  });
  return gsiPromise;
}

type Props = { onCredential: (idToken: string) => void; onError?: (msg: string) => void };

export function GoogleSignInButton({ onCredential, onError }: Props) {
  const host = useRef<HTMLElement | null>(null);
  const cb = useRef({ onCredential, onError });
  useEffect(() => {
    cb.current = { onCredential, onError };
  });

  useEffect(() => {
    let cancelled = false;
    if (!CLIENT_ID) {
      cb.current.onError?.("Google sign-in is not configured (EXPO_PUBLIC_GOOGLE_CLIENT_ID).");
      return;
    }
    loadGsi()
      .then(() => {
        if (cancelled || !host.current) return;
        const g = (window as any).google.accounts.id;
        g.initialize({
          client_id: CLIENT_ID,
          callback: (r: { credential?: string }) => {
            if (r.credential) cb.current.onCredential(r.credential);
            else cb.current.onError?.("Google did not return a sign-in token.");
          },
        });
        g.renderButton(host.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: "continue_with",
          width: 320,
        });
      })
      .catch((e) => cb.current.onError?.(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  return React.createElement("div", {
    ref: host,
    "data-testid": "google-signin-button",
    style: { display: "flex", justifyContent: "center", minHeight: 44 },
  });
}
