// FINAL UPDATED Accounting.tsx - with date filters for Ledger, Credit, Purchases and Reports
import { useState, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  ShoppingCart,
  DollarSign,
  CalendarDays,
  Receipt,
  CreditCard,
  Package,
  FileText,
  Landmark,
  Printer,
} from "lucide-react";
import API_BASE_URL from "./../config";
import React from "react";
import { useAuth, useAuthFetch } from "../AuthContext";
import { useSettings } from "../SettingsContext";
import {
  DepartmentBadge,
  DepartmentFilter,
  useDepartmentFilter,
} from "../components/DepartmentFilter";
import {
  cashSaleToPrintable,
  creditInvoiceToPrintable,
  printCashSaleInvoice,
  printCreditSaleInvoice,
  printPurchaseOrder,
  printReport,
  purchaseOrderToPrintable,
} from "../printing";

// =====================
// Helpers & Types
// =====================
// Data types for sales records and daily summary totals
interface SaleItem {
  id?: number;
  part_name: string;
  quantity: number;
  returned_quantity?: number;
  unit_price: number;
  subtotal: number;
}
interface Sale {
  id: number;
  serial_no: string;
  customer_name: string;
  final_total: number;
  net_total?: number;
  returned_amount?: number;
  discount_amount: number;
  delivery_fee: number;
  status?: string;
  sale_date: string;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  items?: SaleItem[];
}
interface DailySummary {
  date: string;
  total: number;
  count: number;
}
interface CreditInvoice {
  id: number;
  serial_no: string;
  customer_name: string;
  invoice_date: string;
  due_date: string;
  subtotal?: number;
  discount_amount?: number;
  tax_amount?: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  returned_amount?: number;
  status: string;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  items?: SaleItem[];
}
interface PurchaseOrder {
  id: number;
  po_number: string;
  supplier: string;
  target_location: string;
  target_location_id?: number;
  status: string;
  total_items: number;
  received_items: number;
  expected_date: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}
interface InventorySummary {
  total_items: number;
  total_value: number;
}

interface JournalEntry {
  id: number;
  entry_date: string;
  reference: string;
  description: string;
  debit_account: string;
  credit_account: string;
  amount: number;
  entry_type: string;
  module: string;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
}
interface StatementDetail {
  id?: number;
  date?: string;
  reference?: string;
  description?: string;
  debit_account?: string;
  credit_account?: string;
  amount: number;
  entry_type?: string;
  module?: string;
  department_name?: string | null;
}
interface StatementLine {
  label: string;
  amount: number;
  source?: string;
  details?: StatementDetail[];
}
interface AccountingStatements {
  from?: string;
  to?: string;
  profit_loss?: {
    revenue?: StatementLine[];
    contra_revenue?: StatementLine[];
    cogs?: StatementLine[];
    operating_expenses?: StatementLine[];
    gross_revenue?: number;
    returns_allowances?: number;
    net_revenue?: number;
    cost_of_sales?: number;
    gross_profit?: number;
    total_operating_expenses?: number;
    net_profit?: number;
  };
  balance_sheet?: {
    current_assets?: StatementLine[];
    non_current_assets?: StatementLine[];
    current_liabilities?: StatementLine[];
    equity?: StatementLine[];
    total_current_assets?: number;
    total_non_current_assets?: number;
    total_assets?: number;
    total_liabilities?: number;
    total_equity?: number;
    total_liabilities_and_equity?: number;
    balance_check?: number;
  };
  cash_flow?: {
    operating?: StatementLine[];
    investing?: StatementLine[];
    financing?: StatementLine[];
    net_operating_cash_flow?: number;
    net_investing_cash_flow?: number;
    net_financing_cash_flow?: number;
    net_cash_flow?: number;
  };
  controls?: Record<string, number | string>;
}
const EMPTY_STATEMENTS: AccountingStatements = {
  profit_loss: {},
  balance_sheet: {},
  cash_flow: {},
  controls: {},
};
// Helper to format numbers as US currency with two decimals
const fmt = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
// Convert a Date object to a YYYY-MM-DD string for API queries
const toYMD = (d: Date) => d.toISOString().slice(0, 10);
// Month and weekday labels used by the calendar UI
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

