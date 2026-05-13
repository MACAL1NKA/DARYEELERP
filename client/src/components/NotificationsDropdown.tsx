// src/components/NotificationsDropdown.tsx
// ═══════════════════════════════════════════════════════════════════
// Replaces InventoryMessagesDropdown in App.tsx
// Shows all major events: inventory changes, change requests,
// purchase orders, transfers — scoped to the current user's role.
//
// HOW TO USE IN App.tsx:
//   import NotificationsDropdown from "./components/NotificationsDropdown";
//   // Replace <InventoryMessagesDropdown /> with:
//   <NotificationsDropdown />
// ═══════════════════════════════════════════════════════════════════
import { useState, useEffect, useCallback, useRef } from "react";
import {
  Bell,
  X,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Package,
  ShoppingCart,
  ArrowRightLeft,
  DollarSign,
  FileText,
  AlertTriangle,
  ChevronRight,
  Loader2,
  CheckCheck,
  CircleDot,
} from "lucide-react";
import { useAuthFetch } from "../AuthContext";
import API_BASE_URL from "../config";

// ─── Types ────────────────────────────────────────────────────────
type EventType =
  | "inventory_change"
  | "change_request"
  | "purchase_order"
  | "cash_sale"
  | "credit_sale"
  | "transfer"
  | "system";

interface Notification {
  id: number;
  event_type: EventType;
  title: string;
  body: string;
  part_name?: string;
  actor?: string;
  department_name?: string;
  changes?: { label: string; oldValue: string; newValue: string }[];
  created_at: string;
  is_actionable: boolean;
  is_read: boolean;
  // Change request extras
  status?: string;
  request_type?: string;
  current_value?: string;
  requested_value?: string;
  from_department_id?: number;
}

// ─── Helpers ──────────────────────────────────────────────────────
function timeAgo(iso: string) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  return `${Math.floor(m / 1440)}d ago`;
}

const EVENT_CONFIG: Record<
  EventType,
  { icon: React.JSX.Element; color: string; dot: string }
> = {
  inventory_change: {
    icon: <Package size={14} />,
    color: "bg-blue-100   text-blue-700",
    dot: "bg-blue-500",
  },
  change_request: {
    icon: <AlertTriangle size={14} />,
    color: "bg-orange-100 text-orange-700",
    dot: "bg-orange-500",
  },
  purchase_order: {
    icon: <ShoppingCart size={14} />,
    color: "bg-purple-100 text-purple-700",
    dot: "bg-purple-500",
  },
  cash_sale: {
    icon: <DollarSign size={14} />,
    color: "bg-green-100  text-green-700",
    dot: "bg-green-500",
  },
  credit_sale: {
    icon: <FileText size={14} />,
    color: "bg-teal-100   text-teal-700",
    dot: "bg-teal-500",
  },
  transfer: {
    icon: <ArrowRightLeft size={14} />,
    color: "bg-indigo-100 text-indigo-700",
    dot: "bg-indigo-500",
  },
  system: {
    icon: <CircleDot size={14} />,
    color: "bg-slate-100  text-slate-600",
    dot: "bg-slate-400",
  },
};

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-700",
  approved: "bg-green-100  text-green-700",
  rejected: "bg-red-100    text-red-700",
  partially_approved: "bg-blue-100   text-blue-700",
};

