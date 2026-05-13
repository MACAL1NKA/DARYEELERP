// src/pages/AdminPanel.tsx
import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  type ReactElement,
} from "react";
import {
  Users,
  Plus,
  Edit2,
  UserX,
  UserCheck,
  Eye,
  EyeOff,
  Search,
  Activity,
  X,
  RefreshCw,
  AlertTriangle,
  DollarSign,
  CreditCard,
  Package,
  Receipt,
  LogIn,
  LogOut,
  Loader2,
  Building2,
  Store,
  Warehouse,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  useAuth,
  useAuthFetch,
  type DepartmentType,
  type Department,
} from "../AuthContext";
import API_BASE_URL from "../config";

// ─── Types ────────────────────────────────────────────────────────
interface StaffUser {
  id: number;
  username: string;
  full_name: string;
  role: string;
  is_active: boolean;
  created_at: string;
  last_login?: string;
  department_id: number | null;
  department_name: string | null;
  department_type: DepartmentType | null;
}

interface LogEntry {
  id: number;
  user_id: number;
  username: string;
  full_name: string;
  action: string;
  module: string;
  reference?: string;
  description?: string;
  amount?: number;
  department_id?: number;
  department_name?: string;
  created_at: string;
}

interface StoreLocation {
  id: number;
  name: string;
  type: "store" | "shop" | "warehouse" | string;
  address?: string | null;
  is_active: boolean;
  total_items?: number | string;
  total_quantity?: number | string;
  total_value?: number | string;
  can_delete?: boolean;
}

interface PaymentMethod {
  id: number;
  method_key: string;
  display_name: string;
  kind: string;
  currency: string;
  account_name: string;
  is_active: boolean;
  can_delete?: boolean;
}

type Tab = "departments" | "users" | "stores" | "payments" | "activity";

// ─── Constants ────────────────────────────────────────────────────
const ROLES = [
  "admin",
  "manager",
  "accountant",
  "cashier",
  "staff",
  "store",
] as const;
const LOG_LIMIT = 500;

const DEPT_TYPE_META: Record<
  DepartmentType,
  {
    label: string;
    icon: ReactElement;
    bg: string;
    text: string;
    border: string;
  }
> = {
  selling: {
    label: "Selling Dept",
    icon: <Store size={16} className="text-teal-600" />,
    bg: "bg-teal-50",
    text: "text-teal-700",
    border: "border-teal-200",
  },
  store: {
    label: "Store Dept",
    icon: <Warehouse size={16} className="text-blue-600" />,
    bg: "bg-blue-50",
    text: "text-blue-700",
    border: "border-blue-200",
  },
  management: {
    label: "Management",
    icon: <ShieldCheck size={16} className="text-purple-600" />,
    bg: "bg-purple-50",
    text: "text-purple-700",
    border: "border-purple-200",
  },
};

const ACTION_ICONS: Record<string, ReactElement> = {
  CASH_SALE: <Receipt size={12} className="text-blue-500" />,
  CREDIT_SALE: <CreditCard size={12} className="text-purple-500" />,
  CREDIT_PAYMENT: <DollarSign size={12} className="text-green-500" />,
  WRITE_OFF: <AlertTriangle size={12} className="text-red-500" />,
  CREATE_CUSTOMER: <Users size={12} className="text-slate-500" />,
  CREATE_USER: <UserCheck size={12} className="text-blue-400" />,
  UPDATE_USER: <Edit2 size={12} className="text-slate-400" />,
  DEACTIVATE_USER: <UserX size={12} className="text-red-400" />,
  LOGIN: <LogIn size={12} className="text-green-400" />,
  LOGOUT: <LogOut size={12} className="text-slate-400" />,
  ADD_STOCK: <Package size={12} className="text-teal-500" />,
};

const ACTION_COLORS: Record<string, string> = {
  CASH_SALE: "bg-blue-50 text-blue-700",
  CREDIT_SALE: "bg-purple-50 text-purple-700",
  CREDIT_PAYMENT: "bg-green-50 text-green-700",
  WRITE_OFF: "bg-red-50 text-red-700",
  CREATE_CUSTOMER: "bg-slate-100 text-slate-600",
  CREATE_USER: "bg-blue-50 text-blue-700",
  UPDATE_USER: "bg-yellow-50 text-yellow-700",
  DEACTIVATE_USER: "bg-red-50 text-red-700",
  LOGIN: "bg-green-50 text-green-700",
  LOGOUT: "bg-slate-100 text-slate-500",
  ADD_STOCK: "bg-teal-50 text-teal-700",
};

const ROLE_AVATAR_BG: Record<string, string> = {
  admin: "bg-red-500",
  manager: "bg-purple-500",
  accountant: "bg-purple-400",
  cashier: "bg-teal-500",
  staff: "bg-blue-600",
  store: "bg-blue-600",
};

const ROLE_BADGE: Record<string, string> = {
  admin: "bg-red-100 text-red-700",
  manager: "bg-purple-100 text-purple-700",
  accountant: "bg-purple-100 text-purple-600",
  cashier: "bg-teal-100 text-teal-700",
  staff: "bg-blue-100 text-blue-700",
  store: "bg-blue-100 text-blue-700",
};

