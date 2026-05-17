import React, { useState, useEffect, useRef } from "react";
import {
  Plus,
  Search,
  Trash2,
  ShoppingCart,
  User,
  Truck,
  Percent,
  AlertTriangle,
  FileText,
  Clock,
  CheckCircle,
  RotateCcw,
  Save,
  XCircle,
  RefreshCw,
  Printer,
  ChevronRight,
} from "lucide-react";
import API_BASE_URL from "./../config";
import { useAuth, useAuthFetch } from "../AuthContext";
import { useSettings } from "../SettingsContext";
import { useToast } from "../components/ToastProvider";
import { printCashSaleInvoice } from "../printing";
import {
  DepartmentBadge,
  DepartmentFilter,
  useDepartmentFilter,
} from "../components/DepartmentFilter";

// =====================
// Type Definitions
// =====================

interface Row {
  part_id: number | null;
  part_name: string;
  quantity: number;
  selling_price: number;
  cost_price: number;
  stock_quantity?: number;
}

interface CashSaleItem {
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

interface CashSaleRecord {
  id: number;
  serial_no: string;
  customer_name: string;
  subtotal?: number;
  total_amount?: number;
  final_total: number;
  net_total?: number;
  discount_amount?: number;
  delivery_fee?: number;
  tax_amount?: number;
  returned_amount?: number;
  sale_date: string;
  status: "paid" | "draft" | "unpaid" | "returned" | "partially_returned";
  payment_method?: string;
  payment_method_name?: string;
  payment_reference?: string;
  cashier_approved_at?: string;
  cashier_approved_by_name?: string;
  draft_origin?: boolean;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  items?: CashSaleItem[];
}

const fmt = (n: number | string) =>
  Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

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

function StatusBadge({ status }: { status: string }) {
  const classes: Record<string, string> = {
    paid: "bg-green-100 text-green-700",
    partially_returned: "bg-amber-100 text-amber-700",
    draft: "bg-blue-100 text-blue-700",
    unpaid: "bg-red-100 text-red-700",
    returned: "bg-slate-100 text-slate-600",
  };
  return (
    <span
      className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
        classes[status] || "bg-slate-100 text-slate-600"
      }`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

function CashSaleDetails({ sale }: { sale: CashSaleRecord }) {
  const items = sale.items || [];
  return (
    <div className="space-y-3 px-5 py-4">
      <div className="grid gap-3 md:grid-cols-4">
        <div>
          <p className="text-[10px] font-bold uppercase text-slate-400">
            Document Ref
          </p>
          <p className="font-mono text-xs font-extrabold text-slate-800">
            {sale.serial_no}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase text-slate-400">
            Payment Ref
          </p>
          <p className="font-mono text-xs font-extrabold text-slate-800">
            {sale.payment_reference || "Not recorded"}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase text-slate-400">
            Payment Method
          </p>
          <p className="text-xs font-extrabold text-slate-800">
            {sale.payment_method_name || sale.payment_method || "Pending"}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase text-slate-400">
            Net Total
          </p>
          <p className="font-mono text-xs font-extrabold text-blue-600">
            ${fmt(sale.net_total ?? sale.final_total)}
          </p>
        </div>
      </div>
      {items.length > 0 ? (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-400">
              <th className="pb-2 text-left font-extrabold">Item</th>
              <th className="pb-2 text-right font-extrabold">Qty</th>
              <th className="pb-2 text-right font-extrabold">Unit</th>
              <th className="pb-2 text-right font-extrabold">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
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
          No line items recorded for this document.
        </p>
      )}
    </div>
  );
}

export default function CashSales() {
  const authFetch = useAuthFetch();
  const toast = useToast();
  const { isManagement } = useAuth();
  const { canAccess } = useSettings();
  const departmentFilter = useDepartmentFilter({ types: ["selling", "store"] });
  const canPostReturns = canAccess("sales_returns");
  // =====================
  // State Management
  // =====================
  const [customerName, setCustomerName] = useState("");
  const [rows, setRows] = useState<Row[]>([
    {
      part_id: null,
      part_name: "",
      quantity: 1,
      selling_price: 0,
      cost_price: 0,
    },
  ]);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState<number | null>(
    null,
  );
  const [discount, setDiscount] = useState(0);
  const [delivery, setDelivery] = useState(0);
  const [taxRate, setTaxRate] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [serialNumber, setSerialNumber] = useState("");
  const [serialEditable, setSerialEditable] = useState(false);
  const [serialMode, setSerialMode] = useState<"auto" | "book">("auto");
  const [serialDepartment, setSerialDepartment] = useState("");
  const [activeView, setActiveView] = useState<
    "new" | "sales" | "drafts" | "returns"
  >("new");
  const [refreshKey, setRefreshKey] = useState(0);
  const [savingMode, setSavingMode] = useState<"sale" | "draft" | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!canPostReturns && activeView === "returns") setActiveView("new");
  }, [activeView, canPostReturns]);

  // Initial load
  useEffect(() => {
    fetchNextSerial();
  }, [departmentFilter.queryValue]);

  // =====================
  // Calculations
  // =====================
  const subtotal = rows.reduce(
    (acc, row) => acc + row.selling_price * row.quantity,
    0,
  );
  const taxAmount = subtotal * taxRate;
  const grandTotal = subtotal - discount + Number(delivery) + taxAmount;
  const hasLoss = rows.some(
    (row) => row.part_id && row.selling_price < row.cost_price,
  );

  // =====================
  // Updated Serial Logic
  // =====================
  const fetchNextSerial = async () => {
    try {
      const params = new URLSearchParams();
      if (departmentFilter.queryValue) {
        params.set("department_id", departmentFilter.queryValue);
      }
      const res = await authFetch(
        `${API_BASE_URL}/api/next-serial${params.toString() ? `?${params}` : ""}`,
      );

      // Check if server is returning HTML instead of JSON[cite: 3, 4]
      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        console.error("Server returned non-JSON response. Check API_BASE_URL.");
        setSerialNumber("CSH-URL-ERROR");
        return;
      }

      const data = await res.json();
      setSerialMode(data.mode === "book" ? "book" : "auto");
      setSerialEditable(Boolean(data.editable));
      setSerialDepartment(data.department_name || "");
      setSerialNumber(data.serial || "");
    } catch (err) {
      console.error("Failed to fetch serial:", err);
      setSerialEditable(false);
      setSerialMode("auto");
      setSerialNumber("CSH-ERROR-CHECK-SERVER");
    }
  };

  const resetSaleForm = () => {
    setRows([
      {
        part_id: null,
        part_name: "",
        quantity: 1,
        selling_price: 0,
        cost_price: 0,
      },
    ]);
    setCustomerName("");
    setDiscount(0);
    setDelivery(0);
    setTaxRate(0);
    fetchNextSerial();
    setRefreshKey((k) => k + 1);
  };

  const saveCashSale = async (draft: boolean) => {
    if (savingRef.current) return;
    if (rows.every((r) => !r.part_id) || hasLoss) return;
    if (serialEditable && !serialNumber.trim()) {
      toast.warning("Enter the book invoice number before saving.");
      return;
    }
    savingRef.current = true;
    setSavingMode(draft ? "draft" : "sale");

    const salePayload = {
      serial_no: serialNumber,
      customer_name: customerName || "Cash Customer",
      items: rows.filter((r) => r.part_id),
      final_total: grandTotal,
      discount_amount: discount || 0,
      delivery_fee: delivery || 0,
      tax_rate: taxRate,
      status: draft ? "draft" : "unpaid",
      is_draft: draft,
      department_id: departmentFilter.queryValue || undefined,
    };

    try {
      const response = await authFetch(`${API_BASE_URL}/api/cash-sales`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(salePayload),
      });

      if (response.ok) {
        const data = await response.json();
        toast.success(
          `${draft ? "Draft" : "Sale"} ${data.serial || serialNumber} recorded. ${
            draft ? "" : "Status: waiting for cashier payment approval. "
          }Backend total: $${Number(data.totals?.total ?? grandTotal).toFixed(2)}.`,
          draft ? "Draft saved" : "Cash sale recorded",
        );

        resetSaleForm();
      } else {
        const error = await response.json().catch(() => ({}));
        toast.error(error.error || "Failed to record cash sale.");
      }
    } catch (err) {
      console.error("Recording Error:", err);
      toast.error("Connection failed. Check that the server is running.");
    } finally {
      savingRef.current = false;
      setSavingMode(null);
    }
  };

  const handleCompleteSale = () => saveCashSale(false);
  const handleDraftSale = () => saveCashSale(true);
  const blockedBySerial = serialEditable && !serialNumber.trim();
  const blockedByDept =
    departmentFilter.enabled && departmentFilter.value === "all";
  const isSaving = Boolean(savingMode);

  // =====================
  // Search & Row Management
  // =====================
  const qtyRefs = useRef<(HTMLInputElement | null)[]>([]);
  const priceRefs = useRef<(HTMLInputElement | null)[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const addRow = () => {
    const lastRow = rows[rows.length - 1];
    if (lastRow.part_id) {
      setRows([
        ...rows,
        {
          part_id: null,
          part_name: "",
          quantity: 1,
          selling_price: 0,
          cost_price: 0,
        },
      ]);
    }
  };

  const handleItemSearch = async (index: number, term: string) => {
    const newRows = [...rows];
    newRows[index].part_name = term;
    newRows[index].part_id = null;
    setRows(newRows);
    setActiveSearchIndex(index);
    setSelectedIndex(-1);

    const cleanTerm = term.trim();

    if (cleanTerm.length > 1 || cleanTerm === "*" || cleanTerm === "%") {
      try {
        const params = new URLSearchParams({ query: cleanTerm });
        if (departmentFilter.queryValue) {
          params.set("department_id", departmentFilter.queryValue);
        }
        const res = await authFetch(
          `${API_BASE_URL}/api/inventory/search-for-sale?${params.toString()}`,
        );
        if (!res.ok) throw new Error("Search failed");
        const data = await res.json();
        setSearchResults(data);
      } catch (err) {
        console.error("Sales Search error:", err);
      }
    } else {
      setSearchResults([]);
    }
  };

  const selectItem = (rowIndex: number, item: any) => {
    const newRows = [...rows];
    newRows[rowIndex] = {
      ...newRows[rowIndex],
      part_id: item.id,
      part_name: item.part_name,
      selling_price: Number(item.selling_price),
      cost_price: Number(item.cost_price),
      quantity: 1,
    };
    setRows(newRows);
    setSearchResults([]);
    setSelectedIndex(-1);
    setActiveSearchIndex(null);
    setTimeout(() => qtyRefs.current[rowIndex]?.focus(), 10);
  };

  const handleKeyDown = (e: React.KeyboardEvent, rowIndex: number) => {
    if (searchResults.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          prev < searchResults.length - 1 ? prev + 1 : prev,
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : prev));
      } else if (e.key === "Enter" && selectedIndex >= 0) {
        e.preventDefault();
        selectItem(rowIndex, searchResults[selectedIndex]);
      }
    }
    if (e.key === "Escape") setActiveSearchIndex(null);
  };

  const handleClearRow = (index: number) => {
    if (index === 0 && rows.length === 1) {
      setRows([
        {
          part_id: null,
          part_name: "",
          quantity: 1,
          selling_price: 0,
          cost_price: 0,
        },
      ]);
      return;
    }
    setRows(rows.filter((_, i) => i !== index));
  };

  return (
    <div className="pt-4 px-8 pb-24 bg-slate-50 min-h-screen font-sans">
      <div className="mb-3">
        <h2 className="text-3xl font-extrabold text-slate-800 tracking-tight leading-none">
          Cash Sales
        </h2>
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
          IIBKA NAQADKA AH &nbsp;·&nbsp; {serialNumber}
        </p>
      </div>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-fit gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
          {[
            { id: "new", label: "New Sale", icon: ShoppingCart },
            { id: "sales", label: "Cash Sales", icon: CheckCircle },
            { id: "drafts", label: "Drafts", icon: FileText },
            ...(canPostReturns
              ? [{ id: "returns", label: "Returns", icon: RotateCcw }]
              : []),
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveView(tab.id as typeof activeView)}
                className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-extrabold transition-colors ${
                  active
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon size={15} /> {tab.label}
              </button>
            );
          })}
        </div>
        {departmentFilter.enabled && (
          <DepartmentFilter
            departments={departmentFilter.departments}
            value={departmentFilter.value}
            onChange={departmentFilter.setValue}
            allowAll={false}
          />
        )}
        {departmentFilter.enabled && departmentFilter.value === "all" && (
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600">
            ⚠ Select a department to continue
          </p>
        )}
      </div>

      {activeView === "new" && (
        <>
          <div className="mb-4 grid gap-4 md:grid-cols-[minmax(280px,420px)_1fr]">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Invoice Number
                </p>
                <span
                  className={`rounded-full px-2 py-1 text-[10px] font-extrabold uppercase ${
                    serialMode === "book"
                      ? "bg-amber-100 text-amber-700"
                      : "bg-blue-100 text-blue-700"
                  }`}
                >
                  {serialMode === "book" ? "Book invoice" : "Auto"}
                </span>
              </div>
              {serialEditable ? (
                <input
                  value={serialNumber}
                  onChange={(event) =>
                    setSerialNumber(event.target.value.toUpperCase())
                  }
                  placeholder="Enter book invoice number"
                  className="h-11 w-full rounded-lg border border-amber-200 bg-amber-50 px-3 font-mono text-sm font-extrabold text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100"
                />
              ) : (
                <p className="font-mono text-lg font-extrabold text-blue-600">
                  {serialNumber}
                </p>
              )}
              <p className="mt-2 text-[10px] font-bold uppercase text-slate-400">
                {serialDepartment || "Selected department"} controls this
                sequence
              </p>
            </div>
          </div>
          <div className="mb-4 bg-white px-6 py-2 rounded-xl border border-slate-200 shadow-sm flex items-center gap-4">
            <div className="bg-slate-50 p-1.5 rounded-lg">
              <User size={18} className="text-slate-400" />
            </div>
            <div className="flex-1">
              <p className="text-[9px] font-bold text-slate-400 uppercase tracking-tight">
                Customer Details
              </p>
              <input
                type="text"
                value={customerName}
                placeholder="Customer (Optional)"
                className="w-full outline-none text-sm font-semibold text-slate-700 bg-transparent capitalize placeholder:text-slate-300"
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-4 mb-8">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs text-slate-500 uppercase font-bold tracking-wider text-[10px]">
                Items in Cart
              </p>
              <p className="text-xl font-bold text-slate-800">
                {rows.filter((r) => r.part_id).length}
              </p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs text-slate-500 uppercase font-bold tracking-wider text-[10px]">
                Subtotal
              </p>
              <p className="text-xl font-bold text-slate-800 font-mono">
                ${subtotal.toFixed(2)}
              </p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-blue-500">
              <p className="text-xs text-slate-500 uppercase font-bold tracking-wider text-[10px]">
                Grand Total
              </p>
              <p className="text-xl font-bold text-blue-600 font-mono">
                ${grandTotal.toFixed(2)}
              </p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-xs text-slate-500 uppercase font-bold tracking-wider text-[10px]">
                Profit Status
              </p>
              <p
                className={`text-xl font-bold ${hasLoss ? "text-red-500" : "text-green-600"}`}
              >
                {hasLoss ? "Loss Warning" : "Healthy"}
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-visible">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase">
                    Part Description
                  </th>
                  <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase text-center">
                    Qty
                  </th>
                  <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase text-center">
                    Price
                  </th>
                  <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase text-right">
                    Subtotal
                  </th>
                  <th className="px-6 py-4 w-16"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, index) => (
                  <tr
                    key={index}
                    className="hover:bg-blue-50/30 transition-colors"
                  >
                    <td className="px-6 py-4 relative">
                      <div className="relative">
                        <Search
                          className="absolute left-3 top-2.5 text-slate-400"
                          size={16}
                        />
                        <input
                          type="text"
                          value={row.part_name}
                          autoComplete="off"
                          onKeyDown={(e) => handleKeyDown(e, index)}
                          onChange={(e) =>
                            handleItemSearch(index, e.target.value)
                          }
                          onFocus={() =>
                            row.part_name.length > 1 &&
                            setActiveSearchIndex(index)
                          }
                          onBlur={() =>
                            setTimeout(() => setActiveSearchIndex(null), 200)
                          }
                          placeholder="Search item name or part number..."
                          className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm uppercase font-semibold outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        {activeSearchIndex === index &&
                          searchResults.length > 0 && (
                            <div
                              ref={dropdownRef}
                              onMouseDown={(e) => e.preventDefault()}
                              className="absolute z-[100] left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-lg max-h-60 overflow-y-auto"
                            >
                              {searchResults.map((item, i) => (
                                <div
                                  key={item.id}
                                  onMouseEnter={() => setSelectedIndex(i)}
                                  onClick={() => selectItem(index, item)}
                                  className={`px-4 py-3 cursor-pointer border-b border-slate-50 last:border-none flex justify-between items-center transition-colors ${selectedIndex === i ? "bg-blue-600 text-white" : "hover:bg-blue-50 text-slate-800"}`}
                                >
                                  <div className="flex-1">
                                    <div
                                      className={`text-sm font-bold uppercase ${selectedIndex === i ? "text-white" : "text-slate-800"}`}
                                    >
                                      {item.part_name}
                                    </div>
                                    <div
                                      className={`text-[10px] font-bold ${selectedIndex === i ? "text-blue-100" : "text-slate-400"}`}
                                    >
                                      {[
                                        item.part_number
                                          ? `PN: ${item.part_number}`
                                          : null,
                                        item.brand,
                                      ]
                                        .filter(Boolean)
                                        .join(" / ") || `ID: ${item.id}`}
                                    </div>
                                    <div
                                      className={`text-[10px] font-bold ${selectedIndex === i ? "text-blue-100" : "text-slate-400"}`}
                                    >
                                      STOCK: {item.quantity} PCS
                                    </div>
                                  </div>
                                  <div
                                    className={`text-sm font-mono font-bold ${selectedIndex === i ? "text-white" : "text-blue-600"}`}
                                  >
                                    ${Number(item.selling_price).toFixed(2)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <input
                        ref={(el) => {
                          qtyRefs.current[index] = el;
                        }}
                        type="number"
                        value={row.quantity}
                        onChange={(e) => {
                          const newRows = [...rows];
                          newRows[index].quantity = Number(e.target.value);
                          setRows(newRows);
                        }}
                        className="w-16 p-2 bg-white border border-slate-200 rounded text-center font-bold outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div
                        className={`flex items-center gap-1 p-2 rounded border ${row.part_id && row.selling_price < row.cost_price ? "bg-red-50 border-red-300" : "bg-white border-slate-200"}`}
                      >
                        <span className="text-slate-400 text-xs">$</span>
                        <input
                          ref={(el) => {
                            priceRefs.current[index] = el;
                          }}
                          type="number"
                          value={row.selling_price}
                          onChange={(e) => {
                            const newRows = [...rows];
                            newRows[index].selling_price = Number(
                              e.target.value,
                            );
                            setRows(newRows);
                          }}
                          className="w-20 outline-none font-mono font-bold text-slate-700 bg-transparent focus:ring-2 focus:ring-blue-500 rounded px-1"
                        />
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right text-sm font-bold text-slate-800 font-mono">
                      ${(row.selling_price * row.quantity).toFixed(2)}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <button
                        onClick={() => handleClearRow(index)}
                        className="text-slate-400 hover:text-red-500 transition-colors"
                      >
                        <Trash2 size={18} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              onClick={addRow}
              className="w-full py-4 bg-slate-50 text-slate-500 hover:text-blue-600 hover:bg-blue-50 border-t border-slate-200 transition-all flex items-center justify-center gap-2 font-bold text-sm"
            >
              <Plus size={18} /> ADD LINE ITEM
            </button>
          </div>

          <div className="sticky bottom-0 z-20 mt-8 flex justify-between items-start gap-8 bg-slate-50/95 py-4 backdrop-blur border-t border-slate-200">
            <div className="flex-1 grid grid-cols-3 gap-4">
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <div className="flex items-center gap-2 text-slate-400 mb-2">
                  <Percent size={14} />
                  <span className="text-[10px] font-bold uppercase">
                    Discount
                  </span>
                </div>
                <input
                  type="number"
                  className="w-full text-lg font-bold outline-none"
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  placeholder="0.00"
                />
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <div className="flex items-center gap-2 text-slate-400 mb-2">
                  <Truck size={14} />
                  <span className="text-[10px] font-bold uppercase">
                    Delivery
                  </span>
                </div>
                <input
                  type="number"
                  className="w-full text-lg font-bold outline-none"
                  onChange={(e) => setDelivery(Number(e.target.value))}
                  placeholder="0.00"
                />
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <div className="flex items-center gap-2 text-slate-400 mb-2">
                  <AlertTriangle size={14} />
                  <span className="text-[10px] font-bold uppercase">
                    Tax (%)
                  </span>
                </div>
                <input
                  type="number"
                  className="w-full text-lg font-bold outline-none"
                  onChange={(e) => setTaxRate(Number(e.target.value) / 100)}
                  placeholder="0"
                />
              </div>
            </div>

            <div className="w-80 space-y-4">
              {hasLoss && (
                <div className="bg-red-50 border border-red-200 text-red-600 p-4 rounded-xl flex items-center gap-3 animate-pulse">
                  <AlertTriangle size={20} />
                  <div className="text-xs font-bold leading-tight uppercase">
                    Critical: Selling below cost price!
                  </div>
                </div>
              )}
              <button
                onClick={handleCompleteSale}
                disabled={
                  hasLoss ||
                  isSaving ||
                  rows.every((r) => !r.part_id) ||
                  blockedBySerial ||
                  blockedByDept
                }
                className={`w-full py-4 rounded-xl font-bold shadow-lg transition-all flex items-center justify-center gap-2 ${hasLoss || isSaving || rows.every((r) => !r.part_id) || blockedBySerial || blockedByDept ? "bg-slate-300 text-slate-500 cursor-not-allowed" : "bg-blue-600 text-white hover:bg-blue-700"}`}
              >
                {savingMode === "sale" ? (
                  <>
                    <RefreshCw size={18} className="animate-spin" /> SENDING
                  </>
                ) : (
                  <>
                    <ShoppingCart size={20} /> SEND TO CASHIER
                  </>
                )}
              </button>
              <button
                onClick={handleDraftSale}
                disabled={
                  hasLoss ||
                  isSaving ||
                  rows.every((r) => !r.part_id) ||
                  blockedBySerial ||
                  blockedByDept
                }
                className={`w-full py-3 rounded-xl font-bold shadow-sm transition-all flex items-center justify-center gap-2 ${hasLoss || isSaving || rows.every((r) => !r.part_id) || blockedBySerial || blockedByDept ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-white text-blue-600 border border-blue-200 hover:bg-blue-50"}`}
              >
                {savingMode === "draft" ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" /> SAVING
                  </>
                ) : (
                  <>
                    <Save size={18} /> DRAFT
                  </>
                )}
              </button>
            </div>
          </div>
        </>
      )}

      {activeView === "sales" && (
        <SessionCashSalesPanel
          refreshKey={refreshKey}
          departmentId={departmentFilter.queryValue}
          showDepartment={isManagement}
        />
      )}

      {activeView === "drafts" && (
        <DraftCashSalesPanel
          refreshKey={refreshKey}
          departmentId={departmentFilter.queryValue}
          showDepartment={isManagement}
          onChanged={() => setRefreshKey((k) => k + 1)}
        />
      )}

      {activeView === "returns" && (
        <CashReturnsPanel
          refreshKey={refreshKey}
          departmentId={departmentFilter.queryValue}
          showDepartment={isManagement}
          onChanged={() => setRefreshKey((k) => k + 1)}
        />
      )}
    </div>
  );
}

