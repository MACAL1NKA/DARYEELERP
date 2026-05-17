import React, { useState, useEffect, useRef } from "react";
import {
  User,
  CreditCard,
  Save,
  AlertCircle,
  Plus,
  Search,
  Trash2,
  ChevronRight,
  CheckCircle,
  Clock,
  XCircle,
  AlertTriangle,
  BookOpen,
  Receipt,
  X,
  FileText,
  RefreshCw,
  Banknote,
  Undo2,
  Printer,
} from "lucide-react";
import API_BASE_URL from "./../config";
import { useAuth, useAuthFetch } from "../AuthContext";
import { useSettings } from "../SettingsContext";
import { useToast } from "../components/ToastProvider";
import { printCreditSaleInvoice } from "../printing";
import {
  DepartmentBadge,
  DepartmentFilter,
  useDepartmentFilter,
} from "../components/DepartmentFilter";

// ═══════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════
interface Customer {
  id: number;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  credit_limit: number;
  current_balance: number; // Total outstanding AR
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
}

interface InvoiceRow {
  part_id: number | null;
  part_name: string;
  quantity: number;
  unit_price: number;
  cost_price: number;
  stock_quantity?: number;
}

interface CreditInvoice {
  id: number;
  serial_no: string;
  customer_id: number;
  customer_name: string;
  invoice_date: string;
  due_date: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number; // IFRS: gross invoice value
  amount_paid: number; // IFRS: accumulated receipts
  balance_due: number; // IFRS: carrying amount of receivable
  returned_amount?: number;
  returned_cost_amount?: number;
  status: "current" | "partial" | "overdue" | "paid" | "written_off" | "returned";
  days_overdue?: number;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  items?: InvoiceItem[];
}

interface InvoiceItem {
  id?: number;
  part_id?: number;
  part_name: string;
  quantity: number;
  returned_quantity?: number;
  returnable_quantity?: number;
  unit_price: number;
  cost_price?: number;
  subtotal: number;
}

interface JournalEntry {
  id: number;
  entry_date: string;
  description: string;
  reference: string;
  debit_account: string;
  credit_account: string;
  amount: number;
  entry_type: "sale" | "receipt" | "writeoff" | "discount";
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
}

interface AgingBucket {
  label: string;
  days: string;
  amount: number;
  count: number;
  color: string;
}

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════
const fmt = (n: number | string) =>
  Number(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const invoiceNetAmount = (invoice: Pick<CreditInvoice, "total_amount" | "returned_amount">) =>
  Math.max(
    0,
    Number(invoice.total_amount || 0) - Number(invoice.returned_amount || 0),
  );

const toYMD = (d: Date) => d.toISOString().slice(0, 10);

async function readApiJson(res: Response) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: text.slice(0, 180) };
  }
}

const daysBetween = (from: string, to: string) =>
  Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 86400000);

const STATUS_CONFIG: Record<
  string,
  { label: string; cls: string; icon: React.ReactNode }
