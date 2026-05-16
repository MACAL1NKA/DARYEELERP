// src/pages/StockLookup.tsx
// ═══════════════════════════════════════════════════════════════════
// SELLING DEPARTMENT — Stock Search & Transfer Requests
// Uses real API endpoints that already exist in index.js:
//   GET  /api/inventory?search=...
//   GET  /api/locations
//   GET  /api/transfers
//   POST /api/transfers
//   PUT  /api/transfers/:id/confirm
// ═══════════════════════════════════════════════════════════════════
import { useState, useEffect, useCallback, useRef } from "react";
import {
  Search,
  Package,
  AlertTriangle,
  Loader2,
  ArrowRightLeft,
  CheckCircle2,
  X,
  AlertCircle,
  Truck,
  RefreshCw,
  Clock,
  ChevronRight,
  MapPin,
  PenLine,
} from "lucide-react";
import { useAuth, useAuthFetch } from "../AuthContext";
import API_BASE_URL from "../config";
import { useToast } from "../components/ToastProvider";
import ChangeRequestModal from "../components/ChangeRequestModal";

// ─── Types matching the real backend responses ────────────────────
interface PartLocation {
  location_id: number | null;
  location_name: string;
  location_type: string;
  quantity: number | string;
  min_reorder_level?: number | string;
}

// This is the shape of the "part" object returned by the /api/inventory endpoint.
interface Part {
  id: number;
  serial_no?: string;
  part_name: string;
  description?: string;
  item_group?: string;
  part_number?: string;
  brand?: string;
  quantity: number | string;
  cost_price?: string | null;
  cost_two_price?: string | null;
  c2_price?: string | null;
  selling_price: string;
  unit?: string;
  total_quantity?: number | string;
  min_reorder_level?: number | string;
  locations?: PartLocation[];
}

interface Location {
  id: number;
  name: string;
  type: string;
  is_active: boolean;
}

interface Transfer {
  id: number;
  part_name: string;
  from_location: string;
  to_location: string;
  from_location_id: number;
  to_location_id: number;
  part_id: number;
  quantity: number;
  status: "in_transit" | "pending" | "received" | "cancelled";
  created_by: string;
  created_at: string;
}

// ─── Helpers ──────────────────────────────────────────────────────
// Utility functions used by the page for formatting timestamps and normalizing quantities.
function timeAgo(iso: string) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-700",
  in_transit: "bg-blue-100   text-blue-700",
  received: "bg-green-100  text-green-700",
  cancelled: "bg-red-100    text-red-700",
};

function toQty(value: number | string | null | undefined) {
  return Number(value || 0);
}