function DraftCashSalesPanel({
  refreshKey,
  departmentId,
  showDepartment,
  onChanged,
}: {
  refreshKey: number;
  departmentId: string;
  showDepartment: boolean;
  onChanged: () => void;
}) {
  const authFetch = useAuthFetch();
  const { settings, canAccess } = useSettings();
  const toast = useToast();
  const canPostReturns = canAccess("sales_returns");
  const [sales, setSales] = useState<CashSaleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [postingId, setPostingId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const postingRef = useRef(false);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ status: "draft" });
    if (departmentId) params.set("department_id", departmentId);
    authFetch(`${API_BASE_URL}/api/cash-sales?${params.toString()}`)
      .then((r) => r.json())
      .then((rows) => setSales(Array.isArray(rows) ? rows : []))
      .catch(() => setSales([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [refreshKey, departmentId]);

  const postAction = async (
    sale: CashSaleRecord,
    action: "unpaid" | "return",
  ) => {
    if (postingRef.current) return;
    if (action === "return" && !canPostReturns) {
      toast.error("You do not have permission to return cash sales.");
      return;
    }
    const label =
      action === "unpaid" ? "send this draft to cashier" : "return this draft";
    postingRef.current = true;
    setPostingId(sale.id);
    if (!window.confirm(`Are you sure you want to ${label}?`)) {
      postingRef.current = false;
      setPostingId(null);
      return;
    }
    try {
      const path =
        action === "return"
          ? `${API_BASE_URL}/api/cash-sales/${sale.id}/return`
          : `${API_BASE_URL}/api/cash-sales/${sale.id}/unpaid`;
      const res = await authFetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body:
          action === "return"
            ? JSON.stringify({ full_return: true, notes: "Draft returned" })
            : JSON.stringify({}),
      });
      const data = await readApiJson(res);
      if (!res.ok) throw new Error(data.error || "Action failed");
      toast.success(
        action === "unpaid"
          ? "Draft sent to cashier as unpaid."
          : "Draft returned.",
      );
      onChanged();
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      postingRef.current = false;
      setPostingId(null);
    }
  };

  const draftTotal = sales.reduce(
    (sum, sale) => sum + Number(sale.final_total || 0),
    0,
  );
  const awaitingCashierCount = sales.filter(
    (sale) => sale.status === "unpaid",
  ).length;
  const unpaidTotal = sales
    .filter((sale) => sale.status === "unpaid")
    .reduce((sum, sale) => sum + Number(sale.final_total || 0), 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Draft Documents
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-800">
            {sales.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Draft Total
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-blue-600">
            ${fmt(draftTotal)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Awaiting Cashier
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-600">
            {awaitingCashierCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Unpaid Total
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-red-600">
            ${fmt(unpaidTotal)}
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="py-16 text-center text-sm font-bold uppercase text-slate-400">
            Loading drafts...
          </div>
        ) : sales.length === 0 ? (
          <div className="py-16 text-center text-sm font-bold uppercase text-slate-400">
            No draft cash sales
          </div>
        ) : (
          <table className="w-full text-left">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="px-5 py-3 text-[10px] font-bold uppercase text-slate-500">
                  Draft / Customer
                </th>
                <th className="px-5 py-3 text-[10px] font-bold uppercase text-slate-500">
                  Date
                </th>
                {showDepartment && (
                  <th className="px-5 py-3 text-[10px] font-bold uppercase text-slate-500">
                    Department
                  </th>
                )}
                <th className="px-5 py-3 text-right text-[10px] font-bold uppercase text-slate-500">
                  Total
                </th>
                <th className="px-5 py-3 text-center text-[10px] font-bold uppercase text-slate-500">
                  Status
                </th>
                <th className="px-5 py-3 text-right text-[10px] font-bold uppercase text-slate-500">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sales.map((sale) => {
                const expanded = expandedId === sale.id;
                return (
                <React.Fragment key={sale.id}>
                  <tr
                    onClick={() =>
                      setExpandedId((current) =>
                        current === sale.id ? null : sale.id,
                      )
                    }
                    className={`cursor-pointer hover:bg-blue-50/30 ${
                      expanded ? "bg-blue-50/20" : ""
                    }`}
                  >
                  <td className="px-5 py-3">
                    <div className="flex items-start gap-2">
                      <ChevronRight
                        size={14}
                        className={`mt-0.5 text-slate-400 transition-transform ${
                          expanded ? "rotate-90 text-blue-500" : ""
                        }`}
                      />
                      <div>
                        <p className="font-mono text-xs font-extrabold text-blue-600">
                          {sale.serial_no}
                        </p>
                        <p className="text-[11px] font-semibold capitalize text-slate-500">
                          {sale.customer_name}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold text-slate-500">
                    {sale.sale_date?.slice(0, 10)}
                  </td>
                  {showDepartment && (
                    <td className="px-5 py-3">
                      <DepartmentBadge
                        name={sale.department_name}
                        type={sale.department_type}
                        compact
                      />
                    </td>
                  )}
                  <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-slate-800">
                    ${fmt(sale.final_total)}
                  </td>
                  <td className="px-5 py-3 text-center">
                    <StatusBadge status={sale.status} />
                  </td>
                  <td className="px-5 py-3" onClick={(event) => event.stopPropagation()}>
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => printCashSaleInvoice(sale, settings)}
                        className="rounded-lg border border-blue-200 px-3 py-2 text-[10px] font-bold uppercase text-blue-600 hover:bg-blue-50"
                      >
                        <Printer size={13} className="inline" /> Print
                      </button>
                      {sale.status === "draft" && (
                        <button
                          disabled={postingId === sale.id}
                          onClick={() => postAction(sale, "unpaid")}
                          className="rounded-lg border border-red-200 px-3 py-2 text-[10px] font-bold uppercase text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Clock size={13} className="inline" /> Send Cashier
                        </button>
                      )}
                      {canPostReturns && sale.status !== "returned" && (
                        <button
                          disabled={postingId === sale.id}
                          onClick={() => postAction(sale, "return")}
                          className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold uppercase text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <XCircle size={13} className="inline" /> Return
                        </button>
                      )}
                    </div>
                  </td>
                  </tr>
                  {expanded && (
                    <tr>
                      <td
                        colSpan={showDepartment ? 6 : 5}
                        className="bg-slate-50"
                      >
                        <CashSaleDetails sale={sale} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function SessionCashSalesPanel({
  refreshKey,
  departmentId,
  showDepartment,
}: {
  refreshKey: number;
  departmentId: string;
  showDepartment: boolean;
}) {
  const authFetch = useAuthFetch();
  const { settings } = useSettings();
  const [sales, setSales] = useState<CashSaleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const sessionDate = toYMD(new Date());

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({
      status: "paid",
      from: sessionDate,
      to: sessionDate,
    });
    if (departmentId) params.set("department_id", departmentId);
    authFetch(`${API_BASE_URL}/api/cash-sales?${params.toString()}`)
      .then((r) => r.json())
      .then((rows) => setSales(Array.isArray(rows) ? rows : []))
      .catch(() => setSales([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [refreshKey, departmentId]);

  const visibleSales = sales.filter((sale) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      sale.serial_no?.toLowerCase().includes(q) ||
      sale.customer_name?.toLowerCase().includes(q) ||
      sale.payment_method_name?.toLowerCase().includes(q)
    );
  });
  const total = visibleSales.reduce(
    (sum, sale) => sum + Number(sale.net_total ?? sale.final_total ?? 0),
    0,
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 bg-slate-50 px-5 py-4">
        <div>
          <p className="text-sm font-extrabold text-slate-900">
            Session Cash Sales
          </p>
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
            Paid cash sales for {sessionDate}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl bg-white px-4 py-2 text-right ring-1 ring-slate-200">
            <p className="text-[10px] font-bold uppercase text-slate-400">
              Sales
            </p>
            <p className="font-mono text-sm font-extrabold text-slate-900">
              {visibleSales.length}
            </p>
          </div>
          <div className="rounded-xl bg-white px-4 py-2 text-right ring-1 ring-slate-200">
            <p className="text-[10px] font-bold uppercase text-slate-400">
              Total
            </p>
            <p className="font-mono text-sm font-extrabold text-blue-600">
              ${fmt(total)}
            </p>
          </div>
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-3 text-slate-400"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search sale..."
              className="h-10 w-64 rounded-lg border border-slate-200 pl-9 pr-3 text-sm font-semibold outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>
      {loading ? (
        <div className="flex justify-center py-16">
          <RefreshCw className="animate-spin text-blue-600" />
        </div>
      ) : visibleSales.length === 0 ? (
        <div className="py-16 text-center text-sm font-bold text-slate-400">
          No paid cash sales found in this session.
        </div>
      ) : (
        <div className="overflow-auto">
          <table className="w-full min-w-[860px] text-left">
            <thead className="border-b border-slate-200 bg-white">
              <tr>
                <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                  Invoice
                </th>
                <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                  Customer
                </th>
                {showDepartment && (
                  <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                    Department
                  </th>
                )}
                <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                  Payment
                </th>
                <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                  Total
                </th>
                <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                  Print
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleSales.map((sale) => {
                const expanded = expandedId === sale.id;
                return (
                  <React.Fragment key={sale.id}>
                    <tr
                      onClick={() => setExpandedId(expanded ? null : sale.id)}
                      className={`cursor-pointer hover:bg-blue-50/30 ${
                        expanded ? "bg-blue-50/20" : ""
                      }`}
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-start gap-2">
                          <ChevronRight
                            size={14}
                            className={`mt-0.5 text-slate-400 transition-transform ${
                              expanded ? "rotate-90 text-blue-500" : ""
                            }`}
                          />
                          <div>
                            <p className="font-mono text-xs font-extrabold text-blue-600">
                              {sale.serial_no}
                            </p>
                            <p className="text-[10px] font-bold uppercase text-slate-400">
                              {sale.sale_date?.slice(0, 10)}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-xs font-bold capitalize text-slate-600">
                        {sale.customer_name}
                      </td>
                      {showDepartment && (
                        <td className="px-5 py-3">
                          <DepartmentBadge
                            name={sale.department_name}
                            type={sale.department_type}
                            compact
                          />
                        </td>
                      )}
                      <td className="px-5 py-3 text-xs font-semibold text-slate-500">
                        {sale.payment_method_name ||
                          sale.payment_method ||
                          "Cash"}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-slate-800">
                        ${fmt(sale.net_total ?? sale.final_total)}
                      </td>
                      <td
                        className="px-5 py-3 text-right"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => printCashSaleInvoice(sale, settings)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 px-2.5 text-[10px] font-extrabold uppercase text-blue-600 hover:bg-blue-50"
                        >
                          <Printer size={12} />
                          Print
                        </button>
                      </td>
                    </tr>
                    {expanded && (
                      <tr>
                        <td
                          colSpan={showDepartment ? 6 : 5}
                          className="bg-slate-50"
                        >
                          <CashSaleDetails sale={sale} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CashReturnsPanel({
  refreshKey,
  departmentId,
  showDepartment,
  onChanged,
}: {
  refreshKey: number;
  departmentId: string;
  showDepartment: boolean;
  onChanged: () => void;
}) {
  const authFetch = useAuthFetch();
  const toast = useToast();
  const { canAccess } = useSettings();
  const canPostReturns = canAccess("sales_returns");
  const [sales, setSales] = useState<CashSaleRecord[]>([]);
  const [selected, setSelected] = useState<CashSaleRecord | null>(null);
  const [search, setSearch] = useState("");
  const [returnQtys, setReturnQtys] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState("");
  const [returnDate, setReturnDate] = useState(toYMD(new Date()));
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);

  const load = () => {
    const params = new URLSearchParams({ status: "all" });
    if (departmentId) params.set("department_id", departmentId);
    authFetch(`${API_BASE_URL}/api/cash-sales?${params.toString()}`)
      .then((r) => r.json())
      .then((rows) => setSales(Array.isArray(rows) ? rows : []))
      .catch(() => setSales([]));
  };

  useEffect(() => {
    if (!canPostReturns) {
      setSales([]);
      setSelected(null);
      setReturnQtys({});
      return;
    }
    load();
  }, [refreshKey, departmentId, canPostReturns]);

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

  const returnable = (item: CashSaleItem) =>
    Number(
      item.returnable_quantity ??
        Number(item.quantity || 0) - Number(item.returned_quantity || 0),
    );

  const returnableSales = sales
    .filter((sale) => sale.status !== "returned")
    .filter((sale) => (sale.items || []).some((item) => returnable(item) > 0))
    .filter((sale) => {
      const q = search.toLowerCase().trim();
      if (!q) return true;
      return (
        sale.serial_no?.toLowerCase().includes(q) ||
        sale.customer_name?.toLowerCase().includes(q)
      );
    });

  const selectedItems = selected?.items || [];
  const returnLines = selectedItems
    .map((item) => {
      const itemId = Number(item.id || 0);
      const quantity = Number(returnQtys[itemId] || 0);
      return { item, itemId, quantity };
    })
    .filter((line) => line.itemId > 0 && line.quantity > 0);

  const preview = returnLines.reduce(
    (sum, line) => sum + line.quantity * Number(line.item.unit_price || 0),
    0,
  );

  const chooseSale = (sale: CashSaleRecord) => {
    if (selected?.id === sale.id) {
      setSelected(null);
      setReturnQtys({});
      setNotes("");
      return;
    }
    setSelected(sale);
    setReturnQtys({});
    setNotes("");
  };

  const setLineQty = (item: CashSaleItem, raw: string) => {
    const itemId = Number(item.id || 0);
    if (!itemId) return;
    if (raw === "") {
      setReturnQtys((prev) => ({ ...prev, [itemId]: "" }));
      return;
    }
    const parsed = Number(raw);
    const next = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), returnable(item))
      : 0;
    setReturnQtys((prev) => ({ ...prev, [itemId]: String(next) }));
  };

  const fillFullReturn = () => {
    const next: Record<number, string> = {};
    for (const item of selectedItems) {
      const itemId = Number(item.id || 0);
      if (itemId && returnable(item) > 0)
        next[itemId] = String(returnable(item));
    }
    setReturnQtys(next);
  };

  const postReturn = async () => {
    if (postingRef.current) return;
    if (!canPostReturns) {
      toast.error("You do not have permission to return cash sales.");
      return;
    }
    if (!selected || returnLines.length === 0) {
      toast.warning("Select at least one item quantity to return.");
      return;
    }
    postingRef.current = true;
    setPosting(true);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/cash-sales/${selected.id}/return`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            return_date: returnDate,
            notes,
            items: returnLines.map((line) => ({
              sale_item_id: line.itemId,
              quantity: line.quantity,
            })),
          }),
        },
      );
      const data = await readApiJson(res);
      if (!res.ok) throw new Error(data.error || "Cash return failed");
      toast.success(
        `Return amount: $${fmt(
          Number(data.total_amount || 0),
        )}. Inventory restored at cost: $${fmt(Number(data.cost_amount || 0))}.`,
        `Return ${data.return_no} posted`,
      );
      setSelected(null);
      setReturnQtys({});
      setNotes("");
      load();
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cash return failed");
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  return (
    <div className="grid grid-cols-12 gap-5">
      <div className="col-span-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-4">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Search Cash Sale
          </p>
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-3.5 text-slate-400"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Serial or customer..."
              className="w-full rounded-lg border border-slate-200 py-3 pl-9 pr-3 text-sm font-semibold outline-none focus:border-blue-500"
            />
          </div>
        </div>
        <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto">
          {returnableSales.length === 0 ? (
            <div className="p-6 text-center text-xs font-bold uppercase text-slate-400">
              No returnable cash sales
            </div>
          ) : (
            returnableSales.map((sale) => (
              <button
                key={sale.id}
                onClick={() => chooseSale(sale)}
                className={`w-full p-4 text-left hover:bg-slate-50 ${
                  selected?.id === sale.id ? "bg-blue-50" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-extrabold text-slate-800">
                      {sale.serial_no}
                    </p>
                    <p className="text-[11px] font-bold capitalize text-slate-500">
                      {sale.customer_name}
                    </p>
                    {showDepartment && (
                      <div className="mt-2">
                        <DepartmentBadge
                          name={sale.department_name}
                          type={sale.department_type}
                          compact
                        />
                      </div>
                    )}
                  </div>
                  <StatusBadge status={sale.status} />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] uppercase">
                  <div>
                    <p className="font-bold text-slate-400">Total</p>
                    <p className="font-mono font-extrabold text-slate-700">
                      ${fmt(sale.final_total)}
                    </p>
                  </div>
                  <div>
                    <p className="font-bold text-slate-400">Returned</p>
                    <p className="font-mono font-extrabold text-amber-600">
                      ${fmt(Number(sale.returned_amount || 0))}
                    </p>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="col-span-8 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {!selected ? (
          <div className="flex min-h-[520px] flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-600">
              <RotateCcw size={24} />
            </div>
            <h3 className="text-lg font-extrabold text-slate-800">
              Select a cash sale
            </h3>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Return whole sales or selected line items
            </p>
          </div>
        ) : (
          <div>
            <div className="border-b border-slate-200 bg-slate-50 p-5">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-mono text-xl font-extrabold text-slate-800">
                      {selected.serial_no}
                    </p>
                    <StatusBadge status={selected.status} />
                  </div>
                  <p className="mt-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                    {selected.customer_name} /{" "}
                    {selected.sale_date?.slice(0, 10)}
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
                <button
                  onClick={fillFullReturn}
                  className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
                >
                  <RotateCcw size={14} /> Full Return
                </button>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Sale Total
                  </p>
                  <p className="font-mono text-xl font-extrabold text-slate-800">
                    ${fmt(selected.final_total)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Returned
                  </p>
                  <p className="font-mono text-xl font-extrabold text-amber-600">
                    ${fmt(Number(selected.returned_amount || 0))}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Return Preview
                  </p>
                  <p className="font-mono text-xl font-extrabold text-red-600">
                    ${fmt(preview)}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5">
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr className="text-[10px] uppercase tracking-wider text-slate-400">
                      <th className="px-4 py-3 text-left font-extrabold">
                        Item
                      </th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Sold
                      </th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Returned
                      </th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Returnable
                      </th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Unit
                      </th>
                      <th className="px-4 py-3 text-right font-extrabold">
                        Return Qty
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedItems.map((item, index) => {
                      const itemId = Number(item.id || 0);
                      const max = returnable(item);
                      return (
                        <tr key={`${itemId}-${index}`}>
                          <td className="px-4 py-3 text-xs font-extrabold uppercase text-slate-800">
                            {item.part_name}
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            {item.quantity}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-amber-600">
                            {Number(item.returned_quantity || 0)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-blue-600">
                            {max}
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            ${fmt(item.unit_price)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <input
                              type="number"
                              min="0"
                              max={max}
                              step="0.01"
                              disabled={!itemId || max <= 0}
                              value={returnQtys[itemId] || ""}
                              onChange={(e) => setLineQty(item, e.target.value)}
                              className="w-24 rounded-lg border border-slate-200 px-3 py-2 text-right font-mono font-bold outline-none focus:border-blue-500 disabled:bg-slate-100"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-5 grid grid-cols-12 gap-4">
                <div className="col-span-3">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Return Date
                  </label>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-3 text-sm font-bold outline-none focus:border-blue-500"
                  />
                </div>
                <div className="col-span-9">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Notes
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Return reason..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-3 text-sm font-semibold outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Selected return amount
                  </p>
                  <p className="font-mono text-2xl font-extrabold text-red-600">
                    ${fmt(preview)}
                  </p>
                </div>
                <button
                  onClick={postReturn}
                  disabled={posting || returnLines.length === 0}
                  className={`flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold shadow-sm ${
                    posting || returnLines.length === 0
                      ? "cursor-not-allowed bg-slate-200 text-slate-400"
                      : "bg-red-600 text-white hover:bg-red-700"
                  }`}
                >
                  {posting ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" /> Posting
                    </>
                  ) : (
                    <>
                      <RotateCcw size={16} /> Post Return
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
