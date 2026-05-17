import {
  useState,
  useEffect,
  useRef,
  useCallback,
  Fragment,
  type ReactElement,
} from "react";
import {
  Plus,
  Search,
  AlertTriangle,
  Loader2,
  ArrowRightLeft,
  ShoppingCart,
  History,
  Package,
  Warehouse,
  Store,
  TrendingDown,
  DollarSign,
  CheckCircle2,
  Clock,
  XCircle,
  X,
  RefreshCw,
  MapPin,
  Truck,
  AlertCircle,
  Banknote,
  Eye,
  ChevronRight,
  FileText,
  Pencil,
  Save,
  PenLine,
} from "lucide-react";
import { useAuth, useAuthFetch } from "../AuthContext";
import API_BASE_URL from "../config";
import ChangeRequestModal from "../components/ChangeRequestModal";

// ═══════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════

interface Part {
  id: number;
  serial_no?: string;
  part_name: string;
  description?: string;
  item_group?: string;
  part_number?: string;
  brand?: string;
  quantity: number;
  cost_price: string | null;
  cost_two_price?: string;
  c2_price?: string;
  selling_price: string;
  unit?: string;
  min_reorder_level?: number;
}

interface Location {
  id: number;
  name: string;
  type: "store" | "shop" | "warehouse";
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  is_user_department_location?: boolean;
}

interface StockLevel {
  part_id: number;
  part_name: string;
  serial_no?: string;
  part_number?: string;
  item_group?: string;
  brand?: string;
  unit?: string;
  quantity: number;
  min_reorder_level: number;
  cost_price: string;
  selling_price: string;
}

interface TransferLineItem {
  part_id: number;
  quantity: number;
}

interface TransferPayload {
  from_location_id: number;
  to_location_id: number;
  items: TransferLineItem[];
  notes: string;
}

interface Transfer {
  id: number;
  from_location: string;
  to_location: string;
  from_location_id?: number;
  to_location_id?: number;
  from_department_id?: number | null;
  from_department_name?: string | null;
  to_department_id?: number | null;
  to_department_name?: string | null;
  requested_by_department_id?: number | null;
  requested_by_department_name?: string | null;
  part_name: string;
  part_id?: number;
  quantity: number;
  requested_quantity?: number;
  status:
    | "requested"
    | "pending"
    | "in_transit"
    | "received"
    | "cancelled"
    | "rejected";
  created_at: string;
  created_by: string;
  notes?: string;
  unit_cost?: number;
  transfer_amount?: number;
}

interface Purchase {
  id: number;
  purchase_number: string;
  supplier: string;
  location_name: string;
  total_amount: number;
  amount_paid: number;
  payment_status: string;
  payment_method: string;
  notes?: string;
  created_by: string;
  created_at: string;
  item_count?: number;
  items?: PurchaseItem[];
}

interface PurchaseItem {
  id?: number;
  part_id?: number;
  part_name: string;
  quantity: number;
  unit_cost: number;
  subtotal: number;
  selling_price?: number;
}

interface Movement {
  id: number;
  part_name: string;
  location: string;
  location_id?: number;
  change: number;
  reason: string;
  reference: string;
  performed_by: string;
  performed_at: string;
  running_balance?: number;
}

interface Supplier {
  id: number;
  name: string;
}

interface ToastData {
  message: string;
  type: "success" | "error";
}

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function formatCurrency(n: number) {
  return `$${(Number(n) || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Normalize a raw purchase object so all numeric fields are numbers. */
function normalizePurchase(raw: any): Purchase {
  return {
    ...raw,
    total_amount: Number(raw.total_amount ?? 0),
    amount_paid: Number(raw.amount_paid ?? 0),
  };
}

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-700",
  in_transit: "bg-blue-100   text-blue-700",
  received: "bg-green-100  text-green-700",
  cancelled: "bg-red-100    text-red-700",
  rejected: "bg-red-100    text-red-700",
  requested: "bg-purple-100 text-purple-700",
  paid: "bg-green-100  text-green-700",
  partial: "bg-orange-100 text-orange-700",
  credit: "bg-red-100    text-red-700",
};

const STATUS_ICONS: Record<string, ReactElement> = {
  pending: <Clock size={11} />,
  in_transit: <Truck size={11} />,
  received: <CheckCircle2 size={11} />,
  cancelled: <XCircle size={11} />,
  rejected: <XCircle size={11} />,
  requested: <Clock size={11} />,
  paid: <CheckCircle2 size={11} />,
  partial: <Clock size={11} />,
  credit: <Banknote size={11} />,
};

const REASON_COLORS: Record<string, string> = {
  Sale: "bg-blue-100   text-blue-700",
  Return: "bg-purple-100 text-purple-700",
  "PO Receipt": "bg-green-100  text-green-700",
  "Transfer In": "bg-teal-100   text-teal-700",
  "Transfer Out": "bg-orange-100 text-orange-700",
  Adjustment: "bg-purple-100 text-purple-700",
  Damage: "bg-red-100    text-red-700",
  "Opening Stock": "bg-slate-100  text-slate-600",
  Purchase: "bg-green-100  text-green-700",
  "Write-Off": "bg-red-100    text-red-600",
};

// ═══════════════════════════════════════════════════════════════════
// REUSABLE SMALL COMPONENTS
// ═══════════════════════════════════════════════════════════════════

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full
      text-[10px] font-bold uppercase
      ${STATUS_STYLES[status] || "bg-slate-100 text-slate-500"}`}
    >
      {STATUS_ICONS[status]}
      {status.replace("_", " ")}
    </span>
  );
}

function StatCard({
  icon,
  label,
  value,
  color,
}: {
  icon: ReactElement;
  label: string;
  value: string;
  color: string;
}) {
  const bg: Record<string, string> = {
    blue: "bg-blue-50",
    orange: "bg-orange-50",
    red: "bg-red-50",
    emerald: "bg-emerald-50",
    slate: "bg-slate-50",
  };
  return (
    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
      <div
        className={`w-10 h-10 rounded-xl ${bg[color] || "bg-slate-50"}
        flex items-center justify-center flex-shrink-0`}
      >
        {icon}
      </div>
      <div>
        <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">
          {label}
        </p>
        <p className="text-xl font-bold text-slate-800 leading-tight">
          {value}
        </p>
      </div>
    </div>
  );
}

function Toast({
  message,
  type,
  onDone,
}: {
  message: string;
  type: "success" | "error";
  onDone: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onDone, 3500);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div
      className={`fixed bottom-6 right-6 z-[100] flex items-center gap-3
        px-5 py-3.5 rounded-2xl shadow-2xl text-white font-semibold text-sm
        ${type === "success" ? "bg-emerald-600" : "bg-red-600"}`}
      style={{ animation: "slideUp .25s ease-out" }}
    >
      {type === "success" ? (
        <CheckCircle2 size={17} />
      ) : (
        <AlertCircle size={17} />
      )}
      {message}
    </div>
  );
}

