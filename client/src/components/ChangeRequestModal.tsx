// src/components/ChangeRequestModal.tsx
// ═══════════════════════════════════════════════════════════════════
// Staff who cannot edit inventory directly use this to submit a
// change request. It goes to management/store as a notification.
//
// USAGE — add a "Request Change" button anywhere staff can see inventory:
//
//   import ChangeRequestModal from "../components/ChangeRequestModal";
//   const [reqPart, setReqPart] = useState<{id:number;name:string;quantity:number;selling_price:string}|null>(null);
//
//   // Button (e.g. in StockLookup row):
//   <button onClick={() => setReqPart({ id:p.id, name:p.part_name, quantity:p.quantity, selling_price:p.selling_price })}>
//     Request Change
//   </button>
//
//   // Modal:
//   {reqPart && (
//     <ChangeRequestModal part={reqPart} onClose={() => setReqPart(null)}/>
//   )}
// ═══════════════════════════════════════════════════════════════════
import { useState } from "react";
import {
  X,
  AlertCircle,
  Send,
  Loader2,
  Package,
  Hash,
  DollarSign,
  PenLine,
} from "lucide-react";
import { useAuthFetch } from "../AuthContext";
import API_BASE_URL from "../config";

// ─── Types ────────────────────────────────────────────────────────
type RequestType =
  | "quantity_adjustment"
  | "price_change"
  | "add_item"
  | "remove_item"
  | "other";

interface PartInfo {
  id?: number;
  name: string;
  quantity?: number;
  selling_price?: string | number;
  cost_price?: string | number;
}

interface Props {
  part?: PartInfo | null; // if null, shows "add new item" form
  onClose: () => void;
  onSubmitted?: () => void;
}

const REQUEST_TYPES: {
  id: RequestType;
  label: string;
  icon: React.JSX.Element;
  desc: string;
}[] = [
  {
    id: "quantity_adjustment",
    label: "Quantity Adjustment",
    icon: <Hash size={15} />,
    desc: "Add or remove stock quantity",
  },
  {
    id: "price_change",
    label: "Price Change",
    icon: <DollarSign size={15} />,
    desc: "Update selling or cost price",
  },
  {
    id: "add_item",
    label: "Add New Item",
    icon: <Package size={15} />,
    desc: "Request a new part to be added",
  },
  {
    id: "remove_item",
    label: "Remove Item",
    icon: <X size={15} />,
    desc: "Request item to be deactivated",
  },
  {
    id: "other",
    label: "Other Request",
    icon: <PenLine size={15} />,
    desc: "Any other inventory-related request",
  },
];

