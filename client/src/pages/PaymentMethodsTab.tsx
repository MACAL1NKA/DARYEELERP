import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CreditCard,
  Edit2,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useAuthFetch } from "../AuthContext";
import API_BASE_URL from "../config";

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

function Spinner() {
  return (
    <div className="flex items-center justify-center py-14">
      <Loader2 size={24} className="animate-spin text-blue-500" />
    </div>
  );
}

function InlineError({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
      <AlertTriangle size={14} />
      {message}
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

  const inputCls =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500";
  const labelCls =
    "mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400";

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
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

        <div className="space-y-4 px-6 py-5">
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

        <div className="flex gap-3 border-t border-slate-200 px-6 py-4">
          <button
            onClick={onClose}
            className="flex-1 rounded-lg border border-slate-200 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {isEdit ? "Save Changes" : "Add Method"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DeletePaymentMethodModal({
  method,
  onClose,
  onConfirm,
}: {
  method: PaymentMethod;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const confirm = async () => {
    setDeleting(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete method");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-slate-200 px-6 py-5">
          <div className="rounded-full bg-red-50 p-2 text-red-600">
            <AlertTriangle size={20} />
          </div>
          <div>
            <h4 className="font-extrabold text-slate-800">
              Delete Payment Method
            </h4>
            <p className="mt-1 text-sm font-medium text-slate-500">
              {method.display_name} will be permanently deleted. Methods already
              used by receipts should be deactivated instead.
            </p>
          </div>
        </div>
        <div className="space-y-4 px-6 py-5">
          {error && <InlineError message={error} />}
        </div>
        <div className="flex gap-3 border-t border-slate-200 px-6 py-4">
          <button
            onClick={onClose}
            className="flex-1 rounded-lg border border-slate-200 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={confirm}
            disabled={deleting}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {deleting && <Loader2 size={14} className="animate-spin" />}
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PaymentMethodsTab() {
  const authFetch = useAuthFetch();
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [loadingPaymentMethods, setLoadingPaymentMethods] = useState(true);
  const [paymentMethodModal, setPaymentMethodModal] = useState<{
    open: boolean;
    edit?: PaymentMethod;
  }>({ open: false });
  const [deletePaymentMethod, setDeletePaymentMethod] =
    useState<PaymentMethod | null>(null);

  const loadPaymentMethods = useCallback(async () => {
    setLoadingPaymentMethods(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/payment-methods?include_inactive=true`,
      );
      const data = await res.json();
      setPaymentMethods(Array.isArray(data) ? data : []);
    } catch {
      setPaymentMethods([]);
    } finally {
      setLoadingPaymentMethods(false);
    }
  }, [authFetch]);

  useEffect(() => {
    loadPaymentMethods();
  }, [loadPaymentMethods]);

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
      setDeletePaymentMethod(null);
      await loadPaymentMethods();
    },
    [authFetch, loadPaymentMethods],
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-700">
            Payment Methods
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Cashier receipt methods and ledger debit accounts
          </p>
        </div>
        <button
          onClick={() => setPaymentMethodModal({ open: true })}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-blue-700"
        >
          <Plus size={15} /> Add Method
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loadingPaymentMethods ? (
          <Spinner />
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="border-b border-slate-200 bg-slate-50">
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
                    className="px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-500"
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
                  className={`transition-colors hover:bg-slate-50 ${
                    !method.is_active ? "opacity-60" : ""
                  }`}
                >
                  <td className="px-5 py-3">
                    <p className="text-sm font-bold text-slate-800">
                      {method.display_name}
                    </p>
                    <p className="font-mono text-[10px] text-slate-400">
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
                        className="flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[10px] font-bold text-blue-600 transition-colors hover:bg-blue-100 hover:text-blue-800"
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
                        className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-bold transition-colors ${
                          method.can_delete
                            ? "border border-red-200 text-red-600 hover:bg-red-50"
                            : "cursor-not-allowed border border-slate-200 text-slate-300"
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
                    <p className="text-sm font-medium text-slate-400">
                      No payment methods found
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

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

      {deletePaymentMethod && (
        <DeletePaymentMethodModal
          method={deletePaymentMethod}
          onClose={() => setDeletePaymentMethod(null)}
          onConfirm={() => handleDeletePaymentMethod(deletePaymentMethod)}
        />
      )}
    </div>
  );
}