// ─── Helpers ──────────────────────────────────────────────────────
function fmtMoney(n: number) {
  return Number(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// ─── Shared UI ────────────────────────────────────────────────────
function Spinner() {
  return (
    <div className="flex items-center justify-center py-14">
      <div className="w-7 h-7 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function InlineError({ message }: { message: string }) {
  return (
    <div
      className="flex items-center gap-2 bg-red-50 border border-red-200
      text-red-700 px-3 py-2 rounded-lg text-sm"
    >
      <AlertTriangle size={14} /> {message}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: string;
  icon: React.ElementType;
  color: string;
}) {
  return (
    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
      <div className="flex items-center justify-between mb-1">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          {label}
        </p>
        <Icon size={14} className="text-slate-400" />
      </div>
      <p className={`text-2xl font-extrabold font-mono ${color}`}>{value}</p>
    </div>
  );
}

// ─── Department Modal ─────────────────────────────────────────────
interface DeptModalProps {
  editDept?: Department;
  locations: StoreLocation[];
  onClose: () => void;
  onSaved: () => void;
}

function DeptModal({ editDept, locations, onClose, onSaved }: DeptModalProps) {
  const authFetch = useAuthFetch();
  const isEdit = !!editDept;

  const [name, setName] = useState(editDept?.name ?? "");
  const [type, setType] = useState<DepartmentType>(editDept?.type ?? "selling");
  const [locationIds, setLocationIds] = useState<string[]>(
    editDept?.location_ids?.map(String) ??
      (editDept?.location_id ? [String(editDept.location_id)] : []),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSave = async () => {
    setError("");
    if (!name.trim()) {
      setError("Department name is required.");
      return;
    }

    setSaving(true);
    try {
      const url = isEdit
        ? `${API_BASE_URL}/api/departments/${editDept!.id}`
        : `${API_BASE_URL}/api/departments`;
      const res = await authFetch(url, {
        method: isEdit ? "PUT" : "POST",
        body: JSON.stringify({
          name: name.trim(),
          type,
          location_ids: locationIds.map(Number),
          location_id: locationIds[0] ? Number(locationIds[0]) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError((data as { error?: string }).error ?? "Save failed");
        return;
      }
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setSaving(false);
    }
  };

  const inputCls = `w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm
    outline-none focus:ring-2 focus:ring-blue-500 bg-white`;
  const labelCls = `text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5`;
  const toggleLocation = (id: number) => {
    const key = String(id);
    setLocationIds((prev) =>
      prev.includes(key) ? prev.filter((value) => value !== key) : [...prev, key],
    );
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h4 className="font-extrabold text-slate-800">
            {isEdit ? "Edit Department" : "Create Department"}
          </h4>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <InlineError message={error} />}

          <div>
            <label className={labelCls}>Department Name *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Selling Dept 1"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>Type *</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DepartmentType)}
              className={inputCls}
            >
              <option value="selling">Selling Department</option>
              <option value="store">Store Department</option>
              <option value="management">Management</option>
            </select>
            <p className="text-[10px] text-slate-400 mt-1">
              Selling: retail sales · Store: inventory + wholesale · Management:
              full view
            </p>
          </div>

          <div>
            <label className={labelCls}>Managed Locations</label>
            <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5">
              {locations.length === 0 ? (
                <p className="px-2 py-3 text-xs font-semibold text-slate-400">
                  No active stock locations found.
                </p>
              ) : (
                locations.map((location) => {
                  const checked = locationIds.includes(String(location.id));
                  return (
                    <label
                      key={location.id}
                      className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-sm font-semibold cursor-pointer border ${
                        checked
                          ? "bg-blue-50 border-blue-200 text-blue-700"
                          : "bg-white border-slate-200 text-slate-600"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLocation(location.id)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      <span className="flex-1 truncate">{location.name}</span>
                      <span className="text-[10px] uppercase text-slate-400">
                        {location.type || "location"}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <p className="text-[10px] text-slate-400 mt-1">
              The first selected location is used as the default for older sales flows.
            </p>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-lg text-sm
              font-bold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-bold
              hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {isEdit ? "Save Changes" : "Create Department"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── User Form Modal ──────────────────────────────────────────────
function StoreLocationModal({
  editLocation,
  onClose,
  onSaved,
}: {
  editLocation?: StoreLocation;
  onClose: () => void;
  onSaved: () => void;
}) {
  const authFetch = useAuthFetch();
  const isEdit = !!editLocation;
  const [name, setName] = useState(editLocation?.name ?? "");
  const [type, setType] = useState(editLocation?.type ?? "store");
  const [address, setAddress] = useState(editLocation?.address ?? "");
  const [isActive, setIsActive] = useState(editLocation?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const inputCls = `w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm
    outline-none focus:ring-2 focus:ring-blue-500 bg-white`;
  const labelCls = `text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5`;

  const handleSave = async () => {
    setError("");
    if (!name.trim()) {
      setError("Store name is required.");
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch(
        isEdit
          ? `${API_BASE_URL}/api/locations/${editLocation!.id}`
          : `${API_BASE_URL}/api/locations`,
        {
          method: isEdit ? "PUT" : "POST",
          body: JSON.stringify({
            name: name.trim(),
            type,
            address: address.trim() || null,
            ...(isEdit ? { is_active: isActive } : {}),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setError((data as { error?: string }).error ?? "Save failed");
        return;
      }
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h4 className="font-extrabold text-slate-800">
            {isEdit ? "Edit Store / Branch" : "Add Store / Branch"}
          </h4>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <InlineError message={error} />}
          <div>
            <label className={labelCls}>Name *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Example: Main Store"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Type *</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className={inputCls}
            >
              <option value="store">Store</option>
              <option value="shop">Branch / Shop</option>
              <option value="warehouse">Warehouse</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Address / Location</label>
            <textarea
              value={address || ""}
              onChange={(e) => setAddress(e.target.value)}
              rows={3}
              className={inputCls}
              placeholder="Street, area, or branch location"
            />
          </div>
          {isEdit && (
            <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5">
              <span className="text-sm font-bold text-slate-700">Active</span>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-lg text-sm
              font-bold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-bold
              hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {isEdit ? "Save Changes" : "Add Store"}
          </button>
        </div>
      </div>
    </div>
  );
}

function PaymentMethodModal({
  editMethod,
  onClose,
  onSaved,
}: {
  editMethod?: PaymentMethod;
  onClose: () => void;
  onSaved: () => void;
}) {
  const authFetch = useAuthFetch();
  const isEdit = !!editMethod;
  const [displayName, setDisplayName] = useState(editMethod?.display_name ?? "");
  const [kind, setKind] = useState(editMethod?.kind ?? "cash");
  const [currency, setCurrency] = useState(editMethod?.currency ?? "USD");
  const [accountName, setAccountName] = useState(
    editMethod?.account_name ?? "Cash on Hand",
  );
  const [isActive, setIsActive] = useState(editMethod?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const inputCls = `w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm
    outline-none focus:ring-2 focus:ring-blue-500 bg-white`;
  const labelCls = `text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5`;

  const save = async () => {
    setError("");
    if (!displayName.trim()) {
      setError("Payment method name is required.");
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch(
        isEdit
          ? `${API_BASE_URL}/api/payment-methods/${editMethod!.id}`
          : `${API_BASE_URL}/api/payment-methods`,
        {
          method: isEdit ? "PUT" : "POST",
          body: JSON.stringify({
            display_name: displayName.trim(),
            kind,
            currency,
            account_name: accountName.trim() || displayName.trim(),
            is_active: isActive,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError((data as { error?: string }).error ?? "Save failed");
        return;
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h4 className="font-extrabold text-slate-800">
            {isEdit ? "Edit Payment Method" : "Add Payment Method"}
          </h4>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <InlineError message={error} />}
          <div>
            <label className={labelCls}>Name *</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={inputCls}
              placeholder="Example: Zaad Dollar"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Type</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className={inputCls}
              >
                <option value="cash">Cash</option>
                <option value="mobile_money">Mobile Money</option>
                <option value="cheque">Cheque</option>
                <option value="bank">Bank</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className={inputCls}
              >
                <option value="USD">USD</option>
                <option value="SLSH">SLSH</option>
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Ledger Account</label>
            <input
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className={inputCls}
              placeholder="Cash on Hand - USD"
            />
          </div>
          {isEdit && (
            <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5">
              <span className="text-sm font-bold text-slate-700">Active</span>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-lg text-sm
              font-bold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-bold
              hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {isEdit ? "Save Changes" : "Add Method"}
          </button>
        </div>
      </div>
    </div>
  );
}

interface UserModalProps {
  editUser?: StaffUser;
  departments: Department[];
  onClose: () => void;
  onSaved: () => void;
}

function UserModal({
  editUser,
  departments,
  onClose,
  onSaved,
}: UserModalProps) {
  const authFetch = useAuthFetch();
  const isEdit = !!editUser;

  const [form, setForm] = useState({
    username: editUser?.username ?? "",
    full_name: editUser?.full_name ?? "",
    role: editUser?.role ?? "cashier",
    department_id: editUser?.department_id?.toString() ?? "",
    password: "",
    is_active: editUser?.is_active ?? true,
  });
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const patch = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((p) => ({ ...p, [k]: v }));

  // Auto-suggest role based on dept type
  const selectedDept = departments.find(
    (d) => String(d.id) === form.department_id,
  );
  const deptTypeHint =
    selectedDept?.type === "management"
      ? "admin / manager"
      : selectedDept?.type === "store"
        ? "store"
        : selectedDept?.type === "selling"
          ? "cashier / staff / accountant"
          : "";

  const handleSave = async () => {
    setError("");
    if (!form.full_name.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!isEdit && !form.username.trim()) {
      setError("Username is required.");
      return;
    }
    if (!isEdit && !form.password) {
      setError("Password is required.");
      return;
    }
    if (!form.department_id) {
      setError("Please assign a department.");
      return;
    }

    setSaving(true);
    try {
      const url = isEdit
        ? `${API_BASE_URL}/api/users/${editUser!.id}`
        : `${API_BASE_URL}/api/users`;
      const body = isEdit
        ? {
            full_name: form.full_name,
            role: form.role,
            department_id: Number(form.department_id),
            is_active: form.is_active,
            ...(form.password ? { password: form.password } : {}),
          }
        : {
            username: form.username,
            full_name: form.full_name,
            role: form.role,
            department_id: Number(form.department_id),
            password: form.password,
          };

      const res = await authFetch(url, {
        method: isEdit ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError((data as { error?: string }).error ?? "Save failed");
        return;
      }
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setSaving(false);
    }
  };

  const inputCls = `w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm
    outline-none focus:ring-2 focus:ring-blue-500`;
  const labelCls = `text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5`;

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h4 className="font-extrabold text-slate-800">
            {isEdit ? "Edit Staff" : "Add Staff Member"}
          </h4>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <InlineError message={error} />}

          {/* Department — first so role hint works */}
          <div>
            <label className={labelCls}>Department *</label>
            <select
              value={form.department_id}
              onChange={(e) => patch("department_id", e.target.value)}
              className={`${inputCls} bg-white`}
            >
              <option value="">Select department…</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            {deptTypeHint && (
              <p className="text-[10px] text-blue-500 font-semibold mt-1">
                Suggested roles for this dept: {deptTypeHint}
              </p>
            )}
          </div>

          {/* Username — create only */}
          {!isEdit && (
            <div>
              <label className={labelCls}>Username *</label>
              <input
                value={form.username}
                onChange={(e) =>
                  patch("username", e.target.value.toLowerCase().trim())
                }
                placeholder="e.g. ahmed.cashier"
                className={inputCls}
              />
            </div>
          )}

          <div>
            <label className={labelCls}>Full Name *</label>
            <input
              value={form.full_name}
              onChange={(e) => patch("full_name", e.target.value)}
              placeholder="e.g. Ahmed Mohamed"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>Role *</label>
            <select
              value={form.role}
              onChange={(e) => patch("role", e.target.value)}
              className={`${inputCls} bg-white`}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={labelCls}>
              {isEdit ? "New Password (blank = keep current)" : "Password *"}
            </label>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                value={form.password}
                onChange={(e) => patch("password", e.target.value)}
                placeholder={
                  isEdit ? "Leave blank to keep current" : "Min 6 characters"
                }
                className={`${inputCls} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {isEdit && (
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="is_active"
                checked={form.is_active}
                onChange={(e) => patch("is_active", e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              <label
                htmlFor="is_active"
                className="text-sm font-semibold text-slate-700"
              >
                Account Active
              </label>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-lg text-sm
              font-bold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-bold
              hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {isEdit ? "Save Changes" : "Add Staff"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Confirm Deactivate Modal ─────────────────────────────────────
function ConfirmDeactivateModal({
  user,
  onClose,
  onConfirm,
  title = "Deactivate User",
  message,
  confirmLabel = "Deactivate",
}: {
  user: StaffUser;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  title?: string;
  message?: string;
  confirmLabel?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handle = async () => {
    setLoading(true);
    setError("");
    try {
      await onConfirm();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-14 h-14 bg-red-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <UserX size={28} className="text-red-600" />
        </div>
        <h3 className="font-bold text-slate-800 text-lg text-center mb-1">
          {title}
        </h3>
        <p className="text-sm text-slate-500 text-center mb-4">
          {message ?? (
            <>
              <span className="font-bold text-slate-700">{user.full_name}</span>{" "}
              will no longer be able to log in.
            </>
          )}
        </p>
        {error && (
          <div className="mb-4">
            <InlineError message={error} />
          </div>
        )}
        <div className="flex gap-3">
          <button
            onClick={onClose}
            disabled={loading}
            className="flex-1 py-2.5 border border-slate-200 rounded-xl text-sm
              font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            onClick={handle}
            disabled={loading}
            className="flex-1 py-2.5 bg-red-600 text-white rounded-xl text-sm font-bold
              hover:bg-red-700 disabled:opacity-40 flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Deactivating…
              </>
            ) : (
              <>
                <UserX size={14} /> {confirmLabel}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Department Card ──────────────────────────────────────────────
function DeptCard({
  dept,
  staffCount,
  onEdit,
  onDelete,
}: {
  dept: Department;
  staffCount: number;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const meta = DEPT_TYPE_META[dept.type];
  const managedLocations =
    dept.locations && dept.locations.length > 0
      ? dept.locations
      : dept.location_name
        ? [{ id: dept.location_id ?? 0, name: dept.location_name, type: "" }]
        : [];
  return (
    <div className={`bg-white border ${meta.border} rounded-xl p-5 shadow-sm`}>
      <div className="flex items-start justify-between mb-3">
        <div
          className={`w-10 h-10 rounded-xl ${meta.bg} flex items-center justify-center`}
        >
          {meta.icon}
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={onEdit}
            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50
              rounded-lg transition-colors"
          >
            <Edit2 size={14} />
          </button>
          <button
            onClick={onDelete}
            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50
              rounded-lg transition-colors"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <h4 className="font-extrabold text-slate-800 text-base mb-0.5">
        {dept.name}
      </h4>
      <span
        className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5
        rounded-full ${meta.bg} ${meta.text} mb-3`}
      >
        {meta.label}
      </span>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400 font-medium">Staff</span>
          <span className="font-bold text-slate-700">{staffCount} members</span>
        </div>
        {managedLocations.length > 0 && (
          <div className="text-xs">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-slate-400 font-medium">Locations</span>
              <span className="font-bold text-slate-700">
                {managedLocations.length}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {managedLocations.slice(0, 3).map((location) => (
                <span
                  key={`${dept.id}-${location.id}-${location.name}`}
                  className="max-w-full truncate rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600"
                  title={location.name}
                >
                  {location.name}
                </span>
              ))}
              {managedLocations.length > 3 && (
                <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-500">
                  +{managedLocations.length - 3}
                </span>
              )}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400 font-medium">Status</span>
          <span
            className={`font-bold ${dept.is_active ? "text-green-600" : "text-red-500"}`}
          >
            {dept.is_active ? "Active" : "Inactive"}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── Main AdminPanel ──────────────────────────────────────────────
export default function AdminPanel() {
  const { user: me } = useAuth();
  const authFetch = useAuthFetch();

  const [activeTab, setActiveTab] = useState<Tab>("departments");

  // ── Departments ────────────────────────────────────────────────
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loadingDepts, setLoadingDepts] = useState(true);
  const [deptModal, setDeptModal] = useState<{
    open: boolean;
    edit?: Department;
  }>({ open: false });
  const [deleteDept, setDeleteDept] = useState<Department | null>(null);

  // ── Users ──────────────────────────────────────────────────────
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loadingU, setLoadingU] = useState(true);
  const [userModal, setUserModal] = useState<{
    open: boolean;
    edit?: StaffUser;
  }>({ open: false });
  const [deactivateTgt, setDeactivateTgt] = useState<StaffUser | null>(null);
  const [userDeptFilter, setUserDeptFilter] = useState("all");

  // ── Locations (for dept modal) ─────────────────────────────────
  const [locations, setLocations] = useState<StoreLocation[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(true);
  const [storeModal, setStoreModal] = useState<{
    open: boolean;
    edit?: StoreLocation;
  }>({ open: false });
  const [deleteStore, setDeleteStore] = useState<StoreLocation | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [loadingPaymentMethods, setLoadingPaymentMethods] = useState(true);
  const [paymentMethodModal, setPaymentMethodModal] = useState<{
    open: boolean;
    edit?: PaymentMethod;
  }>({ open: false });
  const [deletePaymentMethod, setDeletePaymentMethod] =
    useState<PaymentMethod | null>(null);

  // ── Activity log ───────────────────────────────────────────────
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loadingL, setLoadingL] = useState(false);
  const [logSearch, setLogSearch] = useState("");
  const [logModule, setLogModule] = useState("all");
  const [logAction] = useState("all");
  const [logDept, setLogDept] = useState("all");
  const [logFrom, setLogFrom] = useState("");
  const [logTo, setLogTo] = useState("");

  // ── Fetchers ───────────────────────────────────────────────────
  const loadDepartments = useCallback(async () => {
    setLoadingDepts(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/departments`);
      const data = await res.json();
      setDepartments(Array.isArray(data) ? data : []);
    } catch {
      /* keep */
    } finally {
      setLoadingDepts(false);
    }
  }, [authFetch]);

  const loadUsers = useCallback(async () => {
    setLoadingU(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/users`);
      const data = await res.json();
      setUsers(Array.isArray(data) ? data : []);
    } catch {
      /* keep */
    } finally {
      setLoadingU(false);
    }
  }, [authFetch]);

  const loadLocations = useCallback(async () => {
    setLoadingLocations(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/locations?include_stats=true&include_inactive=true`,
      );
      const data = await res.json();
      setLocations(Array.isArray(data) ? data : []);
    } catch {
      /* keep */
    } finally {
      setLoadingLocations(false);
    }
  }, [authFetch]);

  const loadPaymentMethods = useCallback(async () => {
    setLoadingPaymentMethods(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/payment-methods?include_inactive=true`,
      );
      const data = await res.json();
      setPaymentMethods(Array.isArray(data) ? data : []);
    } catch {
      /* keep */
    } finally {
      setLoadingPaymentMethods(false);
    }
  }, [authFetch]);

  const loadLogs = useCallback(async () => {
    setLoadingL(true);
    try {
      const params = new URLSearchParams({ limit: String(LOG_LIMIT) });
      if (logModule !== "all") params.set("module", logModule);
      if (logAction !== "all") params.set("action", logAction);
      if (logDept !== "all") params.set("department_id", logDept);
      if (logFrom) params.set("from", logFrom);
      if (logTo) params.set("to", logTo);
      const res = await authFetch(`${API_BASE_URL}/api/activity-log?${params}`);
      const data = await res.json();
      setLogs(Array.isArray(data) ? data : []);
    } catch {
      /* keep */
    } finally {
      setLoadingL(false);
    }
  }, [authFetch, logModule, logAction, logDept, logFrom, logTo]);

  useEffect(() => {
    loadDepartments();
    loadUsers();
    loadLocations();
    loadPaymentMethods();
  }, [loadDepartments, loadUsers, loadLocations, loadPaymentMethods]);

  useEffect(() => {
    if (activeTab === "activity") loadLogs();
  }, [activeTab, loadLogs]);

  // ── Department delete ──────────────────────────────────────────
  const handleDeleteDept = useCallback(
    async (dept: Department) => {
      const res = await authFetch(
        `${API_BASE_URL}/api/departments/${dept.id}`,
        {
          method: "DELETE",
        },
      );
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(
          (e as { error?: string }).error ?? "Failed to delete department",
        );
      }
      await loadDepartments();
      await loadUsers(); // refresh in case dept was unlinked from users
    },
    [authFetch, loadDepartments, loadUsers],
  );

  // ── User deactivate ────────────────────────────────────────────
  const handleDeleteStore = useCallback(
    async (location: StoreLocation) => {
      const res = await authFetch(`${API_BASE_URL}/api/locations/${location.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error((e as { error?: string }).error ?? "Failed to delete store");
      }
      await loadLocations();
      await loadDepartments();
    },
    [authFetch, loadDepartments, loadLocations],
  );

  const handleDeletePaymentMethod = useCallback(
    async (method: PaymentMethod) => {
      const res = await authFetch(
        `${API_BASE_URL}/api/payment-methods/${method.id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(
          (e as { error?: string }).error ?? "Failed to delete payment method",
        );
      }
      await loadPaymentMethods();
    },
    [authFetch, loadPaymentMethods],
  );

  const handleDeactivate = useCallback(
    async (u: StaffUser) => {
      const res = await authFetch(`${API_BASE_URL}/api/users/${u.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(
          (e as { error?: string }).error ?? "Failed to deactivate",
        );
      }
      await loadUsers();
    },
    [authFetch, loadUsers],
  );

  const handleReactivate = useCallback(
    async (u: StaffUser) => {
      await authFetch(`${API_BASE_URL}/api/users/${u.id}`, {
        method: "PUT",
        body: JSON.stringify({ is_active: true }),
      });
      await loadUsers();
    },
    [authFetch, loadUsers],
  );

  // ── Derived ────────────────────────────────────────────────────
  const staffPerDept = useMemo(() => {
    const map: Record<number, number> = {};
    users.forEach((u) => {
      if (u.department_id)
        map[u.department_id] = (map[u.department_id] ?? 0) + 1;
    });
    return map;
  }, [users]);

  const filteredUsers = useMemo(() => {
    if (userDeptFilter === "all") return users;
    if (userDeptFilter === "none") return users.filter((u) => !u.department_id);
    return users.filter((u) => String(u.department_id) === userDeptFilter);
  }, [users, userDeptFilter]);

  const filteredLogs = useMemo(() => {
    if (!logSearch.trim()) return logs;
    const q = logSearch.toLowerCase();
    return logs.filter(
      (l) =>
        l.full_name.toLowerCase().includes(q) ||
        l.description?.toLowerCase().includes(q) ||
        l.reference?.toLowerCase().includes(q),
    );
  }, [logs, logSearch]);

  const uniqueModules = useMemo(
    () => ["all", ...new Set(logs.map((l) => l.module))],
    [logs],
  );
  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return {
      totalDepts: departments.length,
      totalStores: locations.length,
      totalPaymentMethods: paymentMethods.length,
      totalUsers: users.length,
      activeUsers: users.filter((u) => u.is_active).length,
      todayLogs: logs.filter((l) => l.created_at.startsWith(today)).length,
    };
  }, [departments, locations, paymentMethods, users, logs]);

  // ─── Render ──────────────────────────────────────────────────
  return (
    <div className="p-8 pb-10 bg-slate-50 min-h-screen font-sans overflow-y-auto">
      {/* Header */}
      <div className="mb-6">
        <h2 className="text-3xl font-extrabold text-slate-800 tracking-tight">
          Admin Panel
        </h2>
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
          Departments - Staff Management - Stores Management - Payment Methods - Activity Log
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4 mb-6">
        <StatCard
          label="Departments"
          value={String(stats.totalDepts)}
          icon={Building2}
          color="text-slate-800"
        />
        <StatCard
          label="Stores"
          value={String(stats.totalStores)}
          icon={Store}
          color="text-teal-600"
        />
        <StatCard
          label="Payment Methods"
          value={String(stats.totalPaymentMethods)}
          icon={CreditCard}
          color="text-emerald-600"
        />
        <StatCard
          label="Total Staff"
          value={String(stats.totalUsers)}
          icon={Users}
          color="text-blue-600"
        />
        <StatCard
          label="Active Staff"
          value={String(stats.activeUsers)}
          icon={UserCheck}
          color="text-green-600"
        />
        <StatCard
          label="Today Activity"
          value={String(stats.todayLogs)}
          icon={Activity}
          color="text-purple-600"
        />
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6 bg-white p-1.5 rounded-xl border border-slate-200 shadow-sm w-fit">
        {(
          [
            { id: "departments", label: "Departments", icon: Building2 },
            { id: "users", label: "Staff", icon: Users },
            { id: "stores", label: "Stores Management", icon: Store },
            { id: "payments", label: "Payment Methods", icon: CreditCard },
            { id: "activity", label: "Activity Log", icon: Activity },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg transition-all
              text-sm font-bold ${
                activeTab === tab.id
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
          >
            <tab.icon size={15} /> {tab.label}
          </button>
        ))}
      </div>

      {/* ── DEPARTMENTS TAB ──────────────────────────────────────── */}
      {activeTab === "departments" && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-700 uppercase tracking-wide">
                Departments
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Each department has its own sales, credit, and accounting scope
              </p>
            </div>
            <button
              onClick={() => setDeptModal({ open: true })}
              className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2
                rounded-lg text-sm font-bold hover:bg-blue-700 transition-colors"
            >
              <Plus size={15} /> New Department
            </button>
          </div>

          {loadingDepts ? (
            <Spinner />
          ) : departments.length === 0 ? (
            <div className="py-16 text-center bg-white rounded-xl border border-slate-200">
              <Building2 size={32} className="mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-semibold text-slate-400">
                No departments yet
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Create departments to organise your staff and sales.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {departments.map((dept) => (
                <DeptCard
                  key={dept.id}
                  dept={dept}
                  staffCount={staffPerDept[dept.id] ?? 0}
                  onEdit={() => setDeptModal({ open: true, edit: dept })}
                  onDelete={() => setDeleteDept(dept)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── STAFF TAB ────────────────────────────────────────────── */}
      {activeTab === "users" && (
        <div>
          <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
            <h3 className="text-sm font-extrabold text-slate-700 uppercase tracking-wide">
              Staff Members
            </h3>
            <div className="flex items-center gap-3">
              {/* Department filter */}
              <select
                value={userDeptFilter}
                onChange={(e) => setUserDeptFilter(e.target.value)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs
                  font-semibold outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Departments</option>
                <option value="none">No Department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => setUserModal({ open: true })}
                className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2
                  rounded-lg text-sm font-bold hover:bg-blue-700 transition-colors"
              >
                <Plus size={15} /> Add Staff
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            {loadingU ? (
              <Spinner />
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    {[
                      "Staff Member",
                      "Username",
                      "Department",
                      "Role",
                      "Status",
                      "Last Login",
                      "Actions",
                    ].map((h) => (
                      <th
                        key={h}
                        className="px-5 py-3 text-[10px] font-bold text-slate-500
                        uppercase tracking-wider"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const deptMeta = u.department_type
                      ? DEPT_TYPE_META[u.department_type]
                      : null;
                    return (
                      <tr
                        key={u.id}
                        className={`hover:bg-slate-50 transition-colors ${!u.is_active ? "opacity-50" : ""}`}
                      >
                        {/* Avatar + name */}
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center
                              justify-center text-xs font-extrabold text-white flex-shrink-0
                              ${ROLE_AVATAR_BG[u.role] ?? "bg-slate-400"}`}
                            >
                              {u.full_name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p className="text-sm font-bold text-slate-800">
                                {u.full_name}
                              </p>
                              {u.id === me?.id && (
                                <p className="text-[10px] text-blue-500 font-bold uppercase">
                                  You
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-3 text-xs font-mono text-slate-600">
                          {u.username}
                        </td>

                        {/* Department badge */}
                        <td className="px-5 py-3">
                          {u.department_name && deptMeta ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5
                              rounded-full text-[10px] font-bold ${deptMeta.bg} ${deptMeta.text}`}
                            >
                              {deptMeta.icon}
                              {u.department_name}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">
                              No department
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold
                            uppercase ${ROLE_BADGE[u.role] ?? "bg-slate-100 text-slate-600"}`}
                          >
                            {u.role}
                          </span>
                        </td>

                        <td className="px-5 py-3">
                          <span
                            className={`flex items-center gap-1 text-[10px] font-bold
                            uppercase w-fit px-2 py-0.5 rounded-full ${
                              u.is_active
                                ? "bg-green-100 text-green-700"
                                : "bg-red-100 text-red-700"
                            }`}
                          >
                            {u.is_active ? (
                              <UserCheck size={10} />
                            ) : (
                              <UserX size={10} />
                            )}
                            {u.is_active ? "Active" : "Inactive"}
                          </span>
                        </td>

                        <td className="px-5 py-3 text-xs text-slate-500">
                          {u.last_login ? fmtDate(u.last_login) : "Never"}
                        </td>

                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() =>
                                setUserModal({ open: true, edit: u })
                              }
                              className="text-[10px] font-bold text-blue-600 hover:text-blue-800
                                bg-blue-50 hover:bg-blue-100 px-2.5 py-1.5 rounded-lg
                                transition-colors flex items-center gap-1"
                            >
                              <Edit2 size={11} /> Edit
                            </button>

                            {u.is_active && u.id !== me?.id && (
                              <button
                                onClick={() => setDeactivateTgt(u)}
                                className="text-[10px] font-bold text-red-600 border
                                  border-red-200 hover:bg-red-50 px-2.5 py-1.5 rounded-lg
                                  transition-colors flex items-center gap-1"
                              >
                                <UserX size={11} /> Disable
                              </button>
                            )}
                            {!u.is_active && (
                              <button
                                onClick={() => handleReactivate(u)}
                                className="text-[10px] font-bold text-green-600 border
                                  border-green-200 hover:bg-green-50 px-2.5 py-1.5 rounded-lg
                                  transition-colors flex items-center gap-1"
                              >
                                <UserCheck size={11} /> Enable
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-14 text-center">
                        <Users
                          size={28}
                          className="mx-auto mb-2 text-slate-300"
                        />
                        <p className="text-sm text-slate-400 font-medium">
                          No staff found
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ── ACTIVITY LOG TAB ─────────────────────────────────────── */}
      {activeTab === "stores" && (
        <div>
          <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
            <div>
              <h3 className="text-sm font-extrabold text-slate-700 uppercase tracking-wide">
                Stores Management
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Manage stores, shops, and warehouses used by inventory
              </p>
            </div>
            <button
              onClick={() => setStoreModal({ open: true })}
              className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2
                rounded-lg text-sm font-bold hover:bg-blue-700 transition-colors"
            >
              <Plus size={15} /> Add Store
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            {loadingLocations ? (
              <Spinner />
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    {[
                      "Store / Branch",
                      "Type",
                      "Address",
                      "Items",
                      "Quantity",
                      "Stock Value",
                      "Status",
                      "Actions",
                    ].map((h) => (
                      <th
                        key={h}
                        className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {locations.map((location) => {
                    const totalItems = Number(location.total_items || 0);
                    const totalQty = Number(location.total_quantity || 0);
                    const totalValue = Number(location.total_value || 0);
                    return (
                      <tr
                        key={location.id}
                        className={`hover:bg-slate-50 transition-colors ${
                          !location.is_active ? "opacity-60" : ""
                        }`}
                      >
                        <td className="px-5 py-3">
                          <p className="text-sm font-bold text-slate-800">
                            {location.name}
                          </p>
                          <p className="text-[10px] text-slate-400 font-mono">
                            LOC-{location.id}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                            {location.type}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-500 max-w-xs truncate">
                          {location.address || "No address"}
                        </td>
                        <td className="px-5 py-3 text-sm font-bold font-mono text-slate-800">
                          {totalItems}
                        </td>
                        <td className="px-5 py-3 text-sm font-bold font-mono text-slate-800">
                          {totalQty}
                        </td>
                        <td className="px-5 py-3 text-sm font-bold font-mono text-emerald-700">
                          ${fmtMoney(totalValue)}
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              location.is_active
                                ? "bg-green-100 text-green-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {location.is_active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() =>
                                setStoreModal({ open: true, edit: location })
                              }
                              className="text-[10px] font-bold text-blue-600 hover:text-blue-800
                                bg-blue-50 hover:bg-blue-100 px-2.5 py-1.5 rounded-lg
                                transition-colors flex items-center gap-1"
                            >
                              <Edit2 size={11} /> Edit
                            </button>
                            <button
                              onClick={() => setDeleteStore(location)}
                              disabled={!location.can_delete}
                              title={
                                location.can_delete
                                  ? "Delete unused store"
                                  : "Cannot delete a store already used by stock, departments, purchases, transfers, or movements"
                              }
                              className={`text-[10px] font-bold px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1 ${
                                location.can_delete
                                  ? "text-red-600 border border-red-200 hover:bg-red-50"
                                  : "text-slate-300 border border-slate-200 cursor-not-allowed"
                              }`}
                            >
                              <Trash2 size={11} /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {locations.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-14 text-center">
                        <Store size={28} className="mx-auto mb-2 text-slate-300" />
                        <p className="text-sm text-slate-400 font-medium">
                          No stores or branches found
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === "payments" && (
        <div>
          <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
            <div>
              <h3 className="text-sm font-extrabold text-slate-700 uppercase tracking-wide">
                Payment Methods
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Cashier receipt methods and ledger debit accounts
              </p>
            </div>
            <button
              onClick={() => setPaymentMethodModal({ open: true })}
              className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2
                rounded-lg text-sm font-bold hover:bg-blue-700 transition-colors"
            >
              <Plus size={15} /> Add Method
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            {loadingPaymentMethods ? (
              <Spinner />
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    {[
                      "Method",
                      "Type",
                      "Currency",
                      "Ledger Account",
                      "Status",
                      "Actions",
                    ].map((h) => (
                      <th
                        key={h}
                        className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paymentMethods.map((method) => (
                    <tr
                      key={method.id}
                      className={`hover:bg-slate-50 transition-colors ${
                        !method.is_active ? "opacity-60" : ""
                      }`}
                    >
                      <td className="px-5 py-3">
                        <p className="text-sm font-bold text-slate-800">
                          {method.display_name}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono">
                          {method.method_key}
                        </p>
                      </td>
                      <td className="px-5 py-3">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                          {method.kind.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs font-extrabold text-slate-700">
                        {method.currency}
                      </td>
                      <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                        {method.account_name}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            method.is_active
                              ? "bg-green-100 text-green-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {method.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() =>
                              setPaymentMethodModal({ open: true, edit: method })
                            }
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-800
                              bg-blue-50 hover:bg-blue-100 px-2.5 py-1.5 rounded-lg
                              transition-colors flex items-center gap-1"
                          >
                            <Edit2 size={11} /> Edit
                          </button>
                          <button
                            onClick={() => setDeletePaymentMethod(method)}
                            disabled={!method.can_delete}
                            title={
                              method.can_delete
                                ? "Delete unused payment method"
                                : "Deactivate methods already used by approved transactions"
                            }
                            className={`text-[10px] font-bold px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1 ${
                              method.can_delete
                                ? "text-red-600 border border-red-200 hover:bg-red-50"
                                : "text-slate-300 border border-slate-200 cursor-not-allowed"
                            }`}
                          >
                            <Trash2 size={11} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {paymentMethods.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-14 text-center">
                        <CreditCard
                          size={28}
                          className="mx-auto mb-2 text-slate-300"
                        />
                        <p className="text-sm text-slate-400 font-medium">
                          No payment methods found
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === "activity" && (
        <div>
          {/* Filters */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 mb-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Filter Activity Log
              </p>
              <button
                onClick={loadLogs}
                className="flex items-center gap-1.5 text-xs font-bold text-blue-600
                  hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg"
              >
                <RefreshCw size={12} /> Refresh
              </button>
            </div>

            <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
              {/* Search */}
              <div className="col-span-2 relative">
                <Search
                  size={13}
                  className="absolute left-3 top-2.5 text-slate-400"
                />
                <input
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Search user, description..."
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200
                    rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Department filter */}
              <select
                value={logDept}
                onChange={(e) => setLogDept(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg
                  text-xs outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>

              {/* Module */}
              <select
                value={logModule}
                onChange={(e) => setLogModule(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg
                  text-xs outline-none focus:ring-2 focus:ring-blue-500"
              >
                {uniqueModules.map((m) => (
                  <option key={m} value={m}>
                    {m === "all"
                      ? "All Modules"
                      : m.replace(/_/g, " ").toUpperCase()}
                  </option>
                ))}
              </select>

              {/* Date range + apply */}
              <input
                type="date"
                value={logFrom}
                onChange={(e) => setLogFrom(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg
                  text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex gap-2">
                <input
                  type="date"
                  value={logTo}
                  onChange={(e) => setLogTo(e.target.value)}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200
                    rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  onClick={loadLogs}
                  className="px-3 py-2 bg-blue-600 text-white rounded-lg text-xs
                    font-bold hover:bg-blue-700"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>

          {/* Log table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h4 className="font-bold text-slate-700 text-sm">Activity Log</h4>
              <span className="text-[10px] text-slate-400 font-bold uppercase">
                {filteredLogs.length} entries
              </span>
            </div>

            {loadingL ? (
              <Spinner />
            ) : filteredLogs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-slate-300">
                <Activity size={36} strokeWidth={1} />
                <p className="mt-2 text-sm font-semibold text-slate-400">
                  No activity found
                </p>
              </div>
            ) : (
              <div className="max-h-[600px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      {[
                        "Date & Time",
                        "User",
                        "Department",
                        "Action",
                        "Module",
                        "Reference",
                        "Description",
                        "Amount",
                      ].map((h) => (
                        <th
                          key={h}
                          className="px-4 py-2.5 text-[10px] font-bold
                          text-slate-500 uppercase tracking-wider"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {filteredLogs.map((log) => {
                      const deptMeta = log.department_name
                        ? departments.find((d) => d.id === log.department_id)
                        : null;
                      const meta = deptMeta
                        ? DEPT_TYPE_META[deptMeta.type]
                        : DEPT_TYPE_META.management;
                      const departmentName =
                        log.department_name || "Admin Department";

                      return (
                        <tr
                          key={log.id}
                          className="hover:bg-slate-50 transition-colors"
                        >
                          <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                            {fmtDateTime(log.created_at)}
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="text-xs font-bold text-slate-800">
                              {log.full_name}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {log.username}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            {departmentName && meta ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5
                                rounded-full text-[10px] font-bold ${meta.bg} ${meta.text}`}
                              >
                                {departmentName}
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">
                                —
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5
                              rounded-full text-[10px] font-bold uppercase ${
                                ACTION_COLORS[log.action] ??
                                "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {ACTION_ICONS[log.action]}
                              {log.action.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className="text-[10px] font-bold text-slate-500
                              bg-slate-100 px-2 py-0.5 rounded uppercase"
                            >
                              {log.module.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            {log.reference && (
                              <span className="text-xs font-bold font-mono text-blue-600">
                                {log.reference}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-600 max-w-xs truncate">
                            {log.description}
                          </td>
                          <td className="px-4 py-2.5">
                            {log.amount != null && Number(log.amount) > 0 && (
                              <span className="text-xs font-bold font-mono text-slate-800">
                                ${fmtMoney(Number(log.amount))}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Modals ─────────────────────────────────────────────── */}
      {deptModal.open && (
        <DeptModal
          editDept={deptModal.edit}
          locations={locations}
          onClose={() => setDeptModal({ open: false })}
          onSaved={() => {
            setDeptModal({ open: false });
            loadDepartments();
          }}
        />
      )}

      {storeModal.open && (
        <StoreLocationModal
          editLocation={storeModal.edit}
          onClose={() => setStoreModal({ open: false })}
          onSaved={() => {
            setStoreModal({ open: false });
            loadLocations();
            loadDepartments();
          }}
        />
      )}

      {paymentMethodModal.open && (
        <PaymentMethodModal
          editMethod={paymentMethodModal.edit}
          onClose={() => setPaymentMethodModal({ open: false })}
          onSaved={() => {
            setPaymentMethodModal({ open: false });
            loadPaymentMethods();
          }}
        />
      )}

      {deleteStore && (
        <ConfirmDeactivateModal
          user={{
            id: deleteStore.id,
            username: deleteStore.name,
            full_name: deleteStore.name,
            role: "store",
            is_active: deleteStore.is_active,
            created_at: "",
            department_id: null,
            department_name: null,
            department_type: null,
          }}
          onClose={() => setDeleteStore(null)}
          onConfirm={() => handleDeleteStore(deleteStore)}
          title="Delete Store / Branch"
          message={`${deleteStore.name} will be permanently deleted. This is only allowed when the store has no stock, movements, purchases, transfers, or department links.`}
          confirmLabel="Delete"
        />
      )}

      {deletePaymentMethod && (
        <ConfirmDeactivateModal
          user={{
            id: deletePaymentMethod.id,
            username: deletePaymentMethod.method_key,
            full_name: deletePaymentMethod.display_name,
            role: "payment",
            is_active: deletePaymentMethod.is_active,
            created_at: "",
            department_id: null,
            department_name: null,
            department_type: null,
          }}
          onClose={() => setDeletePaymentMethod(null)}
          onConfirm={() => handleDeletePaymentMethod(deletePaymentMethod)}
          title="Delete Payment Method"
          message={`${deletePaymentMethod.display_name} will be permanently deleted. Methods already used by receipts should be deactivated instead.`}
          confirmLabel="Delete"
        />
      )}

      {deleteDept && (
        <ConfirmDeactivateModal
          user={{
            ...deleteDept,
            username: deleteDept.name,
            full_name: deleteDept.name,
            role: "staff",
            is_active: deleteDept.is_active,
            created_at: "",
            department_id: null,
            department_name: null,
            department_type: null,
          }}
          onClose={() => setDeleteDept(null)}
          onConfirm={() => handleDeleteDept(deleteDept)}
          title="Delete Department"
          message={`${deleteDept.name} will be permanently deleted.`}
          confirmLabel="Delete"
        />
      )}

      {userModal.open && (
        <UserModal
          editUser={userModal.edit}
          departments={departments}
          onClose={() => setUserModal({ open: false })}
          onSaved={() => {
            setUserModal({ open: false });
            loadUsers();
          }}
        />
      )}

      {deactivateTgt && (
        <ConfirmDeactivateModal
          user={deactivateTgt}
          onClose={() => setDeactivateTgt(null)}
          onConfirm={() => handleDeactivate(deactivateTgt)}
        />
      )}
    </div>
  );
}