// ═══════════════════════════════════════════════════════════════════
// COMPONENT
// ═══════════════════════════════════════════════════════════════════
export default function ChangeRequestModal({
  part,
  onClose,
  onSubmitted,
}: Props) {
  const authFetch = useAuthFetch();

  const [reqType, setReqType] = useState<RequestType>("quantity_adjustment");
  const [currentValue, setCurrentValue] = useState(
    part?.quantity?.toString() ?? "",
  );
  const [requestedValue, setRequestedValue] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  // When type changes, auto-fill current value
  const handleTypeChange = (t: RequestType) => {
    setReqType(t);
    setErr("");
    if (t === "quantity_adjustment") {
      setCurrentValue(part?.quantity?.toString() ?? "");
    } else if (t === "price_change") {
      setCurrentValue(part?.selling_price?.toString() ?? "");
    } else {
      setCurrentValue("");
    }
    setRequestedValue("");
  };

  const submit = async () => {
    if (!requestedValue.trim() && reqType !== "other") {
      setErr("Please enter what value you're requesting.");
      return;
    }
    if (!notes.trim() && reqType === "other") {
      setErr("Please describe your request in the notes field.");
      return;
    }

    setSaving(true);
    setErr("");
    try {
      const res = await authFetch(`${API_BASE_URL}/api/change-requests`, {
        method: "POST",
        body: JSON.stringify({
          request_type: reqType,
          part_id: part?.id ?? null,
          part_name: part?.name ?? null,
          current_value: currentValue || null,
          requested_value: requestedValue.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.error || "Failed to submit request");
      }
      setDone(true);
      onSubmitted?.();
    } catch (e: any) {
      setErr(e.message || "Failed to submit");
    } finally {
      setSaving(false);
    }
  };

  // ── Success state ──────────────────────────────────────────────
  if (done) {
    return (
      <div
        className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-8 text-center"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-16 h-16 bg-green-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <Send size={28} className="text-green-600" />
          </div>
          <h3 className="font-bold text-slate-800 text-lg mb-1">
            Request Sent!
          </h3>
          <p className="text-sm text-slate-500 mb-6">
            Your request has been submitted to the store/management team. You'll
            see the status in your notifications.
          </p>
          <button
            onClick={onClose}
            className="w-full py-2.5 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-slate-200 sticky top-0 bg-white z-10">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">
              Request Inventory Change
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Your request will be sent to store/management for approval
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-lg"
          >
            <X size={18} className="text-slate-500" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {err && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-lg text-sm">
              <AlertCircle size={14} />
              {err}
            </div>
          )}

          {/* Part info banner */}
          {part && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
                Part
              </p>
              <p className="text-sm font-bold text-slate-800 uppercase">
                {part.name}
              </p>
              {(part.quantity !== undefined || part.selling_price) && (
                <div className="flex gap-4 mt-1">
                  {part.quantity !== undefined && (
                    <span className="text-[11px] text-slate-500">
                      Qty:{" "}
                      <strong className="text-slate-700">
                        {part.quantity}
                      </strong>
                    </span>
                  )}
                  {part.selling_price && (
                    <span className="text-[11px] text-slate-500">
                      Price:{" "}
                      <strong className="text-slate-700">
                        ${Number(part.selling_price).toFixed(2)}
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Request type selector */}
          <div>
            <label className="lbl">Request Type</label>
            <div className="grid grid-cols-1 gap-2">
              {REQUEST_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleTypeChange(t.id)}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all ${
                    reqType === t.id
                      ? "border-blue-500 bg-blue-50"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${reqType === t.id ? "bg-blue-500 text-white" : "bg-slate-100 text-slate-500"}`}
                  >
                    {t.icon}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-bold ${reqType === t.id ? "text-blue-700" : "text-slate-700"}`}
                    >
                      {t.label}
                    </p>
                    <p className="text-[11px] text-slate-400">{t.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Current value (if applicable) */}
          {reqType !== "add_item" && reqType !== "other" && (
            <div>
              <label className="lbl">
                {reqType === "quantity_adjustment"
                  ? "Current Quantity"
                  : "Current Value"}
              </label>
              <input
                className="inp"
                type="text"
                value={currentValue}
                onChange={(e) => setCurrentValue(e.target.value)}
                placeholder={
                  reqType === "quantity_adjustment" ? "e.g. 10" : "e.g. $15.00"
                }
              />
            </div>
          )}

          {/* Requested value */}
          {reqType !== "remove_item" && reqType !== "other" && (
            <div>
              <label className="lbl">
                {reqType === "quantity_adjustment"
                  ? "Requested Quantity *"
                  : reqType === "price_change"
                    ? "Requested Price *"
                    : reqType === "add_item"
                      ? "Item Description *"
                      : "Requested Value *"}
              </label>
              <input
                className="inp"
                type="text"
                value={requestedValue}
                onChange={(e) => setRequestedValue(e.target.value)}
                autoFocus={reqType !== "quantity_adjustment"}
                placeholder={
                  reqType === "quantity_adjustment"
                    ? "e.g. 25 (final stock level)"
                    : reqType === "price_change"
                      ? "e.g. $18.00"
                      : reqType === "add_item"
                        ? "Part name and specs…"
                        : "Describe what you need…"
                }
              />
            </div>
          )}

          {/* Notes / reason */}
          <div>
            <label className="lbl">
              {reqType === "other"
                ? "Describe Your Request *"
                : "Reason / Notes"}
            </label>
            <textarea
              className="inp !h-24 resize-none"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                reqType === "quantity_adjustment"
                  ? "Why does the quantity need to change? (stocktake, damage, etc.)"
                  : reqType === "price_change"
                    ? "Why should the price change?"
                    : reqType === "add_item"
                      ? "Supplier, cost price if known…"
                      : reqType === "remove_item"
                        ? "Why should this item be removed?"
                        : "Describe your inventory request in detail…"
              }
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
            disabled={saving}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
          >
            {saving ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Send size={14} />
            )}
            {saving ? "Sending…" : "Send Request"}
          </button>
        </div>
      </div>

      <style>{`
        .lbl { display:block; font-size:10px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.05em; margin-bottom:5px; }
        .inp { width:100%; padding:10px 14px; border:1.5px solid #e2e8f0; border-radius:10px; font-size:13px; font-weight:600; outline:none; background:#f8fafc; transition:all .15s; }
        .inp:focus { border-color:#3b82f6; box-shadow:0 0 0 3px rgba(59,130,246,.1); background:#fff; }
      `}</style>
    </div>
  );
}