> = {
  current: {
    label: "Current",
    cls: "bg-green-100 text-green-700",
    icon: <CheckCircle size={10} />,
  },
  partial: {
    label: "Partial",
    cls: "bg-blue-100 text-blue-700",
    icon: <Clock size={10} />,
  },
  overdue: {
    label: "Overdue",
    cls: "bg-red-100 text-red-700",
    icon: <AlertTriangle size={10} />,
  },
  paid: {
    label: "Paid",
    cls: "bg-slate-100 text-slate-500",
    icon: <CheckCircle size={10} />,
  },
  written_off: {
    label: "Written Off",
    cls: "bg-purple-100 text-purple-700",
    icon: <XCircle size={10} />,
  },
  returned: {
    label: "Returned",
    cls: "bg-amber-100 text-amber-700",
    icon: <Undo2 size={10} />,
  },
};

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.current;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${cfg.cls}`}
    >
      {cfg.icon} {cfg.label}
    </span>
  );
}

function StatCard({
  label,
  value,
  sub,
  accent,
  icon: Icon,
  valueColor,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
  icon: any;
  valueColor?: string;
}) {
  return (
    <div
      className={`bg-white p-4 rounded-xl border border-slate-200 shadow-sm ${accent || ""}`}
    >
      <div className="flex items-center justify-between mb-1">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          {label}
        </p>
        <Icon size={14} className="text-slate-400" />
      </div>
      <p
        className={`text-xl font-extrabold font-mono ${valueColor || "text-slate-800"}`}
      >
        {value}
      </p>
      {sub && (
        <p className="text-[10px] text-slate-400 mt-0.5 uppercase">{sub}</p>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TAB: NEW INVOICE ENTRY
// ═══════════════════════════════════════════════════════════════════
function NewInvoiceTab({
  onSaved,
  departmentId,
}: {
  onSaved: () => void;
  departmentId: string;
}) {
  const authFetch = useAuthFetch();
  const { isManagement, user } = useAuth();
  const toast = useToast();
  const today = new Date();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(
    null,
  );
  const [serialNumber, setSerialNumber] = useState("");
  const [serialEditable, setSerialEditable] = useState(false);
  const [serialMode, setSerialMode] = useState<"auto" | "book">("auto");
  const [serialDepartment, setSerialDepartment] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(toYMD(today));
  const [dueDate, setDueDate] = useState("");
  const [paymentTerms, setPaymentTerms] = useState(30);
  const [discount, setDiscount] = useState(0);
  const [taxRate, setTaxRate] = useState(0);
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<InvoiceRow[]>([
    { part_id: null, part_name: "", quantity: 1, unit_price: 0, cost_price: 0 },
  ]);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [activeSearchIdx, setActiveSearchIdx] = useState<number | null>(null);
  const [searchHilight, setSearchHilight] = useState(-1);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCust, setNewCust] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    credit_limit: "1000",
  });
  const [savingCust, setSavingCust] = useState(false);
  const savingCustRef = useRef(false);
  const qtyRefs = useRef<(HTMLInputElement | null)[]>([]);
  const priceRefs = useRef<(HTMLInputElement | null)[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const loadCustomers = () => {
    const params = new URLSearchParams();
    if (departmentId) params.set("department_id", departmentId);
    authFetch(
      `${API_BASE_URL}/api/customers${
        params.toString() ? `?${params.toString()}` : ""
      }`,
    )
      .then((r) => r.json())
      .then(setCustomers)
      .catch(() => {});
  };

  useEffect(() => {
    setSelectedCustomer(null);
    loadCustomers();
    generateSerial();
  }, [departmentId]);

  const handleSaveNewCustomer = async () => {
    if (savingCustRef.current) return;
    if (!newCust.name.trim()) {
      toast.warning("Customer name is required.");
      return;
    }
    savingCustRef.current = true;
    setSavingCust(true);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/customers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newCust,
          department_id: departmentId || undefined,
        }),
      });
      if (res.ok) {
        const saved = await res.json();
        await loadCustomers();
        setSelectedCustomer(saved);
        generateSerial(saved.department_id || departmentId || null);
        setShowNewCustomer(false);
        setNewCust({
          name: "",
          phone: "",
          email: "",
          address: "",
          credit_limit: "1000",
        });
      } else {
        const err = await res.json();
        toast.error(err.error || "Failed to create customer.");
      }
    } catch {
      toast.error("Connection failed. Check that the server is running.");
    } finally {
      savingCustRef.current = false;
      setSavingCust(false);
    }
  };

  // Auto-set due date when terms change
  useEffect(() => {
    if (invoiceDate && paymentTerms) {
      const d = new Date(invoiceDate);
      d.setDate(d.getDate() + Number(paymentTerms));
      setDueDate(toYMD(d));
    }
  }, [invoiceDate, paymentTerms]);

  // ── Serial number helpers ────────────────────────────────────
  // Credit invoice serial:  CRD-YYYY-NNNN  (e.g. CRD-2026-0042)
  // Receipt serial:         RCP-YYYY-NNNN  (e.g. RCP-2026-0015)
  // Both are fetched from the backend sequence so they are always
  // globally unique and monotonically increasing.

  const generateSerial = async (departmentOverride?: number | string | null) => {
    try {
      const params = new URLSearchParams();
      const serialDepartmentId = departmentOverride || departmentId;
      if (serialDepartmentId) {
        params.set("department_id", String(serialDepartmentId));
      }
      const res = await authFetch(
        `${API_BASE_URL}/api/next-serial-credit${
          params.toString() ? `?${params.toString()}` : ""
        }`,
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json"))
        throw new Error("Non-JSON response");
      const data = await res.json();
      setSerialMode(data.mode === "book" ? "book" : "auto");
      setSerialEditable(Boolean(data.editable));
      setSerialDepartment(data.department_name || "");
      setSerialNumber(data.serial || "");
    } catch (err) {
      console.error("Serial fetch failed:", err);
      setSerialEditable(false);
      setSerialMode("auto");
      // Fallback: year + padded millisecond counter so at least it is unique
      const year = new Date().getFullYear();
      const pad = String(Date.now()).slice(-5);
      setSerialNumber(`CRD-${year}-${pad}`);
    }
  };

  // Generates a receipt serial for a given credit invoice serial
  // CRD-2026-0042  →  RCP-2026-0042
  // Item search
  const handleItemSearch = async (index: number, term: string) => {
    const newRows = [...rows];
    newRows[index].part_name = term;
    newRows[index].part_id = null;
    setRows(newRows);
    setActiveSearchIdx(index);
    setSearchHilight(-1);
    const cleanTerm = term.trim();

    if (cleanTerm.length > 1 || cleanTerm === "*" || cleanTerm === "%") {
      try {
        const params = new URLSearchParams({ query: cleanTerm });
        if (departmentId) params.set("department_id", departmentId);
        const res = await authFetch(
          `${API_BASE_URL}/api/inventory/search-for-sale?${params.toString()}`,
        );
        setSearchResults(await res.json());
      } catch {
        setSearchResults([]);
      }
    } else {
      setSearchResults([]);
    }
  };

  const selectItem = (rowIdx: number, item: any) => {
    const newRows = [...rows];
    newRows[rowIdx] = {
      ...newRows[rowIdx],
      part_id: item.id,
      part_name: item.part_name,
      unit_price: Number(item.selling_price),
      cost_price: Number(item.cost_price),
      quantity: 1,
    };
    setRows(newRows);
    setSearchResults([]);
    setActiveSearchIdx(null);
    setSearchHilight(-1);
    setTimeout(() => qtyRefs.current[rowIdx]?.focus(), 10);
  };

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (searchResults.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSearchHilight((p) => Math.min(p + 1, searchResults.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSearchHilight((p) => Math.max(p - 1, 0));
      } else if (e.key === "Enter" && searchHilight >= 0) {
        e.preventDefault();
        selectItem(idx, searchResults[searchHilight]);
      }
    }
    if (e.key === "Escape") {
      setActiveSearchIdx(null);
      setSearchResults([]);
    }
    if (e.key === "Delete") {
      const nr = [...rows];
      nr[idx] = {
        part_id: null,
        part_name: "",
        quantity: 1,
        unit_price: 0,
        cost_price: 0,
      };
      setRows(nr);
      setSearchResults([]);
    }
  };

  // Scroll selected dropdown item into view
  useEffect(() => {
    if (searchHilight >= 0 && dropdownRef.current) {
      const el = dropdownRef.current.children[searchHilight] as HTMLElement;
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [searchHilight]);

  const addRow = () => {
    if (rows[rows.length - 1].part_id) {
      setRows([
        ...rows,
        {
          part_id: null,
          part_name: "",
          quantity: 1,
          unit_price: 0,
          cost_price: 0,
        },
      ]);
    }
  };

  const removeRow = (i: number) => {
    if (rows.length > 1) setRows(rows.filter((_, idx) => idx !== i));
  };

  // Calculations — IFRS IAS 18 / IFRS 15
  const subtotal = rows.reduce((a, r) => a + r.unit_price * r.quantity, 0);
  const taxAmount = (subtotal - discount) * (taxRate / 100);
  const totalAmount = subtotal - discount + taxAmount;
  const filledRows = rows.filter((r) => r.part_id);
  const typedUnselectedRows = rows.filter(
    (r) => r.part_name.trim() && !r.part_id,
  );
  const exceedsCreditLimit =
    selectedCustomer &&
    Number(selectedCustomer.current_balance) + totalAmount >
      Number(selectedCustomer.credit_limit);
  const canOverrideCreditLimit = isManagement || user?.role === "manager";

  const handleSave = async () => {
    if (savingRef.current) return;
    if (!selectedCustomer) {
      toast.warning("Please select a customer.");
      return;
    }
    if (!dueDate) {
      toast.warning("Please set a due date.");
      return;
    }
    if (typedUnselectedRows.length > 0) {
      toast.warning(
        "Select each item from the inventory search results before posting.",
      );
      return;
    }
    if (filledRows.length === 0) {
      toast.warning("Add at least one item.");
      return;
    }
    if (filledRows.some((row) => Number(row.quantity) <= 0)) {
      toast.warning("Item quantities must be greater than zero.");
      return;
    }
    if (filledRows.some((row) => Number(row.unit_price) <= 0)) {
      toast.warning("Item prices must be greater than zero.");
      return;
    }
    if (serialEditable && !serialNumber.trim()) {
      toast.warning("Enter the book invoice number before saving.");
      return;
    }
    if (exceedsCreditLimit) {
      if (!canOverrideCreditLimit) {
        toast.error("This invoice exceeds the customer's credit limit.");
        return;
      }
      savingRef.current = true;
      setSaving(true);
      if (
        !window.confirm(
          `WARNING: This sale will exceed ${selectedCustomer.name}'s credit limit.\n\nContinue anyway?`,
        )
      ) {
        savingRef.current = false;
        setSaving(false);
        return;
      }
    } else {
      savingRef.current = true;
      setSaving(true);
    }
    try {
      const payload = {
        serial_no: serialNumber,
        customer_id: selectedCustomer.id,
        invoice_date: invoiceDate,
        due_date: dueDate,
        subtotal,
        discount_amount: discount,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        tax_rate: taxRate,
        department_id:
          departmentId || selectedCustomer.department_id || undefined,
        allow_credit_limit_override:
          Boolean(exceedsCreditLimit) && canOverrideCreditLimit,
        notes,
        items: filledRows.map((r) => ({
          part_id: r.part_id,
          part_name: r.part_name,
          quantity: r.quantity,
          unit_price: r.unit_price,
          cost_price: r.cost_price,
          subtotal: r.quantity * r.unit_price,
        })),
      };
      const res = await authFetch(`${API_BASE_URL}/api/credit-sales`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        const postedTotal = Number(data.totals?.total ?? totalAmount);
        const postedSubtotal = Number(data.totals?.subtotal ?? subtotal);
        const postedDiscount = Number(data.totals?.discount ?? discount);
        const postedTax = Number(data.totals?.taxAmount ?? taxAmount);
        const postedRevenue = postedSubtotal - postedDiscount;
        toast.success(
          `Invoice ${data.serial || serialNumber} posted. Backend total: $${fmt(
            postedTotal,
          )}. Journal: DR Accounts Receivable $${fmt(
            postedTotal,
          )}, CR Revenue $${fmt(postedRevenue)}, CR Tax Payable $${fmt(postedTax)}.`,
          "Invoice recorded",
        );
        // Reset
        setRows([
          {
            part_id: null,
            part_name: "",
            quantity: 1,
            unit_price: 0,
            cost_price: 0,
          },
        ]);
        setSelectedCustomer(null);
        setDiscount(0);
        setTaxRate(0);
        setNotes("");
        generateSerial();
        onSaved();
      } else {
        const err = await readApiJson(res);
        toast.error(err.error || "Failed to record credit sale.");
      }
    } catch (e) {
      toast.error("Connection failed. Check that the server is running.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div>
      {/* ── Top Controls ── */}
      <div className="grid grid-cols-12 gap-4 mb-5">
        {/* Serial */}
        <div className="col-span-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
            Invoice Number
          </p>
          {serialEditable ? (
            <input
              value={serialNumber}
              onChange={(event) => setSerialNumber(event.target.value.toUpperCase())}
              placeholder="Book invoice number"
              className="h-10 w-full rounded-lg border border-amber-200 bg-amber-50 px-3 font-mono text-sm font-extrabold text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100"
            />
          ) : (
            <p className="text-lg font-extrabold text-blue-600 font-mono">
              {serialNumber}
            </p>
          )}
          <p className="text-[10px] text-slate-400 mt-1">
            {serialMode === "book" ? "Book invoice" : "Auto-generated"} /{" "}
            {serialDepartment || "Department"}
          </p>
        </div>

        {/* Customer */}
        <div className="col-span-4 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Customer *
            </p>
            <button
              type="button"
              onClick={() => setShowNewCustomer(true)}
              className="flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2 py-1 rounded-lg transition-colors uppercase tracking-wider"
            >
              <Plus size={11} /> New Customer
            </button>
          </div>
          <select
            value={selectedCustomer?.id || ""}
            onChange={(e) => {
              const customer =
                customers.find((c) => c.id === parseInt(e.target.value)) || null;
              setSelectedCustomer(customer);
              generateSerial(customer?.department_id || departmentId || null);
            }}
            className="w-full text-sm font-semibold text-slate-700 outline-none bg-transparent border-b border-slate-200 pb-1 focus:border-blue-500 cursor-pointer"
          >
            <option value="">— Select Customer —</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · Bal: ${fmt(Number(c.current_balance))} / Limit: $
                {fmt(Number(c.credit_limit))}
                {c.department_name ? ` / ${c.department_name}` : ""}
              </option>
            ))}
          </select>
          {selectedCustomer && (
            <div className="mt-2 flex items-center gap-3">
              <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    Number(selectedCustomer.current_balance) /
                      Number(selectedCustomer.credit_limit) >
                    0.8
                      ? "bg-red-500"
                      : "bg-blue-500"
                  }`}
                  style={{
                    width: `${Math.min((Number(selectedCustomer.current_balance) / Number(selectedCustomer.credit_limit)) * 100, 100)}%`,
                  }}
                />
              </div>
              <span className="text-[10px] font-bold text-slate-500">
                {(
                  (Number(selectedCustomer.current_balance) /
                    Number(selectedCustomer.credit_limit)) *
                  100
                ).toFixed(0)}
                % used
              </span>
            </div>
          )}
        </div>

        {/* ── New Customer Modal ── */}
        {showNewCustomer && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
                <div>
                  <h4 className="font-extrabold text-slate-800">
                    Register New Customer
                  </h4>
                  <p className="text-[10px] text-slate-400 uppercase font-bold mt-0.5 tracking-wider">
                    Will be saved and selected immediately
                  </p>
                </div>
                <button
                  onClick={() => setShowNewCustomer(false)}
                  className="text-slate-400 hover:text-slate-700 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Body */}
              <div className="px-6 py-5 space-y-4">
                {/* Name */}
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Full Name <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text capitalize"
                    autoFocus
                    value={newCust.name}
                    onChange={(e) =>
                      setNewCust((x) => ({ ...x, name: e.target.value }))
                    }
                    placeholder="e.g. Ahmed Mohamed Hassan"
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent capitalize"
                  />
                </div>

                {/* Phone + Email side by side */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Phone
                    </label>
                    <input
                      type="tel"
                      value={newCust.phone}
                      onChange={(e) =>
                        setNewCust((x) => ({ ...x, phone: e.target.value }))
                      }
                      placeholder="+252..."
                      className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Email
                    </label>
                    <input
                      type="email"
                      value={newCust.email}
                      onChange={(e) =>
                        setNewCust((x) => ({ ...x, email: e.target.value }))
                      }
                      placeholder="optional@email.com"
                      className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Address */}
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Address
                  </label>
                  <input
                    type="text"
                    value={newCust.address}
                    onChange={(e) =>
                      setNewCust((x) => ({ ...x, address: e.target.value }))
                    }
                    placeholder="Street, District, City..."
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 capitalize"
                  />
                </div>

                {/* Credit Limit */}
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Credit Limit ($)
                  </label>
                  <input
                    type="number"
                    value={newCust.credit_limit}
                    onChange={(e) =>
                      setNewCust((x) => ({
                        ...x,
                        credit_limit: e.target.value,
                      }))
                    }
                    placeholder="1000.00"
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono font-bold outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Maximum outstanding balance allowed for this customer
                  </p>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-4 border-t border-slate-200 flex gap-3">
                <button
                  onClick={() => {
                    setShowNewCustomer(false);
                    setNewCust({
                      name: "",
                      phone: "",
                      email: "",
                      address: "",
                      credit_limit: "1000",
                    });
                  }}
                  className="flex-1 py-2.5 border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveNewCustomer}
                  disabled={savingCust || !newCust.name.trim()}
                  className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-bold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
                >
                  {savingCust ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" /> Saving...
                    </>
                  ) : (
                    <>
                      <User size={14} /> Register Customer
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Invoice Date */}
        <div className="col-span-2 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
            Invoice Date
          </p>
          <input
            type="date"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
            className="w-full text-sm font-semibold text-slate-700 outline-none border-b border-slate-200 pb-1 focus:border-blue-500 bg-transparent"
          />
        </div>

        {/* Payment Terms + Due */}
        <div className="col-span-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
            Payment Terms
          </p>
          <div className="flex items-center gap-2">
            <select
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(Number(e.target.value))}
              className="text-sm font-semibold text-slate-700 outline-none border-b border-slate-200 pb-1 focus:border-blue-500 bg-transparent flex-1 cursor-pointer"
            >
              <option value={7}>Net 7</option>
              <option value={14}>Net 14</option>
              <option value={30}>Net 30</option>
              <option value={45}>Net 45</option>
              <option value={60}>Net 60</option>
              <option value={90}>Net 90</option>
            </select>
          </div>
          <p className="text-[10px] text-slate-400 mt-1.5">
            Due: <span className="font-bold text-slate-600">{dueDate}</span>
          </p>
        </div>
      </div>

      {/* Credit Limit Warning */}
      {exceedsCreditLimit && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-700 p-3.5 rounded-xl flex items-center gap-3 animate-pulse">
          <AlertCircle size={18} className="flex-shrink-0" />
          <div>
            <p className="text-xs font-extrabold uppercase">
              Credit Limit Exceeded
            </p>
            <p className="text-[11px] mt-0.5">
              {selectedCustomer?.name}'s limit is $
              {fmt(Number(selectedCustomer?.credit_limit))}. This invoice will
              bring their balance to $
              {fmt(Number(selectedCustomer?.current_balance) + totalAmount)}.
            </p>
          </div>
        </div>
      )}

      {/* ── Items Table ── */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-visible mb-4">
        <table className="w-full text-left border-collapse">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                Item Description
              </th>
              <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-center w-24">
                Qty
              </th>
              <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-center w-36">
                Unit Price
              </th>
              <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-right w-32">
                Line Total
              </th>
              <th className="px-5 py-3 w-12"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, idx) => (
              <tr key={idx} className="hover:bg-blue-50/20 transition-colors">
                {/* Search cell */}
                <td className="px-5 py-3 relative">
                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-2.5 top-2.5 text-slate-400"
                    />
                    <input
                      type="text"
                      value={row.part_name}
                      autoComplete="off"
                      onChange={(e) => handleItemSearch(idx, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, idx)}
                      onFocus={() => {
                        if (row.part_name.length > 1) setActiveSearchIdx(idx);
                      }}
                      onBlur={() =>
                        setTimeout(() => setActiveSearchIdx(null), 200)
                      }
                      placeholder="Search item name or part number..."
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold uppercase outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {activeSearchIdx === idx && searchResults.length > 0 && (
                      <div
                        ref={dropdownRef}
                        onMouseDown={(e) => e.preventDefault()}
                        className="absolute z-[100] left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-lg max-h-52 overflow-y-auto"
                      >
                        {searchResults.map((item, i) => (
                          <div
                            key={item.id}
                            onMouseEnter={() => setSearchHilight(i)}
                            onClick={() => selectItem(idx, item)}
                            className={`px-4 py-2.5 cursor-pointer flex justify-between items-center transition-colors border-b border-slate-50 last:border-none
                              ${searchHilight === i ? "bg-blue-600 text-white" : "hover:bg-blue-50"}`}
                          >
                            <div>
                              <p
                                className={`text-xs font-bold uppercase ${searchHilight === i ? "text-white" : "text-slate-800"}`}
                              >
                                {item.part_name}
                              </p>
                              <p
                                className={`text-[10px] ${searchHilight === i ? "text-blue-200" : "text-slate-400"}`}
                              >
                                {[
                                  item.part_number
                                    ? `PN: ${item.part_number}`
                                    : null,
                                  item.brand,
                                ]
                                  .filter(Boolean)
                                  .join(" / ") || `ID: ${item.id}`}
                              </p>
                              <p
                                className={`text-[10px] ${searchHilight === i ? "text-blue-200" : "text-slate-400"}`}
                              >
                                Stock: {item.quantity} pcs
                              </p>
                            </div>
                            <p
                              className={`text-xs font-bold font-mono ${searchHilight === i ? "text-white" : "text-blue-600"}`}
                            >
                              ${fmt(Number(item.selling_price))}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </td>
                {/* Qty */}
                <td className="px-5 py-3 text-center">
                  <input
                    ref={(el) => {
                      qtyRefs.current[idx] = el;
                    }}
                    type="number"
                    value={row.quantity}
                    min={1}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "ArrowRight") {
                        e.preventDefault();
                        priceRefs.current[idx]?.focus();
                      }
                    }}
                    onChange={(e) => {
                      const nr = [...rows];
                      nr[idx].quantity = Number(e.target.value);
                      setRows(nr);
                    }}
                    className="w-16 p-2 bg-white border border-slate-200 rounded text-center font-bold outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </td>
                {/* Price */}
                <td className="px-5 py-3 text-center">
                  <div className="flex items-center gap-1 px-2 py-2 bg-white border border-slate-200 rounded">
                    <span className="text-slate-400 text-xs">$</span>
                    <input
                      ref={(el) => {
                        priceRefs.current[idx] = el;
                      }}
                      type="number"
                      value={row.unit_price}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addRow();
                          setTimeout(() => {
                            const all = document.querySelectorAll(
                              '[placeholder="Search item name or part number..."]',
                            );
                            (all[idx + 1] as HTMLInputElement)?.focus();
                          }, 10);
                        }
                      }}
                      onChange={(e) => {
                        const nr = [...rows];
                        nr[idx].unit_price = Number(e.target.value);
                        setRows(nr);
                      }}
                      className="w-20 outline-none font-mono font-bold text-slate-700 bg-transparent"
                    />
                  </div>
                </td>
                {/* Line total */}
                <td className="px-5 py-3 text-right text-sm font-bold text-slate-800 font-mono">
                  ${fmt(row.unit_price * row.quantity)}
                </td>
                {/* Remove */}
                <td className="px-5 py-3 text-center">
                  <button
                    onClick={() => removeRow(idx)}
                    className="text-slate-300 hover:text-red-500 transition-colors p-1"
                  >
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          onClick={addRow}
          className="w-full py-3.5 bg-slate-50 text-slate-400 hover:text-blue-600 hover:bg-blue-50 border-t border-slate-200 transition-all flex items-center justify-center gap-2 text-sm font-bold"
        >
          <Plus size={16} /> ADD LINE ITEM
        </button>
      </div>
      {typedUnselectedRows.length > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <span>
            Select each typed item from the inventory search results before posting.
          </span>
        </div>
      )}

      {/* ── Bottom: Notes + Totals ── */}
      <div className="flex gap-5 items-start">
        {/* Notes */}
        <div className="flex-1">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
              Invoice Notes / Terms
            </p>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Payment terms, delivery notes, or special conditions..."
              className="w-full text-sm text-slate-600 outline-none resize-none bg-transparent placeholder:text-slate-300 uppercase tracking-wide"
            />
          </div>

          {/* IFRS Journal Preview */}
          <div className="bg-slate-900 p-4 rounded-xl">
            <div className="flex items-center gap-2 mb-3">
              <BookOpen size={13} className="text-blue-400" />
              <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">
                IFRS Double-Entry Preview · IFRS 15 / IAS 1
              </p>
            </div>
            <table className="w-full text-xs font-mono">
              <thead>
                <tr className="text-slate-500 border-b border-slate-700">
                  <th className="pb-1.5 text-left font-bold uppercase text-[9px]">
                    Account
                  </th>
                  <th className="pb-1.5 text-right font-bold uppercase text-[9px]">
                    Debit
                  </th>
                  <th className="pb-1.5 text-right font-bold uppercase text-[9px]">
                    Credit
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                <tr>
                  <td className="py-1.5 text-white">
                    Accounts Receivable (Asset)
                  </td>
                  <td className="py-1.5 text-right text-green-400">
                    ${fmt(totalAmount)}
                  </td>
                  <td className="py-1.5 text-right text-slate-500">—</td>
                </tr>
                <tr>
                  <td className="py-1.5 text-slate-300 pl-4">
                    ↳ Revenue — Goods Sold
                  </td>
                  <td className="py-1.5 text-right text-slate-500">—</td>
                  <td className="py-1.5 text-right text-blue-400">
                    ${fmt(subtotal)}
                  </td>
                </tr>
                {discount > 0 && (
                  <tr>
                    <td className="py-1.5 text-slate-300 pl-4">
                      ↳ Trade Discount Allowed
                    </td>
                    <td className="py-1.5 text-right text-orange-400">
                      ${fmt(discount)}
                    </td>
                    <td className="py-1.5 text-right text-slate-500">—</td>
                  </tr>
                )}
                {taxAmount > 0 && (
                  <tr>
                    <td className="py-1.5 text-slate-300 pl-4">
                      ↳ VAT / Tax Payable
                    </td>
                    <td className="py-1.5 text-right text-slate-500">—</td>
                    <td className="py-1.5 text-right text-yellow-400">
                      ${fmt(taxAmount)}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t border-slate-600">
                <tr>
                  <td className="pt-2 text-slate-400 font-bold uppercase text-[9px]">
                    Totals
                  </td>
                  <td className="pt-2 text-right text-green-400 font-bold">
                    ${fmt(totalAmount)}
                  </td>
                  <td className="pt-2 text-right text-blue-400 font-bold">
                    ${fmt(totalAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Invoice Summary */}
        <div className="w-72">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mb-3">
            <div className="bg-slate-50 px-5 py-3 border-b border-slate-200">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                Invoice Summary
              </p>
            </div>
            <div className="px-5 py-4 space-y-2.5">
              <div className="flex justify-between text-sm">
                <span className="text-slate-500">Subtotal</span>
                <span className="font-bold font-mono text-slate-800">
                  ${fmt(subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-sm items-center gap-2">
                <span className="text-slate-500">Discount ($)</span>
                <input
                  type="number"
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  className="w-20 text-right font-bold font-mono text-orange-500 outline-none border-b border-slate-200 focus:border-orange-400 bg-transparent text-sm"
                />
              </div>
              <div className="flex justify-between text-sm items-center gap-2">
                <span className="text-slate-500">Tax Rate (%)</span>
                <input
                  type="number"
                  value={taxRate}
                  onChange={(e) => setTaxRate(Number(e.target.value))}
                  className="w-20 text-right font-bold font-mono text-slate-600 outline-none border-b border-slate-200 focus:border-blue-400 bg-transparent text-sm"
                />
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-500">Tax Amount</span>
                <span className="font-bold font-mono text-slate-600">
                  ${fmt(taxAmount)}
                </span>
              </div>
              <div className="border-t border-slate-200 pt-2.5 flex justify-between">
                <span className="font-extrabold text-slate-800">TOTAL DUE</span>
                <span className="font-extrabold text-blue-600 font-mono text-lg">
                  ${fmt(totalAmount)}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className={`w-full py-4 rounded-xl font-bold text-sm shadow-lg transition-all flex items-center justify-center gap-2
              ${
                saving
                  ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                  : "bg-blue-600 text-white hover:bg-blue-700"
              }`}
          >
            {saving ? (
              <>
                <RefreshCw size={18} className="animate-spin" /> Posting
                Entries...
              </>
            ) : (
              <>
                <Save size={18} /> POST INVOICE
              </>
            )}
          </button>
          <p className="text-[10px] text-center text-slate-400 mt-2 uppercase tracking-wider">
            Records journal entries per IFRS 15
          </p>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TAB: RECEIVABLES LEDGER  — customer-centric, dual-view AR ledger
// ═══════════════════════════════════════════════════════════════════
function CreditReturnsTab({
  refresh,
  departmentId,
  showDepartment,
  onSaved,
}: {
  refresh: number;
  departmentId: string;
  showDepartment: boolean;
  onSaved: () => void;
}) {
  const authFetch = useAuthFetch();
  const toast = useToast();
  const { canAccess } = useSettings();
  const canPostReturns = canAccess("sales_returns");
  const [invoices, setInvoices] = useState<CreditInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<CreditInvoice | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<number, string>>({});
  const [returnDate, setReturnDate] = useState(toYMD(new Date()));
  const [notes, setNotes] = useState("");
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (departmentId) params.set("department_id", departmentId);
    authFetch(
      `${API_BASE_URL}/api/credit-sales${
        params.toString() ? `?${params.toString()}` : ""
      }`,
    )
      .then((r) => r.json())
      .then((rows) => setInvoices(Array.isArray(rows) ? rows : []))
      .catch(() => setInvoices([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!canPostReturns) {
      setInvoices([]);
      setSelected(null);
      setReturnQtys({});
      return;
    }
    load();
  }, [refresh, departmentId, canPostReturns]);

  if (!canPostReturns) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-white text-amber-600">
          <XCircle size={24} />
        </div>
        <h3 className="text-lg font-extrabold text-slate-800">
          Returns require permission
        </h3>
        <p className="mx-auto mt-2 max-w-xl text-xs font-semibold uppercase tracking-wider text-amber-700">
          Ask an admin to enable Sales Returns permission for this user or role.
        </p>
      </div>
    );
  }

  const itemReturnable = (item: InvoiceItem) =>
    Number(
      item.returnable_quantity ??
        Number(item.quantity || 0) - Number(item.returned_quantity || 0),
    );

  const hasReturnableItems = (invoice: CreditInvoice) =>
    (invoice.items || []).some((item) => itemReturnable(item) > 0);

  const filteredInvoices = invoices
    .filter((invoice) => hasReturnableItems(invoice))
    .filter((invoice) => {
      const q = search.toLowerCase().trim();
      if (!q) return true;
      return (
        invoice.serial_no?.toLowerCase().includes(q) ||
        invoice.customer_name?.toLowerCase().includes(q) ||
        String(invoice.customer_id).includes(q)
      );
    });

  const chooseInvoice = (invoice: CreditInvoice) => {
    if (selected?.id === invoice.id) {
      setSelected(null);
      setReturnQtys({});
      setNotes("");
      return;
    }
    setSelected(invoice);
    setReturnQtys({});
    setNotes("");
  };

  const selectedItems = selected?.items || [];
  const returnableItems = selectedItems.filter((item) => itemReturnable(item) > 0);

  const setLineQty = (item: InvoiceItem, raw: string) => {
    const itemId = Number(item.id || 0);
    if (!itemId) return;
    if (raw === "") {
      setReturnQtys((prev) => ({ ...prev, [itemId]: "" }));
      return;
    }
    const parsed = Number(raw);
    const next = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), itemReturnable(item))
      : 0;
    setReturnQtys((prev) => ({ ...prev, [itemId]: String(next) }));
  };

  const fillFullReturn = () => {
    const full: Record<number, string> = {};
    for (const item of returnableItems) {
      const itemId = Number(item.id || 0);
      if (itemId) full[itemId] = String(itemReturnable(item));
    }
    setReturnQtys(full);
  };

  const clearReturn = () => setReturnQtys({});

  const returnLines = returnableItems
    .map((item) => {
      const itemId = Number(item.id || 0);
      const quantity = Number(returnQtys[itemId] || 0);
      return { item, itemId, quantity };
    })
    .filter((line) => line.itemId > 0 && line.quantity > 0);

  const previewSubtotal = returnLines.reduce(
    (sum, line) => sum + line.quantity * Number(line.item.unit_price || 0),
    0,
  );
  const previewCost = returnLines.reduce(
    (sum, line) => sum + line.quantity * Number(line.item.cost_price || 0),
    0,
  );

  const postReturn = async () => {
    if (postingRef.current) return;
    if (!canPostReturns) {
      toast.error("You do not have permission to return credit sales.");
      return;
    }
    if (!selected) return;
    if (returnLines.length === 0) {
      toast.warning("Select at least one item quantity to return.");
      return;
    }
    postingRef.current = true;
    setPosting(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/credit-sales/${selected.id}/return`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            return_date: returnDate,
            notes,
            items: returnLines.map((line) => ({
              invoice_item_id: line.itemId,
              quantity: line.quantity,
            })),
          }),
        },
      );
      const data = await readApiJson(res);
      if (!res.ok) throw new Error(data.error || "Credit return failed.");
      toast.success(
        `Credit amount: $${fmt(Number(data.total_amount || 0))}. AR reduction: $${fmt(
          Number(data.ar_reduction || 0),
        )}. Refund liability: $${fmt(
          Number(data.refund_liability || 0),
        )}. Inventory restored at cost: $${fmt(Number(data.cost_amount || 0))}.`,
        `Credit note ${data.return_no} posted`,
      );
      setSelected(null);
      setReturnQtys({});
      setNotes("");
      load();
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Credit return failed.");
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  return (
    <div className="grid grid-cols-12 gap-5">
      <div className="col-span-4 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
            Search Invoice
          </p>
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Invoice number or customer..."
              className="w-full pl-9 pr-3 py-3 rounded-lg border border-slate-200 text-sm font-semibold outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-50"
            />
          </div>
        </div>

        <div className="max-h-[620px] overflow-y-auto divide-y divide-slate-100">
          {loading ? (
            <div className="p-6 text-center text-xs font-bold text-slate-400 uppercase">
              Loading invoices...
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div className="p-6 text-center text-xs font-bold text-slate-400 uppercase">
              No returnable invoices found
            </div>
          ) : (
            filteredInvoices.map((invoice) => {
              const active = selected?.id === invoice.id;
              return (
                <button
                  key={invoice.id}
                  onClick={() => chooseInvoice(invoice)}
                  className={`w-full text-left p-4 transition-colors ${
                    active ? "bg-blue-50" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-extrabold text-slate-800 font-mono">
                        {invoice.serial_no}
                      </p>
                      <p className="text-[11px] font-bold text-slate-500 capitalize mt-0.5">
                        {invoice.customer_name}
                      </p>
                      {showDepartment && (
                        <div className="mt-2">
                          <DepartmentBadge
                            name={invoice.department_name}
                            type={invoice.department_type}
                            compact
                          />
                        </div>
                      )}
                    </div>
                    <StatusBadge status={invoice.status} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-3 text-[10px] uppercase">
                    <div>
                      <p className="text-slate-400 font-bold">Invoice</p>
                      <p className="font-mono font-extrabold text-slate-700">
                        ${fmt(Number(invoice.total_amount))}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400 font-bold">Returned</p>
                      <p className="font-mono font-extrabold text-amber-600">
                        ${fmt(Number(invoice.returned_amount || 0))}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400 font-bold">Open</p>
                      <p className="font-mono font-extrabold text-blue-600">
                        ${fmt(Number(invoice.balance_due))}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        {!selected ? (
          <div className="h-full min-h-[520px] flex flex-col items-center justify-center text-center px-6">
            <div className="w-14 h-14 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mb-4">
              <Undo2 size={24} />
            </div>
            <h3 className="text-lg font-extrabold text-slate-800">
              Select a credit invoice
            </h3>
            <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider mt-1">
              Return whole invoices or selected line items
            </p>
          </div>
        ) : (
          <div>
            <div className="p-5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-xl font-extrabold text-slate-800 font-mono">
                      {selected.serial_no}
                    </p>
                    <StatusBadge status={selected.status} />
                  </div>
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">
                    {selected.customer_name} / {selected.invoice_date?.slice(0, 10)}
                  </p>
                  {showDepartment && (
                    <div className="mt-2">
                      <DepartmentBadge
                        name={selected.department_name}
                        type={selected.department_type}
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={fillFullReturn}
                    className="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 flex items-center gap-1.5"
                  >
                    <Undo2 size={14} /> Full Return
                  </button>
                  <button
                    type="button"
                    onClick={clearReturn}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3 mt-4">
                <StatCard
                  label="Invoice"
                  value={`$${fmt(Number(selected.total_amount))}`}
                  icon={Receipt}
                />
                <StatCard
                  label="Already Returned"
                  value={`$${fmt(Number(selected.returned_amount || 0))}`}
                  icon={Undo2}
                  valueColor="text-amber-600"
                />
                <StatCard
                  label="Open AR"
                  value={`$${fmt(Number(selected.balance_due))}`}
                  icon={CreditCard}
                  valueColor="text-blue-600"
                />
                <StatCard
                  label="Return Preview"
                  value={`$${fmt(previewSubtotal)}`}
                  sub={`Cost $${fmt(previewCost)}`}
                  icon={BookOpen}
                  valueColor="text-red-600"
                />
              </div>
            </div>

            <div className="p-5">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr className="text-[10px] text-slate-400 uppercase tracking-wider">
                      <th className="px-4 py-3 text-left font-extrabold">Item</th>
                      <th className="px-4 py-3 text-right font-extrabold">Sold</th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Returned
                      </th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Returnable
                      </th>
                      <th className="px-4 py-3 text-right font-extrabold">Unit</th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Return Qty
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedItems.map((item, index) => {
                      const itemId = Number(item.id || 0);
                      const returnable = itemReturnable(item);
                      const disabled = !itemId || returnable <= 0;
                      return (
                        <tr key={`${itemId || item.part_name}-${index}`}>
                          <td className="px-4 py-3">
                            <p className="font-extrabold text-slate-800 uppercase text-xs">
                              {item.part_name}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-600">
                            {Number(item.quantity)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-amber-600 font-bold">
                            {Number(item.returned_quantity || 0)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-blue-600 font-bold">
                            {returnable}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-700">
                            ${fmt(Number(item.unit_price))}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <input
                              type="number"
                              min="0"
                              max={returnable}
                              step="0.01"
                              value={returnQtys[itemId] || ""}
                              onChange={(e) => setLineQty(item, e.target.value)}
                              disabled={disabled}
                              className="w-24 text-right px-3 py-2 rounded-lg border border-slate-200 text-sm font-bold font-mono outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-12 gap-4 mt-5">
                <div className="col-span-3">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Return Date
                  </label>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full px-3 py-3 rounded-lg border border-slate-200 text-sm font-bold outline-none focus:border-blue-500"
                  />
                </div>
                <div className="col-span-9">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Notes
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Return reason or credit note memo..."
                    className="w-full px-3 py-3 rounded-lg border border-slate-200 text-sm font-semibold outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between mt-5 pt-5 border-t border-slate-200">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Selected return amount before discount/tax allocation
                  </p>
                  <p className="text-2xl font-extrabold font-mono text-red-600">
                    ${fmt(previewSubtotal)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={postReturn}
                  disabled={posting || returnLines.length === 0}
                  className={`px-6 py-3 rounded-xl font-bold text-sm shadow-sm flex items-center gap-2 ${
                    posting || returnLines.length === 0
                      ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                      : "bg-red-600 text-white hover:bg-red-700"
                  }`}
                >
                  {posting ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" />
                      Posting Return
                    </>
                  ) : (
                    <>
                      <Save size={16} />
                      Post Credit Return
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ReceivablesTab({
  refresh,
  departmentId,
}: {
  refresh: number;
  departmentId: string;
}) {
  const authFetch = useAuthFetch();
  const toast = useToast();
  const { settings } = useSettings();
  const today = new Date();
  const thisMonthYM = toYMD(today).slice(0, 7); // "YYYY-MM"

  // ── data ──────────────────────────────────────────────────────
  const [allInvoices, setAllInvoices] = useState<CreditInvoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [, setLoading] = useState(true);

  // ── customer selection ─────────────────────────────────────────
  const [custSearch, setCustSearch] = useState("");
  const [showDrop, setShowDrop] = useState(false);
  const [selectedCust, setSelectedCust] = useState<Customer | null>(null);
  const custInputRef = useRef<HTMLInputElement>(null);

  // ── view preference: "invoice" | "ledger" ─────────────────────
  const [viewMode, setViewMode] = useState<"invoice" | "ledger">("invoice");

  // ── global search (invoice no OR customer) ────────────────────
  const [globalSearch, setGlobalSearch] = useState("");

  // ── invoice filters ────────────────────────────────────────────
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState<
    "date_desc" | "date_asc" | "amount_desc" | "amount_asc" | "due_asc"
  >("date_desc");
  const [showItems, setShowItems] = useState(true);
  const [showNarration, setShowNarration] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // ── payment modal ──────────────────────────────────────────────
  const [paymentModal, setPaymentModal] = useState<CreditInvoice | null>(null);
  const [payAmt, setPayAmt] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payRef, setPayRef] = useState("");
  const [payNote, setPayNote] = useState("");
  const [payDate, setPayDate] = useState(toYMD(today));
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);
  const [writingOffId, setWritingOffId] = useState<number | null>(null);
  const writeOffRef = useRef<number | null>(null);

  // ── load ───────────────────────────────────────────────────────
  const load = () => {
    setLoading(true);
    const invoiceParams = new URLSearchParams();
    const customerParams = new URLSearchParams();
    if (departmentId) {
      invoiceParams.set("department_id", departmentId);
      customerParams.set("department_id", departmentId);
    }
    Promise.all([
      authFetch(
        `${API_BASE_URL}/api/credit-sales${
          invoiceParams.toString() ? `?${invoiceParams.toString()}` : ""
        }`,
      ).then((r) => r.json()),
      authFetch(
        `${API_BASE_URL}/api/customers${
          customerParams.toString() ? `?${customerParams.toString()}` : ""
        }`,
      ).then((r) => r.json()),
    ])
      .then(([invs, custs]) => {
        setAllInvoices(invs);
        setCustomers(custs);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
  }, [refresh, departmentId]);

  // ── filtered customer dropdown list ───────────────────────────
  const filteredCusts = customers.filter(
    (c) =>
      !custSearch ||
      c.name.toLowerCase().includes(custSearch.toLowerCase()) ||
      String(c.id).includes(custSearch),
  );

  // ── invoices for selected customer ────────────────────────────
  const custInvoices = selectedCust
    ? allInvoices.filter(
        (i) =>
          i.customer_id === selectedCust.id ||
          i.customer_name?.toLowerCase() === selectedCust.name?.toLowerCase(),
      )
    : [];

  // split by month
  const thisMonthInvs = custInvoices.filter(
    (i) => (i.invoice_date || "").slice(0, 7) === thisMonthYM,
  );
  const olderInvs = custInvoices.filter(
    (i) => (i.invoice_date || "").slice(0, 7) !== thisMonthYM,
  );

  // apply status filter + sort to a list
  const applyFilters = (list: CreditInvoice[]) => {
    let out =
      statusFilter === "all"
        ? list
        : list.filter((i) => i.status === statusFilter);
    switch (sortBy) {
      case "date_asc":
        return [...out].sort((a, b) =>
          (a.invoice_date || "").localeCompare(b.invoice_date || ""),
        );
      case "date_desc":
        return [...out].sort((a, b) =>
          (b.invoice_date || "").localeCompare(a.invoice_date || ""),
        );
      case "amount_desc":
        return [...out].sort(
          (a, b) => Number(b.total_amount) - Number(a.total_amount),
        );
      case "amount_asc":
        return [...out].sort(
          (a, b) => Number(a.total_amount) - Number(b.total_amount),
        );
      case "due_asc":
        return [...out].sort((a, b) =>
          (a.due_date || "").localeCompare(b.due_date || ""),
        );
      default:
        return out;
    }
  };

  const shownThisMonth = applyFilters(thisMonthInvs);
  const shownOlder = applyFilters(olderInvs);

  // ── customer KPI totals ────────────────────────────────────────
  const custTotal = custInvoices.reduce(
    (a, i) => a + Number(i.total_amount),
    0,
  );
  const custPaid = custInvoices.reduce((a, i) => a + Number(i.amount_paid), 0);
  const custBalance = custInvoices.reduce(
    (a, i) => a + Number(i.balance_due),
    0,
  );
  const custOverdue = custInvoices
    .filter((i) => i.status === "overdue")
    .reduce((a, i) => a + Number(i.balance_due), 0);
  const olderBalance = olderInvs.reduce((a, i) => a + Number(i.balance_due), 0);

  // ── global stats ───────────────────────────────────────────────
  const globalOutstanding = allInvoices
    .filter((i) => i.status !== "paid" && i.status !== "written_off")
    .reduce((a, i) => a + Number(i.balance_due), 0);
  const globalOverdue = allInvoices
    .filter((i) => i.status === "overdue")
    .reduce((a, i) => a + Number(i.balance_due), 0);

  // ── global search result (no customer selected) ───────────────
  const globalSearchResults =
    globalSearch.trim().length > 0
      ? allInvoices.filter(
          (i) =>
            i.serial_no?.toLowerCase().includes(globalSearch.toLowerCase()) ||
            i.customer_name?.toLowerCase().includes(globalSearch.toLowerCase()),
        )
      : [];

  // ── handlers ──────────────────────────────────────────────────
  const selectCust = (c: Customer) => {
    setSelectedCust(c);
    setCustSearch(c.name);
    setShowDrop(false);
    setExpandedId(null);
    setStatusFilter("all");
  };

  const clearCust = () => {
    setSelectedCust(null);
    setCustSearch("");
    setShowDrop(false);
  };

  const handlePayment = async () => {
    if (postingRef.current) return;
    if (
      !paymentModal ||
      !payAmt ||
      isNaN(Number(payAmt)) ||
      Number(payAmt) <= 0
    ) {
      toast.warning("Enter a valid amount.");
      return;
    }
    postingRef.current = true;
    setPosting(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/credit-sales/${paymentModal.id}/payment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: Number(payAmt),
            payment_method: payMethod,
            reference: payRef,
            notes: payNote,
            payment_date: payDate,
          }),
        },
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.success(
          `Payment ${data.reference || ""} of $${fmt(
            Number(payAmt),
          )} posted. Journal: DR Cash/Bank A/C $${fmt(
            Number(payAmt),
          )}, CR Accounts Receivable $${fmt(Number(payAmt))}.`,
          "Payment recorded",
        );
        setPaymentModal(null);
        setPayAmt("");
        setPayRef("");
        setPayNote("");
        load();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Error recording payment.");
      }
    } catch {
      toast.error("Connection failed. Check that the server is running.");
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  const handleWriteOff = async (inv: CreditInvoice) => {
    if (writeOffRef.current) return;
    writeOffRef.current = inv.id;
    setWritingOffId(inv.id);
    if (
      !window.confirm(
        `Write off $${fmt(Number(inv.balance_due))} for ${inv.customer_name}?\n\n` +
          `  DR  Bad Debt Expense       $${fmt(Number(inv.balance_due))}\n` +
          `  CR  Accounts Receivable    $${fmt(Number(inv.balance_due))}`,
      )
    ) {
      writeOffRef.current = null;
      setWritingOffId(null);
      return;
    }
    try {
      const res = await authFetch(`${API_BASE_URL}/api/credit-sales/${inv.id}/writeoff`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Write-off failed.");
      }
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Write-off failed.");
    } finally {
      writeOffRef.current = null;
      setWritingOffId(null);
    }
  };

  // ── INVOICE VIEW: one row per invoice ─────────────────────────
  const renderInvoiceRow = (inv: CreditInvoice, showCustCol = false) => {
    const isExp = expandedId === inv.id;
    const todayStr = toYMD(today);
    const daysOver =
      inv.status === "overdue" ? daysBetween(inv.due_date, todayStr) : 0;
    const rowBg =
      inv.status === "overdue"
        ? "bg-red-50/40"
        : inv.status === "paid"
          ? "bg-green-50/20"
          : "";

    return (
      <React.Fragment key={inv.id}>
        <tr
          onClick={() => setExpandedId(isExp ? null : inv.id)}
          className={`cursor-pointer hover:bg-blue-50/30 transition-colors border-b border-slate-100 ${rowBg}`}
        >
          {/* expand + serial */}
          <td className="px-4 py-3 whitespace-nowrap">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setExpandedId(isExp ? null : inv.id);
              }}
              className="flex items-center gap-1.5 group"
            >
              <ChevronRight
                size={13}
                className={`text-slate-400 transition-transform duration-200 ${isExp ? "rotate-90 text-blue-500" : "group-hover:text-blue-400"}`}
              />
              <span className="text-xs font-bold font-mono text-blue-600">
                {inv.serial_no}
              </span>
            </button>
          </td>
          {/* customer col only when viewing global search */}
          {showCustCol && (
            <td className="px-4 py-3">
              <p className="text-xs font-bold text-slate-700 capitalize">
                {inv.customer_name}
              </p>
            </td>
          )}
          <td className="px-4 py-3 text-xs text-slate-500">
            {inv.invoice_date?.slice(0, 10)}
          </td>
          <td className="px-4 py-3">
            <span
              className={`text-xs font-semibold ${daysOver > 0 ? "text-red-500" : "text-slate-500"}`}
            >
              {inv.due_date?.slice(0, 10)}
            </span>
            {daysOver > 0 && (
              <p className="text-[9px] font-bold text-red-400 uppercase">
                {daysOver}d overdue
              </p>
            )}
          </td>
          <td className="px-4 py-3 text-xs font-bold font-mono text-slate-800">
            ${fmt(Number(inv.total_amount))}
          </td>
          <td className="px-4 py-3 text-xs font-bold font-mono text-green-600">
            ${fmt(Number(inv.amount_paid))}
          </td>
          <td className="px-4 py-3">
            <span
              className={`text-xs font-extrabold font-mono ${Number(inv.balance_due) > 0 ? "text-red-500" : "text-slate-400"}`}
            >
              ${fmt(Number(inv.balance_due))}
            </span>
          </td>
          <td className="px-4 py-3">
            <StatusBadge status={inv.status} />
          </td>
          <td className="px-4 py-3">
            <div className="flex items-center gap-1.5">
              {inv.status !== "paid" && inv.status !== "written_off" && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setPaymentModal(inv);
                    setPayAmt(String(inv.balance_due));
                  }}
                  className="text-[10px] font-bold text-white bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 rounded-lg transition-colors whitespace-nowrap"
                >
                  + Pay
                </button>
              )}
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  printCreditSaleInvoice(inv, settings);
                }}
                className="text-[10px] font-bold text-blue-600 hover:text-blue-800 border border-blue-200 hover:bg-blue-50 px-2 py-1.5 rounded-lg transition-colors whitespace-nowrap"
              >
                <Printer size={11} className="inline" /> Print
              </button>
              {inv.status === "overdue" && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleWriteOff(inv);
                  }}
                  disabled={writingOffId === inv.id}
                  className="text-[10px] font-bold text-purple-600 hover:text-purple-800 border border-purple-200 hover:bg-purple-50 px-2 py-1.5 rounded-lg transition-colors whitespace-nowrap"
                >
                  {writingOffId === inv.id ? "..." : "W/O"}
                </button>
              )}
            </div>
          </td>
        </tr>

        {/* expanded detail */}
        {isExp && (
          <tr>
            <td
              colSpan={showCustCol ? 9 : 8}
              className="bg-slate-50 border-b border-slate-200 px-0"
            >
              <div
                className={`px-10 py-4 grid gap-6 ${showItems && showNarration ? "grid-cols-2" : "grid-cols-1"}`}
              >
                {/* line items */}
                {showItems && (
                  <div>
                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                      <Receipt size={10} /> Invoice Line Items
                    </p>
                    {inv.items && inv.items.length > 0 ? (
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-[9px] font-bold text-slate-400 uppercase border-b border-slate-200">
                            <th className="pb-1.5 text-left">
                              Part Description
                            </th>
                            <th className="pb-1.5 text-center w-12">Qty</th>
                            <th className="pb-1.5 text-right w-20">Unit</th>
                            <th className="pb-1.5 text-right w-20">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inv.items.map((item, i) => (
                            <tr key={i}>
                              <td className="py-1.5 font-semibold text-slate-700 uppercase text-[11px]">
                                {item.part_name}
                              </td>
                              <td className="py-1.5 text-center text-slate-500">
                                {item.quantity}
                              </td>
                              <td className="py-1.5 text-right font-mono text-slate-600">
                                ${fmt(Number(item.unit_price))}
                              </td>
                              <td className="py-1.5 text-right font-mono font-bold text-slate-800">
                                ${fmt(Number(item.subtotal))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t border-slate-200">
                          <tr>
                            <td
                              colSpan={3}
                              className="pt-1.5 text-[9px] font-bold text-slate-400 uppercase"
                            >
                              Invoice Total
                            </td>
                            <td className="pt-1.5 text-right font-bold font-mono text-blue-600 text-xs">
                              ${fmt(Number(inv.total_amount))}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    ) : (
                      <p className="text-xs text-slate-400 italic">
                        No line items recorded
                      </p>
                    )}
                  </div>
                )}

                {/* narration */}
                {showNarration && (
                  <div className="space-y-3">
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                        <FileText size={10} /> Invoice Narration
                      </p>
                      <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Subtotal</span>
                          <span className="font-mono font-bold text-slate-700">
                            ${fmt(Number(inv.subtotal ?? inv.total_amount))}
                          </span>
                        </div>
                        {Number(inv.discount_amount) > 0 && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Discount</span>
                            <span className="font-mono font-bold text-orange-500">
                              -${fmt(Number(inv.discount_amount))}
                            </span>
                          </div>
                        )}
                        {Number(inv.tax_amount) > 0 && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Tax / VAT</span>
                            <span className="font-mono font-bold text-slate-600">
                              ${fmt(Number(inv.tax_amount))}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between border-t border-slate-100 pt-1.5">
                          <span className="font-bold text-slate-700">
                            Invoice Total
                          </span>
                          <span className="font-extrabold font-mono text-blue-600">
                            ${fmt(Number(inv.total_amount))}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Amount Paid</span>
                          <span className="font-bold font-mono text-green-600">
                            -${fmt(Number(inv.amount_paid))}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-slate-200 pt-1.5">
                          <span className="font-extrabold text-slate-700">
                            Balance Due
                          </span>
                          <span
                            className={`font-extrabold font-mono ${Number(inv.balance_due) > 0 ? "text-red-500" : "text-slate-400"}`}
                          >
                            ${fmt(Number(inv.balance_due))}
                          </span>
                        </div>
                      </div>
                    </div>
                    {/* IFRS journal narration */}
                    <div className="bg-slate-900 rounded-lg p-3">
                      <p className="text-[9px] font-bold text-blue-400 uppercase tracking-wider mb-1.5">
                        Journal Entry · IFRS 15
                      </p>
                      <div className="text-[10px] font-mono space-y-1">
                        <div className="flex justify-between">
                          <span className="text-white">
                            DR Accounts Receivable
                          </span>
                          <span className="text-green-400">
                            ${fmt(Number(inv.total_amount))}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400 pl-3">
                            CR Revenue
                          </span>
                          <span className="text-blue-400">
                            ${fmt(Number(inv.subtotal ?? inv.total_amount))}
                          </span>
                        </div>
                        {Number(inv.tax_amount) > 0 && (
                          <div className="flex justify-between">
                            <span className="text-slate-400 pl-3">
                              CR Tax Payable
                            </span>
                            <span className="text-yellow-400">
                              ${fmt(Number(inv.tax_amount))}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </td>
          </tr>
        )}
      </React.Fragment>
    );
  };

  // ── LEDGER VIEW: running balance per row ──────────────────────
  const renderLedgerView = (list: CreditInvoice[]) => {
    let runningBalance = 0;
    // build ledger rows: each invoice = debit row, each payment = credit row
    type LedgerRow = {
      date: string;
      ref: string;
      narration: string;
      debit: number;
      credit: number;
      balance: number;
      type: "invoice" | "payment";
      invRef?: CreditInvoice;
    };
    const rows: LedgerRow[] = [];

    // sort by date for running balance
    const sorted = [...list].sort((a, b) =>
      (a.invoice_date || "").localeCompare(b.invoice_date || ""),
    );
    sorted.forEach((inv) => {
      // invoice debit
      runningBalance += Number(inv.total_amount);
      rows.push({
        date: inv.invoice_date?.slice(0, 10) || "",
        ref: inv.serial_no,
        narration: `Invoice — ${inv.items?.map((i) => i.part_name).join(", ") || "goods sold"}`,
        debit: Number(inv.total_amount),
        credit: 0,
        balance: runningBalance,
        type: "invoice",
        invRef: inv,
      });
      // payment credit(s) — approximate from amount_paid
      if (Number(inv.amount_paid) > 0) {
        runningBalance -= Number(inv.amount_paid);
        rows.push({
          date:
            inv.due_date?.slice(0, 10) || inv.invoice_date?.slice(0, 10) || "",
          ref: `RCP-${inv.serial_no}`,
          narration: `Payment received on ${inv.serial_no}`,
          debit: 0,
          credit: Number(inv.amount_paid),
          balance: runningBalance,
          type: "payment",
        });
      }
    });

    if (rows.length === 0)
      return (
        <div className="flex items-center justify-center py-10 text-slate-400 text-sm">
          No transactions
        </div>
      );

    return (
      <table className="w-full text-left border-collapse">
        <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
          <tr>
            {[
              "Date",
              "Reference",
              "Narration",
              "Debit (DR)",
              "Credit (CR)",
              "Balance",
            ].map((h, i) => (
              <th
                key={i}
                className={`px-4 py-2.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider ${i >= 3 ? "text-right" : ""}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, i) => (
            <tr
              key={i}
              className={`hover:bg-slate-50 transition-colors ${row.type === "payment" ? "bg-green-50/30" : ""}`}
            >
              <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                {row.date}
              </td>
              <td className="px-4 py-2.5">
                <span
                  className={`text-xs font-bold font-mono ${row.type === "invoice" ? "text-blue-600" : "text-green-600"}`}
                >
                  {row.ref}
                </span>
              </td>
              <td className="px-4 py-2.5 text-xs text-slate-600 max-w-xs truncate">
                {row.narration}
              </td>
              <td className="px-4 py-2.5 text-right text-xs font-mono font-bold text-slate-800">
                {row.debit > 0 ? `$${fmt(row.debit)}` : "—"}
              </td>
              <td className="px-4 py-2.5 text-right text-xs font-mono font-bold text-green-600">
                {row.credit > 0 ? `$${fmt(row.credit)}` : "—"}
              </td>
              <td className="px-4 py-2.5 text-right text-xs font-extrabold font-mono">
                <span
                  className={
                    row.balance > 0 ? "text-red-500" : "text-green-600"
                  }
                >
                  ${fmt(row.balance)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-slate-900">
          <tr>
            <td
              colSpan={3}
              className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider"
            >
              Closing Balance · {selectedCust?.name}
            </td>
            <td className="px-4 py-3 text-right text-xs font-extrabold font-mono text-white">
              $
              {fmt(
                rows
                  .filter((r) => r.debit > 0)
                  .reduce((a, r) => a + r.debit, 0),
              )}
            </td>
            <td className="px-4 py-3 text-right text-xs font-extrabold font-mono text-green-400">
              $
              {fmt(
                rows
                  .filter((r) => r.credit > 0)
                  .reduce((a, r) => a + r.credit, 0),
              )}
            </td>
            <td className="px-4 py-3 text-right text-sm font-extrabold font-mono text-red-400">
              ${fmt(custBalance)}
            </td>
          </tr>
        </tfoot>
      </table>
    );
  };

  // ── invoice table wrapper ──────────────────────────────────────
  const InvoiceTable = ({
    rows,
    emptyMsg,
    showCustCol = false,
  }: {
    rows: CreditInvoice[];
    emptyMsg: string;
    showCustCol?: boolean;
  }) => (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {rows.length === 0 ? (
        <div className="flex items-center justify-center py-8 text-slate-400 text-sm">
          {emptyMsg}
        </div>
      ) : (
        <table className="w-full text-left border-collapse">
          <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
            <tr>
              {[
                "Invoice No.",
                ...(showCustCol ? ["Customer"] : []),
                "Invoice Date",
                "Due Date",
                "Gross",
                "Paid",
                "Balance",
                "Status",
                "Actions",
              ].map((h, i) => (
                <th
                  key={i}
                  className="px-4 py-2.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{rows.map((r) => renderInvoiceRow(r, showCustCol))}</tbody>
        </table>
      )}
    </div>
  );

  // ════════════════════════════════════════════════════════════════
  // RENDER
  // ════════════════════════════════════════════════════════════════
  return (
    <div>
      {/* ── Global KPI strip ── */}
      <div className="grid grid-cols-5 gap-4 mb-6">
        <StatCard
          label="Total AR Balance"
          value={`$${fmt(globalOutstanding)}`}
          sub="All open invoices"
          accent="border-l-4 border-l-blue-500"
          icon={CreditCard}
          valueColor="text-blue-600"
        />
        <StatCard
          label="Total Overdue"
          value={`$${fmt(globalOverdue)}`}
          sub="Past due date"
          accent="border-l-4 border-l-red-400"
          icon={AlertTriangle}
          valueColor="text-red-500"
        />
        <StatCard
          label="Active Customers"
          value={String(
            [
              ...new Set(
                allInvoices
                  .filter(
                    (i) => i.status !== "paid" && i.status !== "written_off",
                  )
                  .map((i) => i.customer_name),
              ),
            ].length,
          )}
          sub="With open balances"
          icon={User}
        />
        <StatCard
          label="This Month"
          value={`$${fmt(allInvoices.filter((i) => (i.invoice_date || "").startsWith(thisMonthYM)).reduce((a, i) => a + invoiceNetAmount(i), 0))}`}
          sub="Net invoiced this month"
          icon={Receipt}
        />
        <StatCard
          label="Written Off"
          value={`$${fmt(allInvoices.filter((i) => i.status === "written_off").reduce((a, i) => a + Number(i.total_amount), 0))}`}
          sub="Bad debt"
          accent="border-l-4 border-l-purple-400"
          icon={XCircle}
          valueColor="text-purple-600"
        />
      </div>

      {/* ── Customer selector card ── */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 mb-5">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Select Customer to View Ledger
          </p>
          {/* global search */}
          <div className="relative">
            <Search
              size={13}
              className="absolute left-3 top-2.5 text-slate-400"
            />
            <input
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search invoice no. or any customer..."
              className="pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500 w-64"
            />
            {globalSearch && (
              <button
                onClick={() => setGlobalSearch("")}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* customer type-ahead search */}
        <div className="flex gap-3 items-start">
          <div className="relative flex-1 max-w-sm">
            <Search
              size={14}
              className="absolute left-3 top-3 text-slate-400"
            />
            <input
              ref={custInputRef}
              value={custSearch}
              onChange={(e) => {
                setCustSearch(e.target.value);
                setShowDrop(true);
                if (!e.target.value) clearCust();
              }}
              onFocus={() => setShowDrop(true)}
              onBlur={() => setTimeout(() => setShowDrop(false), 180)}
              placeholder="Type customer name..."
              className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-lg text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500 capitalize"
            />
            {/* dropdown */}
            {showDrop && filteredCusts.length > 0 && (
              <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-xl max-h-64 overflow-y-auto">
                {filteredCusts.map((c) => {
                  const cBal = allInvoices
                    .filter((i) => i.customer_name === c.name)
                    .reduce((a, i) => a + Number(i.balance_due), 0);
                  const hasOverdue = allInvoices
                    .filter((i) => i.customer_name === c.name)
                    .some((i) => i.status === "overdue");
                  const invCount = allInvoices.filter(
                    (i) => i.customer_name === c.name,
                  ).length;
                  return (
                    <button
                      key={c.id}
                      onMouseDown={() => selectCust(c)}
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-blue-50 transition-colors border-b border-slate-50 last:border-none text-left"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold text-white flex-shrink-0 ${hasOverdue ? "bg-red-500" : cBal > 0 ? "bg-blue-600" : "bg-green-500"}`}
                        >
                          {c.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-800 capitalize">
                            {c.name}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {c.phone || "No phone"} · {invCount} invoice
                            {invCount !== 1 ? "s" : ""}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p
                          className={`text-sm font-extrabold font-mono ${cBal > 0 ? "text-red-500" : "text-slate-400"}`}
                        >
                          ${fmt(cBal)}
                        </p>
                        {hasOverdue && (
                          <p className="text-[9px] font-bold text-red-400 uppercase">
                            Overdue
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selectedCust && (
            <button
              onClick={clearCust}
              className="flex items-center gap-1.5 px-3 py-2.5 border border-slate-200 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-50 transition-colors"
            >
              <X size={13} /> Clear
            </button>
          )}
        </div>

        {/* ── customer info panel ── */}
        {selectedCust && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <div className="flex items-start gap-5">
              {/* avatar */}
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-extrabold text-white flex-shrink-0 shadow ${custOverdue > 0 ? "bg-red-500" : custBalance > 0 ? "bg-blue-600" : "bg-green-500"}`}
              >
                {selectedCust.name.charAt(0).toUpperCase()}
              </div>
              {/* details */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 mb-1">
                  <h4 className="text-base font-extrabold text-slate-800 capitalize">
                    {selectedCust.name}
                  </h4>
                  {custOverdue > 0 && (
                    <span className="flex items-center gap-1 text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full uppercase">
                      <AlertTriangle size={9} /> Overdue
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-500 mb-3 flex-wrap">
                  {selectedCust.phone && <span>📞 {selectedCust.phone}</span>}
                  {selectedCust.email && <span>✉ {selectedCust.email}</span>}
                  {(selectedCust as any).address && (
                    <span>📍 {(selectedCust as any).address}</span>
                  )}
                </div>
                {/* credit utilisation bar */}
                <div className="flex items-center gap-3">
                  <div className="flex-1 bg-slate-100 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${custBalance / Number(selectedCust.credit_limit) > 0.8 ? "bg-red-500" : "bg-blue-500"}`}
                      style={{
                        width: `${Math.min((custBalance / Number(selectedCust.credit_limit)) * 100, 100)}%`,
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">
                    ${fmt(custBalance)} / $
                    {fmt(Number(selectedCust.credit_limit))} limit
                  </span>
                </div>
              </div>
              {/* KPI grid */}
              <div className="grid grid-cols-4 gap-3 flex-shrink-0">
                {[
                  {
                    label: "Total Invoiced",
                    value: `$${fmt(custTotal)}`,
                    color: "text-slate-800",
                  },
                  {
                    label: "Total Paid",
                    value: `$${fmt(custPaid)}`,
                    color: "text-green-600",
                  },
                  {
                    label: "Balance Due",
                    value: `$${fmt(custBalance)}`,
                    color: custBalance > 0 ? "text-red-500" : "text-slate-400",
                  },
                  {
                    label: "Overdue",
                    value: `$${fmt(custOverdue)}`,
                    color:
                      custOverdue > 0
                        ? "text-red-600 font-extrabold"
                        : "text-slate-400",
                  },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="bg-slate-50 rounded-xl p-3 text-center border border-slate-100"
                  >
                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                      {s.label}
                    </p>
                    <p
                      className={`text-sm font-extrabold font-mono mt-0.5 ${s.color}`}
                    >
                      {s.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Global search results (no customer chosen) ── */}
      {!selectedCust && globalSearch.trim().length > 0 && (
        <div className="mb-6">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
            Search Results for "{globalSearch}" — {globalSearchResults.length}{" "}
            found
          </p>
          <InvoiceTable
            rows={globalSearchResults}
            emptyMsg="No invoices match your search"
            showCustCol={true}
          />
        </div>
      )}

      {/* ── No customer, no search: placeholder ── */}
      {!selectedCust && globalSearch.trim().length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-slate-300">
          <User size={48} strokeWidth={1} />
          <p className="mt-3 text-base font-semibold text-slate-400">
            Select a customer to view their ledger
          </p>
          <p className="text-sm text-slate-300 mt-1">
            Or search by invoice number / customer name above
          </p>
        </div>
      )}

      {/* ── Customer ledger ── */}
      {selectedCust && (
        <div>
          {/* View mode toggle + filters */}
          <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
            {/* left: view mode + status pills */}
            <div className="flex items-center gap-3 flex-wrap">
              {/* VIEW PREFERENCE */}
              <div className="flex rounded-lg border border-slate-200 overflow-hidden bg-white shadow-sm">
                <button
                  onClick={() => setViewMode("invoice")}
                  className={`flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold uppercase transition-colors
                    ${viewMode === "invoice" ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                >
                  <FileText size={11} /> Invoice View
                </button>
                <button
                  onClick={() => setViewMode("ledger")}
                  className={`flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold uppercase transition-colors border-l border-slate-200
                    ${viewMode === "ledger" ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                >
                  <BookOpen size={11} /> Ledger View
                </button>
              </div>

              {/* status pills (invoice view only) */}
              {viewMode === "invoice" && (
                <div className="flex gap-1">
                  {[
                    "all",
                    "current",
                    "partial",
                    "overdue",
                    "paid",
                    "written_off",
                  ].map((f) => (
                    <button
                      key={f}
                      onClick={() => setStatusFilter(f)}
                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-colors
                        ${statusFilter === f ? "bg-blue-600 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    >
                      {f.replace("_", " ")}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* right: sort + display toggles (invoice view only) */}
            {viewMode === "invoice" && (
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-600 outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="date_desc">Date ↓ Newest</option>
                  <option value="date_asc">Date ↑ Oldest</option>
                  <option value="amount_desc">Amount ↓ Highest</option>
                  <option value="amount_asc">Amount ↑ Lowest</option>
                  <option value="due_asc">Due Date Soonest</option>
                </select>
                <button
                  onClick={() => setShowItems((v) => !v)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase border transition-colors
                    ${showItems ? "bg-blue-600 text-white border-blue-600" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                >
                  <Receipt size={11} /> Items
                </button>
                <button
                  onClick={() => setShowNarration((v) => !v)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase border transition-colors
                    ${showNarration ? "bg-blue-600 text-white border-blue-600" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                >
                  <FileText size={11} /> Narration
                </button>
              </div>
            )}
          </div>

          {/* ── INVOICE VIEW ── */}
          {viewMode === "invoice" && (
            <div>
              {/* This month */}
              <div className="mb-5">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <h4 className="text-sm font-extrabold text-slate-700 uppercase tracking-wide">
                      Current Month —{" "}
                      {today.toLocaleString("en-US", {
                        month: "long",
                        year: "numeric",
                      })}
                    </h4>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-500">
                    <span>
                      {shownThisMonth.length} invoice
                      {shownThisMonth.length !== 1 ? "s" : ""}
                    </span>
                    <span className="font-bold font-mono text-slate-700">
                      Total: $
                      {fmt(
                        shownThisMonth.reduce(
                          (a, i) => a + invoiceNetAmount(i),
                          0,
                        ),
                      )}
                    </span>
                    <span className="font-bold font-mono text-red-500">
                      Balance: $
                      {fmt(
                        shownThisMonth.reduce(
                          (a, i) => a + Number(i.balance_due),
                          0,
                        ),
                      )}
                    </span>
                  </div>
                </div>
                <InvoiceTable
                  rows={shownThisMonth}
                  emptyMsg="No invoices this month"
                />
              </div>

              {/* Older periods */}
              {shownOlder.length > 0 && (
                <div className="mb-5">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-slate-400" />
                      <h4 className="text-sm font-extrabold text-slate-500 uppercase tracking-wide">
                        Previous Periods — Carried Balance
                      </h4>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500">
                      <span>
                        {shownOlder.length} invoice
                        {shownOlder.length !== 1 ? "s" : ""}
                      </span>
                      <span className="font-bold font-mono text-red-500">
                        Balance: ${fmt(olderBalance)}
                      </span>
                    </div>
                  </div>
                  <InvoiceTable
                    rows={shownOlder}
                    emptyMsg="No older invoices"
                  />
                </div>
              )}
            </div>
          )}

          {/* ── LEDGER VIEW ── */}
          {viewMode === "ledger" && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              {renderLedgerView(custInvoices)}
            </div>
          )}

          {/* Grand total footer */}
          <div className="mt-4 bg-slate-900 rounded-xl px-6 py-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Customer Ledger Total · {selectedCust.name}
              </p>
              <p className="text-[9px] text-slate-600 mt-0.5 uppercase">
                All periods combined
              </p>
            </div>
            <div className="flex items-center gap-8 text-right">
              {[
                {
                  label: "Invoiced",
                  value: `$${fmt(custTotal)}`,
                  color: "text-white",
                },
                {
                  label: "Collected",
                  value: `$${fmt(custPaid)}`,
                  color: "text-green-400",
                },
                {
                  label: "Outstanding",
                  value: `$${fmt(custBalance)}`,
                  color: custBalance > 0 ? "text-red-400" : "text-slate-400",
                },
              ].map((s) => (
                <div key={s.label}>
                  <p className="text-[10px] text-slate-500 uppercase">
                    {s.label}
                  </p>
                  <p
                    className={`text-base font-extrabold font-mono ${s.color}`}
                  >
                    {s.value}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ══ Payment Modal ══ */}
      {paymentModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h4 className="font-extrabold text-slate-800">
                  Record Payment
                </h4>
                <p className="text-[10px] text-slate-400 uppercase font-bold mt-0.5 tracking-wider">
                  {paymentModal.serial_no} · {paymentModal.customer_name}
                </p>
              </div>
              <button
                onClick={() => setPaymentModal(null)}
                className="text-slate-400 hover:text-slate-700 transition-colors"
              >
                <X size={18} />
              </button>
            </div>
            <div className="bg-slate-900 mx-6 mt-4 rounded-xl px-4 py-3">
              <p className="text-[9px] font-bold text-blue-400 uppercase tracking-wider mb-2">
                IFRS Double-Entry · IAS 39 / IFRS 9
              </p>
              <div className="text-xs font-mono space-y-1">
                <div className="flex justify-between">
                  <span className="text-white">
                    DR{" "}
                    {payMethod === "bank_transfer"
                      ? "Bank Account"
                      : payMethod === "cheque"
                        ? "Cheques Clearing"
                        : payMethod === "mobile_money"
                          ? "Mobile Money Wallet"
                          : "Cash on Hand"}
                  </span>
                  <span className="text-green-400">
                    ${fmt(Number(payAmt) || 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 pl-4">
                    CR Accounts Receivable
                  </span>
                  <span className="text-blue-400">
                    ${fmt(Number(payAmt) || 0)}
                  </span>
                </div>
              </div>
            </div>
            <div className="px-6 py-4 space-y-3">
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Balance Due:{" "}
                  <span className="text-red-500 font-extrabold">
                    ${fmt(Number(paymentModal.balance_due))}
                  </span>
                </label>
                <input
                  type="number"
                  value={payAmt}
                  onChange={(e) => setPayAmt(e.target.value)}
                  placeholder="Enter payment amount"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-bold font-mono outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Payment Date
                </label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Payment Method
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="mobile_money">Mobile Money</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Reference / Cheque No.
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Optional..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Optional..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex gap-3">
              <button
                onClick={() => setPaymentModal(null)}
                className="flex-1 py-2.5 border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handlePayment}
                disabled={posting}
                className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-bold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
              >
                {posting ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : (
                  <Banknote size={14} />
                )}
                Post Payment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AgingTab({
  refresh,
  departmentId,
}: {
  refresh: number;
  departmentId: string;
}) {
  const authFetch = useAuthFetch();
  const [invoices, setInvoices] = useState<CreditInvoice[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (departmentId) params.set("department_id", departmentId);
    authFetch(
      `${API_BASE_URL}/api/credit-sales${
        params.toString() ? `?${params.toString()}` : ""
      }`,
    )
      .then((r) => r.json())
      .then(setInvoices)
      .catch(() => setInvoices([]))
      .finally(() => setLoading(false));
  }, [refresh, departmentId]);

  const today = toYMD(new Date());
  const open = invoices.filter(
    (i) => i.status !== "paid" && i.status !== "written_off",
  );

  // IFRS aging buckets — standard receivables aging schedule
  const buckets: AgingBucket[] = [
    {
      label: "Current",
      days: "Not yet due",
      amount: 0,
      count: 0,
      color: "bg-green-500",
    },
    {
      label: "1–30 days",
      days: "1–30 days",
      amount: 0,
      count: 0,
      color: "bg-yellow-400",
    },
    {
      label: "31–60 days",
      days: "31–60 days",
      amount: 0,
      count: 0,
      color: "bg-orange-400",
    },
    {
      label: "61–90 days",
      days: "61–90 days",
      amount: 0,
      count: 0,
      color: "bg-red-400",
    },
    {
      label: "91–180 days",
      days: "91–180 days",
      amount: 0,
      count: 0,
      color: "bg-red-600",
    },
    {
      label: "> 180 days",
      days: "> 180 days",
      amount: 0,
      count: 0,
      color: "bg-purple-600",
    },
  ];

  open.forEach((inv) => {
    const days = daysBetween(inv.due_date, today);
    const bal = Number(inv.balance_due);
    if (days <= 0) {
      buckets[0].amount += bal;
      buckets[0].count++;
    } else if (days <= 30) {
      buckets[1].amount += bal;
      buckets[1].count++;
    } else if (days <= 60) {
      buckets[2].amount += bal;
      buckets[2].count++;
    } else if (days <= 90) {
      buckets[3].amount += bal;
      buckets[3].count++;
    } else if (days <= 180) {
      buckets[4].amount += bal;
      buckets[4].count++;
    } else {
      buckets[5].amount += bal;
      buckets[5].count++;
    }
  });

  const totalAR = buckets.reduce((a, b) => a + b.amount, 0);

  // Customer-level aging
  const byCustomer: Record<
    string,
    { name: string; buckets: number[]; total: number }
  > = {};
  open.forEach((inv) => {
    const days = daysBetween(inv.due_date, today);
    const bal = Number(inv.balance_due);
    const name = inv.customer_name;
    if (!byCustomer[name])
      byCustomer[name] = { name, buckets: [0, 0, 0, 0, 0, 0], total: 0 };
    byCustomer[name].total += bal;
    if (days <= 0) byCustomer[name].buckets[0] += bal;
    else if (days <= 30) byCustomer[name].buckets[1] += bal;
    else if (days <= 60) byCustomer[name].buckets[2] += bal;
    else if (days <= 90) byCustomer[name].buckets[3] += bal;
    else if (days <= 180) byCustomer[name].buckets[4] += bal;
    else byCustomer[name].buckets[5] += bal;
  });

  return (
    <div>
      <div className="mb-5 flex items-center gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-800">
            Accounts Receivable Aging Schedule
          </h3>
          <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mt-0.5">
            IAS 37 · IFRS 9 · ECL Provisioning Basis · As of {today}
          </p>
        </div>
      </div>

      {/* Bucket cards */}
      <div className="grid grid-cols-6 gap-3 mb-6">
        {buckets.map((b, i) => (
          <div
            key={i}
            className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
          >
            <div className={`h-1.5 ${b.color}`} />
            <div className="p-3.5">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                {b.label}
              </p>
              <p className="text-lg font-extrabold text-slate-800 font-mono mt-1">
                ${fmt(b.amount)}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {b.count} invoice{b.count !== 1 ? "s" : ""}
              </p>
              <div className="mt-2 bg-slate-100 rounded-full h-1 overflow-hidden">
                <div
                  className={`h-full ${b.color} rounded-full`}
                  style={{
                    width: `${totalAR > 0 ? (b.amount / totalAR) * 100 : 0}%`,
                  }}
                />
              </div>
              <p className="text-[10px] text-slate-400 mt-1 text-right">
                {totalAR > 0 ? ((b.amount / totalAR) * 100).toFixed(1) : "0"}%
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* IFRS 9 ECL Provision estimate */}
      <div className="bg-slate-900 rounded-xl p-5 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <BookOpen size={14} className="text-blue-400" />
          <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">
            IFRS 9 — Expected Credit Loss (ECL) Provision Estimate
          </p>
        </div>
        <table className="w-full text-xs font-mono">
          <thead>
            <tr className="text-slate-500 border-b border-slate-700">
              <th className="pb-2 text-left font-bold uppercase text-[9px]">
                Aging Bucket
              </th>
              <th className="pb-2 text-right font-bold uppercase text-[9px]">
                Gross AR
              </th>
              <th className="pb-2 text-right font-bold uppercase text-[9px]">
                ECL Rate
              </th>
              <th className="pb-2 text-right font-bold uppercase text-[9px]">
                Provision
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {[
              {
                label: "Current (not yet due)",
                amt: buckets[0].amount,
                rate: 0.5,
              },
              { label: "1–30 days overdue", amt: buckets[1].amount, rate: 2 },
              { label: "31–60 days overdue", amt: buckets[2].amount, rate: 5 },
              { label: "61–90 days overdue", amt: buckets[3].amount, rate: 15 },
              {
                label: "91–180 days overdue",
                amt: buckets[4].amount,
                rate: 30,
              },
              { label: "> 180 days overdue", amt: buckets[5].amount, rate: 75 },
            ].map((row, i) => (
              <tr key={i}>
                <td className="py-1.5 text-slate-300">{row.label}</td>
                <td className="py-1.5 text-right text-white">
                  ${fmt(row.amt)}
                </td>
                <td className="py-1.5 text-right text-yellow-400">
                  {row.rate}%
                </td>
                <td className="py-1.5 text-right text-red-400">
                  ${fmt((row.amt * row.rate) / 100)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-600">
            <tr>
              <td className="pt-2 text-slate-400 font-bold uppercase text-[9px]">
                Total ECL Provision Required
              </td>
              <td className="pt-2 text-right text-white font-bold">
                ${fmt(totalAR)}
              </td>
              <td />
              <td className="pt-2 text-right text-red-400 font-bold">
                $
                {fmt(
                  [0.5, 2, 5, 15, 30, 75].reduce(
                    (a, rate, i) => a + (buckets[i].amount * rate) / 100,
                    0,
                  ),
                )}
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="text-[9px] text-slate-600 mt-3 uppercase tracking-wider">
          ECL rates are estimates. Review and adjust per your historical loss
          data per IFRS 9 paragraph 5.5.
        </p>
      </div>

      {/* Customer aging table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h4 className="font-bold text-slate-700 text-sm">
            Customer Aging Detail
          </h4>
          <span className="text-[10px] text-slate-400 font-bold uppercase">
            {Object.keys(byCustomer).length} customers
          </span>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[900px]">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Customer
                  </th>
                  {buckets.map((b) => (
                    <th
                      key={b.label}
                      className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-right"
                    >
                      {b.label}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-right">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Object.values(byCustomer)
                  .sort((a, b) => b.total - a.total)
                  .map((cust) => (
                    <tr
                      key={cust.name}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="px-4 py-3 text-xs font-bold text-slate-800 capitalize">
                        {cust.name}
                      </td>
                      {cust.buckets.map((amt, i) => (
                        <td
                          key={i}
                          className={`px-4 py-3 text-right text-xs font-mono font-bold ${amt > 0 ? (i === 0 ? "text-slate-700" : i <= 2 ? "text-orange-500" : "text-red-500") : "text-slate-300"}`}
                        >
                          {amt > 0 ? `$${fmt(amt)}` : "—"}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right text-xs font-extrabold font-mono text-blue-600">
                        ${fmt(cust.total)}
                      </td>
                    </tr>
                  ))}
              </tbody>
              <tfoot className="bg-slate-50 border-t-2 border-slate-200">
                <tr>
                  <td className="px-4 py-3 text-xs font-bold text-slate-600 uppercase">
                    Totals
                  </td>
                  {buckets.map((b, i) => (
                    <td
                      key={i}
                      className="px-4 py-3 text-right text-xs font-extrabold font-mono text-slate-800"
                    >
                      ${fmt(b.amount)}
                    </td>
                  ))}
                  <td className="px-4 py-3 text-right text-sm font-extrabold font-mono text-blue-600">
                    ${fmt(totalAR)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TAB: JOURNAL LEDGER
// ═══════════════════════════════════════════════════════════════════
function JournalTab({
  refresh,
  departmentId,
}: {
  refresh: number;
  departmentId: string;
}) {
  const authFetch = useAuthFetch();
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState("all");

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ module: "credit" });
    if (departmentId) params.set("department_id", departmentId);
    authFetch(`${API_BASE_URL}/api/journal-entries?${params.toString()}`)
      .then((r) => r.json())
      .then(setEntries)
      .catch(() => setEntries([]))
      .finally(() => setLoading(false));
  }, [refresh, departmentId]);

  const filtered = entries.filter(
    (e) => typeFilter === "all" || e.entry_type === typeFilter,
  );
  const totalDebits = filtered.reduce((a, e) => a + Number(e.amount), 0);

  const TYPE_COLORS: Record<string, string> = {
    sale: "bg-blue-100 text-blue-700",
    receipt: "bg-green-100 text-green-700",
    writeoff: "bg-purple-100 text-purple-700",
    discount: "bg-orange-100 text-orange-700",
  };

  return (
    <div>
      <div className="mb-5">
        <h3 className="text-base font-extrabold text-slate-800">
          General Journal — Credit Module
        </h3>
        <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mt-0.5">
          IAS 1 · All double-entry postings in date order
        </p>
      </div>

      <div className="flex gap-1.5 mb-4">
        {["all", "sale", "receipt", "writeoff", "discount"].map((f) => (
          <button
            key={f}
            onClick={() => setTypeFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase transition-colors
              ${typeFilter === f ? "bg-blue-600 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}
          >
            {f}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-14">
            <div className="w-7 h-7 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-slate-300">
            <BookOpen size={36} strokeWidth={1} />
            <p className="mt-2 text-sm font-semibold text-slate-400">
              No journal entries yet
            </p>
            <p className="text-xs text-slate-300 mt-1">
              Entries are auto-posted when invoices and payments are recorded
            </p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                {[
                  "Date",
                  "Reference",
                  "Description",
                  "Type",
                  "Debit Account",
                  "Credit Account",
                  "Amount",
                ].map((h, i) => (
                  <th
                    key={i}
                    className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {e.entry_date?.slice(0, 10)}
                  </td>
                  <td className="px-4 py-3 text-xs font-bold font-mono text-blue-600">
                    {e.reference}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700 max-w-[180px] truncate">
                    {e.description}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${TYPE_COLORS[e.entry_type] || "bg-slate-100 text-slate-600"}`}
                    >
                      {e.entry_type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                    {e.debit_account}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-500">
                    {e.credit_account}
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-extrabold font-mono text-slate-800">
                    ${fmt(Number(e.amount))}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 border-t-2 border-slate-200">
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-3 text-xs font-bold text-slate-500 uppercase"
                >
                  Total posted · {filtered.length} entries · Debits = Credits
                  (balanced)
                </td>
                <td className="px-4 py-3 text-right text-sm font-extrabold font-mono text-slate-800">
                  ${fmt(totalDebits)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// ROOT COMPONENT
// ═══════════════════════════════════════════════════════════════════
type Tab = "new-invoice" | "returns" | "receivables" | "aging" | "journal";

export default function CreditSales() {
  const { isManagement } = useAuth();
  const { canAccess } = useSettings();
  const departmentFilter = useDepartmentFilter({ types: ["selling", "store"] });
  const [activeTab, setActiveTab] = useState<Tab>("new-invoice");
  const [refreshKey, setRefreshKey] = useState(0);
  const canPostReturns = canAccess("sales_returns");

  const refresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    if (!canPostReturns && activeTab === "returns") setActiveTab("new-invoice");
  }, [activeTab, canPostReturns]);

  const tabs: { id: Tab; label: string; icon: any; sub: string }[] = [
    {
      id: "new-invoice",
      label: "New Invoice",
      icon: FileText,
      sub: "IFRS 15 entry",
    },
    ...(canPostReturns
      ? [
          {
            id: "returns" as Tab,
            label: "Returns",
            icon: Undo2,
            sub: "Credit notes",
          },
        ]
      : []),
    {
      id: "receivables",
      label: "Receivables",
      icon: CreditCard,
      sub: "Invoices",
    },
  ];

  return (
    <div className="pt-4 px-8 pb-10 bg-slate-50 min-h-screen font-sans">
      {/* Header */}
      <div className="mb-6">
        <h2 className="text-3xl font-extrabold text-slate-800 tracking-tight leading-none">
          Credit Sales
        </h2>
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
          XISAABTA DEYNTA · ACCOUNTS RECEIVABLE · IFRS 15 / IFRS 9 / IAS 1
          COMPLIANT
        </p>
      </div>

      {/* Tab bar */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200 shadow-sm w-fit">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2.5 px-4 py-2.5 rounded-lg transition-all
                  ${isActive ? "bg-blue-600 text-white shadow-md" : "text-slate-600 hover:bg-slate-50"}`}
              >
                <Icon size={14} />
                <div className="text-left">
                  <p
                    className={`text-xs font-extrabold leading-none ${isActive ? "text-white" : "text-slate-700"}`}
                  >
                    {tab.label}
                  </p>
                  <p
                    className={`text-[9px] font-medium uppercase tracking-wider mt-0.5 ${isActive ? "text-blue-200" : "text-slate-400"}`}
                  >
                    {tab.sub}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
        {departmentFilter.enabled && (
          <DepartmentFilter
            departments={departmentFilter.departments}
            value={departmentFilter.value}
            onChange={departmentFilter.setValue}
            allLabel="All Selling Departments"
          />
        )}
      </div>

      {/* Active section */}
      {activeTab === "new-invoice" && (
        <NewInvoiceTab
          onSaved={refresh}
          departmentId={departmentFilter.queryValue}
        />
      )}
      {activeTab === "returns" && (
        <CreditReturnsTab
          refresh={refreshKey}
          departmentId={departmentFilter.queryValue}
          showDepartment={isManagement}
          onSaved={refresh}
        />
      )}
      {activeTab === "receivables" && (
        <ReceivablesTab
          refresh={refreshKey}
          departmentId={departmentFilter.queryValue}
        />
      )}
      {activeTab === "aging" && (
        <AgingTab refresh={refreshKey} departmentId={departmentFilter.queryValue} />
      )}
      {activeTab === "journal" && (
        <JournalTab refresh={refreshKey} departmentId={departmentFilter.queryValue} />
      )}
    </div>
  );
}