// ─── Approve/Reject Action Buttons ────────────────────────────────
function ActionButtons({
  notif,
  onAction,
}: {
  notif: Notification;
  onAction: (
    id: number,
    status: "approved" | "rejected",
    notes?: string,
  ) => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [rejectMode, setRejectMode] = useState(false);
  const [notes, setNotes] = useState("");

  if (!notif.is_actionable || notif.status !== "pending") return null;

  const handle = async (status: "approved" | "rejected") => {
    setLoading(true);
    try {
      await onAction(notif.id, status, notes);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-2.5 pt-2.5 border-t border-slate-100">
      {rejectMode ? (
        <div className="space-y-2">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Reason for rejection (optional)…"
            className="w-full text-xs px-2.5 py-1.5 border border-slate-200 rounded-lg resize-none outline-none focus:ring-1 focus:ring-red-400"
            rows={2}
          />
          <div className="flex gap-2">
            <button
              onClick={() => handle("rejected")}
              disabled={loading}
              className="flex-1 px-3 py-1.5 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-1"
            >
              {loading ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <XCircle size={11} />
              )}{" "}
              Reject
            </button>
            <button
              onClick={() => setRejectMode(false)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-500 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            onClick={() => handle("approved")}
            disabled={loading}
            className="flex-1 px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-bold hover:bg-green-700 disabled:opacity-50 flex items-center justify-center gap-1"
          >
            {loading ? (
              <Loader2 size={11} className="animate-spin" />
            ) : (
              <CheckCircle2 size={11} />
            )}{" "}
            Approve
          </button>
          <button
            onClick={() => setRejectMode(true)}
            className="flex-1 px-3 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs font-bold hover:bg-red-100 flex items-center justify-center gap-1"
          >
            <XCircle size={11} /> Reject
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Single notification card ─────────────────────────────────────
function NotifCard({
  notif,
  onAction,
  onMarkRead,
}: {
  notif: Notification;
  onAction: (
    id: number,
    status: "approved" | "rejected",
    notes?: string,
  ) => Promise<void>;
  onMarkRead: (notif: Notification) => void;
}) {
  const cfg = EVENT_CONFIG[notif.event_type] ?? EVENT_CONFIG.system;

  return (
    <div
      className={`px-4 py-3 border-b border-slate-100 last:border-b-0 transition-colors hover:bg-slate-50 ${notif.is_read ? "opacity-70" : ""}`}
      onClick={() => !notif.is_read && onMarkRead(notif)}
    >
      <div className="flex items-start gap-2.5">
        {/* Icon */}
        <div
          className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 ${cfg.color}`}
        >
          {cfg.icon}
        </div>

        <div className="flex-1 min-w-0">
          {/* Title + unread dot */}
          <div className="flex items-center justify-between gap-1 mb-0.5">
            <p
              className={`text-xs font-bold text-slate-800 leading-tight ${notif.is_read ? "font-semibold" : ""}`}
            >
              {notif.title}
            </p>
            {!notif.is_read && (
              <div
                className={`w-2 h-2 rounded-full flex-shrink-0 ${cfg.dot}`}
              />
            )}
          </div>

          {/* Part name */}
          {notif.part_name && (
            <p className="text-[11px] font-bold text-slate-700 uppercase mb-0.5">
              {notif.part_name}
            </p>
          )}

          {/* Body */}
          <p className="text-[11px] text-slate-500 leading-relaxed">
            {notif.body}
          </p>

          {/* Change request details */}
          {notif.event_type === "change_request" && notif.request_type && (
            <div className="mt-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 space-y-1">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                {notif.request_type.replace(/_/g, " ")}
              </p>
              {notif.current_value && (
                <p className="text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-500">Current:</span>{" "}
                  <span className="font-mono">{notif.current_value}</span>
                </p>
              )}
              {notif.requested_value && (
                <p className="text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-500">
                    Requested:
                  </span>{" "}
                  <span className="font-mono font-bold text-blue-700">
                    {notif.requested_value}
                  </span>
                </p>
              )}
              {notif.status && (
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${STATUS_BADGE[notif.status] ?? "bg-slate-100 text-slate-500"}`}
                >
                  {notif.status.replace(/_/g, " ")}
                </span>
              )}
            </div>
          )}

          {/* Inventory change details */}
          {notif.event_type === "inventory_change" &&
            notif.changes &&
            notif.changes.length > 0 && (
              <div className="mt-1.5 space-y-0.5">
                {notif.changes.slice(0, 3).map((c, i) => (
                  <p key={i} className="text-[10px] text-slate-500">
                    <span className="font-bold text-slate-600">{c.label}:</span>{" "}
                    <span className="line-through text-slate-400">
                      {c.oldValue || "—"}
                    </span>{" "}
                    <ChevronRight size={9} className="inline text-slate-400" />{" "}
                    <span className="text-slate-700 font-semibold">
                      {c.newValue || "—"}
                    </span>
                  </p>
                ))}
              </div>
            )}

          {/* Footer: actor + time */}
          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            {notif.actor && (
              <span className="text-[10px] text-slate-400 font-medium">
                {notif.actor}
              </span>
            )}
            {notif.department_name && (
              <>
                <span className="text-slate-300">·</span>
                <span className="text-[10px] text-slate-400">
                  {notif.department_name}
                </span>
              </>
            )}
            <span className="text-slate-300">·</span>
            <span className="text-[10px] text-slate-400">
              {timeAgo(notif.created_at)}
            </span>
          </div>

          {/* Action buttons for pending change requests */}
          <ActionButtons notif={notif} onAction={onAction} />
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════
export default function NotificationsDropdown() {
  const authFetch = useAuthFetch();

  const [open, setOpen] = useState(false);
  const [notifs, setNotifs] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const boxRef = useRef<HTMLDivElement>(null);

  // ── Fetch ────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/notifications?limit=60`);
      if (res.ok) {
        const data = await res.json();
        setNotifs(Array.isArray(data.notifications) ? data.notifications : []);
        setUnread(data.unread_count ?? 0);
      }
    } catch {
      /* silent */
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // Poll every 60s for new notifications
  useEffect(() => {
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // ── Actions ──────────────────────────────────────────────────────
  const handleAction = async (
    id: number,
    status: "approved" | "rejected",
    notes?: string,
  ) => {
    const res = await authFetch(`${API_BASE_URL}/api/change-requests/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status, handler_notes: notes }),
    });
    if (res.ok) {
      setNotifs((prev) =>
        prev.map((n) =>
          n.id === id && n.event_type === "change_request"
            ? { ...n, status, is_actionable: false }
            : n,
        ),
      );
    } else {
      const e = await res.json().catch(() => ({ error: "Failed" }));
      alert(e.error || "Failed to update request");
    }
  };

  const handleMarkRead = useCallback(
    async (notif: Notification) => {
      const source =
        notif.event_type === "change_request"
          ? "change_request"
          : notif.event_type === "inventory_change"
            ? "inventory_change"
            : "activity";
      try {
        await authFetch(`${API_BASE_URL}/api/notifications/mark-read`, {
          method: "POST",
          body: JSON.stringify({ items: [{ source, id: notif.id }] }),
        });
        setNotifs((prev) =>
          prev.map((n) =>
            n.id === notif.id && n.event_type === notif.event_type
              ? { ...n, is_read: true }
              : n,
          ),
        );
        setUnread((prev) => Math.max(0, prev - 1));
      } catch {
        /* silent */
      }
    },
    [authFetch],
  );

  const handleMarkAllRead = async () => {
    const unreadItems = notifs
      .filter((n) => !n.is_read)
      .map((n) => ({
        source:
          n.event_type === "change_request"
            ? "change_request"
            : n.event_type === "inventory_change"
              ? "inventory_change"
              : "activity",
        id: n.id,
      }));
    if (!unreadItems.length) return;
    try {
      await authFetch(`${API_BASE_URL}/api/notifications/mark-read`, {
        method: "POST",
        body: JSON.stringify({ items: unreadItems }),
      });
      setNotifs((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnread(0);
    } catch {
      /* silent */
    }
  };

  // ── Filter ───────────────────────────────────────────────────────
  const FILTERS: { id: string; label: string }[] = [
    { id: "all", label: "All" },
    { id: "change_request", label: "Requests" },
    { id: "inventory_change", label: "Inventory" },
    { id: "purchase_order", label: "Orders" },
    { id: "transfer", label: "Transfers" },
  ];

  const filtered =
    activeFilter === "all"
      ? notifs
      : notifs.filter((n) => n.event_type === activeFilter);

  const pendingRequests = notifs.filter(
    (n) =>
      n.event_type === "change_request" &&
      n.status === "pending" &&
      n.is_actionable,
  ).length;

  return (
    <div ref={boxRef} className="relative">
      {/* Bell button */}
      <button
        onClick={() => {
          setOpen((v) => !v);
          if (!open) load();
        }}
        className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-blue-200 hover:text-blue-700 transition-colors"
        title="Notifications"
      >
        <Bell size={15} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] h-[18px] rounded-full bg-red-500 flex items-center justify-center text-[9px] font-extrabold text-white px-1">
            {Math.min(unread, 99)}
          </span>
        )}
        {pendingRequests > 0 && unread === 0 && (
          <span className="absolute -right-1 -top-1 w-3 h-3 rounded-full bg-orange-400 border border-white" />
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div className="absolute right-0 top-10 z-50 w-[400px] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <div>
              <p className="text-sm font-extrabold text-slate-900">
                Notifications
              </p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {unread > 0 ? `${unread} unread` : "All caught up"}
                {pendingRequests > 0 &&
                  ` · ${pendingRequests} pending request${pendingRequests > 1 ? "s" : ""}`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {unread > 0 && (
                <button
                  onClick={handleMarkAllRead}
                  title="Mark all as read"
                  className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-700 transition-colors"
                >
                  <CheckCheck size={14} />
                </button>
              )}
              <button
                onClick={load}
                title="Refresh"
                className={`p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-700 transition-colors ${loading ? "animate-spin" : ""}`}
              >
                <RefreshCw size={14} />
              </button>
              <button
                onClick={() => setOpen(false)}
                className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Filter pills */}
          <div className="px-4 py-2 border-b border-slate-100 flex gap-1.5 overflow-x-auto">
            {FILTERS.map((f) => {
              const count =
                f.id === "all"
                  ? notifs.filter((n) => !n.is_read).length
                  : notifs.filter((n) => n.event_type === f.id && !n.is_read)
                      .length;
              return (
                <button
                  key={f.id}
                  onClick={() => setActiveFilter(f.id)}
                  className={`flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold transition-all ${
                    activeFilter === f.id
                      ? "bg-slate-800 text-white"
                      : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                  }`}
                >
                  {f.label}
                  {count > 0 && (
                    <span
                      className={`w-4 h-4 rounded-full text-[9px] font-extrabold flex items-center justify-center ${activeFilter === f.id ? "bg-white/30 text-white" : "bg-slate-300 text-slate-600"}`}
                    >
                      {Math.min(count, 9)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Notifications list */}
          <div className="max-h-[480px] overflow-y-auto">
            {loading && filtered.length === 0 ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 size={20} className="animate-spin text-blue-500" />
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center">
                <Bell size={24} className="mx-auto mb-2 text-slate-300" />
                <p className="text-sm text-slate-400 font-medium">
                  No notifications
                </p>
                <p className="text-xs text-slate-300 mt-1">
                  Events will appear here
                </p>
              </div>
            ) : (
              filtered.map((n) => (
                <NotifCard
                  key={`${n.event_type}-${n.id}`}
                  notif={n}
                  onAction={handleAction}
                  onMarkRead={handleMarkRead}
                />
              ))
            )}
          </div>

          {/* Footer */}
          {filtered.length > 0 && (
            <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50 text-center">
              <p className="text-[10px] text-slate-400">
                {filtered.length} notification{filtered.length !== 1 ? "s" : ""}{" "}
                shown
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
