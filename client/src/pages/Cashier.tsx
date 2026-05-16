import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle,
  Clock,
  CreditCard,
  Receipt,
  RefreshCw,
  Search,
} from "lucide-react";
import API_BASE_URL from "../config";
import { useAuth, useAuthFetch } from "../AuthContext";
import {
  DepartmentBadge,
  DepartmentFilter,
  useDepartmentFilter,
} from "../components/DepartmentFilter";

interface PaymentMethod {
  id: number;
  method_key: string;
  display_name: string;
  kind: string;
  currency: string;
  account_name: string;
  is_active: boolean;
}

interface CashSale {
  id: number;
  serial_no: string;
  customer_name: string;
  final_total: number | string;
  net_total?: number | string;
  sale_date: string;
  status: string;
  payment_method?: string | null;
  payment_method_name?: string | null;
  payment_reference?: string | null;
  cashier_name?: string | null;
  cashier_approved_at?: string | null;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  items?: CashSaleItem[];
}

interface CashSaleItem {
  id?: number;
  part_id?: number;
  part_name: string;
  quantity: number | string;
  unit_price: number | string;
  subtotal: number | string;
}

const todayYmd = () => new Date().toISOString().slice(0, 10);

const fmt = (value: number | string | undefined | null) =>
  Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

async function readJson(res: Response) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: text.slice(0, 180) };
  }
}

function MethodBadge({ method }: { method?: string | null }) {
  return (
    <span className="inline-flex rounded-full bg-blue-50 px-2 py-1 text-[10px] font-extrabold uppercase text-blue-700">
      {method || "Pending"}
    </span>
  );
}

