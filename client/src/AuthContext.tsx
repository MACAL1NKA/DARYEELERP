// src/AuthContext.tsx
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import API_BASE_URL from "./config";

// ─── Types ────────────────────────────────────────────────────────
export type DepartmentType = "selling" | "store" | "management";

export interface Department {
  id: number;
  name: string;
  type: DepartmentType;
  location_id: number | null;
  location_name: string | null;
  location_ids?: number[];
  locations?: {
    id: number;
    name: string;
    type: string;
    is_active?: boolean;
    is_primary?: boolean;
  }[];
  is_active: boolean;
}

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: "admin" | "manager" | "accountant" | "cashier" | "staff" | "store";
  department_id: number | null;
  department: Department | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isManager: boolean;
  isManagement: boolean;
  canManageUsers: boolean;
  departmentId: number | null;
  departmentType: DepartmentType | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // ── Bootstrap ──────────────────────────────────────────────────
  useEffect(() => {
    const saved = localStorage.getItem("daryeel_token");
    if (!saved) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    fetch(`${API_BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${saved}` },
      signal: controller.signal,
    })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error("Invalid session")),
      )
      .then((data) => {
        if (!mountedRef.current) return;
        setToken(saved);
        setUser(data.user);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        localStorage.removeItem("daryeel_token");
        if (mountedRef.current) setToken(null);
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Login failed");
    localStorage.setItem("daryeel_token", data.token);
    setToken(data.token);
    setUser(data.user);
  }, []);

  const logout = useCallback(async () => {
    if (token) {
      fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    localStorage.removeItem("daryeel_token");
    setToken(null);
    setUser(null);
  }, [token]);

  const isAdmin = user?.role === "admin";
  const isManagementRole = isAdmin || user?.department?.type === "management";

  const value: AuthContextValue = {
    user,
    token,
    loading,
    login,
    logout,
    isAdmin,
    isManager: isAdmin || user?.role === "manager",
    isManagement: isManagementRole,
    canManageUsers: isAdmin,
    departmentId: user?.department_id ?? null,
    departmentType: isAdmin ? "management" : user?.department?.type ?? null,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export function useAuthFetch() {
  const { token, logout } = useAuth();
  return useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      const res = await fetch(url, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...options.headers,
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.status === 401) {
        await logout();
        throw new Error("Session expired — please log in again");
      }
      return res;
    },
    [token, logout],
  );
}
