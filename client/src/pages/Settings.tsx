import { useState, useEffect, useCallback } from "react";
import {
  Building2,
  Palette,
  Shield,
  Users,
  Save,
  RefreshCw,
  Eye,
  EyeOff,
  CheckCircle,
  AlertTriangle,
  BookOpen,
  Edit2,
  X,
  Key,
  Plus,
  RotateCcw,
  Trash2,
  UserCog,
  Hash,
  Printer,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { useAuth, useAuthFetch } from "../AuthContext";
import { useSettings, MODULES } from "../SettingsContext";
import type { AppSettings, PermissionMatrix } from "../SettingsContext";
import API_BASE_URL from "../config";
import { useToast } from "../components/ToastProvider";
import {
  DEFAULT_DOCUMENT_TEMPLATES,
  DOCUMENT_TYPE_OPTIONS,
  mergeDocumentTemplates,
  renderPrintableDocumentHtml,
} from "../printing";
import type {
  DocumentSectionTemplate,
  DocumentTemplate,
  PrintableDocumentData,
  PrintableDocumentType,
} from "../printing";

// ─── Types ───────────────────────────────────────────────────────
interface UserWithOverrides {
  id: number;
  username: string;
  full_name: string;
  role: string;
  overrides: Record<string, boolean>;
}

// ─── Shared helpers ───────────────────────────────────────────────
interface ChartAccount {
  id: number;
  name: string;
  type: "assets" | "liabilities" | "equity" | "revenues" | "expenses";
  is_active: boolean;
  system_account?: boolean;
}

interface SerialDocument {
  value: string;
  label: string;
  base_prefix: string;
}

interface SerialSetting {
  id: number;
  department_id: number;
  department_name: string;
  department_type: string;
  document_type: string;
  mode: "auto" | "book";
  prefix: string;
  next_number: number;
  padding: number;
  include_year_month: boolean;
}

const MODULE_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  cashier: "Cashier",
  cash_sales: "Cash Sales",
  credit_sales: "Credit Sales",
  sales_returns: "Sales Returns",
  inventory: "Inventory",
  accounting: "Accounting",
  ledgers: "Ledgers",
  admin_panel: "Admin Panel",
  stock_lookup: "Stock Lookup",
  transfers: "Transfers",
  settings: "Settings",
  others: "Others",
};

const ROLE_COLORS: Record<string, string> = {
  admin: "bg-red-100 text-red-700",
  manager: "bg-purple-100 text-purple-700",
  accountant: "bg-teal-100 text-teal-700",
  cashier: "bg-blue-100 text-blue-700",
  staff: "bg-slate-100 text-slate-600",
  store: "bg-indigo-100 text-indigo-700",
};

const EDITABLE_ROLES = [
  "manager",
  "accountant",
  "cashier",
  "staff",
  "store",
] as const;

// Toggle switch
function Toggle({
  checked,
  onChange,
  disabled,
  override,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  override?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors
          ${disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer"}
          ${checked ? "bg-blue-600" : "bg-slate-200"}`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform
          ${checked ? "translate-x-4" : "translate-x-0.5"}`}
        />
      </button>
      {/* Orange dot = user-specific override active */}
      {override && (
        <span
          className="w-1.5 h-1.5 rounded-full bg-orange-400 flex-shrink-0"
          title="Individual override active"
        />
      )}
    </div>
  );
}

// Color field
function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-slate-100 last:border-none">
      <label className="text-sm font-semibold text-slate-700">{label}</label>
      <div className="flex items-center gap-3">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-10 h-8 rounded-lg border border-slate-200 cursor-pointer p-0.5 bg-white"
        />
        <input
          type="text"
          value={value}
          onChange={(e) => {
            if (/^#[0-9A-Fa-f]{0,6}$/.test(e.target.value))
              onChange(e.target.value);
          }}
          className="w-24 px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-blue-500 uppercase"
          maxLength={7}
        />
      </div>
    </div>
  );
}

