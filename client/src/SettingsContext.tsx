// src/SettingsContext.tsx
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import API_BASE_URL from "./config";
import { useAuth, type DepartmentType } from "./AuthContext";
import type { DocumentTemplates } from "./printing";

// ─── Modules ──────────────────────────────────────────────────────
export const MODULES = [
  "dashboard",
  "cashier",
  "cash_sales",
  "credit_sales",
  "sales_returns",
  "inventory",
  "accounting",
  "ledgers",
  "admin_panel",
  "settings",
  "stock_lookup",
  "transfers",
  "others",
] as const;

export type ModuleName = (typeof MODULES)[number];

export interface AppSettings {
  company_name: string;
  company_tagline: string;
  company_address: string;
  theme_of_the_week: string;
  manager_message: string;
  rules_and_regulations: string;
  important_notice: string;
  company_phone: string;
  company_email: string;
  sidebar_bg: string;
  sidebar_active: string;
  sidebar_text: string;
  accent_color: string;
  header_bg: string;
  internal_transfer_accounting_enabled: boolean;
  document_templates: Partial<DocumentTemplates>;
}

export type PermissionMatrix = Record<string, Record<ModuleName, boolean>>;

function mergePermissions(saved?: Partial<PermissionMatrix> | null) {
  if (!saved || typeof saved !== "object") return DEFAULT_PERMISSIONS;

  const merged: PermissionMatrix = { ...DEFAULT_PERMISSIONS };
  for (const [role, rolePermissions] of Object.entries(saved)) {
    if (!rolePermissions || typeof rolePermissions !== "object") continue;
    merged[role] = {
      ...(DEFAULT_PERMISSIONS[role] || DEFAULT_PERMISSIONS.staff),
      ...rolePermissions,
    };
  }
  return merged;
}

// ─── Default permissions per department type ──────────────────────
// Selling dept:    cash_sales, credit_sales, stock_lookup, accounting (own)
// Store dept:      inventory, transfers, cash_sales (wholesale), accounting (own)
// Management:      everything read + admin
export const DEFAULT_PERMISSIONS: PermissionMatrix = {
  admin: {
    dashboard: true,
    cashier: true,
    cash_sales: true,
    credit_sales: true,
    sales_returns: true,
    inventory: true,
    accounting: true,
    ledgers: true,
    admin_panel: true,
    settings: true,
    stock_lookup: true,
    transfers: true,
    others: true,
  },
  manager: {
    dashboard: true,
    cashier: true,
    cash_sales: true,
    credit_sales: true,
    sales_returns: true,
    inventory: true,
    accounting: true,
    ledgers: true,
    admin_panel: false,
    settings: false,
    stock_lookup: true,
    transfers: true,
    others: false,
  },
  // Management dept — view only
  accountant: {
    dashboard: true,
    cashier: false,
    cash_sales: false,
    credit_sales: false,
    sales_returns: false,
    inventory: false,
    accounting: true,
    ledgers: true,
    admin_panel: false,
    settings: false,
    stock_lookup: true,
    transfers: false,
    others: false,
  },
  // Store dept
  staff: {
    dashboard: true,
    cashier: false,
    cash_sales: true,
    credit_sales: true,
    sales_returns: false,
    inventory: false,
    accounting: false,
    ledgers: false,
    admin_panel: false,
    settings: false,
    stock_lookup: true,
    transfers: false,
    others: false,
  },
  store: {
    dashboard: true,
    cashier: true,
    cash_sales: true,
    credit_sales: true,
    sales_returns: false,
    inventory: true,
    accounting: false,
    ledgers: false,
    admin_panel: false,
    settings: false,
    stock_lookup: true,
    transfers: true,
    others: false,
  },
  // Selling dept
  cashier: {
    dashboard: true,
    cashier: true,
    cash_sales: true,
    credit_sales: true,
    sales_returns: true,
    inventory: false,
    accounting: false,
    ledgers: false,
    admin_panel: false,
    settings: false,
    stock_lookup: true,
    transfers: false,
    others: false,
  },
};

const DEFAULT_SETTINGS: AppSettings = {
  company_name: "DARYEEL ERP",
  company_tagline: "Inventory & Accounting",
  company_address: "Hargeysa, Somalia",
  theme_of_the_week: "",
  manager_message: "",
  rules_and_regulations: "",
  important_notice: "",
  company_phone: "",
  company_email: "",
  sidebar_bg: "#0f172a",
  sidebar_active: "#2563eb",
  sidebar_text: "#94a3b8",
  accent_color: "#2563eb",
  header_bg: "#ffffff",
  internal_transfer_accounting_enabled: true,
  document_templates: {},
};

// ─── Context shape ─────────────────────────────────────────────────
interface SettingsContextValue {
  settings: AppSettings;
  permissions: PermissionMatrix;
  userOverrides: Record<string, boolean>;
  loading: boolean;
  refresh: () => Promise<void>;
  canAccess: (module: ModuleName) => boolean;
  // Department helpers
  isSellingDept: boolean;
  isStoreDept: boolean;
  isManagement: boolean;
  departmentType: DepartmentType | null;
  departmentName: string | null;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { token, user } = useAuth();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [permissions, setPermissions] =
    useState<PermissionMatrix>(DEFAULT_PERMISSIONS);
  const [userOverrides, setUserOverrides] = useState<Record<string, boolean>>(
    {},
  );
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
        if (data.settings)
          setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (data.permissions)
          setPermissions(mergePermissions(data.permissions));
        if (data.userOverrides) setUserOverrides(data.userOverrides);
      }
    } catch {
      /* keep defaults */
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  // ── Permission check ────────────────────────────────────────────
  const canAccess = useCallback(
    (module: ModuleName): boolean => {
      if (!user) return false;
      if (user.role === "admin") return true;
      if (module in userOverrides) return userOverrides[module];
      return permissions[user.role]?.[module] ?? false;
    },
    [user, userOverrides, permissions],
  );

  // ── Department flags ────────────────────────────────────────────
  const {
    isSellingDept,
    isStoreDept,
    isManagement,
    departmentType,
    departmentName,
  } = useMemo(() => {
    const isAdmin = user?.role === "admin";
    const type = isAdmin ? "management" : (user?.department?.type ?? null);
    return {
      isSellingDept: !isAdmin && type === "selling",
      isStoreDept: !isAdmin && type === "store",
      isManagement: isAdmin || type === "management",
      departmentType: type,
      departmentName: user?.department?.name ?? null,
    };
  }, [user?.department, user?.role]);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      permissions,
      userOverrides,
      loading,
      refresh: load,
      canAccess,
      isSellingDept,
      isStoreDept,
      isManagement,
      departmentType,
      departmentName,
    }),
    [
      settings,
      permissions,
      userOverrides,
      loading,
      load,
      canAccess,
      isSellingDept,
      isStoreDept,
      isManagement,
      departmentType,
      departmentName,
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
