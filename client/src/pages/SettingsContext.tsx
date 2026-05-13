import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import API_BASE_URL from "../config";
import { useAuth } from "../AuthContext";

// ─── Types ───────────────────────────────────────────────────────
export const MODULES = [
  "dashboard",
  "cashier",
  "cash_sales",
  "credit_sales",
  "inventory",
  "accounting",
  "admin_panel",
  "settings",
] as const;

export type ModuleName = (typeof MODULES)[number];
export type RoleName = "admin" | "manager" | "accountant" | "cashier" | "staff";

export interface AppSettings {
  company_name: string;
  company_tagline: string;
  company_address: string;
  company_phone: string;
  company_email: string;
  sidebar_bg: string;
  sidebar_active: string;
  sidebar_text: string;
  accent_color: string;
  header_bg: string;
}

export type PermissionMatrix = Record<RoleName, Record<ModuleName, boolean>>;

const DEFAULT_SETTINGS: AppSettings = {
  company_name: "DARYEEL ERP",
  company_tagline: "Inventory & Accounting",
  company_address: "Hargeysa, Somalia",
  company_phone: "",
  company_email: "",
  sidebar_bg: "#0f172a",
  sidebar_active: "#2563eb",
  sidebar_text: "#94a3b8",
  accent_color: "#2563eb",
  header_bg: "#ffffff",
};

const DEFAULT_PERMISSIONS: PermissionMatrix = {
  admin: {
    dashboard: true,
    cashier: true,
    cash_sales: true,
    credit_sales: true,
    inventory: true,
    accounting: true,
    admin_panel: true,
    settings: true,
  },
  manager: {
    dashboard: true,
    cashier: true,
    cash_sales: true,
    credit_sales: true,
    inventory: true,
    accounting: true,
    admin_panel: true,
    settings: false,
  },
  accountant: {
    dashboard: true,
    cashier: false,
    cash_sales: true,
    credit_sales: true,
    inventory: true,
    accounting: true,
    admin_panel: false,
    settings: false,
  },
  cashier: {
    dashboard: true,
    cashier: true,
    cash_sales: true,
    credit_sales: true,
    inventory: true,
    accounting: false,
    admin_panel: false,
    settings: false,
  },
  staff: {
    dashboard: true,
    cashier: false,
    cash_sales: false,
    credit_sales: false,
    inventory: true,
    accounting: false,
    admin_panel: false,
    settings: false,
  },
};

// ─── Context ─────────────────────────────────────────────────────

interface SettingsContextValue {
  settings: AppSettings;
  permissions: PermissionMatrix;
  loading: boolean;
  refresh: () => Promise<void>;
  updatePermissions: (newPermissions: PermissionMatrix) => Promise<void>;
  canAccess: (module: ModuleName) => boolean;
  getRoleCounts: () => Record<RoleName, number>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { token, user } = useAuth();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [permissions, setPermissions] =
    useState<PermissionMatrix>(DEFAULT_PERMISSIONS);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/settings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (data.permissions)
          setPermissions({
            ...DEFAULT_PERMISSIONS,
            ...data.permissions,
          });
      }
    } catch (err) {
      console.error("Settings load failed:", err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  const updatePermissions = useCallback(
    async (newPermissions: PermissionMatrix) => {
      if (!token) throw new Error("Not authenticated");
      const res = await fetch(`${API_BASE_URL}/api/settings/permissions`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ permissions: newPermissions }),
      });
      if (!res.ok) throw new Error("Failed to save permissions");
      await load();
    },
    [token, load],
  );

  const canAccess = useCallback(
    (module: ModuleName): boolean => {
      if (!user) return false;
      if (user.role === "admin") return true;
      return permissions[user.role as RoleName]?.[module] ?? false;
    },
    [user, permissions],
  );

  const getRoleCounts = useCallback((): Record<RoleName, number> => {
    const counts = {
      admin: 0,
      manager: 0,
      accountant: 0,
      cashier: 0,
      staff: 0,
    };
    // Will be properly populated in AdminPanel later
    return counts;
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const value = useMemo(
    () => ({
      settings,
      permissions,
      loading,
      refresh: load,
      updatePermissions,
      canAccess,
      getRoleCounts,
    }),
    [
      settings,
      permissions,
      loading,
      load,
      updatePermissions,
      canAccess,
      getRoleCounts,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside SettingsProvider");
  return ctx;
}
