// Auth context — Google sign-in (ID token -> POST /api/auth/google -> session token).
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { Platform } from "react-native";

import { storage } from "@/lib/storage";
import { apiFetch, setToken, AUTH_TOKEN_KEY } from "@/lib/api";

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

async function persistToken(tok: string) {
  setToken(tok);
  if (Platform.OS === "web") {
    try {
      window.localStorage.setItem(AUTH_TOKEN_KEY, tok);
    } catch {}
  } else {
    await storage.secureSet(AUTH_TOKEN_KEY, tok);
  }
}
async function clearToken() {
  setToken(null);
  if (Platform.OS === "web") {
    try {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {}
  } else {
    await storage.secureRemove(AUTH_TOKEN_KEY);
  }
}
async function readToken(): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      return window.localStorage.getItem(AUTH_TOKEN_KEY);
    } catch {
      return null;
    }
  }
  return storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const signInWithIdToken = useCallback(async (idToken: string) => {
    const res = await apiFetch<{ session_token: string; user: User }>("/auth/google", {
      method: "POST",
      auth: false,
      body: { id_token: idToken },
    });
    await persistToken(res.session_token);
    setUser(res.user);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await apiFetch<User>("/auth/me");
      setUser(me);
    } catch (e: any) {
      if (e?.status === 401) {
        await clearToken();
        setUser(null);
      }
    }
  }, []);

  // Bootstrap: restore a saved session
  useEffect(() => {
    (async () => {
      const tok = await readToken();
      if (tok) {
        setToken(tok);
        await refreshUser();
      }
      setLoading(false);
    })();
  }, [refreshUser]);

  const signOut = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {}
    await clearToken();
    setUser(null);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, signInWithIdToken, signOut, refreshUser, setUser }}>{children}</Ctx.Provider>
  );
}