// ─── TAB: COMPANY ─────────────────────────────────────────────────
function CompanyTab() {
  const { settings, refresh } = useSettings();
  const authFetch = useAuthFetch();
  const [form, setForm] = useState({ ...settings });
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    setForm({ ...settings });
  }, [settings]);

  const save = async () => {
    setSaving(true);
    setSuccess(false);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/settings`, {
        method: "PUT",
        body: JSON.stringify({
          company_name: form.company_name,
          company_address: form.company_address,
          company_phone: form.company_phone,
          company_email: form.company_email,
          company_tagline: form.company_tagline,
          theme_of_the_week: form.theme_of_the_week,
          manager_message: form.manager_message,
          rules_and_regulations: form.rules_and_regulations,
          important_notice: form.important_notice,
        }),
      });
      if (res.ok) {
        await refresh();
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      }
    } finally {
      setSaving(false);
    }
  };

  const fields: {
    label: string;
    key: keyof AppSettings;
    rows?: number;
    type?: string;
  }[] = [
    { label: "Company Name *", key: "company_name" },
    { label: "Location", key: "company_address", rows: 2 },
    { label: "Theme of the Week", key: "theme_of_the_week", rows: 2 },
    { label: "Message from Manager", key: "manager_message", rows: 4 },
    { label: "Rules & Regulations", key: "rules_and_regulations", rows: 4 },
    { label: "Important Notice", key: "important_notice", rows: 4 },
    { label: "Tagline", key: "company_tagline" },
    { label: "Phone", key: "company_phone", type: "tel" },
    { label: "Email", key: "company_email", type: "email" },
  ];

  return (
    <div>
      <div className="mb-5">
        <h3 className="text-base font-extrabold text-slate-800">
          Company Information
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">
          Shown in the sidebar and on all documents
        </p>
      </div>
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-lg space-y-4">
        {fields.map((f) => (
          <div key={f.key}>
            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
              {f.label}
            </label>
            {f.rows ? (
              <textarea
                rows={f.rows}
                value={String(form[f.key])}
                onChange={(e) =>
                  setForm((x) => ({ ...x, [f.key]: e.target.value }))
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              />
            ) : (
              <input
                type={f.type || "text"}
                value={String(form[f.key])}
                onChange={(e) =>
                  setForm((x) => ({ ...x, [f.key]: e.target.value }))
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
            )}
          </div>
        ))}
        <div className="pt-2 flex items-center gap-3">
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2.5 rounded-lg text-sm font-bold hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            Save Company Info
          </button>
          {success && (
            <span className="flex items-center gap-1.5 text-green-600 text-sm font-bold">
              <CheckCircle size={14} /> Saved!
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── TAB: APPEARANCE ─────────────────────────────────────────────
function AppearanceTab() {
  const { settings, refresh } = useSettings();
  const authFetch = useAuthFetch();
  const [colors, setColors] = useState({
    sidebar_bg: settings.sidebar_bg,
    sidebar_active: settings.sidebar_active,
    sidebar_text: settings.sidebar_text,
    accent_color: settings.accent_color,
    header_bg: settings.header_bg,
  });
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    setColors({
      sidebar_bg: settings.sidebar_bg,
      sidebar_active: settings.sidebar_active,
      sidebar_text: settings.sidebar_text,
      accent_color: settings.accent_color,
      header_bg: settings.header_bg,
    });
  }, [settings]);

  const save = async () => {
    setSaving(true);
    setSuccess(false);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/settings`, {
        method: "PUT",
        body: JSON.stringify(colors),
      });
      if (res.ok) {
        await refresh();
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      }
    } finally {
      setSaving(false);
    }
  };

  const reset = () =>
    setColors({
      sidebar_bg: "#0f172a",
      sidebar_active: "#2563eb",
      sidebar_text: "#94a3b8",
      accent_color: "#2563eb",
      header_bg: "#ffffff",
    });

  return (
    <div className="flex gap-8 items-start">
      <div className="flex-1 max-w-md">
        <div className="mb-5">
          <h3 className="text-base font-extrabold text-slate-800">
            Appearance
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Customise system colours — changes apply immediately for all users
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm px-5 py-2 mb-4">
          <ColorField
            label="Sidebar Background"
            value={colors.sidebar_bg}
            onChange={(v) => setColors((c) => ({ ...c, sidebar_bg: v }))}
          />
          <ColorField
            label="Sidebar Active Item"
            value={colors.sidebar_active}
            onChange={(v) => setColors((c) => ({ ...c, sidebar_active: v }))}
          />
          <ColorField
            label="Sidebar Text"
            value={colors.sidebar_text}
            onChange={(v) => setColors((c) => ({ ...c, sidebar_text: v }))}
          />
          <ColorField
            label="Accent / Buttons"
            value={colors.accent_color}
            onChange={(v) => setColors((c) => ({ ...c, accent_color: v }))}
          />
          <ColorField
            label="Header Background"
            value={colors.header_bg}
            onChange={(v) => setColors((c) => ({ ...c, header_bg: v }))}
          />
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2.5 rounded-lg text-sm font-bold hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            Save Colors
          </button>
          <button
            onClick={reset}
            className="flex items-center gap-2 border border-slate-200 text-slate-600 px-4 py-2.5 rounded-lg text-sm font-bold hover:bg-slate-50"
          >
            <RotateCcw size={13} /> Reset Defaults
          </button>
          {success && (
            <span className="flex items-center gap-1.5 text-green-600 text-sm font-bold">
              <CheckCircle size={14} /> Saved!
            </span>
          )}
        </div>
      </div>

      {/* Live preview */}
      <div className="flex-shrink-0">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-3">
          Live Preview
        </p>
        <div className="rounded-xl overflow-hidden shadow-xl border border-slate-200 w-52">
          <div className="p-4" style={{ backgroundColor: colors.sidebar_bg }}>
            <p
              className="text-xs font-extrabold mb-0.5"
              style={{ color: colors.accent_color }}
            >
              {settings.company_name}
            </p>
            <p
              className="text-[10px] mb-4"
              style={{ color: colors.sidebar_text }}
            >
              {settings.company_tagline}
            </p>
            {[
              "Dashboard",
              "Cash Sales",
              "Credit Sales",
              "Inventory",
              "Accounting",
            ].map((item, i) => (
              <div
                key={item}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg mb-1 text-xs font-medium"
                style={{
                  backgroundColor:
                    i === 0 ? colors.sidebar_active : "transparent",
                  color: i === 0 ? "#fff" : colors.sidebar_text,
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: i === 0 ? "#fff" : colors.sidebar_text,
                  }}
                />
                {item}
              </div>
            ))}
          </div>
          <div
            className="px-3 py-2.5 border-t border-slate-200 flex items-center justify-between"
            style={{ backgroundColor: colors.header_bg }}
          >
            <div className="w-12 h-2 rounded bg-slate-200" />
            <div
              className="w-5 h-5 rounded-full"
              style={{ backgroundColor: colors.accent_color }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── TAB: SECURITY ────────────────────────────────────────────────
function SecurityTab() {
  const { user } = useAuth();
  const authFetch = useAuthFetch();
  const [cpForm, setCpForm] = useState({ current: "", next: "", confirm: "" });
  const [cpShow, setCpShow] = useState({ current: false, next: false });
  const [cpSaving, setCpSaving] = useState(false);
  const [cpMsg, setCpMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [resetModal, setResetModal] = useState<any | null>(null);
  const [newPw, setNewPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [resetMsg, setResetMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (user?.role === "admin")
      authFetch(`${API_BASE_URL}/api/users`)
        .then((r) => r.json())
        .then(setUsers)
        .catch(() => {});
  }, [user]);

  const changePassword = async () => {
    if (!cpForm.current) {
      setCpMsg({ type: "err", text: "Enter your current password." });
      return;
    }
    if (cpForm.next.length < 6) {
      setCpMsg({
        type: "err",
        text: "New password must be at least 6 characters.",
      });
      return;
    }
    if (cpForm.next !== cpForm.confirm) {
      setCpMsg({ type: "err", text: "New passwords do not match." });
      return;
    }
    setCpSaving(true);
    setCpMsg(null);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/auth/change-password`, {
        method: "POST",
        body: JSON.stringify({
          current_password: cpForm.current,
          new_password: cpForm.next,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCpMsg({ type: "ok", text: "Password changed successfully." });
        setCpForm({ current: "", next: "", confirm: "" });
      } else setCpMsg({ type: "err", text: data.error || "Failed." });
    } catch {
      setCpMsg({ type: "err", text: "Connection failed." });
    } finally {
      setCpSaving(false);
    }
  };

  const doReset = async () => {
    if (!newPw || newPw.length < 6) {
      setResetMsg({ type: "err", text: "Min 6 characters." });
      return;
    }
    setResetting(true);
    setResetMsg(null);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/users/${resetModal.id}/reset-password`,
        {
          method: "POST",
          body: JSON.stringify({ new_password: newPw }),
        },
      );
      const data = await res.json();
      if (res.ok) {
        setResetMsg({
          type: "ok",
          text: `Password reset for ${resetModal.full_name}.`,
        });
        setNewPw("");
      } else setResetMsg({ type: "err", text: data.error || "Failed." });
    } finally {
      setResetting(false);
    }
  };

  const msgEl = (msg: { type: "ok" | "err"; text: string } | null) =>
    msg && (
      <div
        className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium
      ${msg.type === "ok" ? "bg-green-50 text-green-700 border border-green-200" : "bg-red-50 text-red-700 border border-red-200"}`}
      >
        {msg.type === "ok" ? (
          <CheckCircle size={14} />
        ) : (
          <AlertTriangle size={14} />
        )}{" "}
        {msg.text}
      </div>
    );

  return (
    <div className="space-y-8">
      {/* Change own password */}
      <div>
        <h3 className="text-base font-extrabold text-slate-800 mb-1">
          Change My Password
        </h3>
        <p className="text-xs text-slate-400 mb-4">
          Update your own login password
        </p>
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 max-w-md space-y-4">
          {msgEl(cpMsg)}
          {(["current", "next", "confirm"] as const).map((k) => (
            <div key={k}>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                {k === "current"
                  ? "Current Password"
                  : k === "next"
                    ? "New Password"
                    : "Confirm New Password"}
              </label>
              <div className="relative">
                <input
                  type={
                    k !== "confirm" && cpShow[k as "current" | "next"]
                      ? "text"
                      : "password"
                  }
                  value={cpForm[k]}
                  onChange={(e) =>
                    setCpForm((f) => ({ ...f, [k]: e.target.value }))
                  }
                  className="w-full px-3 py-2.5 pr-10 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="••••••••"
                />
                {k !== "confirm" && (
                  <button
                    type="button"
                    onClick={() =>
                      setCpShow((s) => ({
                        ...s,
                        [k]: !s[k as "current" | "next"],
                      }))
                    }
                    className="absolute right-3 top-3 text-slate-400"
                  >
                    {cpShow[k as "current" | "next"] ? (
                      <EyeOff size={16} />
                    ) : (
                      <Eye size={16} />
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
          <button
            onClick={changePassword}
            disabled={cpSaving}
            className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2.5 rounded-lg text-sm font-bold hover:bg-blue-700 disabled:opacity-50"
          >
            {cpSaving ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Key size={14} />
            )}
            Change Password
          </button>
        </div>
      </div>

      {/* Admin: reset other users */}
      {user?.role === "admin" && (
        <div>
          <h3 className="text-base font-extrabold text-slate-800 mb-1">
            Reset User Passwords
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            As admin you can reset any user's password
          </p>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden max-w-lg">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  {["User", "Role", "Action"].map((h) => (
                    <th
                      key={h}
                      className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-left"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users
                  .filter((u) => u.id !== user.id)
                  .map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="text-sm font-bold text-slate-800">
                          {u.full_name}
                        </p>
                        <p className="text-xs text-slate-400">{u.username}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${ROLE_COLORS[u.role] || "bg-slate-100 text-slate-600"}`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => {
                            setResetModal(u);
                            setNewPw("");
                            setResetMsg(null);
                          }}
                          className="flex items-center gap-1.5 text-[11px] font-bold text-orange-600 bg-orange-50 hover:bg-orange-100 border border-orange-200 px-2.5 py-1.5 rounded-lg"
                        >
                          <Key size={11} /> Reset
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {resetModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h4 className="font-extrabold text-slate-800">
                  Reset Password
                </h4>
                <p className="text-[10px] text-slate-400 uppercase mt-0.5">
                  {resetModal.full_name}
                </p>
              </div>
              <button
                onClick={() => setResetModal(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>
            <div className="px-6 py-5 space-y-4">
              {msgEl(resetMsg)}
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showPw ? "text" : "password"}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full px-3 py-2.5 pr-10 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-3 text-slate-400"
                  >
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex gap-3">
              <button
                onClick={() => setResetModal(null)}
                className="flex-1 py-2.5 border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={doReset}
                disabled={resetting}
                className="flex-1 py-2.5 bg-orange-500 text-white rounded-lg text-sm font-bold hover:bg-orange-600 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {resetting ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : (
                  <Key size={14} />
                )}{" "}
                Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── TAB: PERMISSIONS ─────────────────────────────────────────────
function PermissionsTab() {
  const { settings, permissions, refresh } = useSettings();
  const authFetch = useAuthFetch();
  const toast = useToast();

  // ── Section 1: Role defaults ──
  const [matrix, setMatrix] = useState<PermissionMatrix>({ ...permissions });
  const [roleSaving, setRoleSaving] = useState(false);
  const [roleOk, setRoleOk] = useState(false);
  const [featureSaving, setFeatureSaving] = useState(false);
  const [featureOk, setFeatureOk] = useState(false);

  // ── Section 2: Per-user overrides ──
  const [users, setUsers] = useState<UserWithOverrides[]>([]);
  const [loadingU, setLoadingU] = useState(true);
  const [savingCell, setSavingCell] = useState<string | null>(null); // "userId-module"

  useEffect(() => {
    setMatrix({ ...permissions });
  }, [permissions]);

  const loadUsers = useCallback(async () => {
    setLoadingU(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/settings/users-permissions`,
      );
      if (res.ok) setUsers(await res.json());
    } finally {
      setLoadingU(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const saveRoles = async () => {
    setRoleSaving(true);
    setRoleOk(false);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/settings/permissions`, {
        method: "PUT",
        body: JSON.stringify({ permissions: matrix }),
      });
      if (res.ok) {
        await refresh();
        setRoleOk(true);
        setTimeout(() => setRoleOk(false), 3000);
      }
    } finally {
      setRoleSaving(false);
    }
  };

  const saveTransferAccounting = async (enabled: boolean) => {
    setFeatureSaving(true);
    setFeatureOk(false);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/settings`, {
        method: "PUT",
        body: JSON.stringify({
          internal_transfer_accounting_enabled: enabled,
        }),
      });
      if (!res.ok) throw new Error("Failed to save transfer accounting");
      await refresh();
      setFeatureOk(true);
      setTimeout(() => setFeatureOk(false), 3000);
    } catch {
      toast.error("Failed to save transfer accounting setting.");
    } finally {
      setFeatureSaving(false);
    }
  };

  // Toggle a user's individual module override
  const toggleUserModule = async (
    userId: number,
    module: string,
    currentEffective: boolean,
    roleDefault: boolean,
  ) => {
    const key = `${userId}-${module}`;
    setSavingCell(key);
    const newValue = !currentEffective;
    // If new value equals role default → remove override (null)
    // Otherwise → set override
    const payload = newValue === roleDefault ? null : newValue;
    try {
      await authFetch(`${API_BASE_URL}/api/settings/users-permissions`, {
        method: "PUT",
        body: JSON.stringify({ user_id: userId, module, can_access: payload }),
      });
      await loadUsers();
    } finally {
      setSavingCell(null);
    }
  };

  // Reset all overrides for a user
  const resetUser = async (userId: number, name: string) => {
    if (
      !confirm(
        `Reset all individual overrides for ${name}?\nThey will revert to their role's defaults.`,
      )
    )
      return;
    try {
      await authFetch(
        `${API_BASE_URL}/api/settings/users-permissions/${userId}`,
        { method: "DELETE" },
      );
      await loadUsers();
    } catch {
      toast.error("Reset failed.");
    }
  };

  // Effective permission: override → role default
  const effective = (u: UserWithOverrides, module: string): boolean => {
    if (module in u.overrides) return u.overrides[module];
    return (
      permissions[u.role as keyof PermissionMatrix]?.[
        module as keyof (typeof permissions)[keyof PermissionMatrix]
      ] ?? false
    );
  };

  const roleDefault = (u: UserWithOverrides, module: string): boolean =>
    permissions[u.role as keyof PermissionMatrix]?.[
      module as keyof (typeof permissions)[keyof PermissionMatrix]
    ] ?? false;

  const hasOverride = (u: UserWithOverrides, module: string): boolean =>
    module in u.overrides;

  const moduleList = MODULES.filter((m) => m !== "settings"); // don't show settings col for users

  return (
    <div className="space-y-10">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-blue-50 p-2 text-blue-600">
              <BookOpen size={18} />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-800">
                Transfer Accounting
              </h3>
              <p className="mt-1 text-xs font-semibold text-slate-500">
                Confirmed transfers between departments post internal AR and AP.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {featureOk && (
              <span className="flex items-center gap-1.5 text-sm font-bold text-green-600">
                <CheckCircle size={14} /> Saved
              </span>
            )}
            {featureSaving && (
              <RefreshCw size={15} className="animate-spin text-slate-400" />
            )}
            <Toggle
              checked={settings.internal_transfer_accounting_enabled}
              onChange={saveTransferAccounting}
              disabled={featureSaving}
            />
          </div>
        </div>
      </div>
      {/* ── Section 1: Role Defaults ── */}
      <div>
        <h3 className="text-base font-extrabold text-slate-800 mb-1">
          Role Defaults
        </h3>
        <p className="text-xs text-slate-400 mb-4">
          Base permissions for each role — individual users can override these
          below
        </p>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mb-4">
          <table className="w-full border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider w-32">
                  Role
                </th>
                {MODULES.map((m) => (
                  <th
                    key={m}
                    className="px-3 py-3 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                  >
                    {MODULE_LABELS[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {/* Admin — locked */}
              <tr className="bg-slate-50">
                <td className="px-5 py-3.5">
                  <span className="text-xs font-extrabold text-red-600 bg-red-50 px-2.5 py-1 rounded-full uppercase">
                    Admin
                  </span>
                </td>
                {MODULES.map((m) => (
                  <td key={m} className="px-3 py-3.5 text-center">
                    <div className="flex justify-center">
                      <Toggle checked={true} onChange={() => {}} disabled />
                    </div>
                  </td>
                ))}
              </tr>
              {/* Editable roles */}
              {EDITABLE_ROLES.map((role) => (
                <tr key={role} className="hover:bg-blue-50/30">
                  <td className="px-5 py-3.5">
                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-full uppercase ${ROLE_COLORS[role]}`}
                    >
                      {role}
                    </span>
                  </td>
                  {MODULES.map((m) => (
                    <td key={m} className="px-3 py-3.5 text-center">
                      <div className="flex justify-center">
                        <Toggle
                          checked={
                            matrix[role]?.[
                              m as keyof (typeof matrix)[typeof role]
                            ] ?? false
                          }
                          onChange={(v) =>
                            setMatrix((mx) => ({
                              ...mx,
                              [role]: { ...mx[role], [m]: v },
                            }))
                          }
                        />
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={saveRoles}
            disabled={roleSaving}
            className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2.5 rounded-lg text-sm font-bold hover:bg-blue-700 disabled:opacity-50"
          >
            {roleSaving ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            Save Role Defaults
          </button>
          {roleOk && (
            <span className="flex items-center gap-1.5 text-green-600 text-sm font-bold">
              <CheckCircle size={14} /> Saved!
            </span>
          )}
        </div>
      </div>

      {/* ── Section 2: Individual User Overrides ── */}
      <div>
        <div className="flex items-center gap-3 mb-1">
          <UserCog size={18} className="text-slate-600" />
          <h3 className="text-base font-extrabold text-slate-800">
            Individual User Permissions
          </h3>
        </div>
        <p className="text-xs text-slate-400 mb-2">
          Override defaults for specific users.{" "}
          <span className="text-orange-500 font-bold">Orange dot</span> =
          individual override active. Users without overrides inherit from their
          role above.
        </p>
        <div className="flex items-center gap-4 text-xs text-slate-500 mb-4 bg-blue-50 border border-blue-100 rounded-lg px-4 py-2.5">
          <span>
            Example: Two staff members — one can do Cash Sales, the other Credit
            Sales → set individual overrides here.
          </span>
        </div>

        {loadingU ? (
          <div className="flex items-center justify-center py-10">
            <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full border-collapse min-w-[900px]">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider w-52">
                    User
                  </th>
                  <th className="px-3 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider w-24">
                    Role
                  </th>
                  {moduleList.map((m) => (
                    <th
                      key={m}
                      className="px-3 py-3 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                    >
                      {MODULE_LABELS[m]}
                    </th>
                  ))}
                  <th className="px-3 py-3 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Reset
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.length === 0 ? (
                  <tr>
                    <td
                      colSpan={moduleList.length + 3}
                      className="text-center py-10 text-slate-400 text-sm"
                    >
                      No users found — create users in Admin Panel first
                    </td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const hasAnyOverride = Object.keys(u.overrides).length > 0;
                    return (
                      <tr
                        key={u.id}
                        className={`transition-colors ${hasAnyOverride ? "bg-orange-50/30" : "hover:bg-slate-50"}`}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold text-white flex-shrink-0 ${ROLE_COLORS[u.role]?.replace("text-", "bg-").replace("100", "500") || "bg-slate-400"}`}
                              style={{
                                background:
                                  u.role === "manager"
                                    ? "#7c3aed"
                                    : u.role === "cashier"
                                      ? "#2563eb"
                                      : u.role === "accountant"
                                        ? "#0d9488"
                                        : "#94a3b8",
                              }}
                            >
                              {u.full_name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p className="text-xs font-bold text-slate-800">
                                {u.full_name}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {u.username}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${ROLE_COLORS[u.role] || "bg-slate-100 text-slate-600"}`}
                          >
                            {u.role}
                          </span>
                        </td>
                        {moduleList.map((m) => {
                          const eff = effective(u, m);
                          const def = roleDefault(u, m);
                          const over = hasOverride(u, m);
                          const key = `${u.id}-${m}`;
                          return (
                            <td key={m} className="px-3 py-3 text-center">
                              <div className="flex justify-center">
                                {savingCell === key ? (
                                  <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                                ) : (
                                  <Toggle
                                    checked={eff}
                                    onChange={() =>
                                      toggleUserModule(u.id, m, eff, def)
                                    }
                                    override={over}
                                  />
                                )}
                              </div>
                            </td>
                          );
                        })}
                        <td className="px-3 py-3 text-center">
                          {hasAnyOverride ? (
                            <button
                              onClick={() => resetUser(u.id, u.full_name)}
                              className="text-[10px] font-bold text-slate-500 hover:text-red-600 border border-slate-200 hover:border-red-200 px-2 py-1 rounded-lg transition-colors flex items-center gap-1 mx-auto whitespace-nowrap"
                            >
                              <RotateCcw size={10} /> Reset
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-300">
                              Role default
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const ACCOUNT_TYPES = [
  { value: "assets", label: "Assets" },
  { value: "liabilities", label: "Liabilities" },
  { value: "equity", label: "Equity" },
  { value: "revenues", label: "Revenues" },
  { value: "expenses", label: "Expenses" },
] as const;

function ChartOfAccountsTab() {
  const authFetch = useAuthFetch();
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<ChartAccount | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: "",
    type: "assets" as ChartAccount["type"],
    is_active: true,
  });
  const [message, setMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/chart-of-accounts?include_inactive=true`,
      );
      const data = await res.json();
      setAccounts(Array.isArray(data) ? data : []);
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  const showMsg = (type: "ok" | "err", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 3500);
  };

  const resetForm = () => {
    setEditing(null);
    setShowForm(false);
    setForm({ name: "", type: "assets", is_active: true });
  };

  const editAccount = (account: ChartAccount) => {
    setEditing(account);
    setShowForm(true);
    setForm({
      name: account.name,
      type: account.type,
      is_active: account.is_active,
    });
  };

  const saveAccount = async () => {
    if (!form.name.trim()) {
      showMsg("err", "Account name is required.");
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch(
        editing
          ? `${API_BASE_URL}/api/chart-of-accounts/${editing.id}`
          : `${API_BASE_URL}/api/chart-of-accounts`,
        {
          method: editing ? "PUT" : "POST",
          body: JSON.stringify(form),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save account");
      showMsg("ok", editing ? "Account updated." : "Account created.");
      resetForm();
      await load();
    } catch (err) {
      showMsg(
        "err",
        err instanceof Error ? err.message : "Failed to save account.",
      );
    } finally {
      setSaving(false);
    }
  };

  const deleteAccount = async (account: ChartAccount) => {
    if (!window.confirm(`Remove or deactivate ${account.name}?`)) return;
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/chart-of-accounts/${account.id}`,
        { method: "DELETE" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to remove account");
      showMsg("ok", data.message || "Account removed.");
      await load();
    } catch (err) {
      showMsg(
        "err",
        err instanceof Error ? err.message : "Failed to remove account.",
      );
    }
  };

  return (
    <div className="space-y-6">
      {message && (
        <div
          className={`rounded-lg px-4 py-3 text-sm font-bold border ${
            message.type === "ok"
              ? "bg-green-50 text-green-700 border-green-200"
              : "bg-red-50 text-red-700 border-red-200"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-extrabold text-slate-800">
            Chart of Accounts
          </h3>
          <p className="text-xs text-slate-400">
            Map system accounts into assets, liabilities, equity, revenues, and
            expenses
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700"
        >
          <Plus size={15} /> Add Account
        </button>
      </div>

      {showForm && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <p className="text-sm font-extrabold text-slate-800">
              {editing ? "Edit Account" : "Add Account"}
            </p>
            <button
              onClick={resetForm}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500 hover:text-red-600"
            >
              <X size={13} className="inline" /> Cancel
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            <input
              value={form.name}
              onChange={(event) =>
                setForm((next) => ({ ...next, name: event.target.value }))
              }
              placeholder="Account name"
              className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500 md:col-span-2"
            />
            <select
              value={form.type}
              onChange={(event) =>
                setForm((next) => ({
                  ...next,
                  type: event.target.value as ChartAccount["type"],
                }))
              }
              className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500"
            >
              {ACCOUNT_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
            <label className="flex h-11 items-center justify-between rounded-lg border border-slate-200 px-3 text-sm font-bold text-slate-600">
              Active
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(event) =>
                  setForm((next) => ({
                    ...next,
                    is_active: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
          </div>
          <button
            onClick={saveAccount}
            disabled={saving}
            className="mt-4 flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            Save Account
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="py-12 text-center text-sm font-bold uppercase text-slate-400">
            Loading accounts...
          </div>
        ) : (
          <table className="w-full min-w-[780px] text-left">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="px-5 py-3 text-[10px] font-bold uppercase text-slate-500">
                  Account
                </th>
                <th className="px-5 py-3 text-[10px] font-bold uppercase text-slate-500">
                  Type
                </th>
                <th className="px-5 py-3 text-[10px] font-bold uppercase text-slate-500">
                  Source
                </th>
                <th className="px-5 py-3 text-right text-[10px] font-bold uppercase text-slate-500">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accounts.map((account) => (
                <tr
                  key={account.id}
                  className={!account.is_active ? "opacity-60" : ""}
                >
                  <td className="px-5 py-3">
                    <p className="text-sm font-bold text-slate-800">
                      {account.name}
                    </p>
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      {account.is_active ? "Active" : "Inactive"}
                    </p>
                  </td>
                  <td className="px-5 py-3">
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold uppercase text-slate-600">
                      {account.type}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold text-slate-500">
                    {account.system_account
                      ? "System account"
                      : "Custom account"}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => editAccount(account)}
                        className="flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-2 text-[10px] font-bold text-blue-600 hover:bg-blue-100"
                      >
                        <Edit2 size={11} /> Edit
                      </button>
                      <button
                        onClick={() => deleteAccount(account)}
                        className="flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-[10px] font-bold text-red-600 hover:bg-red-50"
                      >
                        <Trash2 size={11} /> Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function serialPreview(setting: SerialSetting) {
  const now = new Date();
  const period = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const next = String(Number(setting.next_number || 1)).padStart(
    Number(setting.padding || 4),
    "0",
  );
  return [
    setting.prefix || "DOC",
    setting.include_year_month ? period : null,
    next,
  ]
    .filter(Boolean)
    .join("-");
}

function SerialNumbersTab() {
  const authFetch = useAuthFetch();
  const toast = useToast();
  const [documents, setDocuments] = useState<SerialDocument[]>([]);
  const [settings, setSettings] = useState<SerialSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/serial-settings`);
      const data = await res.json();
      setDocuments(Array.isArray(data.documents) ? data.documents : []);
      setSettings(Array.isArray(data.settings) ? data.settings : []);
    } catch {
      toast.error("Failed to load serial settings.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const updateSetting = (id: number, patch: Partial<SerialSetting>) => {
    setSettings((current) =>
      current.map((setting) =>
        setting.id === id ? { ...setting, ...patch } : setting,
      ),
    );
  };

  const saveSetting = async (setting: SerialSetting) => {
    const key = `${setting.department_id}-${setting.document_type}`;
    setSavingKey(key);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/serial-settings`, {
        method: "PUT",
        body: JSON.stringify({
          department_id: setting.department_id,
          document_type: setting.document_type,
          mode: setting.mode,
          prefix: setting.prefix,
          next_number: Number(setting.next_number) || 1,
          padding: Number(setting.padding) || 4,
          include_year_month: setting.include_year_month,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(data.error || "Failed to save serial setting");
      toast.success("Serial setting saved.");
      await load();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save serial setting.",
      );
    } finally {
      setSavingKey(null);
    }
  };

  const visibleDocuments = documents.filter((doc) =>
    ["cash_sale", "credit_invoice"].includes(doc.value),
  );
  const grouped = settings.reduce<Record<string, SerialSetting[]>>(
    (acc, setting) => {
      if (
        !visibleDocuments.some((doc) => doc.value === setting.document_type)
      ) {
        return acc;
      }
      const key = `${setting.department_id}`;
      acc[key] = acc[key] || [];
      acc[key].push(setting);
      return acc;
    },
    {},
  );

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-extrabold text-slate-800">
          Department Serial Numbers
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          Control whether each department uses backend auto numbers or editable
          book invoice numbers.
        </p>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white py-12 text-center text-sm font-bold uppercase text-slate-400">
          Loading serial settings...
        </div>
      ) : (
        <div className="space-y-5">
          {Object.entries(grouped).map(([departmentId, rows]) => {
            const first = rows[0];
            return (
              <div
                key={departmentId}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-5 py-4">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">
                      {first.department_name}
                    </p>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      {first.department_type} department
                    </p>
                  </div>
                  <span className="rounded-full bg-blue-50 px-3 py-1 text-[10px] font-extrabold uppercase text-blue-700">
                    Department ID {departmentId}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left">
                    <thead className="border-b border-slate-200 bg-white">
                      <tr>
                        {[
                          "Document",
                          "Mode",
                          "Prefix",
                          "Next No.",
                          "Digits",
                          "Period",
                          "Preview",
                          "Save",
                        ].map((heading) => (
                          <th
                            key={heading}
                            className="px-4 py-3 text-[10px] font-bold uppercase text-slate-500"
                          >
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((setting) => {
                        const doc = documents.find(
                          (item) => item.value === setting.document_type,
                        );
                        const saving =
                          savingKey ===
                          `${setting.department_id}-${setting.document_type}`;
                        return (
                          <tr key={setting.id} className="hover:bg-blue-50/20">
                            <td className="px-4 py-3">
                              <p className="text-sm font-extrabold text-slate-800">
                                {doc?.label || setting.document_type}
                              </p>
                              <p className="text-[10px] font-bold uppercase text-slate-400">
                                {setting.document_type.replace("_", " ")}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <select
                                value={setting.mode}
                                onChange={(event) =>
                                  updateSetting(setting.id, {
                                    mode: event.target.value as "auto" | "book",
                                  })
                                }
                                className="h-10 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                              >
                                <option value="auto">Auto generated</option>
                                <option value="book">Book invoice</option>
                              </select>
                            </td>
                            <td className="px-4 py-3">
                              <input
                                value={setting.prefix}
                                onChange={(event) =>
                                  updateSetting(setting.id, {
                                    prefix: event.target.value.toUpperCase(),
                                  })
                                }
                                className="h-10 w-36 rounded-lg border border-slate-200 px-3 font-mono text-xs font-bold outline-none focus:border-blue-500"
                              />
                            </td>
                            <td className="px-4 py-3">
                              <input
                                type="number"
                                min={1}
                                value={setting.next_number}
                                onChange={(event) =>
                                  updateSetting(setting.id, {
                                    next_number: Number(event.target.value),
                                  })
                                }
                                className="h-10 w-24 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                              />
                            </td>
                            <td className="px-4 py-3">
                              <input
                                type="number"
                                min={1}
                                max={10}
                                value={setting.padding}
                                onChange={(event) =>
                                  updateSetting(setting.id, {
                                    padding: Number(event.target.value),
                                  })
                                }
                                className="h-10 w-20 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                              />
                            </td>
                            <td className="px-4 py-3">
                              <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
                                <input
                                  type="checkbox"
                                  checked={setting.include_year_month}
                                  onChange={(event) =>
                                    updateSetting(setting.id, {
                                      include_year_month: event.target.checked,
                                    })
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                                />
                                YYYYMM
                              </label>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-mono text-xs font-extrabold text-blue-600">
                                {setting.mode === "book"
                                  ? "Entered on invoice"
                                  : serialPreview(setting)}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <button
                                onClick={() => saveSetting(setting)}
                                disabled={saving}
                                className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-[10px] font-bold uppercase text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                {saving ? (
                                  <RefreshCw
                                    size={12}
                                    className="animate-spin"
                                  />
                                ) : (
                                  <Save size={12} />
                                )}
                                Save
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Main Settings Page ───────────────────────────────────────────
const SAMPLE_PRINT_DATA: Record<PrintableDocumentType, PrintableDocumentData> = {
  cash_sale_invoice: {
    type: "cash_sale_invoice",
    title: "Cash Sales Invoice",
    number: "CSH-202605-0042",
    status: "paid",
    date: "2026-05-17",
    partyLabel: "Customer",
    partyName: "Cash Customer",
    departmentName: "Main Sales",
    meta: [
      { label: "Payment Method", value: "Cash" },
      { label: "Payment Ref", value: "PAY-1009" },
    ],
    items: [
      { description: "Brake Pad Set", quantity: 2, unitPrice: 28, amount: 56 },
      { description: "Oil Filter", quantity: 1, unitPrice: 12, amount: 12 },
    ],
    summaryRows: [
      { label: "Subtotal", value: "$68.00" },
      { label: "Discount", value: "-$3.00", negative: true },
      { label: "Total", value: "$65.00", emphasis: true },
    ],
  },
  credit_sale_invoice: {
    type: "credit_sale_invoice",
    title: "Credit Sale Invoice",
    number: "CRD-202605-0018",
    status: "current",
    date: "2026-05-17",
    dueDate: "2026-06-16",
    partyLabel: "Customer",
    partyName: "Ahmed Mohamed",
    departmentName: "Wholesale",
    items: [
      { description: "Shock Absorber", quantity: 4, unitPrice: 45, amount: 180 },
      { description: "Air Filter", quantity: 3, unitPrice: 15, amount: 45 },
    ],
    summaryRows: [
      { label: "Subtotal", value: "$225.00" },
      { label: "Tax", value: "$11.25" },
      { label: "Balance Due", value: "$236.25", emphasis: true },
    ],
  },
  purchase_order: {
    type: "purchase_order",
    title: "Purchase Order",
    number: "PO-2026-017",
    status: "ordered",
    date: "2026-05-17",
    dueDate: "2026-05-25",
    partyLabel: "Supplier",
    partyName: "Hodan Auto Imports",
    secondaryPartyLabel: "Target Location",
    secondaryPartyName: "Main Store",
    items: [
      { description: "Ordered items", quantity: 35, note: "Mixed spare parts" },
    ],
    summaryRows: [
      { label: "Total Items Ordered", value: "35", emphasis: true },
    ],
  },
  report: {
    type: "report",
    title: "Financial Report",
    number: "RPT-2026-05",
    date: "2026-05-17",
    meta: [
      { label: "Period", value: "2026-05-01 to 2026-05-17" },
      { label: "Prepared By", value: "Daryeel ERP" },
    ],
    reportGroups: [
      {
        title: "Profit or Loss",
        rows: [
          { label: "Net Revenue", value: "$12,400.00" },
          { label: "Gross Profit", value: "$4,850.00" },
          { label: "Net Profit", value: "$3,210.00", emphasis: true },
        ],
      },
      {
        title: "Cash Flow",
        rows: [
          { label: "Operating Cash Flow", value: "$2,950.00" },
          { label: "Net Cash Flow", value: "$2,120.00", emphasis: true },
        ],
      },
    ],
  },
};

function DocumentsTab() {
  const { settings, refresh } = useSettings();
  const authFetch = useAuthFetch();
  const toast = useToast();
  const [activeType, setActiveType] =
    useState<PrintableDocumentType>("cash_sale_invoice");
  const [templates, setTemplates] = useState(() =>
    mergeDocumentTemplates(settings.document_templates),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTemplates(mergeDocumentTemplates(settings.document_templates));
  }, [settings.document_templates]);

  const activeTemplate = templates[activeType];

  const updateTemplate = (patch: Partial<DocumentTemplate>) => {
    setTemplates((current) => ({
      ...current,
      [activeType]: { ...current[activeType], ...patch },
    }));
  };

  const updateSection = (
    index: number,
    patch: Partial<DocumentSectionTemplate>,
  ) => {
    setTemplates((current) => {
      const sections = [...current[activeType].sections];
      sections[index] = { ...sections[index], ...patch };
      return {
        ...current,
        [activeType]: { ...current[activeType], sections },
      };
    });
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= activeTemplate.sections.length) return;
    setTemplates((current) => {
      const sections = [...current[activeType].sections];
      const [section] = sections.splice(index, 1);
      sections.splice(nextIndex, 0, section);
      return {
        ...current,
        [activeType]: { ...current[activeType], sections },
      };
    });
  };

  const addCustomSection = () => {
    const section: DocumentSectionTemplate = {
      id: `custom-${Date.now()}`,
      label: "Custom Section",
      visible: true,
      kind: "custom",
      content:
        "Document {{document_number}} for {{party_name}}\nTotal: {{total}}",
    };
    updateTemplate({ sections: [...activeTemplate.sections, section] });
  };

  const removeSection = (index: number) => {
    const section = activeTemplate.sections[index];
    if (section.kind !== "custom") {
      updateSection(index, { visible: false });
      return;
    }
    updateTemplate({
      sections: activeTemplate.sections.filter((_, i) => i !== index),
    });
  };

  const resetActiveTemplate = () => {
    setTemplates((current) => ({
      ...current,
      [activeType]: { ...DEFAULT_DOCUMENT_TEMPLATES[activeType] },
    }));
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/settings`, {
        method: "PUT",
        body: JSON.stringify({ document_templates: templates }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save templates");
      await refresh();
      toast.success("Document print settings saved.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save print settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  const previewHtml = renderPrintableDocumentHtml(
    activeType,
    {
      ...SAMPLE_PRINT_DATA[activeType],
      title: activeTemplate.title || SAMPLE_PRINT_DATA[activeType].title,
    },
    { ...settings, document_templates: templates },
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(360px,520px)_1fr]">
      <div className="space-y-5">
        <div>
          <h3 className="text-base font-extrabold text-slate-800">
            Print Documents
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Control printed invoices, purchase orders, and accounting reports.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
          {DOCUMENT_TYPE_OPTIONS.map((doc) => (
            <button
              key={doc.id}
              onClick={() => setActiveType(doc.id)}
              className={`rounded-lg px-3 py-2 text-left text-xs font-bold transition-colors ${
                activeType === doc.id
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
              title={doc.description}
            >
              {doc.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Document Title
              </label>
              <input
                value={activeTemplate.title}
                onChange={(event) =>
                  updateTemplate({ title: event.target.value })
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Paper
              </label>
              <select
                value={activeTemplate.paperSize}
                onChange={(event) =>
                  updateTemplate({
                    paperSize:
                      event.target.value as DocumentTemplate["paperSize"],
                  })
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
              >
                <option value="A4">A4</option>
                <option value="Letter">Letter</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Orientation
              </label>
              <select
                value={activeTemplate.orientation}
                onChange={(event) =>
                  updateTemplate({
                    orientation:
                      event.target.value as DocumentTemplate["orientation"],
                  })
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Header Style
              </label>
              <select
                value={activeTemplate.headerStyle}
                onChange={(event) =>
                  updateTemplate({
                    headerStyle:
                      event.target.value as DocumentTemplate["headerStyle"],
                  })
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
              >
                <option value="classic">Classic</option>
                <option value="boxed">Boxed</option>
                <option value="compact">Compact</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Font
              </label>
              <select
                value={activeTemplate.fontFamily}
                onChange={(event) =>
                  updateTemplate({
                    fontFamily:
                      event.target.value as DocumentTemplate["fontFamily"],
                  })
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
              >
                <option value="Inter">Inter</option>
                <option value="Arial">Arial</option>
                <option value="Georgia">Georgia</option>
                <option value="Courier">Courier</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Font Size
              </label>
              <input
                type="number"
                min={9}
                max={16}
                value={activeTemplate.fontSize}
                onChange={(event) =>
                  updateTemplate({ fontSize: Number(event.target.value) || 12 })
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Margin (mm)
              </label>
              <input
                type="number"
                min={4}
                max={30}
                value={activeTemplate.marginMm}
                onChange={(event) =>
                  updateTemplate({ marginMm: Number(event.target.value) || 12 })
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Accent Color
              </label>
              <div className="mt-1 flex h-10 overflow-hidden rounded-lg border border-slate-200">
                <input
                  type="color"
                  value={activeTemplate.accentColor}
                  onChange={(event) =>
                    updateTemplate({ accentColor: event.target.value })
                  }
                  className="h-full w-12 cursor-pointer border-0 bg-white p-1"
                />
                <input
                  value={activeTemplate.accentColor}
                  onChange={(event) =>
                    updateTemplate({ accentColor: event.target.value })
                  }
                  className="min-w-0 flex-1 px-3 font-mono text-xs font-bold outline-none"
                />
              </div>
            </div>
            <label className="flex h-10 items-center justify-between rounded-lg border border-slate-200 px-3 text-sm font-bold text-slate-600">
              Show logo box
              <input
                type="checkbox"
                checked={activeTemplate.showLogoBox}
                onChange={(event) =>
                  updateTemplate({ showLogoBox: event.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Watermark
              </label>
              <input
                value={activeTemplate.watermark}
                onChange={(event) =>
                  updateTemplate({ watermark: event.target.value })
                }
                placeholder="PAID, DRAFT, COPY..."
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold uppercase outline-none focus:border-blue-500"
              />
            </div>
            <div className="md:col-span-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Footer Text
              </label>
              <textarea
                value={activeTemplate.footerText}
                onChange={(event) =>
                  updateTemplate({ footerText: event.target.value })
                }
                rows={2}
                className="mt-1 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-extrabold text-slate-800">
                Document Sections
              </p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Move, hide, add, or delete printed parts
              </p>
            </div>
            <button
              type="button"
              onClick={addCustomSection}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
            >
              <Plus size={13} /> Add Section
            </button>
          </div>
          <div className="space-y-3">
            {activeTemplate.sections.map((section, index) => (
              <div
                key={section.id}
                className={`rounded-lg border p-3 ${
                  section.visible
                    ? "border-slate-200 bg-white"
                    : "border-slate-100 bg-slate-50 opacity-70"
                }`}
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => moveSection(index, -1)}
                    disabled={index === 0}
                    title="Move up"
                    className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveSection(index, 1)}
                    disabled={index === activeTemplate.sections.length - 1}
                    title="Move down"
                    className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <label className="flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5 text-[10px] font-bold uppercase text-slate-500">
                    <input
                      type="checkbox"
                      checked={section.visible}
                      onChange={(event) =>
                        updateSection(index, { visible: event.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                    />
                    Show
                  </label>
                  <input
                    value={section.label}
                    onChange={(event) =>
                      updateSection(index, { label: event.target.value })
                    }
                    className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm font-bold outline-none focus:border-blue-500"
                  />
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-bold uppercase text-slate-500">
                    {section.kind === "custom" ? "Custom" : "Built In"}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeSection(index)}
                    title={section.kind === "custom" ? "Delete" : "Hide"}
                    className="rounded-md border border-red-200 p-1.5 text-red-500 hover:bg-red-50"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                {section.kind === "custom" && (
                  <textarea
                    value={section.content || ""}
                    onChange={(event) =>
                      updateSection(index, { content: event.target.value })
                    }
                    rows={3}
                    className="mt-3 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold outline-none focus:border-blue-500"
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            Save Print Settings
          </button>
          <button
            onClick={resetActiveTemplate}
            className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw size={14} /> Reset This Document
          </button>
        </div>
      </div>

      <div className="min-w-0">
        <div className="sticky top-20">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Live Print Preview
            </p>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-[10px] font-bold uppercase text-blue-700">
              {activeTemplate.paperSize} {activeTemplate.orientation}
            </span>
          </div>
          <iframe
            title="Document print preview"
            srcDoc={previewHtml}
            className="h-[760px] w-full rounded-xl border border-slate-200 bg-white shadow-sm"
          />
        </div>
      </div>
    </div>
  );
}

type Tab =
  | "company"
  | "appearance"
  | "documents"
  | "accounts"
  | "serials"
  | "security"
  | "permissions";

export default function Settings() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<Tab>("company");

  const tabs = [
    { id: "company" as Tab, label: "Company Info", icon: Building2 },
    { id: "appearance" as Tab, label: "Appearance", icon: Palette },
    { id: "documents" as Tab, label: "Documents", icon: Printer },
    { id: "accounts" as Tab, label: "Accounts", icon: BookOpen },
    { id: "serials" as Tab, label: "Serial Numbers", icon: Hash },
    { id: "security" as Tab, label: "Security", icon: Shield },
    ...(user?.role === "admin"
      ? [{ id: "permissions" as Tab, label: "Permissions", icon: Users }]
      : []),
  ];

  return (
    <div className="pt-4 px-8 pb-10 bg-slate-50 min-h-screen font-sans">
      <div className="mb-6">
        <h2 className="text-3xl font-extrabold text-slate-800 tracking-tight">
          Settings
        </h2>
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
          SYSTEM CONFIGURATION · ADMIN ONLY
        </p>
      </div>

      <div className="flex gap-2 mb-8 bg-white p-1.5 rounded-xl border border-slate-200 shadow-sm w-fit">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold transition-all
                ${activeTab === tab.id ? "bg-blue-600 text-white shadow-md" : "text-slate-600 hover:bg-slate-50"}`}
            >
              <Icon size={15} /> {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "company" && <CompanyTab />}
      {activeTab === "appearance" && <AppearanceTab />}
      {activeTab === "documents" && <DocumentsTab />}
      {activeTab === "accounts" && <ChartOfAccountsTab />}
      {activeTab === "serials" && <SerialNumbersTab />}
      {activeTab === "security" && <SecurityTab />}
      {activeTab === "permissions" && <PermissionsTab />}
    </div>
  );
}