// ─── Request Transfer Modal ───────────────────────────────────────
// Modal component for requesting a stock transfer from one location to another.
// Validates source, destination, quantity, and displays errors before submitting.
function RequestTransferModal({
  part,
  storeLocations,
  shopLocations,
  onClose,
  onSubmit,
}: {
  part: Part;
  storeLocations: Location[];
  shopLocations: Location[];
  onClose: () => void;
  onSubmit: (d: {
    part_id: number;
    from_location_id: number;
    to_location_id: number;
    quantity: number;
    notes: string;
  }) => Promise<void>;
}) {
  const [fromId, setFromId] = useState(storeLocations[0]?.id?.toString() || "");
  const [toId, setToId] = useState("");
  const [qty, setQty] = useState("1");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    // Validate transfer form fields before calling the API.
    if (!fromId) {
      setErr("Select a source location.");
      return;
    }
    if (!toId) {
      setErr("Select a destination location.");
      return;
    }
    if (fromId === toId) {
      setErr("From and To must be different.");
      return;
    }
    if (Number(qty) < 1) {
      setErr("Quantity must be at least 1.");
      return;
    }
    if (Number(qty) > toQty(part.quantity)) {
      setErr(
        `Only ${toQty(part.quantity)} units available in this stock view.`,
      );
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        part_id: part.id,
        from_location_id: Number(fromId),
        to_location_id: Number(toId),
        quantity: Number(qty),
        notes,
      });
      onClose();
    } catch (e: any) {
      setErr(e.message || "Failed to create transfer");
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
        <div className="flex items-center justify-between p-6 border-b border-slate-200">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">
              Request Transfer
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Move stock between locations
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
          {/* Part info */}
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
            <p className="text-[10px] text-blue-600 font-bold uppercase tracking-wider mb-0.5">
              Part
            </p>
            <p className="text-sm font-bold text-slate-800 uppercase">
              {part.part_name}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Total stock available:{" "}
              <span className="font-bold text-slate-700">
                {toQty(part.quantity)} PCS
              </span>
            </p>
          </div>

          {err && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-lg text-sm">
              <AlertCircle size={14} /> {err}
            </div>
          )}

          {/* From location */}
          <div>
            <label className="lbl">From Location (Store / Warehouse)</label>
            <select
              className="inp"
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
            >
              <option value="">Select source…</option>
              {storeLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.type})
                </option>
              ))}
            </select>
          </div>

          {/* To location */}
          <div>
            <label className="lbl">To Location</label>
            <select
              className="inp"
              value={toId}
              onChange={(e) => setToId(e.target.value)}
            >
              <option value="">Select destination…</option>
              {[...storeLocations, ...shopLocations].map((l) => (
                <option
                  key={l.id}
                  value={l.id}
                  disabled={String(l.id) === fromId}
                >
                  {l.name} ({l.type})
                  {String(l.id) === fromId ? " — same as From" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Quantity */}
          <div>
            <label className="lbl">Quantity</label>
            <input
              className="inp"
              type="number"
              min="1"
              max={toQty(part.quantity)}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder={`Max: ${toQty(part.quantity)}`}
            />
          </div>

          {/* Notes */}
          <div>
            <label className="lbl">Notes (optional)</label>
            <input
              className="inp"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Urgent, morning delivery"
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
            onClick={submit}
            disabled={saving || toQty(part.quantity) === 0}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-40 flex items-center justify-center gap-2 transition-colors"
          >
            {saving ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Truck size={14} />
            )}
            {saving ? "Sending…" : "Send Request"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════
export default function StockLookup() {
  const authFetch = useAuthFetch();
  const { user, isAdmin, isManagement } = useAuth();
  const toast = useToast();
  const canSeeAllLocations = isAdmin || isManagement;

  // ─── State ───────────────────────────────────────────────────
  // Local component state for inventory, location filters, transfers, and UI controls.
  const [parts, setParts] = useState<Part[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearch] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState("all");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [locations, setLocations] = useState<Location[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [xfrLoading, setXfrLoading] = useState(false);

  const [activeView, setActiveView] = useState<"search" | "transfers">(
    "search",
  );
  const [requestPart, setRequestPart] = useState<Part | null>(null);
  const [confirmTrf, setConfirmTrf] = useState<Transfer | null>(null);
  const [changeReqPart, setChangeReqPart] = useState<Part | null>(null);

  // ─── Fetch parts ─────────────────────────────────────────────
  // Load inventory items from the backend, including optional search and location filters.
  const fetchParts = useCallback(
    async (q = "") => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (q.trim()) params.set("search", q.trim());
        if (canSeeAllLocations && selectedLocationId !== "all") {
          params.set("location_id", selectedLocationId);
        }
        const query = params.toString();
        const url = `${API_BASE_URL}/api/inventory${query ? `?${query}` : ""}`;
        const res = await authFetch(url);
        const data = await res.json();
        setParts(Array.isArray(data) ? data : []);
      } catch {
        setParts([]);
      } finally {
        setLoading(false);
      }
    },
    [authFetch, canSeeAllLocations, selectedLocationId],
  );

  // ─── Fetch locations ─────────────────────────────────────────
  // Retrieve available store, shop, and warehouse locations for filters and transfers.
  const fetchLocations = useCallback(async () => {
    try {
      const res = await authFetch(`${API_BASE_URL}/api/locations`);
      const data = await res.json();
      setLocations(Array.isArray(data) ? data : []);
    } catch {
      /* silently use empty */
    }
  }, [authFetch]);

  // ─── Fetch transfers ─────────────────────────────────────────
  // Load transfer requests and status history for display in the Transfers view.
  const fetchTransfers = useCallback(async () => {
    setXfrLoading(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/transfers`);
      const data = await res.json();
      setTransfers(Array.isArray(data) ? data : []);
    } catch {
      setTransfers([]);
    } finally {
      setXfrLoading(false);
    }
  }, [authFetch]);

  // ─── Initial load ─────────────────────────────────────────────
  // Load inventory, locations, and transfer history on first render.
  useEffect(() => {
    fetchParts();
    fetchLocations();
    fetchTransfers();
  }, [fetchParts, fetchLocations, fetchTransfers]);

  // ─── Debounced search ─────────────────────────────────────────
  // Delay inventory queries while the user types to reduce backend load.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchParts(searchTerm), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchTerm, fetchParts]);

  // ─── Location helpers ─────────────────────────────────────────
  // Separate locations into store/warehouse and shop groups for transfer forms.
  const storeLocations = locations.filter(
    (l) => l.type === "store" || l.type === "warehouse",
  );
  const shopLocations = locations.filter((l) => l.type === "shop");

  // ─── Create transfer ─────────────────────────────────────────
  // Send a transfer request to the server and refresh local transfer and stock data.
  const handleCreateTransfer = async (d: {
    part_id: number;
    from_location_id: number;
    to_location_id: number;
    quantity: number;
    notes: string;
  }) => {
    const res = await authFetch(`${API_BASE_URL}/api/transfers`, {
      method: "POST",
      body: JSON.stringify(d),
    });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      throw new Error(e.error || "Failed to create transfer");
    }
    const newT: Transfer = await res.json();
    setTransfers((prev) => [newT, ...prev]);
    await fetchParts(searchTerm); // refresh stock after transfer
  };

  // ─── Confirm receipt ─────────────────────────────────────────
  // Mark an in-transit transfer as received and update the UI accordingly.
  const handleConfirmReceipt = async (id: number) => {
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/transfers/${id}/confirm`,
        {
          method: "PUT",
        },
      );
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        toast.error(e.error || "Failed to confirm transfer.");
        return;
      }
      setTransfers((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: "received" } : t)),
      );
      toast.success("Transfer receipt confirmed.");
      fetchParts(searchTerm);
    } catch {
      toast.error("Network error. Check that the server is running.");
    }
  };

  // ─── Counts ───────────────────────────────────────────────────
  // Summary statistics shown in the top dashboard cards.
  const inStock = parts.filter((p) => toQty(p.quantity) > 0).length;
  const outOfStock = parts.filter((p) => toQty(p.quantity) === 0).length;
  const lowStock = parts.filter(
    (p) => toQty(p.quantity) > 0 && toQty(p.quantity) <= 5,
  ).length;
  const activeTrf = transfers.filter(
    (t) => t.status === "in_transit" || t.status === "pending",
  ).length;

  return (
    <>
      <style>{`
        .lbl { display:block; font-size:10px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.05em; margin-bottom:5px; }
        .inp { width:100%; padding:10px 14px; border:1.5px solid #e2e8f0; border-radius:10px; font-size:13px; font-weight:600; outline:none; background:#f8fafc; transition:all .15s; }
        .inp:focus { border-color:#3b82f6; box-shadow:0 0 0 3px rgba(59,130,246,.1); background:#fff; }
      `}</style>

      <div className="p-6 bg-slate-50 min-h-full font-sans">
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-3xl font-bold text-slate-800 tracking-tight">
              Stock Lookup
            </h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Search stock availability by store, branch, or department location
            </p>
          </div>
          <button
            onClick={() => {
              fetchParts(searchTerm);
              fetchTransfers();
            }}
            className="p-2 hover:bg-white border border-transparent hover:border-slate-200 rounded-lg text-slate-400 hover:text-slate-600 transition-all"
            title="Refresh"
          >
            <RefreshCw size={15} />
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
          {[
            {
              label: "In Stock",
              value: inStock.toString(),
              icon: <Package size={16} className="text-green-600" />,
              bg: "bg-green-50",
            },
            {
              label: "Low Stock",
              value: lowStock.toString(),
              icon: <AlertTriangle size={16} className="text-orange-500" />,
              bg: "bg-orange-50",
            },
            {
              label: "Out of Stock",
              value: outOfStock.toString(),
              icon: <X size={16} className="text-red-500" />,
              bg: "bg-red-50",
            },
            {
              label: "Transfers",
              value: activeTrf.toString(),
              icon: <Truck size={16} className="text-blue-600" />,
              bg: "bg-blue-50",
            },
          ].map((s) => (
            <div
              key={s.label}
              className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3"
            >
              <div
                className={`w-9 h-9 rounded-xl ${s.bg} flex items-center justify-center flex-shrink-0`}
              >
                {s.icon}
              </div>
              <div>
                <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">
                  {s.label}
                </p>
                <p className="text-lg font-bold text-slate-800">{s.value}</p>
              </div>
            </div>
          ))}
        </div>

        {/* View tabs */}
        <div className="flex gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-sm w-fit mb-5">
          <button
            onClick={() => setActiveView("search")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
              activeView === "search"
                ? "bg-blue-600 text-white"
                : "text-slate-500 hover:bg-slate-50"
            }`}
          >
            <Search size={14} /> Stock Search
          </button>
          <button
            onClick={() => setActiveView("transfers")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
              activeView === "transfers"
                ? "bg-blue-600 text-white"
                : "text-slate-500 hover:bg-slate-50"
            }`}
          >
            <ArrowRightLeft size={14} /> Transfers
            {activeTrf > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                  activeView === "transfers"
                    ? "bg-white/30 text-white"
                    : "bg-orange-100 text-orange-700"
                }`}
              >
                {activeTrf}
              </span>
            )}
          </button>
        </div>

        {/* ── STOCK SEARCH ──────────────────────────────────────── */}
        {activeView === "search" && (
          <>
            {/* Search bar */}
            <div className="bg-white p-3.5 rounded-t-xl border border-slate-200 flex flex-col lg:flex-row gap-3 shadow-sm">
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
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setSearch("");
                  }}
                  placeholder="Search part name or part number... (ESC to clear)"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm font-medium transition-all"
                  autoFocus
                />
              </div>
              {canSeeAllLocations ? (
                <select
                  value={selectedLocationId}
                  onChange={(e) => setSelectedLocationId(e.target.value)}
                  className="lg:w-64 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm font-bold text-slate-700"
                  title="Filter by stock location"
                >
                  <option value="all">All stores and branches</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name} ({location.type})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="lg:w-64 px-3 py-2.5 bg-blue-50 border border-blue-100 rounded-lg flex items-center gap-2 text-sm font-bold text-blue-700">
                  <MapPin size={15} />
                  <span className="truncate">
                    {user?.department?.location_name ||
                      user?.department?.name ||
                      "Your stock location"}
                  </span>
                </div>
              )}
            </div>

            {/* Table */}
            <div className="bg-white rounded-b-xl shadow-sm border-x border-b border-slate-200 overflow-hidden">
              <div className="max-h-[520px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        Part Name
                      </th>
                      <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-center">
                        Stock Qty
                      </th>
                      <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        C.2 Price
                      </th>
                      <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        Sell Price
                      </th>
                      <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-center">
                        Availability
                      </th>
                      <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-center">
                        Stores / Branches
                      </th>
                      <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-center">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parts.map((p) => {
                      const quantity = toQty(p.quantity);
                      const isOut = quantity === 0;
                      const isLow = quantity > 0 && quantity <= 5;
                      const partLocations = (p.locations || [])
                        .filter((location) => Boolean(location.location_name))
                        .map((location) => ({
                          ...location,
                          quantityValue: toQty(location.quantity),
                        }))
                        .filter(
                          (location) =>
                            location.quantityValue > 0 ||
                            selectedLocationId !== "all" ||
                            !canSeeAllLocations,
                        );
                      let tag: string, tagStyle: string;
                      if (isOut) {
                        tag = "Out of Stock";
                        tagStyle = "bg-red-100 text-red-700";
                      } else if (isLow) {
                        tag = "Low Stock";
                        tagStyle = "bg-orange-100 text-orange-700";
                      } else {
                        tag = "Available";
                        tagStyle = "bg-green-100 text-green-700";
                      }

                      return (
                        <tr
                          key={p.id}
                          className="hover:bg-slate-50/60 transition-colors"
                        >
                          <td className="px-5 py-4">
                            <p className="text-sm font-bold text-slate-800 uppercase">
                              {p.part_name}
                            </p>
                            <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {p.part_number ? `PN: ${p.part_number}` : `DB-${p.id}`}
                            </p>
                          </td>
                          <td className="px-5 py-4 text-center">
                            <span
                              className={`text-base font-extrabold font-mono ${
                                isOut
                                  ? "text-slate-300"
                                  : isLow
                                    ? "text-orange-600"
                                    : "text-emerald-600"
                              }`}
                            >
                              {quantity}
                            </span>
                            <span className="text-[10px] text-slate-400 ml-1">
                              pcs
                            </span>
                          </td>
                          <td className="px-5 py-4">
                            <span className="text-sm font-mono font-bold text-blue-700">
                              $
                              {Number(
                                p.cost_two_price ||
                                  p.c2_price ||
                                  p.cost_price ||
                                  0,
                              ).toFixed(2)}
                            </span>
                          </td>
                          <td className="px-5 py-4">
                            <span className="text-sm font-mono font-bold text-emerald-700">
                              ${Number(p.selling_price).toFixed(2)}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-center">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${tagStyle}`}
                            >
                              {(isOut || isLow) && <AlertTriangle size={9} />}
                              {tag}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-center">
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              {partLocations.length > 0 ? (
                                partLocations.slice(0, 4).map((location) => (
                                  <span
                                    key={`${p.id}-${location.location_id ?? location.location_name}`}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700"
                                    title={`${location.location_name}: ${location.quantityValue} pcs`}
                                  >
                                    <MapPin
                                      size={11}
                                      className="text-blue-500 flex-shrink-0"
                                    />
                                    <span className="max-w-28 truncate">
                                      {location.location_name}
                                    </span>
                                    <span className="font-mono text-slate-900">
                                      {location.quantityValue}
                                    </span>
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs font-semibold text-slate-400">
                                  No location stock
                                </span>
                              )}
                            </div>
                            {partLocations.length > 4 && (
                              <p className="mt-1 text-[10px] font-bold text-slate-400">
                                +{partLocations.length - 4} more locations
                              </p>
                            )}
                            {storeLocations.length > 0 &&
                              !canSeeAllLocations && (
                                <button
                                  onClick={() => setRequestPart(p)}
                                  disabled={isOut}
                                  className={`mt-2 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 mx-auto transition-colors ${
                                    isOut
                                      ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                                      : "bg-blue-600 text-white hover:bg-blue-700"
                                  }`}
                                >
                                  <Truck size={11} /> Transfer
                                </button>
                              )}
                          </td>
                          <td className="px-5 py-4 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <button
                                onClick={() => setChangeReqPart(p)}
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

                    {parts.length === 0 && !loading && (
                      <tr>
                        <td colSpan={6} className="py-16 text-center">
                          <Package
                            size={32}
                            className="mx-auto mb-2 text-slate-300"
                          />
                          <p className="text-sm text-slate-400 font-medium">
                            {searchTerm
                              ? `No results for "${searchTerm}"`
                              : "No inventory items found"}
                          </p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* ── TRANSFERS ────────────────────────────────────────────── */}
        {activeView === "transfers" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-800">Transfers</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Active and historical transfers
                </p>
              </div>
            </div>

            {xfrLoading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 size={24} className="animate-spin text-blue-500" />
              </div>
            ) : transfers.length === 0 ? (
              <div className="py-16 text-center bg-white rounded-xl border border-slate-200">
                <ArrowRightLeft
                  size={28}
                  className="mx-auto mb-2 text-slate-300"
                />
                <p className="text-sm text-slate-400 font-medium">
                  No transfers yet
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Use Stock Search → Transfer to create one.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {transfers.map((t) => {
                  const isActive = ["in_transit", "pending"].includes(t.status);
                  return (
                    <div
                      key={t.id}
                      className={`bg-white border rounded-xl p-4 flex items-center gap-4 shadow-sm ${
                        isActive ? "border-blue-200" : "border-slate-200"
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                          t.status === "received"
                            ? "bg-green-100"
                            : t.status === "cancelled"
                              ? "bg-red-50"
                              : t.status === "in_transit"
                                ? "bg-blue-100"
                                : "bg-yellow-100"
                        }`}
                      >
                        {t.status === "received" ? (
                          <CheckCircle2 size={17} className="text-green-600" />
                        ) : t.status === "cancelled" ? (
                          <X size={17} className="text-red-400" />
                        ) : t.status === "in_transit" ? (
                          <Truck size={17} className="text-blue-600" />
                        ) : (
                          <Clock size={17} className="text-yellow-600" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="text-sm font-bold text-slate-800 uppercase">
                            {t.part_name}
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              STATUS_STYLE[t.status]
                            }`}
                          >
                            {t.status.replace("_", " ")}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 flex items-center gap-1 flex-wrap">
                          <span className="font-semibold text-slate-700">
                            {t.from_location}
                          </span>
                          <ChevronRight size={11} className="text-slate-300" />
                          <span className="font-semibold text-slate-700">
                            {t.to_location}
                          </span>
                          <span className="text-slate-300 mx-1">·</span>
                          <span className="font-mono font-bold text-slate-700">
                            {t.quantity} PCS
                          </span>
                          <span className="text-slate-300 mx-1">·</span>
                          {timeAgo(t.created_at)}
                        </p>
                      </div>
                      {t.status === "in_transit" && (
                        <button
                          onClick={() => setConfirmTrf(t)}
                          className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-bold hover:bg-green-700 flex items-center gap-1.5 flex-shrink-0 transition-colors"
                        >
                          <CheckCircle2 size={12} /> Confirm
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Modals ─────────────────────────────────────────────── */}
      {requestPart && (
        <RequestTransferModal
          part={requestPart}
          storeLocations={storeLocations}
          shopLocations={shopLocations}
          onClose={() => setRequestPart(null)}
          onSubmit={handleCreateTransfer}
        />
      )}

      {confirmTrf && (
        <div
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          onClick={() => setConfirmTrf(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-14 h-14 bg-green-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 size={28} className="text-green-600" />
            </div>
            <h3 className="font-bold text-slate-800 text-lg text-center mb-1">
              Confirm Receipt
            </h3>
            <p className="text-sm text-slate-500 text-center mb-5">
              Confirm you received{" "}
              <span className="font-bold text-slate-700">
                {confirmTrf.quantity} × {confirmTrf.part_name}
              </span>{" "}
              at{" "}
              <span className="font-bold text-slate-700">
                {confirmTrf.to_location}
              </span>
              ?
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmTrf(null)}
                className="flex-1 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  handleConfirmReceipt(confirmTrf.id);
                  setConfirmTrf(null);
                }}
                className="flex-1 py-2.5 bg-green-600 text-white rounded-xl text-sm font-bold hover:bg-green-700 flex items-center justify-center gap-2"
              >
                <CheckCircle2 size={14} /> Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {changeReqPart && (
        <ChangeRequestModal
          part={{
            id: changeReqPart.id,
            name: changeReqPart.part_name,
            quantity: toQty(changeReqPart.quantity),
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
            toast.success("Change request submitted successfully!");
          }}
        />
      )}
    </>
  );
}