async function readApiError(res: Response, fallback: string) {
  try {
    const data = await res.json();
    return data?.error || fallback;
  } catch {
    return fallback;
  }
}

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent = "border-l-blue-500",
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ElementType;
  accent?: string;
}) {
  return (
    <div
      className={`bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 ${accent}`}
    >
      <div className="flex items-center justify-between mb-1">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          {label}
        </p>
        <Icon size={14} className="text-slate-400" />
      </div>
      <p className="text-2xl font-extrabold text-slate-800 font-mono">
        {value}
      </p>
      {sub && <p className="text-[10px] text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}

export default function Accounting() {
  const authFetch = useAuthFetch();
  const { isManagement } = useAuth();
  const { settings } = useSettings();
  const departmentFilter = useDepartmentFilter();
  // =====================
  // State
  // =====================
  const today = new Date();
  // Active tab in the accounting module (ledger, credit, purchases, reports)
  const [activeTab, setActiveTab] = useState("ledger");
  // Current year and month shown in the month calendar
  const [calYear, setCalYear] = useState(today.getFullYear());
  const [calMonth, setCalMonth] = useState(today.getMonth());
  // Currently selected date in the calendar; used to fetch daily sales
  const [selectedDate, setSelectedDate] = useState<string>(toYMD(today));
  const [cashStatusFilter, setCashStatusFilter] = useState<
    "all" | "paid" | "draft"
  >("all");
  const [creditStatusFilter, setCreditStatusFilter] = useState<
    "all" | "open" | "partial" | "paid" | "overdue" | "written_off"
  >("all");
  const [creditDateFrom, setCreditDateFrom] = useState<string>(
    toYMD(new Date(today.getFullYear(), today.getMonth(), 1)),
  );
  const [creditDateTo, setCreditDateTo] = useState<string>(toYMD(today));
  const [ledgerDateFrom, setLedgerDateFrom] = useState<string>(toYMD(today));
  const [ledgerDateTo, setLedgerDateTo] = useState<string>(toYMD(today));
  const [purchaseStatusFilter, setPurchaseStatusFilter] = useState<
    "all" | "pending" | "received" | "cancelled" | "partial"
  >("all");
  const [purchaseDateFrom, setPurchaseDateFrom] = useState<string>(
    toYMD(new Date(today.getFullYear(), today.getMonth(), 1)),
  );
  const [purchaseDateTo, setPurchaseDateTo] = useState<string>(toYMD(today));
  const [reportDateFrom, setReportDateFrom] = useState<string>(
    toYMD(new Date(today.getFullYear(), today.getMonth(), 1)),
  );
  const [reportDateTo, setReportDateTo] = useState<string>(toYMD(today));
  // All sales records for the selected month
  const [allSales, setAllSales] = useState<Sale[]>([]);
  // Aggregated daily totals for the selected month
  const [dailySummaries, setDailySummaries] = useState<DailySummary[]>([]);
  // Sales records for the selected day
  const [, setDateSales] = useState<Sale[]>([]);
  // ID of the expanded sale row in the daily sales table
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [expandedCreditInvoiceId, setExpandedCreditInvoiceId] = useState<
    number | null
  >(null);
  const [expandedPurchaseOrderId, setExpandedPurchaseOrderId] = useState<
    number | null
  >(null);
  // Loading indicator for the monthly summary request
  const [loading, setLoading] = useState(true);
  // Loading indicator for the daily sales request
  const [, setDateLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [tabLoading, setTabLoading] = useState(false);
  const [tabError, setTabError] = useState("");
  const [creditInvoices, setCreditInvoices] = useState<CreditInvoice[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [inventorySummary, setInventorySummary] = useState<InventorySummary>({
    total_items: 0,
    total_value: 0,
  });
  const [, setJournalEntries] = useState<JournalEntry[]>([]);
  const [statements, setStatements] =
    useState<AccountingStatements>(EMPTY_STATEMENTS);

  // =====================
  // Data Fetching
  // =====================
  // Load monthly cash sales records each time the calendar month or year changes.
  useEffect(() => {
    const fetchMonthlySummary = async () => {
      setLoading(true);
      setLoadError("");
      try {
        const from = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-01`;
        const lastDay = new Date(calYear, calMonth + 1, 0).getDate();
        const to = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${lastDay}`;
        const params = new URLSearchParams({
          from,
          to,
          status: cashStatusFilter,
        });
        if (departmentFilter.queryValue)
          params.set("department_id", departmentFilter.queryValue);
        const res = await authFetch(
          `${API_BASE_URL}/api/cash-sales?${params.toString()}`,
        );
        if (!res.ok) {
          throw new Error(
            await readApiError(res, "Unable to load monthly cash sales"),
          );
        }
        const data: Sale[] = await res.json();
        setAllSales(data);

        // Build daily summary totals for the monthly calendar heatmap.
        const map: Record<string, DailySummary> = {};
        data.forEach((s) => {
          const d = s.sale_date.slice(0, 10);
          if (!map[d]) map[d] = { date: d, total: 0, count: 0 };
          map[d].total += Number(s.net_total ?? s.final_total);
          map[d].count += 1;
        });
        setDailySummaries(Object.values(map));
      } catch (err) {
        console.error(err);
        setAllSales([]);
        setDailySummaries([]);
        setLoadError(
          err instanceof Error ? err.message : "Unable to load accounting data",
        );
      } finally {
        setLoading(false);
      }
    };
    fetchMonthlySummary();
  }, [
    authFetch,
    calYear,
    calMonth,
    cashStatusFilter,
    departmentFilter.queryValue,
  ]);

  // Load the sales transactions for the currently selected date.
  useEffect(() => {
    if (!selectedDate) return;
    const fetchDateSales = async () => {
      setDateLoading(true);
      setLoadError("");
      try {
        const params = new URLSearchParams({
          from: selectedDate,
          to: selectedDate,
          status: cashStatusFilter,
        });
        if (departmentFilter.queryValue)
          params.set("department_id", departmentFilter.queryValue);
        const res = await authFetch(
          `${API_BASE_URL}/api/cash-sales?${params.toString()}`,
        );
        if (!res.ok) {
          throw new Error(
            await readApiError(res, "Unable to load selected day sales"),
          );
        }
        const data: Sale[] = await res.json();
        setDateSales(data);
      } catch (err) {
        setDateSales([]);
        setLoadError(
          err instanceof Error ? err.message : "Unable to load accounting data",
        );
      } finally {
        setDateLoading(false);
      }
    };
    fetchDateSales();
  }, [authFetch, selectedDate, cashStatusFilter, departmentFilter.queryValue]);

  // Load ledger cash sales for the selected date range.
  useEffect(() => {
    if (activeTab !== "ledger") return;
    const fetchLedgerRange = async () => {
      setLoading(true);
      setLoadError("");
      try {
        const params = new URLSearchParams({
          from: ledgerDateFrom,
          to: ledgerDateTo,
          status: cashStatusFilter,
        });
        if (departmentFilter.queryValue) {
          params.set("department_id", departmentFilter.queryValue);
        }
        const res = await authFetch(
          `${API_BASE_URL}/api/cash-sales?${params.toString()}`,
        );
        if (!res.ok) {
          throw new Error(
            await readApiError(res, "Unable to load ledger cash sales"),
          );
        }
        const data: Sale[] = await res.json();
        setAllSales(data);
        const map: Record<string, DailySummary> = {};
        data.forEach((s) => {
          const d = s.sale_date.slice(0, 10);
          if (!map[d]) map[d] = { date: d, total: 0, count: 0 };
          map[d].total += Number(s.net_total ?? s.final_total);
          map[d].count += 1;
        });
        setDailySummaries(Object.values(map));
      } catch (err) {
        console.error(err);
        setAllSales([]);
        setDailySummaries([]);
        setLoadError(
          err instanceof Error ? err.message : "Unable to load ledger data",
        );
      } finally {
        setLoading(false);
      }
    };
    fetchLedgerRange();
  }, [
    activeTab,
    authFetch,
    ledgerDateFrom,
    ledgerDateTo,
    cashStatusFilter,
    departmentFilter.queryValue,
  ]);

  useEffect(() => {
    if (activeTab === "ledger") return;

    const withDepartment = (path: string) => {
      const separator = path.includes("?") ? "&" : "?";
      return departmentFilter.queryValue
        ? `${path}${separator}department_id=${departmentFilter.queryValue}`
        : path;
    };

    const fetchJson = async <T,>(
      path: string,
      fallback: string,
    ): Promise<T> => {
      const res = await authFetch(`${API_BASE_URL}${withDepartment(path)}`);
      if (!res.ok) throw new Error(await readApiError(res, fallback));
      return res.json();
    };
    const fetchOptional = async <T,>(
      path: string,
      fallbackValue: T,
    ): Promise<T> => {
      try {
        return await fetchJson<T>(path, "Optional accounting data unavailable");
      } catch {
        return fallbackValue;
      }
    };

    const loadTabData = async () => {
      setTabLoading(true);
      setTabError("");
      try {
        if (activeTab === "credit") {
          const creditParams = new URLSearchParams({
            from: creditDateFrom,
            to: creditDateTo,
          });
          if (creditStatusFilter !== "all") {
            creditParams.set(
              "status",
              creditStatusFilter === "open" ? "current" : creditStatusFilter,
            );
          }

          const journalParams = new URLSearchParams({
            from: creditDateFrom,
            to: creditDateTo,
            module: "credit",
          });

          const [invoices, journals] = await Promise.all([
            fetchJson<CreditInvoice[]>(
              `/api/credit-sales?${creditParams.toString()}`,
              "Unable to load credit sales",
            ),
            fetchOptional<JournalEntry[]>(
              `/api/journal-entries?${journalParams.toString()}`,
              [],
            ),
          ]);
          setCreditInvoices(invoices);
          setJournalEntries(journals);
        }

        if (activeTab === "purchases") {
          const purchaseParams = new URLSearchParams({
            from: purchaseDateFrom,
            to: purchaseDateTo,
          });
          if (purchaseStatusFilter !== "all") {
            purchaseParams.set("status", purchaseStatusFilter);
          }

          const [orders, inventory] = await Promise.all([
            fetchJson<PurchaseOrder[]>(
              `/api/purchase-orders?${purchaseParams.toString()}`,
              "Unable to load purchase orders",
            ),
            fetchJson<InventorySummary>(
              "/api/inventory/summary",
              "Unable to load inventory summary",
            ),
          ]);
          setPurchaseOrders(orders);
          setInventorySummary({
            total_items: Number(inventory.total_items) || 0,
            total_value: Number(inventory.total_value) || 0,
          });
        }

        if (activeTab === "reports") {
          const params = new URLSearchParams({
            from: reportDateFrom,
            to: reportDateTo,
          });
          const [statementData, journals] = await Promise.all([
            fetchOptional<AccountingStatements>(
              `/api/accounting/statements?${params.toString()}`,
              EMPTY_STATEMENTS,
            ),
            fetchOptional<JournalEntry[]>(
              `/api/journal-entries?${params.toString()}`,
              [],
            ),
          ]);
          setStatements(statementData || EMPTY_STATEMENTS);
          setJournalEntries(journals);
        }
      } catch (err) {
        setTabError(
          err instanceof Error ? err.message : "Unable to load accounting data",
        );
      } finally {
        setTabLoading(false);
      }
    };

    loadTabData();
  }, [
    activeTab,
    authFetch,
    departmentFilter.queryValue,
    calYear,
    calMonth,
    creditDateFrom,
    creditDateTo,
    creditStatusFilter,
    purchaseDateFrom,
    purchaseDateTo,
    purchaseStatusFilter,
    reportDateFrom,
    reportDateTo,
  ]);

  // =====================
  // Derived Calculations
  // =====================
  // Totals and counts for the selected day
  const saleNetTotal = (sale: Sale) =>
    Number(sale.net_total ?? sale.final_total);
  const isDraftSale = (sale: Sale) =>
    ["draft", "unpaid"].includes((sale.status || "paid").toLowerCase());
  const isPaidSale = (sale: Sale) =>
    ["paid", "partially_returned"].includes(
      (sale.status || "paid").toLowerCase(),
    );
  // Totals and counts for the selected month
  const monthTotal = dailySummaries.reduce((a, s) => a + s.total, 0);
  const monthCount = allSales.length;
  // Map daily summaries by date for fast lookup in the calendar cells
  const summaryMap: Record<string, DailySummary> = {};
  dailySummaries.forEach((s) => {
    summaryMap[s.date] = s;
  });
  // Used to scale the heatmap intensity for each calendar day
  const maxDaily = Math.max(...dailySummaries.map((s) => s.total), 1);
  // Determine calendar placement for the first day and number of days in month
  const firstDayOfMonth = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

  // Calendar navigation helpers that wrap year boundaries.
  const prevMonth = () =>
    calMonth === 0
      ? (setCalMonth(11), setCalYear((y) => y - 1))
      : setCalMonth((m) => m - 1);
  const nextMonth = () =>
    calMonth === 11
      ? (setCalMonth(0), setCalYear((y) => y + 1))
      : setCalMonth((m) => m + 1);
  const creditTotal = creditInvoices.reduce(
    (sum, inv) => sum + Number(inv.total_amount || 0),
    0,
  );
  const receivableTotal = creditInvoices.reduce(
    (sum, inv) => sum + Number(inv.balance_due || 0),
    0,
  );
  const overdueTotal = creditInvoices
    .filter((inv) => inv.status === "overdue")
    .reduce((sum, inv) => sum + Number(inv.balance_due || 0), 0);

  const filteredCreditInvoices = creditInvoices.filter((inv) => {
    const normalizedCreditFilter =
      creditStatusFilter === "open" ? "current" : creditStatusFilter;
    const statusOk =
      creditStatusFilter === "all" || inv.status === normalizedCreditFilter;
    const dateStr = inv.invoice_date?.slice(0, 10) ?? "";
    const fromOk = !creditDateFrom || dateStr >= creditDateFrom;
    const toOk = !creditDateTo || dateStr <= creditDateTo;
    return statusOk && fromOk && toOk;
  });

  const filteredPurchaseOrders = purchaseOrders.filter((po) => {
    const statusOk =
      purchaseStatusFilter === "all" || po.status === purchaseStatusFilter;
    const dateStr = po.created_at?.slice(0, 10) ?? "";
    const fromOk = !purchaseDateFrom || dateStr >= purchaseDateFrom;
    const toOk = !purchaseDateTo || dateStr <= purchaseDateTo;
    return statusOk && fromOk && toOk;
  });

  const filteredLedgerSales = allSales.filter((s) => {
    const d = s.sale_date.slice(0, 10);
    const fromOk = !ledgerDateFrom || d >= ledgerDateFrom;
    const toOk = !ledgerDateTo || d <= ledgerDateTo;
    const statusOk =
      cashStatusFilter === "all"
        ? true
        : cashStatusFilter === "paid"
          ? isPaidSale(s)
          : isDraftSale(s);
    return fromOk && toOk && statusOk;
  });
  const datePaidTotal = filteredLedgerSales
    .filter(isPaidSale)
    .reduce((a, s) => a + saleNetTotal(s), 0);
  const dateDraftTotal = filteredLedgerSales
    .filter(isDraftSale)
    .reduce((a, s) => a + saleNetTotal(s), 0);
  const dateTotal = datePaidTotal + dateDraftTotal;
  const dateCount = filteredLedgerSales.length;
  // Calculate the grand total for the selected range to show in the table footer.
  const grandTotal = dateTotal;
  const orderedItems = purchaseOrders.reduce(
    (sum, po) => sum + Number(po.total_items || 0),
    0,
  );
  const receivedItems = purchaseOrders.reduce(
    (sum, po) => sum + Number(po.received_items || 0),
    0,
  );
  const openPurchaseOrders = purchaseOrders.filter(
    (po) => !["received", "cancelled"].includes(po.status),
  ).length;

  const pl = statements.profit_loss || {};
  const bs = statements.balance_sheet || {};
  const cf = statements.cash_flow || {};
  const controls = statements.controls || {};
  const renderLines = (
    lines: StatementLine[] = [],
    empty = "No ledger movement",
  ) => (
    <div className="space-y-1">
      {lines.length === 0 && (
        <p className="text-xs text-slate-400 italic">{empty}</p>
      )}
      {lines.map((line) => (
        <details
          key={`${line.label}-${line.source}`}
          className="rounded-lg bg-slate-50 px-3 py-2"
        >
          <summary className="cursor-pointer list-none flex justify-between gap-3 text-xs text-slate-700">
            <span>
              <span className="font-bold">{line.label}</span>
              {line.source && (
                <span className="ml-2 text-[10px] text-slate-400">
                  {line.source}
                </span>
              )}
            </span>
            <span className="font-mono font-bold">
              ${fmt(Number(line.amount || 0))}
            </span>
          </summary>
          <div className="mt-2 border-t border-slate-200 pt-2 space-y-1">
            {(line.details || []).length === 0 ? (
              <p className="text-[10px] text-slate-400">
                This line comes from a subledger/control balance.
              </p>
            ) : (
              (line.details || []).slice(0, 25).map((d) => (
                <div
                  key={`${d.id}-${d.reference}-${d.amount}`}
                  className="grid grid-cols-12 gap-2 text-[10px] text-slate-500"
                >
                  <span className="col-span-2 font-mono">{d.date}</span>
                  <span className="col-span-2 font-mono">
                    {d.reference || `JE-${d.id}`}
                  </span>
                  <span className="col-span-5">{d.description}</span>
                  <span className="col-span-2">
                    DR {d.debit_account} / CR {d.credit_account}
                  </span>
                  <span className="col-span-1 text-right font-mono">
                    ${fmt(Number(d.amount || 0))}
                  </span>
                </div>
              ))
            )}
          </div>
        </details>
      ))}
    </div>
  );

  const activeDepartmentLabel = departmentFilter.queryValue
    ? departmentFilter.departments.find(
        (department) => String(department.id) === departmentFilter.queryValue,
      )?.name || "Selected Department"
    : "All Departments";

  const printCashLedgerReport = () => {
    printReport(
      {
        title: "Cash Sales Report",
        number: `CASH-${ledgerDateFrom}-${ledgerDateTo}`,
        date: toYMD(today),
        meta: [
          { label: "Period", value: `${ledgerDateFrom} to ${ledgerDateTo}` },
          { label: "Status Filter", value: cashStatusFilter },
          { label: "Department", value: activeDepartmentLabel },
        ],
        reportGroups: [
          {
            title: "Summary",
            rows: [
              { label: "Paid Sales", value: `$${fmt(datePaidTotal)}` },
              { label: "Draft Sales", value: `$${fmt(dateDraftTotal)}` },
              { label: "Records", value: String(filteredLedgerSales.length) },
              {
                label: "Grand Total",
                value: `$${fmt(grandTotal)}`,
                emphasis: true,
              },
            ],
          },
          {
            title: "Transactions",
            rows: filteredLedgerSales.slice(0, 40).map((sale) => ({
              label: `${sale.serial_no} - ${sale.customer_name}`,
              value: `$${fmt(saleNetTotal(sale))}`,
            })),
          },
        ],
        linkedDocuments: filteredLedgerSales.map((sale) =>
          cashSaleToPrintable(sale),
        ),
      },
      settings,
    );
  };

  const printCreditLedgerReport = () => {
    printReport(
      {
        title: "Credit Sales Report",
        number: `CREDIT-${creditDateFrom}-${creditDateTo}`,
        date: toYMD(today),
        meta: [
          { label: "Period", value: `${creditDateFrom} to ${creditDateTo}` },
          { label: "Status Filter", value: creditStatusFilter },
          { label: "Department", value: activeDepartmentLabel },
        ],
        reportGroups: [
          {
            title: "Summary",
            rows: [
              { label: "Credit Revenue", value: `$${fmt(creditTotal)}` },
              { label: "Receivables", value: `$${fmt(receivableTotal)}` },
              { label: "Overdue Exposure", value: `$${fmt(overdueTotal)}` },
              {
                label: "Invoices",
                value: String(filteredCreditInvoices.length),
                emphasis: true,
              },
            ],
          },
          {
            title: "Invoices",
            rows: filteredCreditInvoices.slice(0, 40).map((invoice) => ({
              label: `${invoice.serial_no} - ${invoice.customer_name}`,
              value: `$${fmt(Number(invoice.balance_due || 0))}`,
            })),
          },
        ],
        linkedDocuments: filteredCreditInvoices.map((invoice) =>
          creditInvoiceToPrintable(invoice),
        ),
      },
      settings,
    );
  };

  const printPurchaseOrdersReport = () => {
    printReport(
      {
        title: "Purchase Orders Report",
        number: `PO-${purchaseDateFrom}-${purchaseDateTo}`,
        date: toYMD(today),
        meta: [
          { label: "Period", value: `${purchaseDateFrom} to ${purchaseDateTo}` },
          { label: "Status Filter", value: purchaseStatusFilter },
          { label: "Department", value: activeDepartmentLabel },
        ],
        reportGroups: [
          {
            title: "Summary",
            rows: [
              {
                label: "Inventory Value",
                value: `$${fmt(Number(inventorySummary.total_value || 0))}`,
              },
              { label: "Open Purchase Orders", value: String(openPurchaseOrders) },
              { label: "Ordered Items", value: String(orderedItems) },
              {
                label: "Received Items",
                value: String(receivedItems),
                emphasis: true,
              },
            ],
          },
          {
            title: "Orders",
            rows: filteredPurchaseOrders.slice(0, 40).map((po) => ({
              label: `${po.po_number} - ${po.supplier}`,
              value: `${po.received_items}/${po.total_items}`,
            })),
          },
        ],
        linkedDocuments: filteredPurchaseOrders.map((po) =>
          purchaseOrderToPrintable(po),
        ),
      },
      settings,
    );
  };

  const printFinancialStatements = () => {
    printReport(
      {
        title: "IFRS Financial Statements",
        number: `RPT-${reportDateFrom}-${reportDateTo}`,
        date: toYMD(today),
        meta: [
          { label: "Period", value: `${reportDateFrom} to ${reportDateTo}` },
          { label: "Department", value: activeDepartmentLabel },
        ],
        reportGroups: [
          {
            title: "Profit or Loss",
            rows: [
              {
                label: "Gross Revenue",
                value: `$${fmt(Number(pl.gross_revenue || 0))}`,
              },
              {
                label: "Returns / Allowances",
                value: `$${fmt(Number(pl.returns_allowances || 0))}`,
                negative: true,
              },
              {
                label: "Net Revenue",
                value: `$${fmt(Number(pl.net_revenue || 0))}`,
              },
              {
                label: "Gross Profit",
                value: `$${fmt(Number(pl.gross_profit || 0))}`,
              },
              {
                label: "Net Profit",
                value: `$${fmt(Number(pl.net_profit || 0))}`,
                emphasis: true,
              },
            ],
          },
          {
            title: "Financial Position",
            rows: [
              {
                label: "Total Assets",
                value: `$${fmt(Number(bs.total_assets || 0))}`,
              },
              {
                label: "Total Liabilities",
                value: `$${fmt(Number(bs.total_liabilities || 0))}`,
              },
              {
                label: "Total Equity",
                value: `$${fmt(Number(bs.total_equity || 0))}`,
              },
              {
                label: "Liabilities + Equity",
                value: `$${fmt(Number(bs.total_liabilities_and_equity || 0))}`,
                emphasis: true,
              },
            ],
          },
          {
            title: "Cash Flow",
            rows: [
              {
                label: "Operating Cash Flow",
                value: `$${fmt(Number(cf.net_operating_cash_flow || 0))}`,
              },
              {
                label: "Investing Cash Flow",
                value: `$${fmt(Number(cf.net_investing_cash_flow || 0))}`,
              },
              {
                label: "Financing Cash Flow",
                value: `$${fmt(Number(cf.net_financing_cash_flow || 0))}`,
              },
              {
                label: "Net Cash Flow",
                value: `$${fmt(Number(cf.net_cash_flow || 0))}`,
                emphasis: true,
              },
            ],
          },
          {
            title: "Controls",
            rows: [
              {
                label: "Journal Entries",
                value: String(controls.journal_entries ?? 0),
              },
              {
                label: "Journal Lines",
                value: String(controls.journal_lines ?? 0),
              },
              {
                label: "Inventory Items",
                value: String(controls.inventory_items ?? 0),
              },
              {
                label: "Fixed Assets",
                value: String(controls.fixed_assets ?? 0),
              },
            ],
          },
        ],
      },
      settings,
    );
  };

  return (
    <div className="pt-4 px-8 pb-24 bg-slate-50 min-h-screen font-sans">
      {/* ── HEADER & NAVIGATION ── */}
      <div className="flex justify-between items-end gap-4 mb-6">
        <div>
          <h2 className="text-3xl font-extrabold text-slate-800 tracking-tight leading-none">
            Accounting
          </h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
            DARYEEL SPARE PARTS · IFRS MODULE
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {departmentFilter.enabled && (
            <DepartmentFilter
              departments={departmentFilter.departments}
              value={departmentFilter.value}
              onChange={departmentFilter.setValue}
              allLabel="All Departments"
            />
          )}
          <div className="flex bg-white rounded-lg p-1 border border-slate-200 shadow-sm">
            {["ledger", "credit", "purchases", "reports"].map((t) => (
              <button
                key={t}
                onClick={() => setActiveTab(t)}
                className={`px-4 py-1.5 rounded-md text-xs font-bold uppercase transition-all ${
                  activeTab === t
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-600"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── LEDGER TAB (CASH SALES) ── */}
      {activeTab === "ledger" && (
        <div className="animate-in fade-in duration-500">
          {loadError && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {loadError}
            </div>
          )}

          {/* Summary Cards */}
          <div className="grid grid-cols-4 gap-4 mb-6">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-blue-500">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Month Revenue
                </p>
                <TrendingUp size={14} className="text-blue-500" />
              </div>
              <p className="text-2xl font-extrabold text-blue-600 font-mono">
                ${fmt(monthTotal)}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase">
                {MONTHS[calMonth]} {calYear}
              </p>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Month Sales
                </p>
                <ShoppingCart size={14} className="text-slate-400" />
              </div>
              <p className="text-2xl font-extrabold text-slate-800">
                {monthCount}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase">
                Transactions
              </p>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-green-500">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Day Paid Sales
                </p>
                <DollarSign size={14} className="text-green-500" />
              </div>
              <p className="text-2xl font-extrabold text-green-600 font-mono">
                ${fmt(datePaidTotal)}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase">
                Before draft invoices
              </p>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Day With Drafts
                </p>
                <Receipt size={14} className="text-slate-400" />
              </div>
              <p className="text-2xl font-extrabold text-slate-800 font-mono">
                ${fmt(dateTotal)}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase">
                Drafts: ${fmt(dateDraftTotal)} / {dateCount} records
              </p>
            </div>
          </div>

          <div className="flex gap-6 items-start">
            {/* Calendar Column */}
            <div className="w-80 flex-shrink-0">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-slate-900 px-5 py-4 flex items-center justify-between">
                  <button
                    onClick={prevMonth}
                    className="text-slate-400 hover:text-white p-1 rounded-lg"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <div className="text-center">
                    <p className="text-white font-bold text-sm">
                      {MONTHS[calMonth]}
                    </p>
                    <p className="text-slate-400 text-xs">{calYear}</p>
                  </div>
                  <button
                    onClick={nextMonth}
                    className="text-slate-400 hover:text-white p-1 rounded-lg"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
                <div className="grid grid-cols-7 border-b border-slate-100">
                  {DAYS.map((d) => (
                    <div
                      key={d}
                      className="text-center py-2 text-[10px] font-bold text-slate-400 uppercase"
                    >
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 p-2 gap-1">
                  {/* Create empty cells before the first day of the month */}
                  {Array.from({ length: firstDayOfMonth }).map((_, i) => (
                    <div key={`empty-${i}`} />
                  ))}
                  {/* Render each day in the current month with heatmap styling */}
                  {Array.from({ length: daysInMonth }).map((_, i) => {
                    const day = i + 1;
                    const ymd = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                    const summ = summaryMap[ymd];
                    const isSelected = selectedDate === ymd;
                    const heatAlpha = summ
                      ? Math.round((summ.total / maxDaily) * 80 + 20)
                      : 0;
                    return (
                      <button
                        key={day}
                        onClick={() => {
                          setSelectedDate(ymd);
                          setLedgerDateFrom(ymd);
                          setLedgerDateTo(ymd);
                        }}
                        style={
                          !isSelected && summ
                            ? {
                                backgroundColor: `rgba(37, 99, 235, ${heatAlpha / 100})`,
                              }
                            : {}
                        }
                        className={`relative flex flex-col items-center justify-center rounded-lg w-full aspect-square text-xs font-bold transition-all ${isSelected ? "bg-blue-600 text-white shadow-md scale-105" : summ ? "text-slate-700" : "text-slate-400"}`}
                      >
                        <span>{day}</span>
                        {summ && (
                          <span
                            className={`absolute bottom-1 w-1 h-1 rounded-full ${isSelected ? "bg-white" : "bg-blue-500"}`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Sales Table Column */}
            <div className="flex-1 min-w-0">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
                  <div>
                    <p className="text-xs font-extrabold text-slate-800">
                      Daily Cash Sales
                    </p>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Paid total before draft / total after draft ·{" "}
                      {filteredLedgerSales.length} records
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={printCashLedgerReport}
                      className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[10px] font-extrabold uppercase text-blue-700 hover:bg-blue-100"
                    >
                      <Printer size={13} /> Print Report
                    </button>
                    <div className="flex items-center gap-2">
                      <div className="flex flex-col">
                        <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                          From
                        </label>
                        <input
                          type="date"
                          value={ledgerDateFrom}
                          onChange={(e) => setLedgerDateFrom(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                        />
                      </div>
                      <div className="flex flex-col">
                        <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                          To
                        </label>
                        <input
                          type="date"
                          value={ledgerDateTo}
                          onChange={(e) => setLedgerDateTo(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                        />
                      </div>
                    </div>
                    <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                      {(["all", "paid", "draft"] as const).map((filter) => (
                        <button
                          key={filter}
                          onClick={() => setCashStatusFilter(filter)}
                          className={`rounded-md px-3 py-1.5 text-[10px] font-extrabold uppercase ${
                            cashStatusFilter === filter
                              ? "bg-blue-600 text-white shadow-sm"
                              : "text-slate-500 hover:bg-white"
                          }`}
                        >
                          {filter}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {loading ? (
                  <div className="py-20 text-center text-slate-400 italic">
                    Loading records...
                  </div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                          Serial / Customer
                        </th>
                        {isManagement && (
                          <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                            Department
                          </th>
                        )}
                        <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-center">
                          Status
                        </th>
                        <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-right">
                          Total
                        </th>
                        <th className="px-5 py-3 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {/* Render each sale record for the selected range */}
                      {filteredLedgerSales.map((sale) => (
                        <React.Fragment key={sale.id}>
                          {/* Main Row: Clickable to expand */}
                          <tr
                            onClick={() =>
                              setExpandedId(
                                expandedId === sale.id ? null : sale.id,
                              )
                            }
                            className={`hover:bg-blue-50/40 cursor-pointer border-b border-slate-50 transition-colors ${
                              expandedId === sale.id ? "bg-blue-50/20" : ""
                            }`}
                          >
                            <td className="px-5 py-3.5">
                              <p className="text-xs font-bold text-slate-800 font-mono">
                                {sale.serial_no}
                              </p>
                              <p className="text-[10px] text-slate-400 capitalize">
                                {sale.customer_name}
                              </p>
                            </td>
                            {isManagement && (
                              <td className="px-5 py-3.5">
                                <DepartmentBadge
                                  name={sale.department_name}
                                  type={sale.department_type}
                                  compact
                                />
                              </td>
                            )}
                            <td className="px-5 py-3.5 text-center">
                              <span
                                className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                                  ["draft", "unpaid"].includes(
                                    (sale.status || "paid").toLowerCase(),
                                  )
                                    ? "bg-blue-100 text-blue-700"
                                    : (sale.status || "paid") === "returned"
                                      ? "bg-slate-100 text-slate-600"
                                      : "bg-green-100 text-green-700"
                                }`}
                              >
                                {(sale.status || "paid").replace("_", " ")}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right font-extrabold text-blue-600 font-mono">
                              ${fmt(saleNetTotal(sale))}
                              {isDraftSale(sale) && (
                                <p className="text-[9px] font-bold uppercase text-slate-400">
                                  Draft value
                                </p>
                              )}
                            </td>
                            <td
                              className="px-5 py-3.5 text-center"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    printCashSaleInvoice(sale, settings)
                                  }
                                  className="rounded-lg border border-blue-200 px-2 py-1.5 text-[10px] font-bold uppercase text-blue-600 hover:bg-blue-50"
                                >
                                  <Printer size={12} className="inline" /> Print
                                </button>
                                <ChevronRight
                                  size={14}
                                  className={`text-slate-400 transition-transform duration-200 ${
                                    expandedId === sale.id ? "rotate-90" : ""
                                  }`}
                                />
                              </div>
                            </td>
                          </tr>

                          {/* Dropdown Row: Shows items and costs when expanded */}
                          {expandedId === sale.id && (
                            <tr className="bg-slate-50/80">
                              <td
                                colSpan={isManagement ? 5 : 4}
                                className="px-6 py-4"
                              >
                                <div className="space-y-3">
                                  <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-tighter">
                                    Items Details
                                  </h4>
                                  <div className="space-y-1.5">
                                    {sale.items && sale.items.length > 0 ? (
                                      sale.items.map((item, index) => (
                                        <div
                                          key={index}
                                          className="flex justify-between items-center text-[11px] border-b border-slate-200/50 pb-1.5"
                                        >
                                          <div className="flex flex-col">
                                            <span className="font-semibold text-slate-700">
                                              {item.part_name}
                                            </span>
                                            <span className="text-slate-400">
                                              Qty: {item.quantity} × $
                                              {fmt(Number(item.unit_price))}
                                            </span>
                                          </div>
                                          <div className="text-right">
                                            <span className="font-mono font-bold text-slate-600">
                                              ${fmt(Number(item.subtotal))}
                                            </span>
                                          </div>
                                        </div>
                                      ))
                                    ) : (
                                      <p className="text-[11px] text-slate-400 italic">
                                        No items found for this record.
                                      </p>
                                    )}
                                  </div>

                                  {/* Summary inside dropdown */}
                                  <div className="pt-2 flex justify-end gap-4 text-[10px] border-t border-slate-200">
                                    <span className="text-slate-400">
                                      Discount: $
                                      {fmt(Number(sale.discount_amount))}
                                    </span>
                                    <span className="text-slate-400">
                                      Delivery: $
                                      {fmt(Number(sale.delivery_fee))}
                                    </span>
                                    {Number(sale.returned_amount || 0) > 0 && (
                                      <span className="text-amber-500">
                                        Returned: $
                                        {fmt(Number(sale.returned_amount))}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t-2 border-slate-200">
                      <tr>
                        <td
                          className="px-5 py-4"
                          colSpan={isManagement ? 3 : 2}
                        >
                          <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                            Total Daily Sales
                          </p>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <p className="text-sm font-black text-slate-600  font-mono">
                            ${fmt(grandTotal)}
                          </p>
                          <p className="text-[10px] font-bold uppercase text-slate-400">
                            Paid ${fmt(datePaidTotal)} / Draft $
                            {fmt(dateDraftTotal)}
                          </p>
                        </td>
                        <td className="px-5 py-4"></td>
                        {/* Empty cell for the arrow column */}
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── OTHER MODULES (PLACEHOLDERS) ── */}
      {activeTab !== "ledger" && tabError && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {tabError}
        </div>
      )}

      {activeTab === "credit" && (
        <div className="animate-in fade-in duration-500">
          <div className="grid grid-cols-4 gap-4 mb-6">
            <StatCard
              label="Credit Revenue"
              value={`$${fmt(creditTotal)}`}
              sub="IFRS 15 revenue recognized on invoice"
              icon={CreditCard}
              accent="border-l-blue-500"
            />
            <StatCard
              label="Receivables"
              value={`$${fmt(receivableTotal)}`}
              sub="IFRS 9 customer balances"
              icon={DollarSign}
              accent="border-l-green-500"
            />
            <StatCard
              label="Overdue Exposure"
              value={`$${fmt(overdueTotal)}`}
              sub="Review for expected credit loss"
              icon={CalendarDays}
              accent="border-l-red-500"
            />
            <StatCard
              label="Invoices"
              value={String(creditInvoices.length)}
              sub="Open, paid, partial, overdue, written off"
              icon={Receipt}
              accent="border-l-slate-500"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
              <div>
                <p className="text-xs font-extrabold text-slate-800">
                  Credit Invoices
                </p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  IFRS 9 receivables · {filteredCreditInvoices.length} of{" "}
                  {creditInvoices.length} shown
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={printCreditLedgerReport}
                  className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[10px] font-extrabold uppercase text-blue-700 hover:bg-blue-100"
                >
                  <Printer size={13} /> Print Report
                </button>
                <div className="flex items-center gap-2">
                  <div className="flex flex-col">
                    <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                      From
                    </label>
                    <input
                      type="date"
                      value={creditDateFrom}
                      onChange={(e) => setCreditDateFrom(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                  <div className="flex flex-col">
                    <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                      To
                    </label>
                    <input
                      type="date"
                      value={creditDateTo}
                      onChange={(e) => setCreditDateTo(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                </div>
                <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                  {(
                    [
                      "all",
                      "open",
                      "partial",
                      "paid",
                      "overdue",
                      "written_off",
                    ] as const
                  ).map((f) => (
                    <button
                      key={f}
                      onClick={() => setCreditStatusFilter(f)}
                      className={`rounded-md px-3 py-1.5 text-[10px] font-extrabold uppercase ${
                        creditStatusFilter === f
                          ? "bg-blue-600 text-white shadow-sm"
                          : "text-slate-500 hover:bg-white"
                      }`}
                    >
                      {f.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {tabLoading ? (
              <div className="py-16 text-center text-slate-400 italic">
                Loading credit ledger...
              </div>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                      Invoice / Customer
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                      IFRS Treatment
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-right">
                      Revenue
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-right">
                      Receivable
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                      Status
                    </th>
                    <th className="px-5 py-3 text-right text-[10px] font-bold text-slate-500 uppercase">
                      Print
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCreditInvoices.map((inv) => {
                    const expanded = expandedCreditInvoiceId === inv.id;
                    return (
                      <React.Fragment key={inv.id}>
                        <tr
                          onClick={() =>
                            setExpandedCreditInvoiceId(
                              expanded ? null : inv.id,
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
                                <p className="font-mono text-xs font-bold text-slate-800">
                                  {inv.serial_no}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {inv.customer_name} - due{" "}
                                  {inv.due_date?.slice(0, 10)}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-[11px] text-slate-500">
                            DR Accounts Receivable / CR Revenue
                          </td>
                          <td className="px-5 py-3 text-right font-bold font-mono text-slate-700">
                            ${fmt(Number(inv.total_amount))}
                          </td>
                          <td className="px-5 py-3 text-right font-bold font-mono text-blue-600">
                            ${fmt(Number(inv.balance_due))}
                          </td>
                          <td className="px-5 py-3">
                            <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase text-slate-600">
                              {inv.status}
                            </span>
                          </td>
                          <td
                            className="px-5 py-3 text-right"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                printCreditSaleInvoice(inv, settings)
                              }
                              className="rounded-lg border border-blue-200 px-3 py-2 text-[10px] font-bold uppercase text-blue-600 hover:bg-blue-50"
                            >
                              <Printer size={12} className="inline" /> Print
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={6} className="bg-slate-50 px-6 py-4">
                              <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
                                <div>
                                  <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Invoice items
                                  </p>
                                  {inv.items && inv.items.length > 0 ? (
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-400">
                                          <th className="pb-2 text-left font-extrabold">
                                            Item
                                          </th>
                                          <th className="pb-2 text-right font-extrabold">
                                            Qty
                                          </th>
                                          <th className="pb-2 text-right font-extrabold">
                                            Unit
                                          </th>
                                          <th className="pb-2 text-right font-extrabold">
                                            Total
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {inv.items.map((item, index) => (
                                          <tr
                                            key={`${item.id || item.part_name}-${index}`}
                                          >
                                            <td className="py-2 font-bold uppercase text-slate-700">
                                              {item.part_name}
                                            </td>
                                            <td className="py-2 text-right font-mono">
                                              {item.quantity}
                                            </td>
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
                                    <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-slate-400">
                                      No line items recorded for this invoice.
                                    </p>
                                  )}
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
                                  <p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Invoice summary
                                  </p>
                                  <div className="space-y-2">
                                    <div className="flex justify-between">
                                      <span className="text-slate-500">
                                        Subtotal
                                      </span>
                                      <span className="font-mono font-bold">
                                        ${fmt(inv.subtotal ?? inv.total_amount)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-slate-500">
                                        Discount
                                      </span>
                                      <span className="font-mono font-bold text-orange-500">
                                        ${fmt(inv.discount_amount || 0)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-slate-500">Tax</span>
                                      <span className="font-mono font-bold">
                                        ${fmt(inv.tax_amount || 0)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-slate-500">
                                        Returned
                                      </span>
                                      <span className="font-mono font-bold text-amber-600">
                                        ${fmt(inv.returned_amount || 0)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between border-t border-slate-200 pt-2">
                                      <span className="font-extrabold text-slate-700">
                                        Balance Due
                                      </span>
                                      <span className="font-mono font-extrabold text-blue-600">
                                        ${fmt(inv.balance_due)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>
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
      )}

      {activeTab === "purchases" && (
        <div className="animate-in fade-in duration-500">
          <div className="grid grid-cols-4 gap-4 mb-6">
            <StatCard
              label="Inventory Value"
              value={`$${fmt(Number(inventorySummary.total_value))}`}
              sub="IAS 2 inventory carried at cost"
              icon={Package}
              accent="border-l-blue-500"
            />
            <StatCard
              label="Inventory Items"
              value={String(inventorySummary.total_items || 0)}
              sub="Stock keeping units"
              icon={ShoppingCart}
              accent="border-l-green-500"
            />
            <StatCard
              label="Open POs"
              value={String(openPurchaseOrders)}
              sub="Commitments, not liabilities until receipt"
              icon={FileText}
              accent="border-l-amber-500"
            />
            <StatCard
              label="Received Items"
              value={`${receivedItems}/${orderedItems}`}
              sub="Recognize inventory on receipt"
              icon={Receipt}
              accent="border-l-slate-500"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
              <div>
                <p className="text-xs font-extrabold text-slate-800">
                  Purchase Orders
                </p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  IAS 2 inventory commitments · {filteredPurchaseOrders.length}{" "}
                  of {purchaseOrders.length} shown
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={printPurchaseOrdersReport}
                  className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[10px] font-extrabold uppercase text-blue-700 hover:bg-blue-100"
                >
                  <Printer size={13} /> Print Report
                </button>
                <div className="flex items-center gap-2">
                  <div className="flex flex-col">
                    <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                      From
                    </label>
                    <input
                      type="date"
                      value={purchaseDateFrom}
                      onChange={(e) => setPurchaseDateFrom(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                  <div className="flex flex-col">
                    <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                      To
                    </label>
                    <input
                      type="date"
                      value={purchaseDateTo}
                      onChange={(e) => setPurchaseDateTo(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                </div>
                <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                  {(
                    [
                      "all",
                      "pending",
                      "partial",
                      "received",
                      "cancelled",
                    ] as const
                  ).map((f) => (
                    <button
                      key={f}
                      onClick={() => setPurchaseStatusFilter(f)}
                      className={`rounded-md px-3 py-1.5 text-[10px] font-extrabold uppercase ${
                        purchaseStatusFilter === f
                          ? "bg-blue-600 text-white shadow-sm"
                          : "text-slate-500 hover:bg-white"
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {tabLoading ? (
              <div className="py-16 text-center text-slate-400 italic">
                Loading purchases...
              </div>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                      PO / Supplier
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                      Location
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                      IFRS Treatment
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase text-right">
                      Items
                    </th>
                    <th className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">
                      Status
                    </th>
                    <th className="px-5 py-3 text-right text-[10px] font-bold text-slate-500 uppercase">
                      Print
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPurchaseOrders.map((po) => {
                    const expanded = expandedPurchaseOrderId === po.id;
                    return (
                      <React.Fragment key={po.id}>
                        <tr
                          onClick={() =>
                            setExpandedPurchaseOrderId(
                              expanded ? null : po.id,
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
                                <p className="font-mono text-xs font-bold text-slate-800">
                                  {po.po_number}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {po.supplier}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                            {po.target_location}
                          </td>
                          <td className="px-5 py-3 text-[11px] text-slate-500">
                            {po.status === "received"
                              ? "DR Inventory / CR Payables or Cash"
                              : "Purchase commitment disclosure"}
                          </td>
                          <td className="px-5 py-3 text-right font-bold font-mono text-slate-700">
                            {po.received_items}/{po.total_items}
                          </td>
                          <td className="px-5 py-3">
                            <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase text-slate-600">
                              {po.status}
                            </span>
                          </td>
                          <td
                            className="px-5 py-3 text-right"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => printPurchaseOrder(po, settings)}
                              className="rounded-lg border border-blue-200 px-3 py-2 text-[10px] font-bold uppercase text-blue-600 hover:bg-blue-50"
                            >
                              <Printer size={12} className="inline" /> Print
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={6} className="bg-slate-50 px-6 py-4">
                              <div className="grid gap-3 text-xs md:grid-cols-4">
                                <div>
                                  <p className="text-[10px] font-bold uppercase text-slate-400">
                                    Supplier
                                  </p>
                                  <p className="font-extrabold text-slate-800">
                                    {po.supplier}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] font-bold uppercase text-slate-400">
                                    Target Location
                                  </p>
                                  <p className="font-extrabold text-slate-800">
                                    {po.target_location}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] font-bold uppercase text-slate-400">
                                    Expected Date
                                  </p>
                                  <p className="font-mono font-extrabold text-slate-800">
                                    {po.expected_date?.slice(0, 10) || "-"}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] font-bold uppercase text-slate-400">
                                    Created By
                                  </p>
                                  <p className="font-extrabold text-slate-800">
                                    {po.created_by || "System"}
                                  </p>
                                </div>
                                <div className="md:col-span-2">
                                  <p className="text-[10px] font-bold uppercase text-slate-400">
                                    Item Progress
                                  </p>
                                  <p className="font-mono text-lg font-extrabold text-blue-600">
                                    {po.received_items}/{po.total_items}
                                  </p>
                                </div>
                                <div className="md:col-span-2">
                                  <p className="text-[10px] font-bold uppercase text-slate-400">
                                    Notes
                                  </p>
                                  <p className="font-semibold text-slate-600">
                                    {po.notes || "No notes recorded."}
                                  </p>
                                </div>
                              </div>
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
      )}

      {activeTab === "reports" && (
        <div className="animate-in fade-in duration-500">
          {/* Reports filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 shadow-sm px-5 py-3 mb-6">
            <div>
              <p className="text-xs font-extrabold text-slate-800">
                IFRS Financial Statements
              </p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Period: {reportDateFrom} to {reportDateTo}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={printFinancialStatements}
                className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[10px] font-extrabold uppercase text-blue-700 hover:bg-blue-100"
              >
                <Printer size={13} /> Print Report
              </button>
              <div className="flex items-center gap-2">
                <div className="flex flex-col">
                  <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                    From
                  </label>
                  <input
                    type="date"
                    value={reportDateFrom}
                    onChange={(e) => setReportDateFrom(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>
                <div className="flex flex-col">
                  <label className="text-[9px] font-bold uppercase text-slate-400 mb-0.5 tracking-wider">
                    To
                  </label>
                  <input
                    type="date"
                    value={reportDateTo}
                    onChange={(e) => setReportDateTo(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                <button
                  onClick={prevMonth}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-white hover:text-slate-700 transition-all"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="px-3 text-xs font-extrabold text-slate-700 uppercase">
                  {MONTHS[calMonth]} {calYear}
                </span>
                <button
                  onClick={nextMonth}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-white hover:text-slate-700 transition-all"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-4 mb-6">
            <StatCard
              label="Net Revenue"
              value={`$${fmt(Number(pl.net_revenue || 0))}`}
              sub="IFRS 15 revenue less returns"
              icon={DollarSign}
              accent="border-l-green-500"
            />
            <StatCard
              label="Gross Profit"
              value={`$${fmt(Number(pl.gross_profit || 0))}`}
              sub="Revenue minus cost of sales"
              icon={TrendingUp}
              accent="border-l-blue-500"
            />
            <StatCard
              label="Net Profit"
              value={`$${fmt(Number(pl.net_profit || 0))}`}
              sub="After operating expenses"
              icon={Receipt}
              accent="border-l-purple-500"
            />
            <StatCard
              label="Total Assets"
              value={`$${fmt(Number(bs.total_assets || 0))}`}
              sub="IAS 1 statement of financial position"
              icon={Package}
              accent="border-l-amber-500"
            />
            <StatCard
              label="Net Cash Flow"
              value={`$${fmt(Number(cf.net_cash_flow || 0))}`}
              sub="Cash and bank ledger movement"
              icon={Landmark}
              accent="border-l-slate-500"
            />
          </div>

          {tabLoading ? (
            <div className="py-16 text-center text-slate-400 italic bg-white rounded-xl border border-slate-200 shadow-sm">
              Loading IFRS statements...
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
                  <h3 className="text-sm font-extrabold text-slate-800 mb-1">
                    Statement of Profit or Loss
                  </h3>
                  <p className="text-[10px] text-slate-400 mb-4">
                    For {statements.from} to {statements.to}
                  </p>
                  <div className="space-y-3 text-sm">
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Revenue</span>
                        <span className="font-mono">
                          ${fmt(Number(pl.gross_revenue || 0))}
                        </span>
                      </div>
                      {renderLines(pl.revenue)}
                    </div>
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Less: sales returns / allowances</span>
                        <span className="font-mono">
                          (${fmt(Number(pl.returns_allowances || 0))})
                        </span>
                      </div>
                      {renderLines(pl.contra_revenue, "No returns recorded")}
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 font-extrabold">
                      <span>Net revenue</span>
                      <span className="font-mono">
                        ${fmt(Number(pl.net_revenue || 0))}
                      </span>
                    </div>
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Cost of sales</span>
                        <span className="font-mono">
                          (${fmt(Number(pl.cost_of_sales || 0))})
                        </span>
                      </div>
                      {renderLines(pl.cogs)}
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 font-extrabold">
                      <span>Gross profit</span>
                      <span className="font-mono">
                        ${fmt(Number(pl.gross_profit || 0))}
                      </span>
                    </div>
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Operating expenses</span>
                        <span className="font-mono">
                          (${fmt(Number(pl.total_operating_expenses || 0))})
                        </span>
                      </div>
                      {renderLines(
                        pl.operating_expenses,
                        "No operating expenses recorded",
                      )}
                    </div>
                    <div className="flex justify-between border-t-2 border-slate-800 pt-2 text-base font-black">
                      <span>Profit / loss for the period</span>
                      <span className="font-mono text-blue-600">
                        ${fmt(Number(pl.net_profit || 0))}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
                  <h3 className="text-sm font-extrabold text-slate-800 mb-1">
                    Statement of Financial Position
                  </h3>
                  <p className="text-[10px] text-slate-400 mb-4">
                    As at {statements.to}
                  </p>
                  <div className="space-y-3 text-sm">
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Current assets</span>
                        <span className="font-mono">
                          ${fmt(Number(bs.total_current_assets || 0))}
                        </span>
                      </div>
                      {renderLines(bs.current_assets)}
                    </div>
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Non-current assets</span>
                        <span className="font-mono">
                          ${fmt(Number(bs.total_non_current_assets || 0))}
                        </span>
                      </div>
                      {renderLines(
                        bs.non_current_assets,
                        "No non-current assets recorded",
                      )}
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 font-extrabold">
                      <span>Total assets</span>
                      <span className="font-mono">
                        ${fmt(Number(bs.total_assets || 0))}
                      </span>
                    </div>
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Current liabilities</span>
                        <span className="font-mono">
                          ${fmt(Number(bs.total_liabilities || 0))}
                        </span>
                      </div>
                      {renderLines(
                        bs.current_liabilities,
                        "No liabilities recorded",
                      )}
                    </div>
                    <div>
                      <div className="flex justify-between font-bold text-slate-700 mb-1">
                        <span>Equity</span>
                        <span className="font-mono">
                          ${fmt(Number(bs.total_equity || 0))}
                        </span>
                      </div>
                      {renderLines(bs.equity, "No equity entries recorded")}
                    </div>
                    <div className="flex justify-between border-t-2 border-slate-800 pt-2 text-base font-black">
                      <span>Liabilities + equity</span>
                      <span className="font-mono text-blue-600">
                        ${fmt(Number(bs.total_liabilities_and_equity || 0))}
                      </span>
                    </div>
                    {Math.abs(Number(bs.balance_check || 0)) > 0.01 && (
                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700">
                        Balance check difference: $
                        {fmt(Number(bs.balance_check || 0))}. Usually this means
                        opening inventory/equity was not posted as a journal.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
                <h3 className="text-sm font-extrabold text-slate-800 mb-1">
                  Statement of Cash Flows
                </h3>
                <p className="text-[10px] text-slate-400 mb-4">
                  Direct method from cash, bank, mobile-money and cheque ledger
                  accounts
                </p>
                <div className="grid grid-cols-3 gap-4 text-sm">
                  <div>
                    <div className="flex justify-between font-bold text-slate-700 mb-1">
                      <span>Operating activities</span>
                      <span className="font-mono">
                        ${fmt(Number(cf.net_operating_cash_flow || 0))}
                      </span>
                    </div>
                    {renderLines(cf.operating, "No operating cash movement")}
                  </div>
                  <div>
                    <div className="flex justify-between font-bold text-slate-700 mb-1">
                      <span>Investing activities</span>
                      <span className="font-mono">
                        ${fmt(Number(cf.net_investing_cash_flow || 0))}
                      </span>
                    </div>
                    {renderLines(cf.investing, "No investing cash movement")}
                  </div>
                  <div>
                    <div className="flex justify-between font-bold text-slate-700 mb-1">
                      <span>Financing activities</span>
                      <span className="font-mono">
                        ${fmt(Number(cf.net_financing_cash_flow || 0))}
                      </span>
                    </div>
                    {renderLines(cf.financing, "No financing cash movement")}
                  </div>
                </div>
                <div className="mt-4 flex justify-between border-t-2 border-slate-800 pt-2 text-base font-black">
                  <span>Net increase / decrease in cash</span>
                  <span className="font-mono text-blue-600">
                    ${fmt(Number(cf.net_cash_flow || 0))}
                  </span>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
                <h3 className="text-sm font-extrabold text-slate-800 mb-3">
                  Report Controls
                </h3>
                <div className="grid grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-slate-400 uppercase font-bold">
                      Journal entries
                    </p>
                    <p className="font-mono font-black text-slate-800">
                      {controls.journal_entries ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-slate-400 uppercase font-bold">
                      Journal lines
                    </p>
                    <p className="font-mono font-black text-slate-800">
                      {controls.journal_lines ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-slate-400 uppercase font-bold">
                      Inventory items
                    </p>
                    <p className="font-mono font-black text-slate-800">
                      {controls.inventory_items ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-slate-400 uppercase font-bold">
                      Fixed assets
                    </p>
                    <p className="font-mono font-black text-slate-800">
                      {controls.fixed_assets ?? 0}
                    </p>
                  </div>
                </div>
                {controls.note && (
                  <p className="mt-3 text-[10px] text-slate-400">
                    {String(controls.note)}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