function Spinner({ text }: { text?: string }) {
  return (
    <div className="py-24 flex items-center justify-center gap-3 text-slate-400">
      <Loader2 size={22} className="animate-spin" />
      <span className="text-sm">{text || "Loading…"}</span>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// HOOK: debounced fetch with AbortController (fixes race condition)
// ═══════════════════════════════════════════════════════════════════

function useDebounceSearch<T>(
  authFetch: any,
  buildUrl: (q: string) => string | null,
  minLength = 2,
  delay = 300,
) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const trimmedQuery = query.trim();
    const isWildcardQuery = trimmedQuery === "*" || trimmedQuery === "%";

    // Cancel previous request + timer
    abortRef.current?.abort();
    if (timerRef.current) clearTimeout(timerRef.current);

    if (!isWildcardQuery && trimmedQuery.length < minLength) {
      setLoading(false);
      setResults([]);
      return;
    }

    timerRef.current = setTimeout(() => {
      const url = buildUrl(trimmedQuery);
      if (!url) return;

      abortRef.current = new AbortController();
      const { signal } = abortRef.current;
      setLoading(true);

      authFetch(url, { signal })
        .then((r: Response) => r.json())
        .then((d: T[]) => {
          if (!signal.aborted) setResults(d);
        })
        .catch((err: Error) => {
          if (err.name !== "AbortError") setResults([]);
        })
        .finally(() => {
          if (!signal.aborted) setLoading(false);
        });
    }, delay);

    return () => {
      abortRef.current?.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [query, authFetch, buildUrl, minLength, delay]);

  const clear = useCallback(() => {
    setQuery("");
    setResults([]);
    abortRef.current?.abort();
    if (timerRef.current) clearTimeout(timerRef.current);
    setLoading(false);
  }, []);

  return { query, setQuery, results, setResults, loading, clear };
}

// ═══════════════════════════════════════════════════════════════════
// MODAL: ADD PART
// ═══════════════════════════════════════════════════════════════════

function AddPartModal({
  locations,
  units,
  stockGroups,
  brands,
  onClose,
  onSubmit,
  submitting,
}: {
  locations: Location[];
  units: { id: number; name: string; abbreviation?: string }[];
  stockGroups: { id: number; name: string }[];
  brands: { id: number; name: string }[];
  onClose: () => void;
  onSubmit: (d: any) => Promise<void>;
  submitting: boolean;
}) {
  const [form, setForm] = useState({
    serial_no: "",
    part_name: "",
    item_group: "",
    part_number: "",
    brand: "",
    unit: "PC",
    cost_price: "",
    cost_two_price: "",
    selling_price: "",
    quantity: "",
    location_id: "",
    min_reorder: "5",
  });
  const [err, setErr] = useState("");

  const set =
    (key: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSubmit = async () => {
    if (
      !form.part_name.trim() ||
      !form.cost_price ||
      !form.cost_two_price ||
      !form.selling_price
    ) {
      setErr(
        "Description, C.1 price, C.2 price and selling price are required.",
      );
      return;
    }
    if (
      Number(form.cost_price) < 0 ||
      Number(form.cost_two_price) < 0 ||
      Number(form.selling_price) < 0
    ) {
      setErr("Prices cannot be negative.");
      return;
    }
    setErr("");
    await onSubmit({
      serial_no: form.serial_no.trim() || undefined,
      part_name: form.part_name.trim(),
      item_group: form.item_group.trim() || undefined,
      part_number: form.part_number.trim() || undefined,
      brand: form.brand.trim() || undefined,
      unit: form.unit.trim() || "PC",
      cost_price: Number(form.cost_price),
      cost_two_price: Number(form.cost_two_price),
      selling_price: Number(form.selling_price),
      quantity: Number(form.quantity) || 0,
      location_id: form.location_id ? Number(form.location_id) : undefined,
      min_reorder: Number(form.min_reorder) || 5,
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-6 border-b border-slate-200">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">Add New Part</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Register a new inventory item
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-lg"
          >
            <X size={18} className="text-slate-500" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {err && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-lg text-sm">
              <AlertCircle size={15} /> {err}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-sm">Serial No</label>
              <input
                type="text"
                value={form.serial_no}
                onChange={set("serial_no")}
                placeholder="No"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-sm">P. Number</label>
              <input
                type="text"
                value={form.part_number}
                onChange={set("part_number")}
                placeholder="04371-0K110"
                className="input-field"
              />
            </div>
          </div>
          <div>
            <label className="label-sm">Description</label>
            <input
              autoFocus
              type="text"
              value={form.part_name}
              onChange={set("part_name")}
              placeholder="e.g. AFAR GEES"
              className="input-field"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label-sm">Group</label>
              <select
                value={form.item_group}
                onChange={set("item_group")}
                className="input-field"
              >
                <option value="">Select a group...</option>
                {stockGroups.map((g) => (
                  <option key={g.id} value={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-sm">Brand</label>
              <select
                value={form.brand}
                onChange={set("brand")}
                className="input-field"
              >
                <option value="">Select a brand...</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-sm">Unit</label>
              <select
                value={form.unit}
                onChange={set("unit")}
                className="input-field"
              >
                <option value="">Select a unit...</option>
                {units.map((u) => (
                  <option key={u.id} value={u.name}>
                    {u.name} {u.abbreviation ? `(${u.abbreviation})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label-sm">C.1 Price ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.cost_price}
                onChange={set("cost_price")}
                placeholder="0.00"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-sm">C.2 Price ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.cost_two_price}
                onChange={set("cost_two_price")}
                placeholder="0.00"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-sm">S. Price ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.selling_price}
                onChange={set("selling_price")}
                placeholder="0.00"
                className="input-field"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-sm">Initial Quantity</label>
              <input
                type="number"
                min="0"
                value={form.quantity}
                onChange={set("quantity")}
                placeholder="0"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-sm">Min. Reorder Level</label>
              <input
                type="number"
                min="0"
                value={form.min_reorder}
                onChange={set("min_reorder")}
                placeholder="5"
                className="input-field"
              />
            </div>
          </div>
          <div>
            <label className="label-sm">Initial Location (optional)</label>
            <select
              value={form.location_id}
              onChange={set("location_id")}
              className="select-field"
            >
              <option value="">No location yet…</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex gap-3 p-6 pt-0">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Plus size={15} />
            )}
            {submitting ? "Adding…" : "Add Part"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MODAL: TRANSFER
// ═══════════════════════════════════════════════════════════════════

function TransferModal({
  locations,
  authFetch,
  onClose,
  onSubmit,
  submitting,
}: {
  locations: Location[];
  authFetch: any;
  onClose: () => void;
  onSubmit: (d: TransferPayload) => Promise<void>;
  submitting: boolean;
}) {
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [partId, setPartId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");
  const [availableParts, setAvailableParts] = useState<StockLevel[]>([]);
  const [loadingParts, setLoadingParts] = useState(false);
  const [partSearch, setPartSearch] = useState("");
  const [showPartDropdown, setShowPartDropdown] = useState(false);
  const [selectedItems, setSelectedItems] = useState<
    {
      part_id: number;
      part_name: string;
      part_number?: string;
      quantity: number;
      available: number;
    }[]
  >([]);

  // Abort controller for location stock fetch
  const abortRef = useRef<AbortController | null>(null);
  const partSearchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourceLocations = locations.filter(
    (location) => location.is_user_department_location !== false,
  );
  const destinationLocations = locations.filter(
    (location) => location.id !== Number(fromId),
  );
  const formatLocationOption = (location: Location) =>
    `${location.department_name ? `${location.department_name} - ` : ""}${location.name} (${location.type})`;

  useEffect(() => {
    if (!fromId) {
      setAvailableParts([]);
      setPartId("");
      setPartSearch("");
      setShowPartDropdown(false);
      setSelectedItems([]);
      return;
    }

    abortRef.current?.abort();
    abortRef.current = new AbortController();
    const { signal } = abortRef.current;

    setLoadingParts(true);
    setPartId("");
    setQuantity("");
    setPartSearch("");
    setShowPartDropdown(false);
    setSelectedItems([]);

    authFetch(`${API_BASE_URL}/api/stock-levels?location_id=${fromId}`, {
      signal,
    })
      .then((r: Response) => r.json())
      .then((d: StockLevel[]) => {
        if (!signal.aborted) setAvailableParts(d);
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setAvailableParts([]);
      })
      .finally(() => {
        if (!signal.aborted) setLoadingParts(false);
      });

    return () => {
      abortRef.current?.abort();
      if (partSearchRef.current) clearTimeout(partSearchRef.current);
    };
  }, [fromId, authFetch]);

  const selectedPart = availableParts.find((p) => p.part_id === Number(partId));
  const selectedItemIds = new Set(
    selectedItems.map((item) => Number(item.part_id)),
  );
  const partsWithStock = availableParts.filter((p) => p.quantity > 0);
  const filteredTransferParts = partsWithStock.filter((part) => {
    if (selectedItemIds.has(Number(part.part_id))) return false;
    const query = partSearch.trim().toLowerCase();
    if (!query || query === "*") return true;
    const cleanedQuery = query.replace(/[*%]+/g, "");
    const compactQuery = cleanedQuery.replace(/[^a-z0-9]+/g, "");
    if (!compactQuery) return true;
    const searchableFields = [
      part.part_name,
      part.part_number,
      part.serial_no,
      part.brand,
      part.item_group,
      part.unit,
      String(part.part_id),
    ];
    return searchableFields.some((field) => {
      const value = String(field || "").toLowerCase();
      return (
        value.includes(cleanedQuery) ||
        value.replace(/[^a-z0-9]+/g, "").includes(compactQuery)
      );
    });
  });

  const fetchTransferParts = useCallback(
    (query: string) => {
      if (!fromId) return;
      if (partSearchRef.current) clearTimeout(partSearchRef.current);
      partSearchRef.current = setTimeout(() => {
        abortRef.current?.abort();
        abortRef.current = new AbortController();
        const { signal } = abortRef.current;
        const params = new URLSearchParams({
          location_id: fromId,
          limit: "500",
        });
        if (query.trim()) params.set("search", query.trim());

        setLoadingParts(true);
        authFetch(`${API_BASE_URL}/api/stock-levels?${params.toString()}`, {
          signal,
        })
          .then((r: Response) => r.json())
          .then((d: StockLevel[]) => {
            if (!signal.aborted) setAvailableParts(Array.isArray(d) ? d : []);
          })
          .catch((err: Error) => {
            if (err.name !== "AbortError") setAvailableParts([]);
          })
          .finally(() => {
            if (!signal.aborted) setLoadingParts(false);
          });
      }, 250);
    },
    [authFetch, fromId],
  );

  const totalSelectedQuantity = selectedItems.reduce(
    (sum, item) => sum + Number(item.quantity || 0),
    0,
  );

  const handleAddItem = () => {
    if (!selectedPart || !quantity) {
      setErr("Select an item and enter quantity before adding it.");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setErr("Quantity must be at least 1.");
      return;
    }
    if (qty > Number(selectedPart.quantity)) {
      setErr(`Only ${selectedPart.quantity} units available at source.`);
      return;
    }
    setSelectedItems((prev) => [
      ...prev,
      {
        part_id: selectedPart.part_id,
        part_name: selectedPart.part_name,
        part_number: selectedPart.part_number,
        quantity: qty,
        available: Number(selectedPart.quantity),
      },
    ]);
    setPartId("");
    setPartSearch("");
    setQuantity("");
    setShowPartDropdown(false);
    setErr("");
  };

  const handleSubmit = async () => {
    if (!fromId || !toId) {
      setErr("Source and destination are required.");
      return;
    }
    if (fromId === toId) {
      setErr("Source and destination must differ.");
      return;
    }
    if (selectedItems.length === 0) {
      setErr("Add at least one item to the transfer list.");
      return;
    }
    for (const item of selectedItems) {
      const latest = availableParts.find((p) => p.part_id === item.part_id);
      const available = Number(latest?.quantity ?? item.available);
      if (Number(item.quantity) > available) {
        setErr(`Only ${available} units available for ${item.part_name}.`);
        return;
      }
    }
    setErr("");
    await onSubmit({
      from_location_id: Number(fromId),
      to_location_id: Number(toId),
      items: selectedItems.map((item) => ({
        part_id: item.part_id,
        quantity: item.quantity,
      })),
      notes,
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-6 border-b border-slate-200">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">
              New Transfer / Request
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Cross-department: requires source approval · Same-department:
              auto-approved
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-lg"
          >
            <X size={18} className="text-slate-500" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {err && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-lg text-sm">
              <AlertCircle size={15} /> {err}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-sm">From Location</label>
              <select
                value={fromId}
                onChange={(e) => {
                  const value = e.target.value;
                  setFromId(value);
                  if (toId === value) setToId("");
                }}
                className="select-field"
              >
                <option value="">Select source…</option>
                {sourceLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {formatLocationOption(l)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-sm">To Location</label>
              <select
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className="select-field"
              >
                <option value="">Select destination…</option>
                {destinationLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {formatLocationOption(l)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label-sm">
              Part / Item
              {fromId && (
                <span className="text-blue-500 normal-case ml-2 font-normal">
                  {partsWithStock.length} item(s) in stock here
                </span>
              )}
            </label>
            {!fromId ? (
              <div className="input-field bg-slate-100 text-slate-400 cursor-not-allowed">
                Select source location first…
              </div>
            ) : loadingParts && availableParts.length === 0 ? (
              <div className="input-field flex items-center gap-2 text-slate-400">
                <Loader2 size={14} className="animate-spin" /> Loading stock…
              </div>
            ) : partsWithStock.length === 0 && !partSearch ? (
              <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 text-sm text-orange-700 flex items-center gap-2">
                <AlertTriangle size={15} />
                No items in stock at this location. Receive a purchase here
                first.
              </div>
            ) : (
              <div className="relative">
                <Search
                  size={15}
                  className="absolute left-3 top-3 text-slate-400"
                />
                {loadingParts && (
                  <Loader2
                    size={15}
                    className="absolute right-3 top-3 animate-spin text-blue-500"
                  />
                )}
                <input
                  type="text"
                  value={partSearch}
                  onChange={(e) => {
                    const value = e.target.value;
                    setPartSearch(value);
                    setPartId("");
                    setQuantity("");
                    setShowPartDropdown(true);
                    fetchTransferParts(value);
                  }}
                  onFocus={() => setShowPartDropdown(true)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setShowPartDropdown(false);
                  }}
                  placeholder="Search part name or part number, or type * for all..."
                  className="input-field pl-9 pr-9"
                />
                {showPartDropdown && filteredTransferParts.length > 0 && (
                  <div className="absolute left-0 right-0 z-[80] mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                    {filteredTransferParts.map((p) => (
                      <button
                        key={p.part_id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setPartId(String(p.part_id));
                          setPartSearch(p.part_name);
                          setQuantity("");
                          setShowPartDropdown(false);
                        }}
                        className="flex w-full items-center justify-between gap-3 border-b border-slate-50 px-4 py-3 text-left text-sm hover:bg-blue-50 last:border-0"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-bold text-slate-700">
                            {p.part_name}
                          </span>
                          <span className="block truncate text-[10px] font-semibold text-slate-400">
                            {[
                              p.part_number ? `PN: ${p.part_number}` : null,
                              p.brand,
                              p.item_group,
                            ]
                              .filter(Boolean)
                              .join(" / ") || `ID: ${p.part_id}`}
                          </span>
                        </span>
                        <span className="font-mono text-xs font-extrabold text-blue-600">
                          {p.quantity} PCS
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {showPartDropdown &&
                  partSearch &&
                  !loadingParts &&
                  filteredTransferParts.length === 0 && (
                    <div className="absolute left-0 right-0 z-[80] mt-1 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-700 shadow-lg">
                      No stocked items match "{partSearch}" at this source.
                    </div>
                  )}
              </div>
            )}
          </div>

          {selectedPart && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex items-center justify-between">
              <div>
                <p className="text-[10px] text-blue-600 font-bold uppercase">
                  Available at source
                </p>
                <p className="text-2xl font-bold text-blue-800">
                  {selectedPart.quantity}{" "}
                  <span className="text-sm font-normal text-blue-500">PCS</span>
                </p>
              </div>
              <button
                onClick={() => setQuantity(String(selectedPart.quantity))}
                className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700"
              >
                Transfer All
              </button>
            </div>
          )}

          <div>
            <label className="label-sm">Quantity to Add</label>
            <input
              type="number"
              min="1"
              max={selectedPart?.quantity || 9999}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              disabled={!partId}
              placeholder={partId ? "Enter quantity…" : "Select a part first"}
              className="input-field disabled:bg-slate-100 disabled:text-slate-400"
            />
            <button
              type="button"
              onClick={handleAddItem}
              disabled={!partId || !quantity}
              className="mt-2 w-full py-2.5 bg-slate-800 text-white rounded-xl text-sm font-bold hover:bg-slate-900 disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <Plus size={14} /> Add Item
            </button>
          </div>

          {selectedItems.length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="flex items-center justify-between bg-slate-50 px-4 py-2 border-b border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">
                  Transfer List ({selectedItems.length})
                </span>
                <span className="text-xs font-mono font-bold text-blue-700">
                  {totalSelectedQuantity} PCS
                </span>
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                {selectedItems.map((item) => (
                  <div
                    key={item.part_id}
                    className="flex items-center gap-3 px-4 py-3"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-bold text-slate-700">
                        {item.part_name}
                      </p>
                      <p className="text-[10px] font-semibold text-slate-400">
                        {item.part_number
                          ? `PN: ${item.part_number} / `
                          : ""}
                        Available {item.available} PCS
                      </p>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-slate-800">
                      {item.quantity} PCS
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedItems((prev) =>
                          prev.filter((row) => row.part_id !== item.part_id),
                        )
                      }
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg"
                      title="Remove item"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="label-sm">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any delivery notes…"
              className="input-field"
            />
          </div>
        </div>

        <div className="flex gap-3 p-6 pt-0">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={
              submitting || selectedItems.length === 0 || partsWithStock.length === 0
            }
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Truck size={15} />
            )}
            {submitting ? "Creating…" : "Create Transfer"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MODAL: PURCHASE
// ═══════════════════════════════════════════════════════════════════

function PurchaseModal({
  locations,
  suppliers,
  authFetch,
  onClose,
  onSubmit,
  submitting,
}: {
  locations: Location[];
  suppliers: Supplier[];
  authFetch: any;
  onClose: () => void;
  onSubmit: (d: any) => Promise<void>;
  submitting: boolean;
}) {
  const [supplier, setSupplier] = useState("");
  const [locationId, setLocationId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amountPaid, setAmountPaid] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [err, setErr] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCost, setNewCost] = useState("");
  const [newSell, setNewSell] = useState("");
  const [creating, setCreating] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  // Part search with race-condition fix
  const buildUrl = useCallback(
    (q: string) =>
      `${API_BASE_URL}/api/inventory/search-for-sale?include_zero=true&query=${encodeURIComponent(q)}`,
    [],
  );
  const {
    query: partSearch,
    setQuery: setPartSearch,
    results: searchResults,
    setResults: setSearchResults,
    loading: searching,
  } = useDebounceSearch<Part>(authFetch, buildUrl, 2, 300);

  // Show dropdown when results arrive
  useEffect(() => {
    setShowDropdown(searchResults.length > 0);
  }, [searchResults]);

  const totalAmount = items.reduce((s, i) => s + i.subtotal, 0);
  const paid = Number(amountPaid) || 0;
  const payStatus =
    paid <= 0 ? "credit" : paid >= totalAmount ? "paid" : "partial";

  const addExistingPart = (part: Part) => {
    if (items.some((i) => i.part_id === part.id)) {
      setErr(`${part.part_name} is already in the list.`);
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        part_id: part.id,
        part_name: part.part_name,
        quantity: 1,
        unit_cost: Number(part.cost_price),
        subtotal: Number(part.cost_price),
        selling_price: Number(part.selling_price),
      },
    ]);
    setPartSearch("");
    setSearchResults([]);
    setShowDropdown(false);
    setShowCreate(false);
    setErr("");
  };

  const handleCreatePart = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/inventory`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          part_name: newName.trim(),
          cost_price: Number(newCost) || 0,
          selling_price: Number(newSell) || 0,
          quantity: 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create part");
      setItems((prev) => [
        ...prev,
        {
          part_id: data.id,
          part_name: data.part_name,
          quantity: 1,
          unit_cost: Number(newCost) || 0,
          subtotal: Number(newCost) || 0,
          selling_price: Number(newSell) || 0,
        },
      ]);
      setNewName("");
      setNewCost("");
      setNewSell("");
      setShowCreate(false);
      setPartSearch("");
      setErr("");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setCreating(false);
    }
  };

  const updateQty = (idx: number, qty: number) =>
    setItems((prev) =>
      prev.map((it, i) =>
        i === idx ? { ...it, quantity: qty, subtotal: qty * it.unit_cost } : it,
      ),
    );
  const updateCost = (idx: number, cost: number) =>
    setItems((prev) =>
      prev.map((it, i) =>
        i === idx
          ? { ...it, unit_cost: cost, subtotal: it.quantity * cost }
          : it,
      ),
    );
  const removeItem = (idx: number) =>
    setItems((prev) => prev.filter((_, i) => i !== idx));

  const handleSubmit = async () => {
    if (!supplier.trim()) {
      setErr("Supplier name is required.");
      return;
    }
    if (!locationId) {
      setErr("Destination store is required.");
      return;
    }
    if (!items.length) {
      setErr("Add at least one item.");
      return;
    }
    const bad = items.find((i) => i.quantity < 1 || i.unit_cost < 0);
    if (bad) {
      setErr("Check quantities and costs — none can be zero or negative.");
      return;
    }
    setErr("");
    await onSubmit({
      supplier: supplier.trim(),
      location_id: Number(locationId),
      payment_method: paymentMethod,
      amount_paid: paid,
      notes,
      items: items.map((i) => ({
        part_id: i.part_id,
        part_name: i.part_name,
        quantity: i.quantity,
        unit_cost: i.unit_cost,
        selling_price: i.selling_price ?? i.unit_cost * 1.3,
      })),
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-slate-200 flex-shrink-0">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">
              Receive Purchase
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Record incoming goods from supplier — IFRS IAS 2
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-lg"
          >
            <X size={18} className="text-slate-500" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {err && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-lg text-sm">
              <AlertCircle size={15} /> {err}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-sm">Supplier / Vendor</label>
              <input
                list="suppliers-dl"
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Type or select supplier…"
                className="input-field"
              />
              <datalist id="suppliers-dl">
                {suppliers.map((s) => (
                  <option key={s.id} value={s.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="label-sm">Destination Store</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="select-field"
              >
                <option value="">Select store…</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Items section */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <p className="label-sm">Items to Receive</p>

            {/* Part search */}
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-2.5 text-slate-400"
              />
              {searching && (
                <Loader2
                  size={14}
                  className="absolute right-3 top-2.5 text-blue-500 animate-spin"
                />
              )}
              <input
                type="text"
                value={partSearch}
                onChange={(e) => {
                  setPartSearch(e.target.value);
                  setShowCreate(false);
                }}
                onFocus={() =>
                  searchResults.length > 0 && setShowDropdown(true)
                }
                placeholder="Search existing parts by name or part number..."
                className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
              />

              {showDropdown && searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 max-h-40 overflow-y-auto">
                  {searchResults.map((p) => (
                    <button
                      key={p.id}
                      onMouseDown={() => addExistingPart(p)}
                      className="w-full text-left px-4 py-2.5 text-sm hover:bg-blue-50 flex items-center justify-between gap-3 border-b border-slate-50 last:border-0"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-700">
                          {p.part_name}
                        </span>
                        <span className="block truncate text-[10px] font-semibold text-slate-400">
                          {[
                            p.part_number ? `PN: ${p.part_number}` : null,
                            p.brand,
                            p.item_group,
                          ]
                            .filter(Boolean)
                            .join(" / ") || `ID: ${p.id}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-slate-400">
                        Stock: {p.quantity}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Not found banner */}
            {partSearch.length >= 2 &&
              !searching &&
              searchResults.length === 0 &&
              !showCreate && (
                <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 flex items-center justify-between">
                  <p className="text-sm text-orange-700">
                    <span className="font-bold">"{partSearch}"</span> not found
                    in inventory
                  </p>
                  <button
                    onClick={() => {
                      setShowCreate(true);
                      setNewName(partSearch);
                    }}
                    className="px-3 py-1.5 bg-orange-600 text-white rounded-lg text-xs font-bold flex items-center gap-1"
                  >
                    <Plus size={12} /> Create New Part
                  </button>
                </div>
              )}

            {/* Inline create form */}
            {showCreate && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Create New Part
                </p>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Part name"
                  className="input-field"
                />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label-sm">Cost Price ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={newCost}
                      onChange={(e) => setNewCost(e.target.value)}
                      placeholder="0.00"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="label-sm">Selling Price ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={newSell}
                      onChange={(e) => setNewSell(e.target.value)}
                      placeholder="0.00"
                      className="input-field"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setShowCreate(false)}
                    className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleCreatePart}
                    disabled={creating || !newName.trim()}
                    className="px-3 py-1.5 bg-orange-600 text-white rounded-lg text-xs font-bold disabled:opacity-60 flex items-center gap-1"
                  >
                    {creating ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Plus size={12} />
                    )}
                    Create & Add
                  </button>
                </div>
              </div>
            )}

            {/* Items list */}
            {items.length > 0 ? (
              <div className="space-y-2 mt-2">
                <div className="grid grid-cols-12 gap-1 px-2">
                  {["Part", "Qty", "Unit Cost", "Subtotal", ""].map((h) => (
                    <span
                      key={h}
                      className={`text-[9px] font-bold text-slate-400 uppercase
                      ${h === "Part" ? "col-span-5" : h === "" ? "col-span-1" : "col-span-2"}
                      ${h === "Unit Cost" || h === "Subtotal" ? "text-right" : h === "Qty" ? "text-center" : ""}`}
                    >
                      {h}
                    </span>
                  ))}
                </div>
                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-1 items-center bg-white border border-slate-100 rounded-lg px-2 py-2"
                  >
                    <div className="col-span-5">
                      <p className="text-xs font-semibold text-slate-800 truncate leading-tight">
                        {item.part_name}
                      </p>
                      {item.part_id && (
                        <p className="text-[9px] text-slate-400 font-mono">
                          ID-{item.part_id}
                        </p>
                      )}
                    </div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(e) => updateQty(idx, Number(e.target.value))}
                        className="w-full px-1 py-1 border border-slate-200 rounded text-xs text-center font-mono"
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={item.unit_cost}
                        onChange={(e) =>
                          updateCost(idx, Number(e.target.value))
                        }
                        className="w-full px-1 py-1 border border-slate-200 rounded text-xs text-right font-mono"
                      />
                    </div>
                    <div className="col-span-2 text-right">
                      <span className="text-xs font-bold text-slate-700 font-mono">
                        {formatCurrency(item.subtotal)}
                      </span>
                    </div>
                    <div className="col-span-1 flex justify-center">
                      <button
                        onClick={() => removeItem(idx)}
                        className="p-1 hover:bg-red-50 rounded text-red-400 hover:text-red-600"
                      >
                        <XCircle size={13} />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between px-2 pt-2 border-t border-slate-100">
                  <span className="text-xs text-slate-500 font-semibold">
                    {items.length} item(s)
                  </span>
                  <span className="text-base font-bold text-slate-800">
                    Total: {formatCurrency(totalAmount)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="py-6 text-center">
                <Package size={28} className="mx-auto mb-2 text-slate-300" />
                <p className="text-xs text-slate-400">
                  Search and add items above
                </p>
              </div>
            )}
          </div>

          {/* Payment */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <p className="label-sm">Payment Details</p>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label-sm">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="select-field"
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="mobile_money">Mobile Money</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div>
                <label className="label-sm">Amount Paid ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                  placeholder="0 = credit"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-sm">Payment Status</label>
                <div className="input-field flex items-center cursor-default">
                  <StatusBadge status={payStatus} />
                </div>
              </div>
            </div>
            {totalAmount > 0 && (
              <div className="bg-slate-50 rounded-xl px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] text-slate-400 uppercase font-bold">
                    Total
                  </p>
                  <p className="text-xl font-bold text-slate-800">
                    {formatCurrency(totalAmount)}
                  </p>
                </div>
                {paid > 0 && paid < totalAmount && (
                  <div className="text-right">
                    <p className="text-[10px] text-slate-400 uppercase font-bold">
                      Balance (Credit)
                    </p>
                    <p className="text-xl font-bold text-red-600">
                      {formatCurrency(totalAmount - paid)}
                    </p>
                  </div>
                )}
                {paid >= totalAmount && totalAmount > 0 && (
                  <div className="flex items-center gap-2 text-green-600">
                    <CheckCircle2 size={18} />
                    <span className="font-bold text-sm">Fully Paid</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="label-sm">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Invoice number, batch reference, etc."
              className="input-field"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-3 p-6 pt-4 border-t border-slate-200 flex-shrink-0">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <ShoppingCart size={15} />
            )}
            {submitting
              ? "Recording…"
              : `Record Purchase (${items.length} item${items.length !== 1 ? "s" : ""})`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MODAL: CONFIRM RECEIPT
// ═══════════════════════════════════════════════════════════════════

function ConfirmReceiptModal({
  transfer,
  onClose,
  onConfirm,
  submitting,
}: {
  transfer: Transfer;
  onClose: () => void;
  onConfirm: (id: number) => Promise<void>;
  submitting: boolean;
}) {
  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center w-14 h-14 bg-green-100 rounded-2xl mx-auto mb-4">
          <CheckCircle2 className="text-green-600" size={28} />
        </div>
        <h3 className="font-bold text-slate-800 text-lg text-center mb-1">
          Confirm Receipt
        </h3>
        <p className="text-sm text-slate-500 text-center mb-6">
          Confirm receipt of{" "}
          <span className="font-bold text-slate-700">
            {transfer.quantity} × {transfer.part_name}
          </span>{" "}
          at{" "}
          <span className="font-bold text-slate-700">
            {transfer.to_location}
          </span>
          ?
        </p>
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(transfer.id)}
            disabled={submitting}
            className="flex-1 py-2.5 bg-green-600 text-white rounded-xl text-sm font-bold hover:bg-green-700 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <CheckCircle2 size={15} />
            )}
            {submitting ? "Confirming…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TAB 1 — INVENTORY
// ═══════════════════════════════════════════════════════════════════

function InventoryTab({
  parts,
  loading,
  searchTerm,
  setSearchTerm,
  handleSearchKeyDown,
  handleKeyUp,
  focusedRowId,
  setFocusedRowId,
  locations,
  selectedLocationId,
  setSelectedLocationId,
  onAddPart,
  setChangeReqPart,
}: {
  parts: Part[];
  loading: boolean;
  searchTerm: string;
  setSearchTerm: (v: string) => void;
  handleSearchKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  handleKeyUp: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  focusedRowId: number | null;
  setFocusedRowId: (v: number | null) => void;
  locations: Location[];
  selectedLocationId: number | null;
  setSelectedLocationId: (v: number | null) => void;
  onAddPart: () => void;
  setChangeReqPart: (part: Part | null) => void;
}) {
  const { user, isManagement } = useAuth();
  const canSeeCostOne = isManagement || user?.department?.type === "store";
  const reorderThreshold = (p: Part) => p.min_reorder_level ?? 5;
  const lowStock = parts.filter(
    (p) => p.quantity > 0 && p.quantity <= reorderThreshold(p),
  ).length;
  const outOfStock = parts.filter((p) => p.quantity === 0).length;
  const totalValue = parts.reduce(
    (s, p) =>
      s +
      Number((canSeeCostOne ? p.cost_price : p.cost_two_price) || 0) *
        p.quantity,
    0,
  );
  const selectedLoc = locations.find((l) => l.id === selectedLocationId);

  return (
    <>
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard
          icon={<Package size={18} className="text-blue-600" />}
          label="Total SKUs"
          value={parts.length.toLocaleString()}
          color="blue"
        />
        <StatCard
          icon={<TrendingDown size={18} className="text-orange-500" />}
          label="Low Stock"
          value={lowStock.toString()}
          color="orange"
        />
        <StatCard
          icon={<XCircle size={18} className="text-red-500" />}
          label="Out of Stock"
          value={outOfStock.toString()}
          color="red"
        />
        <StatCard
          icon={<DollarSign size={18} className="text-emerald-600" />}
          label="Stock Value"
          value={`$${totalValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
          color="emerald"
        />
      </div>

      {/* Location pills */}
      <div className="flex gap-2 mb-4 flex-wrap">
        <button
          onClick={() => setSelectedLocationId(null)}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all
            ${
              selectedLocationId === null
                ? "bg-slate-800 text-white border-slate-800"
                : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
            }`}
        >
          All Locations
        </button>
        {locations.map((l) => (
          <button
            key={l.id}
            onClick={() => setSelectedLocationId(l.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5
              ${
                selectedLocationId === l.id
                  ? "bg-slate-800 text-white border-slate-800"
                  : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
              }`}
          >
            {l.type === "warehouse" ? (
              <Package size={11} />
            ) : l.type === "store" ? (
              <Warehouse size={11} />
            ) : (
              <Store size={11} />
            )}
            {l.name}
          </button>
        ))}
      </div>

      {selectedLoc && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2 mb-4 flex items-center gap-2">
          <MapPin size={14} className="text-blue-600 flex-shrink-0" />
          <span className="text-sm text-blue-700 font-semibold">
            Showing stock at: {selectedLoc.name}
          </span>
          <span className="text-xs text-blue-500 ml-1">
            ({selectedLoc.type})
          </span>
        </div>
      )}

      {lowStock > 0 && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-2.5 mb-4 flex items-center gap-2">
          <AlertTriangle size={15} className="text-orange-500 flex-shrink-0" />
          <p className="text-sm text-orange-700 font-medium">
            <span className="font-bold">{lowStock} item(s)</span> are running
            low on stock
            {outOfStock > 0 && (
              <>
                {" "}
                and <span className="font-bold">{outOfStock} item(s)</span> are
                completely out of stock
              </>
            )}
            . Consider placing a purchase order.
          </p>
        </div>
      )}

      {/* Search + Add */}
      <div className="bg-white p-4 rounded-t-xl border border-slate-200 flex gap-3 shadow-sm">
        <div className="relative flex-1">
          {loading ? (
            <Loader2
              className="absolute left-3 top-2.5 text-blue-500 animate-spin"
              size={17}
            />
          ) : (
            <Search
              className="absolute left-3 top-2.5 text-slate-400"
              size={17}
            />
          )}
          <input
            type="text"
            value={searchTerm}
            onKeyDown={handleSearchKeyDown}
            onKeyUp={handleKeyUp}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search parts or part numbers... (ESC to clear, arrows to navigate)"
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm transition-all"
          />
        </div>
        <button
          onClick={onAddPart}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg flex items-center gap-2 font-semibold text-sm hover:bg-blue-700 transition-colors shadow-sm"
        >
          <Plus size={16} /> Add Part
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-b-xl shadow-sm border-x border-b border-slate-200 overflow-hidden">
        <div className="max-h-[520px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
              <tr>
                {[
                  "No",
                  "Description",
                  "Group",
                  "P. Number",
                  "Brand",
                  "Quantity",
                  "Unit",
                  ...(canSeeCostOne ? ["C.1 Price"] : []),
                  "C.2 Price",
                  "S. Price",
                  "Status",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                  >
                    {h}
                  </th>
                ))}
                <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-center">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && parts.length === 0 && (
                <tr>
                  <td colSpan={canSeeCostOne ? 12 : 11}>
                    <Spinner text="Loading inventory…" />
                  </td>
                </tr>
              )}
              {!loading && parts.length === 0 && (
                <tr>
                  <td
                    colSpan={canSeeCostOne ? 12 : 11}
                    className="py-16 text-center text-slate-400"
                  >
                    <Package size={32} className="mx-auto mb-2 opacity-30" />
                    <p className="text-sm font-medium">No parts found</p>
                    {selectedLocationId && (
                      <p className="text-xs mt-1">
                        No items are stocked at this location yet
                      </p>
                    )}
                  </td>
                </tr>
              )}
              {parts.map((part) => {
                const threshold = reorderThreshold(part);
                const isLow = part.quantity > 0 && part.quantity <= threshold;
                const isOut = part.quantity === 0;
                const cost = Number(part.cost_price || 0);
                const costTwo = Number(
                  part.cost_two_price || part.c2_price || 0,
                );
                const sell = Number(part.selling_price);
                const focused = focusedRowId === part.id;

                return (
                  <tr
                    key={part.id}
                    ref={(el) => {
                      if (focused && el)
                        el.scrollIntoView({
                          block: "nearest",
                          behavior: "smooth",
                        });
                    }}
                    onMouseEnter={() => setFocusedRowId(part.id)}
                    onMouseLeave={() => setFocusedRowId(null)}
                    className={`transition-colors cursor-default ${focused ? "bg-blue-50" : "hover:bg-slate-50/60"}`}
                  >
                    <td className="px-5 py-4 text-xs font-mono text-slate-500">
                      {part.serial_no || part.id}
                    </td>
                    <td className="px-5 py-4">
                      <div
                        className={`transition-all duration-200 origin-left ${focused ? "scale-105" : ""}`}
                      >
                        <div className="text-sm font-semibold text-slate-800 uppercase leading-tight">
                          {part.description || part.part_name}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                          ID: DB-{part.id}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-slate-600">
                      {part.item_group || "-"}
                    </td>
                    <td className="px-5 py-4 text-xs font-mono text-slate-600">
                      {part.part_number || "-"}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-slate-600">
                      {part.brand || "-"}
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span
                        className={`text-sm font-bold ${isOut ? "text-red-500" : isLow ? "text-orange-500" : "text-slate-700"}`}
                      >
                        {part.quantity}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs font-bold text-slate-500">
                      {part.unit || "PC"}
                    </td>
                    {canSeeCostOne && (
                      <td className="px-5 py-4 text-sm text-slate-500 font-mono">
                        ${cost.toFixed(2)}
                      </td>
                    )}
                    <td className="px-5 py-4 text-sm text-slate-500 font-mono">
                      ${costTwo.toFixed(2)}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`font-mono font-bold transition-all duration-200
                        ${focused ? "text-xl text-blue-600" : "text-sm text-emerald-700"}`}
                      >
                        ${sell.toFixed(2)}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase
                        ${isOut ? "bg-red-100 text-red-700" : isLow ? "bg-orange-100 text-orange-700" : "bg-green-100 text-green-700"}`}
                      >
                        {(isLow || isOut) && <AlertTriangle size={10} />}
                        {isOut ? "Reorder" : isLow ? "Low" : "Stocked"}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => setChangeReqPart(part)}
                          className="px-3 py-1.5 bg-orange-600 text-white rounded-lg text-xs font-bold hover:bg-orange-700 flex items-center gap-1.5 transition-colors"
                          title="Request inventory change"
                        >
                          <PenLine size={11} /> Request Change
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TAB 2 — TRANSFERS
// ═══════════════════════════════════════════════════════════════════

function AlterInventoryTab({
  parts,
  loading,
  locations,
  selectedLocationId,
  canSeeCostOne,
  onSave,
}: {
  parts: Part[];
  loading: boolean;
  locations: Location[];
  selectedLocationId: number | null;
  canSeeCostOne: boolean;
  onSave: (id: number, data: Record<string, unknown>) => Promise<void>;
}) {
  const [editing, setEditing] = useState<Part | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const startEdit = (part: Part) => {
    setEditing(part);
    setError("");
    setForm({
      serial_no: part.serial_no || "",
      part_name: part.part_name || "",
      item_group: part.item_group || "",
      part_number: part.part_number || "",
      brand: part.brand || "",
      unit: part.unit || "PC",
      quantity: String(part.quantity ?? 0),
      cost_price: String(part.cost_price ?? 0),
      cost_two_price: String(part.cost_two_price || part.c2_price || 0),
      selling_price: String(part.selling_price || 0),
      location_id: selectedLocationId ? String(selectedLocationId) : "",
    });
  };

  const set =
    (key: string) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async () => {
    if (!editing) return;
    if (!form.part_name?.trim()) {
      setError("Description is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(editing.id, {
        serial_no: form.serial_no,
        part_name: form.part_name,
        item_group: form.item_group,
        part_number: form.part_number,
        brand: form.brand,
        unit: form.unit,
        quantity: Number(form.quantity) || 0,
        cost_price: Number(form.cost_price) || 0,
        cost_two_price: Number(form.cost_two_price) || 0,
        selling_price: Number(form.selling_price) || 0,
        location_id: form.location_id ? Number(form.location_id) : undefined,
      });
      setEditing(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update inventory.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <p className="text-sm font-extrabold text-slate-900">
            Alter Inventory
          </p>
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
            Manager edits update the shared inventory master for all departments
          </p>
        </div>
        <div className="max-h-[620px] overflow-auto">
          <table className="w-full min-w-[980px] text-left">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
              <tr>
                {[
                  "No",
                  "Description",
                  "Group",
                  "P. Number",
                  "Brand",
                  "Qty",
                  "Unit",
                  ...(canSeeCostOne ? ["C.1"] : []),
                  "C.2",
                  "S. Price",
                  "",
                ].map((heading) => (
                  <th
                    key={heading}
                    className="px-4 py-3 text-[10px] font-extrabold uppercase text-slate-400"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={canSeeCostOne ? 11 : 10}>
                    <Spinner text="Loading editable inventory..." />
                  </td>
                </tr>
              )}
              {!loading &&
                parts.map((part) => (
                  <tr
                    key={part.id}
                    className={
                      editing?.id === part.id
                        ? "bg-blue-50"
                        : "hover:bg-slate-50"
                    }
                  >
                    <td className="px-4 py-3 text-xs font-mono text-slate-500">
                      {part.serial_no || part.id}
                    </td>
                    <td className="px-4 py-3 text-xs font-extrabold uppercase text-slate-800">
                      {part.part_name}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {part.item_group || "-"}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600">
                      {part.part_number || "-"}
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-slate-600">
                      {part.brand || "-"}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono font-bold text-slate-700">
                      {part.quantity}
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-slate-500">
                      {part.unit || "PC"}
                    </td>
                    {canSeeCostOne && (
                      <td className="px-4 py-3 text-xs font-mono text-slate-600">
                        ${Number(part.cost_price || 0).toFixed(2)}
                      </td>
                    )}
                    <td className="px-4 py-3 text-xs font-mono text-blue-700">
                      $
                      {Number(
                        part.cost_two_price || part.c2_price || 0,
                      ).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-emerald-700">
                      ${Number(part.selling_price || 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => startEdit(part)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-600 hover:border-blue-200 hover:text-blue-700"
                      >
                        <Pencil size={13} /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm h-fit">
        <div className="mb-4">
          <p className="text-sm font-extrabold text-slate-900">
            {editing ? "Edit Inventory Item" : "Select An Item"}
          </p>
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
            Changes create an admin message
          </p>
        </div>
        {!editing ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm font-semibold text-slate-400">
            Choose an item from the table to alter its master data.
          </div>
        ) : (
          <div className="space-y-3">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                {error}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label-sm">Serial No</label>
                <input
                  className="input-field"
                  value={form.serial_no || ""}
                  onChange={set("serial_no")}
                />
              </div>
              <div>
                <label className="label-sm">P. Number</label>
                <input
                  className="input-field"
                  value={form.part_number || ""}
                  onChange={set("part_number")}
                />
              </div>
            </div>
            <div>
              <label className="label-sm">Description</label>
              <input
                className="input-field"
                value={form.part_name || ""}
                onChange={set("part_name")}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label-sm">Group</label>
                <input
                  className="input-field"
                  value={form.item_group || ""}
                  onChange={set("item_group")}
                />
              </div>
              <div>
                <label className="label-sm">Brand</label>
                <input
                  className="input-field"
                  value={form.brand || ""}
                  onChange={set("brand")}
                />
              </div>
              <div>
                <label className="label-sm">Unit</label>
                <input
                  className="input-field"
                  value={form.unit || ""}
                  onChange={set("unit")}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label-sm">Quantity</label>
                <input
                  type="number"
                  min="0"
                  className="input-field"
                  value={form.quantity || "0"}
                  onChange={set("quantity")}
                />
              </div>
              <div>
                <label className="label-sm">Location For Qty</label>
                <select
                  className="select-field"
                  value={form.location_id || ""}
                  onChange={set("location_id")}
                >
                  <option value="">Global only</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div
              className={`grid gap-3 ${canSeeCostOne ? "grid-cols-3" : "grid-cols-2"}`}
            >
              {canSeeCostOne && (
                <div>
                  <label className="label-sm">C.1 Price</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="input-field"
                    value={form.cost_price || "0"}
                    onChange={set("cost_price")}
                  />
                </div>
              )}
              <div>
                <label className="label-sm">C.2 Price</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="input-field"
                  value={form.cost_two_price || "0"}
                  onChange={set("cost_two_price")}
                />
              </div>
              <div>
                <label className="label-sm">S. Price</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="input-field"
                  value={form.selling_price || "0"}
                  onChange={set("selling_price")}
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setEditing(null)}
                className="flex-1 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-extrabold text-slate-500 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={submit}
                disabled={saving}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Save size={15} />
                )}
                Save
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

// ── Inline approve-with-qty-edit row ──────────────────────────────
function ApproveRow({
  transfer,
  onApprove,
  onReject,
}: {
  transfer: Transfer;
  onApprove: (id: number, qty: number) => void;
  onReject: (id: number) => void;
}) {
  const [qty, setQty] = useState(
    String(transfer.requested_quantity ?? transfer.quantity),
  );
  const parsed = Number(qty);
  const valid =
    parsed > 0 && parsed <= (transfer.requested_quantity ?? transfer.quantity);
  return (
    <div className="flex items-center gap-2 flex-shrink-0">
      <div className="flex flex-col items-end gap-1">
        <label className="text-[9px] font-bold uppercase text-slate-400 tracking-wider">
          Approve Qty
        </label>
        <input
          type="number"
          min={1}
          max={transfer.requested_quantity ?? transfer.quantity}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold text-slate-700 text-right focus:outline-none focus:ring-2 focus:ring-blue-400"
        />
      </div>
      <button
        onClick={() => valid && onApprove(transfer.id, parsed)}
        disabled={!valid}
        className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-bold hover:bg-green-700 disabled:opacity-40 flex items-center gap-1"
      >
        <CheckCircle2 size={13} /> Approve
      </button>
      <button
        onClick={() => onReject(transfer.id)}
        className="px-3 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs font-bold hover:bg-red-100 flex items-center gap-1"
      >
        <XCircle size={13} /> Reject
      </button>
    </div>
  );
}

function TransfersTab({
  transfers,
  loading,
  onNewTransfer,
  onConfirmReceipt,
  onCancelTransfer,
  onApproveTransfer,
  onRejectTransfer,
}: {
  transfers: Transfer[];
  loading: boolean;
  onNewTransfer: () => void;
  onConfirmReceipt: (t: Transfer) => void;
  onCancelTransfer: (id: number) => void;
  onApproveTransfer: (id: number, qty: number) => void;
  onRejectTransfer: (id: number) => void;
}) {
  const { user, isManagement } = useAuth();
  const myDeptId = user?.department_id ?? null;
  const canSeeAllTransfers =
    isManagement ||
    user?.role === "admin" ||
    user?.role === "manager" ||
    user?.department?.type === "management";

  // ── Segregate by role ──────────────────────────────────────────

  // Source department → must approve/reject
  const incomingRequests = transfers.filter(
    (t) =>
      t.status === "requested" &&
      (canSeeAllTransfers || Number(t.from_department_id) === Number(myDeptId)),
  );

  // Receiver department → waiting for source approval
  const outgoingRequests = transfers.filter(
    (t) =>
      t.status === "requested" &&
      !canSeeAllTransfers &&
      Number(t.to_department_id) === Number(myDeptId),
  );

  // Receiver department → can confirm receipt
  const pendingReceipts = transfers.filter(
    (t) =>
      t.status === "in_transit" &&
      (canSeeAllTransfers || Number(t.to_department_id) === Number(myDeptId)),
  );

  // Sender department → already dispatched
  const sentTransfers = transfers.filter(
    (t) =>
      t.status === "in_transit" &&
      !canSeeAllTransfers &&
      Number(t.from_department_id) === Number(myDeptId),
  );

  // Own department direct transfers
  const pendingOwn = transfers.filter((t) => t.status === "pending");

  // History
  const done = transfers.filter(
    (t) =>
      ["received", "cancelled", "rejected"].includes(t.status) &&
      (canSeeAllTransfers ||
        Number(t.from_department_id) === Number(myDeptId) ||
        Number(t.to_department_id) === Number(myDeptId)),
  );

  //const pendingCount =
  // incomingRequests.length + outgoingRequests.length + pendingReceipts.length;

  if (loading) return <Spinner text="Loading transfers…" />;

  const renderTransferCard = (t: Transfer, actions: React.ReactNode) => (
    <div
      key={t.id}
      className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-4 shadow-sm hover:shadow-md transition-shadow"
    >
      <div
        className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5
        ${t.status === "in_transit" ? "bg-blue-100" : t.status === "requested" ? "bg-purple-100" : "bg-yellow-100"}`}
      >
        <Truck
          size={18}
          className={
            t.status === "in_transit"
              ? "text-blue-600"
              : t.status === "requested"
                ? "text-purple-600"
                : "text-yellow-600"
          }
        />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <span className="text-sm font-bold text-slate-800">
            {t.part_name}
          </span>
          <StatusBadge status={t.status} />
          {t.status === "requested" && t.requested_by_department_name && (
            <span className="text-[10px] font-bold uppercase bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full">
              from {t.requested_by_department_name}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
          <span className="font-medium text-slate-700">{t.from_location}</span>
          <span>→</span>
          <span className="font-medium text-slate-700">{t.to_location}</span>
          <span className="text-slate-300">·</span>
          <span className="font-mono font-bold text-slate-700">
            {t.status === "requested" && t.requested_quantity
              ? `${t.requested_quantity} PCS requested`
              : `${t.quantity} PCS`}
          </span>
          {t.transfer_amount ? (
            <span className="font-mono font-bold text-emerald-700">
              {formatCurrency(Number(t.transfer_amount))}
            </span>
          ) : null}
          <span className="text-slate-300">·</span>
          <span>{timeAgo(t.created_at)}</span>
          {t.created_by && (
            <>
              <span className="text-slate-300">·</span>
              <span className="text-slate-400">by {t.created_by}</span>
            </>
          )}
        </div>
        {t.notes && (
          <p className="text-[11px] text-slate-400 mt-0.5 italic">{t.notes}</p>
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-bold text-slate-800 text-base">
            Internal Transfers
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Cross-department transfers require source approval before dispatch
          </p>
        </div>
        <button
          onClick={onNewTransfer}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold hover:bg-blue-700 transition-colors flex items-center gap-2 shadow-sm"
        >
          <ArrowRightLeft size={15} /> New Transfer
        </button>
      </div>

      {/* Alert: items needing action */}
      {(incomingRequests.length > 0 || pendingReceipts.length > 0) && (
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 px-4 py-3 rounded-xl">
          <AlertTriangle size={16} className="text-amber-600 flex-shrink-0" />
          <p className="text-sm text-amber-800 font-medium">
            {incomingRequests.length > 0 && (
              <span>
                <span className="font-bold">
                  {incomingRequests.length} request(s)
                </span>{" "}
                awaiting your approval.{" "}
              </span>
            )}
            {pendingReceipts.length > 0 && (
              <span>
                <span className="font-bold">
                  {pendingReceipts.length} transfer(s)
                </span>{" "}
                in transit — confirm receipt when goods arrive.
              </span>
            )}
          </p>
        </div>
      )}
      {sentTransfers.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-3">
            Sent Transfers
          </p>

          <div className="space-y-3">
            {sentTransfers.map((t) =>
              renderTransferCard(
                t,
                <span className="text-xs font-bold text-blue-600">
                  Waiting for receiver confirmation
                </span>,
              ),
            )}
          </div>
        </div>
      )}

      {/* ── SECTION 1: Incoming requests (source dept approves) ── */}
      {incomingRequests.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-purple-600 uppercase tracking-wider mb-3 flex items-center gap-2">
            <AlertCircle size={12} /> Pending Approval — Action Required (
            {incomingRequests.length})
          </p>
          <div className="space-y-2">
            {incomingRequests.map((t) =>
              renderTransferCard(
                t,
                <ApproveRow
                  transfer={t}
                  onApprove={onApproveTransfer}
                  onReject={onRejectTransfer}
                />,
              ),
            )}
          </div>
        </div>
      )}

      {/* ── SECTION 2: My outgoing requests (requesting dept waits) ── */}
      {outgoingRequests.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-3">
            My Requests — Awaiting Source Approval ({outgoingRequests.length})
          </p>
          <div className="space-y-2">
            {outgoingRequests.map((t) =>
              renderTransferCard(
                t,
                <button
                  onClick={() => onCancelTransfer(t.id)}
                  className="px-3 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs font-bold hover:bg-red-100 flex items-center gap-1"
                >
                  <XCircle size={13} /> Cancel
                </button>,
              ),
            )}
          </div>
        </div>
      )}

      {/* ── SECTION 3: In Transit (receiving dept confirms) ── */}
      {pendingReceipts.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mb-3">
            In Transit — Confirm Receipt ({pendingReceipts.length})
          </p>
          <div className="space-y-2">
            {pendingReceipts.map((t) => {
              // Only the DESTINATION dept (or management) can confirm receipt
              const canConfirm =
                canSeeAllTransfers ||
                Number(t.to_department_id) === Number(myDeptId);
              const canCancel =
                canSeeAllTransfers ||
                Number(t.to_department_id) === Number(myDeptId);
              return renderTransferCard(
                t,
                <>
                  {canConfirm && (
                    <button
                      onClick={() => onConfirmReceipt(t)}
                      className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-bold hover:bg-green-700 flex items-center gap-1.5"
                    >
                      <CheckCircle2 size={13} /> Confirm Receipt
                    </button>
                  )}
                  {canCancel && (
                    <button
                      onClick={() => onCancelTransfer(t.id)}
                      className="px-3 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs font-bold hover:bg-red-100 flex items-center gap-1"
                    >
                      <XCircle size={13} /> Cancel
                    </button>
                  )}
                </>,
              );
            })}
          </div>
        </div>
      )}

      {/* ── SECTION 4: Own-dept pending (management, no approval flow) ── */}
      {pendingOwn.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-yellow-600 uppercase tracking-wider mb-3">
            Pending Dispatch ({pendingOwn.length})
          </p>
          <div className="space-y-2">
            {pendingOwn.map((t) =>
              renderTransferCard(
                t,
                <>
                  <button
                    onClick={() => onConfirmReceipt(t)}
                    className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-bold hover:bg-green-700 flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={13} /> Confirm Receipt
                  </button>
                  <button
                    onClick={() => onCancelTransfer(t.id)}
                    className="px-3 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs font-bold hover:bg-red-100 flex items-center gap-1"
                  >
                    <XCircle size={13} /> Cancel
                  </button>
                </>,
              ),
            )}
          </div>
        </div>
      )}

      {/* ── SECTION 5: History ── */}
      {done.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-3">
            History
          </p>
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden shadow-sm">
            {done.map((t) => (
              <div
                key={t.id}
                className="flex items-center gap-4 px-4 py-3 hover:bg-slate-50 transition-colors"
              >
                <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
                  {t.status === "received" ? (
                    <CheckCircle2 size={15} className="text-green-600" />
                  ) : (
                    <XCircle size={15} className="text-red-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 text-sm">
                  <span className="font-semibold text-slate-700">
                    {t.part_name}
                  </span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-slate-500">
                    {t.from_location} → {t.to_location}
                  </span>
                  <span className="text-slate-300 mx-1.5">·</span>
                  <span className="font-mono font-bold text-slate-600">
                    {t.quantity} PCS
                  </span>
                  {t.transfer_amount ? (
                    <span className="font-mono font-bold text-emerald-700 ml-1">
                      {formatCurrency(Number(t.transfer_amount))}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <StatusBadge status={t.status} />
                  <span className="text-xs text-slate-400">
                    {timeAgo(t.created_at)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {transfers.length === 0 && (
        <div className="py-20 text-center">
          <ArrowRightLeft size={36} className="mx-auto mb-3 text-slate-300" />
          <p className="text-slate-500 font-medium">No transfers yet</p>
          <p className="text-slate-400 text-sm mt-1">
            Create a transfer to move stock between locations.
          </p>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TAB 3 — PURCHASES
// ═══════════════════════════════════════════════════════════════════

function PurchasesTab({
  purchases,
  loading,
  onNewPurchase,
}: {
  purchases: Purchase[];
  loading: boolean;
  onNewPurchase: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState<number | null>(null);

  const filtered =
    filter === "all"
      ? purchases
      : purchases.filter((p) => p.payment_status === filter);

  // Already normalized at fetch time — safe to use directly
  const totalSpent = purchases.reduce((s, p) => s + p.total_amount, 0);
  const totalPaid = purchases.reduce((s, p) => s + p.amount_paid, 0);
  const totalCredit = totalSpent - totalPaid;

  if (loading) return <Spinner text="Loading purchases…" />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-bold text-slate-800 text-base">
            Purchases & Receiving
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Goods received from suppliers — IFRS IAS 2
          </p>
        </div>
        <button
          onClick={onNewPurchase}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold hover:bg-blue-700 flex items-center gap-2 shadow-sm"
        >
          <Plus size={15} /> Receive Purchase
        </button>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <StatCard
          icon={<DollarSign size={18} className="text-blue-600" />}
          label="Total Purchased"
          value={formatCurrency(totalSpent)}
          color="blue"
        />
        <StatCard
          icon={<CheckCircle2 size={18} className="text-emerald-600" />}
          label="Total Paid"
          value={formatCurrency(totalPaid)}
          color="emerald"
        />
        <StatCard
          icon={<Banknote size={18} className="text-red-500" />}
          label="Credit Outstanding"
          value={formatCurrency(totalCredit)}
          color="red"
        />
      </div>

      <div className="flex gap-2 flex-wrap">
        {["all", "paid", "partial", "credit"].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1 rounded-full text-xs font-bold border transition-all capitalize
              ${
                filter === s
                  ? "bg-slate-800 text-white border-slate-800"
                  : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"
              }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <table className="w-full text-left">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              {[
                "Purchase #",
                "Supplier",
                "Store",
                "Items",
                "Total",
                "Paid",
                "Status",
                "Date",
                "",
              ].map((h) => (
                <th
                  key={h}
                  className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              // ✅ Key on Fragment — fixes adjacent element warning
              <Fragment key={p.id}>
                <tr
                  onClick={() => setExpanded(expanded === p.id ? null : p.id)}
                  className={`cursor-pointer border-b border-slate-100 transition-colors hover:bg-slate-50 ${
                    expanded === p.id ? "bg-blue-50/20" : ""
                  }`}
                >
                  <td className="px-4 py-3 text-sm font-bold text-slate-800 font-mono">
                    <div className="flex items-center gap-2">
                      <ChevronRight
                        size={14}
                        className={`text-slate-400 transition-transform ${
                          expanded === p.id ? "rotate-90 text-blue-500" : ""
                        }`}
                      />
                      {p.purchase_number}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-600">
                    {p.supplier}
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-600">
                    <div className="flex items-center gap-1">
                      <MapPin size={11} className="text-slate-400" />
                      {p.location_name}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-500 font-mono text-center">
                    {p.item_count ?? 0}
                  </td>
                  <td className="px-4 py-3 text-sm font-bold text-slate-800 font-mono">
                    {formatCurrency(p.total_amount)}
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-500 font-mono">
                    {formatCurrency(p.amount_paid)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={p.payment_status} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400">
                    {timeAgo(p.created_at)}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setExpanded(expanded === p.id ? null : p.id)
                      }}
                      className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors text-slate-400 hover:text-slate-600"
                    >
                      <Eye size={15} />
                    </button>
                  </td>
                </tr>

                {expanded === p.id && (
                  <tr className="bg-slate-50">
                    <td colSpan={9} className="px-6 py-4">
                      <p className="text-[10px] font-bold text-slate-500 uppercase mb-2">
                        Items in this purchase
                      </p>
                      <div className="space-y-1">
                        {(p.items || []).length > 0 ? (
                          p.items?.map((item, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-slate-100"
                          >
                            <span className="text-sm font-semibold text-slate-700">
                              {item.part_name}
                            </span>
                            <div className="flex items-center gap-4 text-xs text-slate-500 font-mono">
                              <span>{item.quantity} PCS</span>
                              <span>@ {formatCurrency(item.unit_cost)}</span>
                              <span className="font-bold text-slate-700">
                                = {formatCurrency(item.subtotal)}
                              </span>
                            </div>
                          </div>
                          ))
                        ) : (
                          <div className="rounded-lg border border-slate-100 bg-white px-3 py-3 text-sm font-semibold text-slate-400">
                            No line items recorded for this purchase.
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>

        {filtered.length === 0 && (
          <div className="py-16 text-center">
            <ShoppingCart size={32} className="mx-auto mb-2 text-slate-300" />
            <p className="text-sm text-slate-400">No purchases recorded yet</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TAB 4 — MOVEMENT HISTORY
// ═══════════════════════════════════════════════════════════════════

function MovementHistoryTab({
  loading: _loading,
  authFetch,
}: {
  loading: boolean;
  authFetch: any;
}) {
  const [viewMode, setViewMode] = useState<"transaction" | "item">(
    "transaction",
  );

  // ── Transaction view ──────────────────────────────────────────
  const [txnType, setTxnType] = useState<
    "all" | "purchase" | "sale" | "transfer" | "adjustment"
  >("all");
  const [txnSearch, setTxnSearch] = useState("");
  const [txnLoading, setTxnLoading] = useState(false);
  const [txnDocs, setTxnDocs] = useState<any[]>([]);
  const [expandedRef, setExpandedRef] = useState<string | null>(null);

  const txnAbortRef = useRef<AbortController | null>(null);
  const txnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Track whether the initial load has run
  const txnInitialized = useRef(false);

  const fetchTxnDocs = useCallback(
    async (type: string, search: string) => {
      txnAbortRef.current?.abort();
      txnAbortRef.current = new AbortController();
      const { signal } = txnAbortRef.current;
      setTxnLoading(true);
      try {
        const url = `${API_BASE_URL}/api/movement-transactions?type=${encodeURIComponent(type)}&search=${encodeURIComponent(search)}&limit=250`;
        const r = await authFetch(url, { signal });
        const j = await r.json();
        if (!signal.aborted) {
          if (!r.ok) throw new Error(j.error || "Failed");
          setTxnDocs(Array.isArray(j) ? j : []);
        }
      } catch (err: any) {
        if (err.name !== "AbortError") setTxnDocs([]);
      } finally {
        if (!txnAbortRef.current?.signal.aborted) setTxnLoading(false);
      }
    },
    [authFetch],
  );

  // Initial load when entering transaction view
  useEffect(() => {
    if (viewMode !== "transaction") return;
    if (txnInitialized.current) return;
    txnInitialized.current = true;
    fetchTxnDocs(txnType, txnSearch);
  }, [viewMode, fetchTxnDocs, txnType, txnSearch]);

  // Filter/search changes — debounced, no eslint suppression needed
  useEffect(() => {
    if (viewMode !== "transaction") return;
    if (!txnInitialized.current) return; // let initial load handle first fetch

    if (txnTimerRef.current) clearTimeout(txnTimerRef.current);
    txnTimerRef.current = setTimeout(() => {
      fetchTxnDocs(txnType, txnSearch);
    }, 300);
    return () => {
      if (txnTimerRef.current) clearTimeout(txnTimerRef.current);
    };
  }, [txnType, txnSearch, viewMode, fetchTxnDocs]);

  // ── By Item view ──────────────────────────────────────────────
  const itemBuildUrl = useCallback(
    (q: string) =>
      `${API_BASE_URL}/api/inventory/search-for-sale?include_zero=true&query=${encodeURIComponent(q)}`,
    [],
  );
  const {
    query: itemSearch,
    setQuery: setItemSearch,
    results: itemResults,
    setResults: setItemResults,
  } = useDebounceSearch<Part>(authFetch, itemBuildUrl, 2, 300);

  const [selectedPartId, setSelectedPartId] = useState<number | null>(null);
  const [selectedPartName, setSelectedPartName] = useState("");
  const [itemMovements, setItemMovements] = useState<Movement[]>([]);
  const [itemBalances, setItemBalances] = useState<any[]>([]);
  const [itemStats, setItemStats] = useState({ total_in: 0, total_out: 0 });
  const [itemLoading, setItemLoading] = useState(false);

  useEffect(() => {
    if (!selectedPartId) return;
    const abort = new AbortController();
    setItemLoading(true);
    authFetch(
      `${API_BASE_URL}/api/stock-movements/item/${selectedPartId}?limit=200`,
      { signal: abort.signal },
    )
      .then((r: Response) => r.json())
      .then((d: any) => {
        if (!abort.signal.aborted) {
          setItemMovements(d.movements || []);
          setItemBalances(d.balances || []);
          setItemStats({
            total_in: d.total_in || 0,
            total_out: d.total_out || 0,
          });
        }
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") {
          setItemMovements([]);
          setItemBalances([]);
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) setItemLoading(false);
      });

    return () => abort.abort();
  }, [selectedPartId, authFetch]);

  return (
    <div className="space-y-5">
      {/* Header + view toggle */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 className="font-bold text-slate-800 text-base">
            Stock Movement Log
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Documents + item lines, searchable, with audit trail
          </p>
        </div>
        <div className="flex gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-sm">
          <button
            onClick={() => setViewMode("transaction")}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5
              ${viewMode === "transaction" ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-slate-50"}`}
          >
            <FileText size={13} /> By Transaction
          </button>
          <button
            onClick={() => setViewMode("item")}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5
              ${viewMode === "item" ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-slate-50"}`}
          >
            <Package size={13} /> By Item
          </button>
        </div>
      </div>

      {/* ── BY TRANSACTION ── */}
      {viewMode === "transaction" && (
        <>
          <div className="flex gap-2 flex-wrap items-center">
            {(
              [
                ["all", "All"],
                ["purchase", "Purchases"],
                ["sale", "Sales"],
                ["transfer", "Transfers"],
                ["adjustment", "Adjustments"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTxnType(k)}
                className={`px-3 py-1 rounded-full text-xs font-bold border transition-all
                  ${
                    txnType === k
                      ? "bg-slate-800 text-white border-slate-800"
                      : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"
                  }`}
              >
                {label}
              </button>
            ))}
            <div className="relative flex-1 min-w-[260px]">
              <Search
                size={14}
                className="absolute left-3 top-2.5 text-slate-400"
              />
              <input
                value={txnSearch}
                onChange={(e) => setTxnSearch(e.target.value)}
                placeholder="Search transactions…"
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none shadow-sm"
              />
            </div>
          </div>

          {txnLoading ? (
            <Spinner text="Loading transactions…" />
          ) : (
            <div className="space-y-2">
              {txnDocs.map((doc) => {
                const isExpanded = expandedRef === doc.reference;
                return (
                  <div
                    key={doc.reference}
                    className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden"
                  >
                    <button
                      onClick={() =>
                        setExpandedRef(isExpanded ? null : doc.reference)
                      }
                      className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-bold text-slate-800">
                            {doc.reference}
                          </span>
                          {(doc.reasons || []).slice(0, 2).map((r: string) => (
                            <span
                              key={r}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${REASON_COLORS[r] || "bg-slate-100 text-slate-600"}`}
                            >
                              {r}
                            </span>
                          ))}
                          <span className="text-xs text-slate-400">
                            {timeAgo(doc.performed_at)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                          <span>
                            Locations:{" "}
                            <span className="font-semibold text-slate-700">
                              {(doc.locations || []).join(", ") || "—"}
                            </span>
                          </span>
                          <span className="text-slate-300">·</span>
                          <span>
                            By:{" "}
                            <span className="font-semibold text-slate-700">
                              {doc.performed_by || "—"}
                            </span>
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono">
                            IN:{" "}
                            <span className="text-emerald-700 font-bold">
                              +{doc.total_in || 0}
                            </span>{" "}
                            OUT:{" "}
                            <span className="text-red-600 font-bold">
                              -{doc.total_out || 0}
                            </span>
                          </span>
                        </div>
                      </div>
                      <ChevronRight
                        size={16}
                        className={`text-slate-400 transition-transform ${isExpanded ? "rotate-90" : ""}`}
                      />
                    </button>

                    {isExpanded && (
                      <div className="border-t border-slate-200">
                        <div className="px-4 py-3 bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                          Line items
                        </div>
                        <div className="divide-y divide-slate-100">
                          {(doc.lines || []).map((ln: any) => (
                            <div
                              key={ln.id}
                              className="px-4 py-3 flex items-center justify-between gap-4"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-800 truncate">
                                  {ln.part_name}
                                </div>
                                <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                                  {ln.part_number && (
                                    <>
                                      <span className="font-mono text-slate-400">
                                        PN: {ln.part_number}
                                      </span>
                                      <span className="text-slate-300">·</span>
                                    </>
                                  )}
                                  <span className="font-mono text-slate-400">
                                    Part ID: {ln.part_id}
                                  </span>
                                  <span className="text-slate-300">·</span>
                                  <span>{ln.location_name || "—"}</span>
                                  <span className="text-slate-300">·</span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${REASON_COLORS[ln.reason] || "bg-slate-100 text-slate-600"}`}
                                  >
                                    {ln.reason}
                                  </span>
                                </div>
                              </div>
                              <span
                                className={`font-mono font-bold ${ln.change_qty > 0 ? "text-emerald-600" : "text-red-600"}`}
                              >
                                {ln.change_qty > 0
                                  ? `+${ln.change_qty}`
                                  : ln.change_qty}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {txnDocs.length === 0 && (
                <div className="py-16 text-center bg-white border border-slate-200 rounded-xl">
                  <History size={32} className="mx-auto mb-2 text-slate-300" />
                  <p className="text-sm text-slate-400">
                    No transactions found
                  </p>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ── BY ITEM ── */}
      {viewMode === "item" && (
        <>
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-2.5 text-slate-400"
            />
            <input
              type="text"
              value={itemSearch}
              onChange={(e) => {
                setItemSearch(e.target.value);
                setSelectedPartId(null);
                setItemMovements([]);
                setItemBalances([]);
              }}
              placeholder="Search item by name or part number to see its full history..."
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none shadow-sm"
            />
          </div>

          {itemResults.length > 0 && !selectedPartId && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              {itemResults.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setSelectedPartId(p.id);
                    setSelectedPartName(p.part_name);
                    setItemSearch(p.part_name);
                    setItemResults([]);
                  }}
                  className="w-full text-left px-4 py-3 hover:bg-blue-50 flex items-center justify-between border-b border-slate-50 last:border-0 transition-colors"
                >
                  <div className="min-w-0">
                    <span className="block truncate text-sm font-bold text-slate-800">
                      {p.part_name}
                    </span>
                    <span className="block truncate text-xs text-slate-400">
                      {[
                        p.part_number ? `PN: ${p.part_number}` : null,
                        p.brand,
                        `ID: ${p.id}`,
                      ]
                        .filter(Boolean)
                        .join(" / ")}
                    </span>
                  </div>
                  <ChevronRight size={14} className="text-slate-300" />
                </button>
              ))}
            </div>
          )}

          {selectedPartId && (
            <>
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                <p className="text-sm font-bold text-blue-900">
                  {selectedPartName}
                </p>
                <div className="grid grid-cols-3 gap-4 mt-2">
                  <div>
                    <p className="text-[10px] text-blue-600 uppercase font-bold">
                      Total Received
                    </p>
                    <p className="text-lg font-bold text-emerald-700">
                      +{itemStats.total_in}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-blue-600 uppercase font-bold">
                      Total Dispatched
                    </p>
                    <p className="text-lg font-bold text-red-600">
                      -{itemStats.total_out}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-blue-600 uppercase font-bold">
                      Balance
                    </p>
                    <p className="text-lg font-bold text-blue-800">
                      {itemStats.total_in - itemStats.total_out}
                    </p>
                  </div>
                </div>
              </div>

              {itemBalances.length > 0 && (
                <div className="flex gap-2 flex-wrap">
                  {itemBalances.map((b) => (
                    <div
                      key={b.location_id}
                      className="bg-white border border-slate-200 rounded-xl px-4 py-2 shadow-sm"
                    >
                      <p className="text-[10px] text-slate-400 font-bold uppercase">
                        {b.location_name}
                      </p>
                      <p className="text-sm font-bold text-slate-800">
                        {b.quantity} PCS
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {itemLoading ? (
                <Spinner text="Loading item history…" />
              ) : (
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        {[
                          "Time",
                          "Location",
                          "Change",
                          "Running Bal.",
                          "Reason",
                          "Reference",
                          "By",
                        ].map((h) => (
                          <th
                            key={h}
                            className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {itemMovements.map((m) => (
                        <tr
                          key={m.id}
                          className="hover:bg-slate-50 transition-colors"
                        >
                          <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">
                            {timeAgo(m.performed_at)}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {m.location || "—"}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`font-mono font-bold text-sm ${m.change > 0 ? "text-emerald-600" : "text-red-500"}`}
                            >
                              {m.change > 0 ? `+${m.change}` : m.change}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-mono font-bold text-sm text-slate-700">
                              {m.running_balance ?? "—"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${REASON_COLORS[m.reason] || "bg-slate-100 text-slate-600"}`}
                            >
                              {m.reason}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 font-mono">
                            {m.reference || "—"}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {m.performed_by || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {itemMovements.length === 0 && (
                    <div className="py-12 text-center text-sm text-slate-400">
                      No movements found for this item
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {!selectedPartId &&
            itemSearch.trim() !== "*" &&
            itemSearch.trim() !== "%" &&
            itemSearch.trim().length < 2 && (
              <div className="py-16 text-center bg-white border border-slate-200 rounded-xl">
                <Package size={36} className="mx-auto mb-3 text-slate-300" />
                <p className="text-slate-500 font-medium">
                  Search for an item above
                </p>
                <p className="text-slate-400 text-sm mt-1">
                  You will see running balance and stock by location
                </p>
              </div>
            )}
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════

type Tab = "inventory" | "alter" | "transfers" | "purchases" | "history";

const TABS: { id: Tab; label: string; icon: ReactElement }[] = [
  { id: "inventory", label: "Inventory", icon: <Package size={15} /> },
  { id: "alter", label: "Alter Inventory", icon: <Pencil size={15} /> },
  { id: "transfers", label: "Transfers", icon: <ArrowRightLeft size={15} /> },
  { id: "purchases", label: "Purchases", icon: <ShoppingCart size={15} /> },
  { id: "history", label: "Movement History", icon: <History size={15} /> },
];

export default function Inventory() {
  const authFetch = useAuthFetch();
  const { user, isManagement } = useAuth();
  const canAlterInventory = user?.role === "admin" || user?.role === "manager";
  const canSeeCostOne = isManagement || user?.department?.type === "store";

  // ── Data ─────────────────────────────────────────────────────
  const [parts, setParts] = useState<Part[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [transferLocations, setTransferLocations] = useState<Location[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [, setMovements] = useState<Movement[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [units, setUnits] = useState<
    { id: number; name: string; abbreviation?: string }[]
  >([]);
  const [stockGroups, setStockGroups] = useState<
    { id: number; name: string }[]
  >([]);
  const [brands, setBrands] = useState<{ id: number; name: string }[]>([]);

  // ── Loading ───────────────────────────────────────────────────
  const [loadingParts, setLoadingParts] = useState(true);
  const [loadingTransfers, setLoadingTransfers] = useState(false);
  const [loadingPurchases, setLoadingPurchases] = useState(false);
  const [loadingMovements, setLoadingMovements] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // ── UI State ─────────────────────────────────────────────────
  const [searchTerm, setSearchTerm] = useState("");
  const [focusedRowId, setFocusedRowId] = useState<number | null>(null);
  const [selectedLocationId, setSelectedLocationId] = useState<number | null>(
    null,
  );
  const [activeTab, setActiveTab] = useState<Tab>("inventory");
  const backspaceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Modals ────────────────────────────────────────────────────
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showAddPartModal, setShowAddPartModal] = useState(false);
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [confirmTransfer, setConfirmTransfer] = useState<Transfer | null>(null);
  const [changeReqPart, setChangeReqPart] = useState<Part | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") =>
      setToast({ message, type }),
    [],
  );

  // ═══════════════════════════════════════════════════════════════
  // FETCH FUNCTIONS
  // ═══════════════════════════════════════════════════════════════

  const fetchLocations = useCallback(async () => {
    try {
      const r = await authFetch(`${API_BASE_URL}/api/locations`);
      if (r.ok) setLocations(await r.json());
    } catch {
      /* silent */
    }
  }, [authFetch]);

  const fetchTransferLocations = useCallback(async () => {
    try {
      const r = await authFetch(
        `${API_BASE_URL}/api/locations?for_transfer=true`,
      );
      if (r.ok) setTransferLocations(await r.json());
    } catch {
      /* silent */
    }
  }, [authFetch]);

  const fetchSuppliers = useCallback(async () => {
    try {
      const r = await authFetch(`${API_BASE_URL}/api/suppliers`);
      if (r.ok) setSuppliers(await r.json());
    } catch {
      /* silent */
    }
  }, [authFetch]);

  const fetchMasterData = useCallback(async () => {
    try {
      const [unitsRes, groupsRes, brandsRes] = await Promise.all([
        authFetch(`${API_BASE_URL}/api/units`),
        authFetch(`${API_BASE_URL}/api/stock-groups`),
        authFetch(`${API_BASE_URL}/api/brands`),
      ]);
      if (unitsRes.ok) setUnits(await unitsRes.json());
      if (groupsRes.ok) setStockGroups(await groupsRes.json());
      if (brandsRes.ok) setBrands(await brandsRes.json());
    } catch {
      /* silent */
    }
  }, [authFetch]);

  const fetchInventory = useCallback(
    async (query = "") => {
      setLoadingParts(true);
      try {
        let url: string;
        if (selectedLocationId) {
          url = `${API_BASE_URL}/api/inventory?location_id=${selectedLocationId}`;
          if (query.trim()) url += `&search=${encodeURIComponent(query)}`;
        } else {
          url =
            query.trim().length > 0
              ? `${API_BASE_URL}/api/inventory?search=${encodeURIComponent(query.trim())}`
              : `${API_BASE_URL}/api/inventory`;
        }
        const r = await authFetch(url);
        if (r.ok) setParts(await r.json());
        else setParts([]);
      } catch {
        setParts([]);
      } finally {
        setLoadingParts(false);
      }
    },
    [authFetch, selectedLocationId],
  );

  const fetchTransfers = useCallback(async () => {
    setLoadingTransfers(true);
    try {
      const r = await authFetch(`${API_BASE_URL}/api/transfers`);
      if (r.ok) setTransfers(await r.json());
    } catch {
      /* silent */
    } finally {
      setLoadingTransfers(false);
    }
  }, [authFetch]);

  const fetchPurchases = useCallback(async () => {
    setLoadingPurchases(true);
    try {
      const r = await authFetch(`${API_BASE_URL}/api/purchases`);
      if (r.ok) setPurchases((await r.json()).map(normalizePurchase));
    } catch {
      /* silent */
    } finally {
      setLoadingPurchases(false);
    }
  }, [authFetch]);

  const fetchMovements = useCallback(async () => {
    setLoadingMovements(true);
    try {
      const r = await authFetch(
        `${API_BASE_URL}/api/stock-movements?limit=300`,
      );
      if (r.ok) setMovements(await r.json());
    } catch {
      /* silent */
    } finally {
      setLoadingMovements(false);
    }
  }, [authFetch]);

  // ── Separate initial load effects — no loop ──────────────────
  useEffect(() => {
    fetchLocations();
    fetchTransferLocations();
    fetchSuppliers();
    fetchMasterData();
  }, [fetchLocations, fetchTransferLocations, fetchSuppliers, fetchMasterData]);

  // Inventory fetches when location changes (dedicated effect)
  useEffect(() => {
    fetchInventory(searchTerm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLocationId]); // intentionally omit fetchInventory & searchTerm here

  // Lazy load per tab
  useEffect(() => {
    if (activeTab === "transfers") fetchTransfers();
    if (activeTab === "purchases") fetchPurchases();
    if (activeTab === "history") fetchMovements();
  }, [activeTab, fetchTransfers, fetchPurchases, fetchMovements]);

  // Debounced search
  useEffect(() => {
    const t = setTimeout(
      () => fetchInventory(searchTerm.replace(/\*/g, "%")),
      300,
    );
    return () => clearTimeout(t);
  }, [searchTerm, fetchInventory]);

  // ═══════════════════════════════════════════════════════════════
  // KEYBOARD HANDLERS
  // ═══════════════════════════════════════════════════════════════

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" || e.key === "Delete") {
      setSearchTerm("");
      return;
    }
    if (e.key === "Backspace" && !backspaceTimerRef.current) {
      backspaceTimerRef.current = setTimeout(() => setSearchTerm(""), 600);
    }
    if (parts.length > 0) {
      const idx = parts.findIndex((p) => p.id === focusedRowId);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedRowId(parts[(idx + 1) % parts.length].id);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedRowId(parts[(idx - 1 + parts.length) % parts.length].id);
      }
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && backspaceTimerRef.current) {
      clearTimeout(backspaceTimerRef.current);
      backspaceTimerRef.current = null;
    }
  };

  // ═══════════════════════════════════════════════════════════════
  // ACTION HANDLERS
  // ═══════════════════════════════════════════════════════════════

  const handleAddPart = async (data: any) => {
    setSubmitting(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/inventory`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to add part");
      showToast(`"${json.part_name}" added to inventory`);
      fetchInventory(searchTerm);
      setShowAddPartModal(false);
    } catch (e: any) {
      showToast(e.message || "Failed to add part", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTransfer = async (data: TransferPayload) => {
    setSubmitting(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/transfers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create transfer");
      const createdTransfers = Array.isArray(json) ? json : [json];
      setTransfers((prev) => [...createdTransfers, ...prev]);
      fetchInventory(searchTerm);
      showToast(
        createdTransfers.length > 1
          ? `${createdTransfers.length} transfer items created successfully`
          : "Transfer request created successfully",
      );
      setShowTransferModal(false);
    } catch (e: any) {
      showToast(e.message || "Failed to create transfer", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Approve a cross-dept request (source dept action) — optionally modify qty
  const handleApproveTransfer = async (id: number, approvedQty?: number) => {
    setSubmitting(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/transfers/${id}/approve`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ approved_quantity: approvedQty }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to approve transfer");
      setTransfers((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                status: "in_transit",
                quantity: approvedQty ?? t.quantity,
              }
            : t,
        ),
      );
      fetchInventory(searchTerm);
      showToast("Transfer approved — stock dispatched to destination");
    } catch (e: any) {
      showToast(e.message || "Failed to approve", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Reject a cross-dept request (source dept action)
  const handleRejectTransfer = async (id: number) => {
    if (!window.confirm("Reject this transfer request?")) return;
    setSubmitting(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/transfers/${id}/reject`,
        {
          method: "PUT",
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to reject");
      setTransfers((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: "rejected" } : t)),
      );
      showToast("Transfer request rejected");
    } catch (e: any) {
      showToast(e.message || "Failed to reject", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReceipt = async (id: number) => {
    setSubmitting(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/transfers/${id}/confirm`,
        { method: "PUT" },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to confirm");
      setTransfers((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: "received" } : t)),
      );
      fetchInventory(searchTerm);
      showToast("Receipt confirmed — destination stock updated");
      setConfirmTransfer(null);
    } catch (e: any) {
      showToast(e.message || "Failed to confirm receipt", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelTransfer = async (id: number) => {
    if (
      !window.confirm("Cancel this transfer? Stock will be returned to source.")
    )
      return;

    // Save previous state for rollback
    const previousTransfers = transfers;

    // Optimistic update
    setTransfers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status: "cancelled" } : t)),
    );

    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/transfers/${id}/cancel`,
        { method: "PUT" },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to cancel");
      fetchInventory(searchTerm);
      showToast("Transfer cancelled — stock returned to source");
    } catch (e: any) {
      // ✅ Rollback on failure
      setTransfers(previousTransfers);
      showToast(e.message || "Failed to cancel transfer", "error");
    }
  };

  const handleRecordPurchase = async (data: any) => {
    setSubmitting(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/purchases`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to record purchase");
      showToast(`${json.purchase_number} recorded — stock updated`);
      fetchInventory(searchTerm);
      fetchPurchases();
      setShowPurchaseModal(false);
    } catch (e: any) {
      showToast(e.message || "Failed to record purchase", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAlterInventory = async (
    id: number,
    data: Record<string, unknown>,
  ) => {
    const res = await authFetch(`${API_BASE_URL}/api/inventory/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Failed to update inventory");
    showToast("Inventory item updated and admin message created");
    await fetchInventory(searchTerm);
  };

  const handleRefresh = () => {
    fetchInventory(searchTerm);
    fetchLocations();
    fetchTransferLocations();
    if (activeTab === "transfers") fetchTransfers();
    if (activeTab === "purchases") fetchPurchases();
    if (activeTab === "history") fetchMovements();
  };

  // ── Badge counts ─────────────────────────────────────────────
  const myDeptId = user?.department_id ?? null;
  const canSeeAllTransfers =
    isManagement ||
    user?.role === "admin" ||
    user?.role === "manager" ||
    user?.department?.type === "management";

  const pendingTransfers = transfers
    .filter(
      (t) =>
        t.status === "requested" ||
        t.status === "in_transit" ||
        t.status === "pending",
    )
    .filter(
      (t) =>
        canSeeAllTransfers ||
        Number(t.from_department_id) === Number(myDeptId) ||
        Number(t.to_department_id) === Number(myDeptId) ||
        Number(t.requested_by_department_id) === Number(myDeptId),
    ).length;

  // ═════════════════════════════════════════════════════════════
  // RENDER
  // ═════════════════════════════════════════════════════════════

  return (
    <>
      <style>{`
        .label-sm {
          display: block;
          font-size: 10px;
          font-weight: 700;
          color: #64748b;
          text-transform: uppercase;
          letter-spacing: .05em;
          margin-bottom: 6px;
        }
        .input-field {
          width: 100%;
          padding: 10px 14px;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          font-size: 13px;
          font-weight: 600;
          outline: none;
          transition: all .15s;
          background: #f8fafc;
        }
        .input-field:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 3px rgba(59,130,246,.1);
        }
        .select-field {
          width: 100%;
          padding: 10px 14px;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          font-size: 13px;
          font-weight: 600;
          outline: none;
          background: #f8fafc;
          appearance: none;
        }
        .select-field:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 3px rgba(59,130,246,.1);
        }
        @keyframes slideUp {
          from { transform: translateY(20px); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>

      <div className="p-6 bg-slate-50 min-h-full font-sans">
        {/* ── Header ── */}
        <div className="flex items-start justify-between mb-6">
          <div>
            <h2 className="text-3xl font-bold text-slate-800 tracking-tight">
              Inventory
            </h2>
            <p className="text-sm text-slate-400 mt-1 flex items-center gap-1.5">
              <MapPin size={13} />
              {locations.length} location{locations.length !== 1 ? "s" : ""} ·{" "}
              {parts.length} SKUs tracked
            </p>
          </div>
          <button
            onClick={handleRefresh}
            title="Refresh"
            className="p-2 hover:bg-white border border-transparent hover:border-slate-200 rounded-lg transition-all text-slate-400 hover:text-slate-600"
          >
            <RefreshCw
              size={16}
              className={loadingParts ? "animate-spin" : ""}
            />
          </button>
        </div>

        {/* ── Tab Nav ── */}
        <div className="flex gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-sm w-fit mb-6 flex-wrap">
          {TABS.filter((tab) => tab.id !== "alter" || canAlterInventory).map(
            (tab) => {
              const badge =
                tab.id === "transfers" && pendingTransfers > 0
                  ? pendingTransfers
                  : 0;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all relative
                  ${
                    activeTab === tab.id
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                  {badge > 0 && (
                    <span
                      className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold
                      ${
                        activeTab === tab.id
                          ? "bg-white/30 text-white"
                          : "bg-orange-100 text-orange-700"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            },
          )}
        </div>

        {/* ── Content ── */}
        {activeTab === "inventory" && (
          <InventoryTab
            parts={parts}
            loading={loadingParts}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            handleSearchKeyDown={handleSearchKeyDown}
            handleKeyUp={handleKeyUp}
            focusedRowId={focusedRowId}
            setFocusedRowId={setFocusedRowId}
            locations={locations}
            selectedLocationId={selectedLocationId}
            setSelectedLocationId={setSelectedLocationId}
            onAddPart={() => setShowAddPartModal(true)}
            setChangeReqPart={setChangeReqPart}
          />
        )}

        {activeTab === "alter" && canAlterInventory && (
          <AlterInventoryTab
            parts={parts}
            loading={loadingParts}
            locations={locations}
            selectedLocationId={selectedLocationId}
            canSeeCostOne={canSeeCostOne}
            onSave={handleAlterInventory}
          />
        )}

        {activeTab === "transfers" && (
          <TransfersTab
            transfers={transfers}
            loading={loadingTransfers}
            onNewTransfer={() => {
              fetchTransferLocations();
              setShowTransferModal(true);
            }}
            onConfirmReceipt={(t) => setConfirmTransfer(t)}
            onCancelTransfer={handleCancelTransfer}
            onApproveTransfer={handleApproveTransfer}
            onRejectTransfer={handleRejectTransfer}
          />
        )}

        {activeTab === "purchases" && (
          <PurchasesTab
            purchases={purchases}
            loading={loadingPurchases}
            onNewPurchase={() => setShowPurchaseModal(true)}
          />
        )}

        {activeTab === "history" && (
          <MovementHistoryTab
            loading={loadingMovements}
            authFetch={authFetch}
          />
        )}
      </div>

      {/* ── Modals ── */}
      {showAddPartModal && (
        <AddPartModal
          locations={locations}
          units={units}
          stockGroups={stockGroups}
          brands={brands}
          onClose={() => setShowAddPartModal(false)}
          onSubmit={handleAddPart}
          submitting={submitting}
        />
      )}

      {showTransferModal && (
        <TransferModal
          locations={transferLocations.length ? transferLocations : locations}
          authFetch={authFetch}
          onClose={() => setShowTransferModal(false)}
          onSubmit={handleCreateTransfer}
          submitting={submitting}
        />
      )}

      {showPurchaseModal && (
        <PurchaseModal
          locations={locations}
          suppliers={suppliers}
          authFetch={authFetch}
          onClose={() => setShowPurchaseModal(false)}
          onSubmit={handleRecordPurchase}
          submitting={submitting}
        />
      )}

      {confirmTransfer && (
        <ConfirmReceiptModal
          transfer={confirmTransfer}
          onClose={() => setConfirmTransfer(null)}
          onConfirm={handleConfirmReceipt}
          submitting={submitting}
        />
      )}

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onDone={() => setToast(null)}
        />
      )}

      {changeReqPart && (
        <ChangeRequestModal
          part={{
            id: changeReqPart.id,
            name: changeReqPart.part_name,
            quantity: changeReqPart.quantity,
            selling_price: changeReqPart.selling_price,
            cost_price:
              changeReqPart.cost_price ||
              changeReqPart.cost_two_price ||
              changeReqPart.c2_price ||
              undefined,
          }}
          onClose={() => setChangeReqPart(null)}
          onSubmitted={() => {
            setChangeReqPart(null);
            showToast("Change request submitted successfully!");
          }}
        />
      )}
    </>
  );
}

// ══════════════════════════════════════════════════════════════
// INVENTORY TAB COMPONENT
// ═══════════════════════════════════════════════════════════════
