import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api";

type AuthState = {
  isOwner: boolean;
  loading: boolean;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setIsOwner(me.isOwner);
    } catch {
      setIsOwner(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (password: string) => {
    await api.login(password);
    setIsOwner(true);
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setIsOwner(false);
  }, []);

  const value = useMemo(
    () => ({ isOwner, loading, login, logout, refresh }),
    [isOwner, loading, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("AuthProvider missing");
  return ctx;
}