function SaleDetails({ sale }: { sale: CashSale }) {
  const items = sale.items || [];
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="mb-3 grid gap-3 text-[10px] uppercase md:grid-cols-3">
        <div>
          <p className="font-bold text-slate-400">Sale Reference</p>
          <p className="font-mono font-extrabold text-slate-800">
            {sale.serial_no}
          </p>
        </div>
        <div>
          <p className="font-bold text-slate-400">Payment Reference</p>
          <p className="font-mono font-extrabold text-slate-800">
            {sale.payment_reference || "Not recorded"}
          </p>
        </div>
        <div>
          <p className="font-bold text-slate-400">Payment Method</p>
          <p className="font-extrabold text-slate-800">
            {sale.payment_method_name || sale.payment_method || "Pending"}
          </p>
        </div>
      </div>
      {items.length > 0 ? (
        <table className="w-full text-xs">
          <tbody className="divide-y divide-slate-200">
            {items.map((item, index) => (
              <tr key={`${item.id || item.part_id || item.part_name}-${index}`}>
                <td className="py-2 font-bold uppercase text-slate-700">
                  {item.part_name}
                </td>
                <td className="py-2 text-right font-mono">{item.quantity}</td>
                <td className="py-2 text-right font-mono">
                  ${fmt(item.unit_price)}
                </td>
                <td className="py-2 text-right font-mono font-bold">
                  ${fmt(item.subtotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-xs font-semibold text-slate-400">
          No line items recorded for this sale.
        </p>
      )}
    </div>
  );
}

export default function Cashier() {
  const authFetch = useAuthFetch();
  const { isManagement } = useAuth();
  const departmentFilter = useDepartmentFilter({ types: ["selling", "store"] });
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [pending, setPending] = useState<CashSale[]>([]);
  const [approved, setApproved] = useState<CashSale[]>([]);
  const [selectedMethods, setSelectedMethods] = useState<Record<number, string>>(
    {},
  );
  const [references, setReferences] = useState<Record<number, string>>({});
  const [date, setDate] = useState(todayYmd());
  const [search, setSearch] = useState("");
  const [methodFilter, setMethodFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [postingId, setPostingId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const postingRef = useRef<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const pendingParams = new URLSearchParams({ status: "unpaid" });
      const approvedParams = new URLSearchParams({
        status: "paid",
        from: date,
        to: date,
      });
      if (departmentFilter.queryValue) {
        pendingParams.set("department_id", departmentFilter.queryValue);
        approvedParams.set("department_id", departmentFilter.queryValue);
      }
      const [methodsRes, pendingRes, approvedRes] = await Promise.all([
        authFetch(`${API_BASE_URL}/api/payment-methods`),
        authFetch(`${API_BASE_URL}/api/cash-sales?${pendingParams.toString()}`),
        authFetch(`${API_BASE_URL}/api/cash-sales?${approvedParams.toString()}`),
      ]);
      const [methodsData, pendingData, approvedData] = await Promise.all([
        readJson(methodsRes),
        readJson(pendingRes),
        readJson(approvedRes),
      ]);
      if (!methodsRes.ok) throw new Error(methodsData.error || "Failed to load methods");
      if (!pendingRes.ok) throw new Error(pendingData.error || "Failed to load pending sales");
      if (!approvedRes.ok) throw new Error(approvedData.error || "Failed to load approvals");
      setMethods(Array.isArray(methodsData) ? methodsData : []);
      setPending(Array.isArray(pendingData) ? pendingData : []);
      setApproved(Array.isArray(approvedData) ? approvedData : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load cashier data");
    } finally {
      setLoading(false);
    }
  }, [authFetch, date, departmentFilter.queryValue]);

  useEffect(() => {
    load();
  }, [load]);

  const defaultMethod = methods[0]?.method_key || "";

  const filteredPending = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pending.filter((sale) => {
      if (!q) return true;
      return (
        sale.serial_no.toLowerCase().includes(q) ||
        sale.customer_name.toLowerCase().includes(q)
      );
    });
  }, [pending, search]);

  const filteredApproved = useMemo(
    () =>
      approved.filter(
        (sale) => methodFilter === "all" || sale.payment_method === methodFilter,
      ),
    [approved, methodFilter],
  );

  const methodTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const sale of approved) {
      const key = sale.payment_method || "unknown";
      totals.set(key, (totals.get(key) || 0) + Number(sale.net_total ?? sale.final_total ?? 0));
    }
    return methods.map((method) => ({
      ...method,
      total: totals.get(method.method_key) || 0,
    }));
  }, [approved, methods]);

  const methodGroups = useMemo(
    () => [
      {
        label: "Zaad",
        methods: methodTotals.filter((method) =>
          method.display_name.toLowerCase().includes("zaad"),
        ),
      },
      {
        label: "eDahab",
        methods: methodTotals.filter((method) =>
          method.display_name.toLowerCase().includes("edahab"),
        ),
      },
      {
        label: "Cash",
        methods: methodTotals.filter(
          (method) =>
            method.kind === "cash" ||
            method.display_name.toLowerCase().includes("cash"),
        ),
      },
      {
        label: "Cheques",
        methods: methodTotals.filter(
          (method) =>
            method.kind === "cheque" ||
            method.display_name.toLowerCase().includes("cheque"),
        ),
      },
    ],
    [methodTotals],
  );

  const pendingTotal = pending.reduce(
    (sum, sale) => sum + Number(sale.final_total || 0),
    0,
  );
  const approvedTotal = approved.reduce(
    (sum, sale) => sum + Number(sale.net_total ?? sale.final_total ?? 0),
    0,
  );

  const approveSale = async (sale: CashSale) => {
    if (postingRef.current) return;
    const method = selectedMethods[sale.id] || defaultMethod;
    if (!method) {
      setError("Create at least one active payment method in Admin Panel.");
      return;
    }
    postingRef.current = sale.id;
    setPostingId(sale.id);
    setError("");
    try {
      const res = await authFetch(`${API_BASE_URL}/api/cash-sales/${sale.id}/pay`, {
        method: "POST",
        body: JSON.stringify({
          payment_method: method,
          payment_reference: references[sale.id]?.trim() || null,
        }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || "Approval failed");
      setReferences((prev) => {
        const next = { ...prev };
        delete next[sale.id];
        return next;
      });
      setSelectedMethods((prev) => {
        const next = { ...prev };
        delete next[sale.id];
        return next;
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed");
    } finally {
      postingRef.current = null;
      setPostingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-8 pb-10 pt-4 font-sans">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-800">
            Cashier
          </h2>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Cash sales receipt approval
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {departmentFilter.enabled && (
            <DepartmentFilter
              departments={departmentFilter.departments}
              value={departmentFilter.value}
              onChange={departmentFilter.setValue}
              allLabel="All Sales Departments"
            />
          )}
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
          {error}
        </div>
      )}

      <div className="mb-5 grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Pending Sales
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-800">
            {pending.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Pending Amount
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-600">
            ${fmt(pendingTotal)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Approved Today
          </p>
          <p className="mt-1 text-2xl font-extrabold text-green-600">
            {approved.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Received Today
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-blue-600">
            ${fmt(approvedTotal)}
          </p>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {methodGroups.map((group) => (
          <div
            key={group.label}
            className="space-y-3"
          >
            <p className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              {group.label}
            </p>
            {group.methods.map((method) => (
              <div
                key={method.method_key}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="truncate text-xs font-extrabold text-slate-700">
                    {method.display_name}
                  </p>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">
                    {method.currency}
                  </span>
                </div>
                <p className="font-mono text-xl font-extrabold text-slate-800">
                  ${fmt(method.total)}
                </p>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 p-4">
            <div className="flex items-center gap-2">
              <Clock size={18} className="text-amber-500" />
              <h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-700">
                Pending Collection
              </h3>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {departmentFilter.enabled && (
                <DepartmentFilter
                  departments={departmentFilter.departments}
                  value={departmentFilter.value}
                  onChange={departmentFilter.setValue}
                  allLabel="All Sales Departments"
                  compact
                />
              )}
              <div className="relative w-72">
                <Search size={15} className="absolute left-3 top-3 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search serial or customer..."
                  className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-3 text-sm font-semibold outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm font-bold uppercase text-slate-400">
              Loading cashier queue...
            </div>
          ) : filteredPending.length === 0 ? (
            <div className="py-16 text-center text-sm font-bold uppercase text-slate-400">
              No pending cash sales
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredPending.map((sale) => {
                const method = selectedMethods[sale.id] || defaultMethod;
                return (
                  <div
                    key={sale.id}
                    onClick={() =>
                      setExpandedId((current) =>
                        current === sale.id ? null : sale.id,
                      )
                    }
                    className="cursor-pointer p-4 hover:bg-slate-50"
                  >
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-sm font-extrabold text-blue-600">
                          {sale.serial_no}
                        </p>
                        <p className="text-xs font-bold capitalize text-slate-600">
                          {sale.customer_name || "Cash Customer"}
                        </p>
                        {isManagement && (
                          <div className="mt-2">
                            <DepartmentBadge
                              name={sale.department_name}
                              type={sale.department_type}
                              compact
                            />
                          </div>
                        )}
                      </div>
                      <p className="font-mono text-xl font-extrabold text-slate-800">
                        ${fmt(sale.final_total)}
                      </p>
                    </div>
                    <div
                      className="grid grid-cols-12 gap-3"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <select
                        value={method}
                        onChange={(e) =>
                          setSelectedMethods((prev) => ({
                            ...prev,
                            [sale.id]: e.target.value,
                          }))
                        }
                        className="col-span-12 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-bold outline-none focus:border-blue-500 md:col-span-4"
                      >
                        {methods.map((option) => (
                          <option key={option.method_key} value={option.method_key}>
                            {option.display_name}
                          </option>
                        ))}
                      </select>
                      <input
                        value={references[sale.id] || ""}
                        onChange={(e) =>
                          setReferences((prev) => ({
                            ...prev,
                            [sale.id]: e.target.value,
                          }))
                        }
                        placeholder="Reference / cheque no."
                        className="col-span-12 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-blue-500 md:col-span-5"
                      />
                      <button
                        onClick={() => approveSale(sale)}
                        disabled={postingId === sale.id || methods.length === 0}
                        className="col-span-12 flex items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 text-xs font-extrabold uppercase text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-slate-300 md:col-span-3"
                      >
                        {postingId === sale.id ? (
                          <RefreshCw size={14} className="animate-spin" />
                        ) : (
                          <CheckCircle size={14} />
                        )}
                        Approve
                      </button>
                    </div>
                    {expandedId === sale.id && <SaleDetails sale={sale} />}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="col-span-12 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm xl:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 p-4">
            <div className="flex items-center gap-2">
              <Receipt size={18} className="text-green-600" />
              <h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-700">
                Approved Receipts
              </h3>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {departmentFilter.enabled && (
                <DepartmentFilter
                  departments={departmentFilter.departments}
                  value={departmentFilter.value}
                  onChange={departmentFilter.setValue}
                  allLabel="All Sales Departments"
                  compact
                />
              )}
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold outline-none focus:border-blue-500"
              />
            </div>
          </div>
          <div className="border-b border-slate-100 p-4">
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-bold outline-none focus:border-blue-500"
            >
              <option value="all">All payment methods</option>
              {methods.map((method) => (
                <option key={method.method_key} value={method.method_key}>
                  {method.display_name}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[640px] divide-y divide-slate-100 overflow-y-auto">
            {filteredApproved.length === 0 ? (
              <div className="py-16 text-center text-sm font-bold uppercase text-slate-400">
                No approved receipts
              </div>
            ) : (
              filteredApproved.map((sale) => (
                <div
                  key={sale.id}
                  onClick={() =>
                    setExpandedId((current) =>
                      current === sale.id ? null : sale.id,
                    )
                  }
                  className="cursor-pointer p-4 hover:bg-slate-50"
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-sm font-extrabold text-slate-800">
                        {sale.serial_no}
                      </p>
                      <p className="text-[11px] font-semibold capitalize text-slate-500">
                        {sale.customer_name || "Cash Customer"}
                      </p>
                      {isManagement && (
                        <div className="mt-2">
                          <DepartmentBadge
                            name={sale.department_name}
                            type={sale.department_type}
                            compact
                          />
                        </div>
                      )}
                    </div>
                    <p className="font-mono text-sm font-extrabold text-green-700">
                      ${fmt(sale.net_total ?? sale.final_total)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <MethodBadge method={sale.payment_method_name || sale.payment_method} />
                    <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase text-slate-500">
                      Sale Ref {sale.serial_no}
                    </span>
                    {sale.payment_reference && (
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase text-slate-500">
                        Payment Ref {sale.payment_reference}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-1 text-[10px] font-bold uppercase text-green-700">
                      <CreditCard size={11} />
                      Received
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <span>{sale.cashier_name || "Cashier"}</span>
                    <span>
                      {sale.cashier_approved_at
                        ? new Date(sale.cashier_approved_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : sale.sale_date?.slice(11, 16)}
                    </span>
                  </div>
                  {expandedId === sale.id && <SaleDetails sale={sale} />}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
