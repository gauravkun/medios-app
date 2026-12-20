// Auth context — Google sign-in (ID token -> POST /api/auth/google -> session token).
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { apiFetch, loadToken, saveToken, setUnauthorizedHandler, type ApiBody } from "@/lib/api";

export type DoctorProfile = {
  specialization?: string | null;
  registration_number?: string | null;
  clinic?: string | null;
  documentation_style?: string | null;
};
export type User = {
  user_id: string;
  email: string;
  name?: string;
  picture?: string;
  onboarded?: boolean;
  role?: string;
  plan?: string;
  is_admin?: boolean;
  profile?: DoctorProfile;
};

type AuthCtx = {
  user: User | null;
  loading: boolean;
  signInWithIdToken: (idToken: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUser: (u: User | null) => void;
};

const Ctx = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const signInWithIdToken = useCallback(async (idToken: string) => {
    const res = await apiFetch<{ session_token: string; user: User }>("/auth/google", {
      method: "POST",
      auth: false,
      body: { id_token: idToken } satisfies ApiBody<"GoogleSignInBody">,
    });
    await saveToken(res.session_token);
    setUser(res.user);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await apiFetch<User>("/auth/me");
      setUser(me);
    } catch {
      // A 401 has already signed the user out (setUnauthorizedHandler); other errors keep the session.
    }
  }, []);

  // Any authenticated request that gets a 401 ends the session; AuthGate then redirects to /login.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void saveToken(null);
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Bootstrap: restore a saved session
  useEffect(() => {
    (async () => {
      if (await loadToken()) await refreshUser();
      setLoading(false);
    })();
  }, [refreshUser]);

  const signOut = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {}
    await saveToken(null);
    setUser(null);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, signInWithIdToken, signOut, refreshUser, setUser }}>{children}</Ctx.Provider>
  );
}
